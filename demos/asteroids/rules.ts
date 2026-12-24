/** The rules of Asteroids. Stars, particles and screen effects are only for show and stay in asteroids.ts. */
import { cos, defineGame, sin } from "../../runtime/sim/index.ts";
import type { RuleContext } from "../../runtime/sim/index.ts";
import { asteroidSpawnPosition } from "./spawn.ts";

export const TICK_RATE = 60;
const TICK = 1 / TICK_RATE;
export const SHIP_SIZE = 20;
const SHIP_TURN_SPEED = 4.0; // radians/sec
const SHIP_THRUST = 300;
const SHIP_MAX_SPEED = 400;
const SHIP_DRAG = 0.99;
const BULLET_SPEED = 500;
const BULLET_LIFETIME = 1.5;
// Large, medium, small
export const ASTEROID_SIZES = [40, 24, 12];
const ASTEROID_SPEEDS = [40, 60, 90];
const ASTEROID_SPIN = [0.5, 1.0, 2.0];
const SHOOT_COOLDOWN = 0.15;
const INVULNERABLE_TIME = 2.0;
const RESPAWN_TIME = 1.5;

export type Moving = { x: number; y: number; vx: number; vy: number };
/** `size` is an index into the lists above. `radii` are the corners, as parts of the radius. */
export type Asteroid = Moving & { size: number; angle: number; spin: number; radii: number[] };
export type Bullet = Moving & { life: number };
export type Ship = Moving & {
  /** Radians, 0 is right. */
  angle: number;
  alive: boolean;
  /** Seconds left without collisions, or until the next ship when this one is gone. */
  timer: number;
  cooldown: number;
};
export type AsteroidsState = {
  fieldW: number;
  fieldH: number;
  ship: Ship;
  asteroids: Asteroid[];
  bullets: Bullet[];
  score: number;
  lives: number;
  level: number;
  gameOver: boolean;
};

const events = { thrust: {}, explosion: { x: "number", y: "number", radius: "number" } } as const;
type Draws = RuleContext<typeof events>["rng"];

const newShip = (fieldW: number, fieldH: number): Ship => ({
  x: fieldW / 2, y: fieldH / 2, vx: 0, vy: 0, angle: -Math.PI / 2, alive: true, timer: INVULNERABLE_TIME, cooldown: 0,
});

const newGame = (fieldW: number, fieldH: number): AsteroidsState => ({
  fieldW, fieldH, ship: newShip(fieldW, fieldH), asteroids: [], bullets: [], score: 0, lives: 3, level: 0, gameOver: false,
});

function newAsteroid(rng: Draws, x: number, y: number, size: number): Asteroid {
  const direction = rng.float() * Math.PI * 2;
  const speed = ASTEROID_SPEEDS[size] + rng.float() * 20;
  return {
    x, y, vx: cos(direction) * speed, vy: sin(direction) * speed, size,
    radii: Array.from({ length: rng.int(5, 9) }, () => 0.7 + rng.float() * 0.3),
    angle: rng.float() * Math.PI * 2,
    spin: (rng.float() - 0.5) * ASTEROID_SPIN[size] * 2,
  };
}

const wrap = (value: number, max: number): number => value < 0 ? value + max : value > max ? value - max : value;

/** Move for one tick. Whatever leaves the field comes back on the other side. */
const drift = <T extends Moving>(thing: T, { fieldW, fieldH }: AsteroidsState): T =>
  ({ ...thing, x: wrap(thing.x + thing.vx * TICK, fieldW), y: wrap(thing.y + thing.vy * TICK, fieldH) });

function touches(a: Moving, b: Moving, distance: number): boolean {
  const [dx, dy] = [a.x - b.x, a.y - b.y];
  return Math.sqrt(dx * dx + dy * dy) < distance;
}

function moveShip(state: AsteroidsState): Ship {
  const { ship } = state;
  const speed = Math.sqrt(ship.vx * ship.vx + ship.vy * ship.vy);
  const kept = SHIP_DRAG * Math.min(1, SHIP_MAX_SPEED / speed);
  const moved = drift({ ...ship, vx: ship.vx * kept, vy: ship.vy * kept }, state);
  return { ...moved, cooldown: ship.cooldown - TICK, timer: Math.max(0, ship.timer - TICK) };
}

const flying = ({ ship }: AsteroidsState) => ship.alive || "There is no ship";

export const asteroids = defineGame({
  id: "asteroids",
  revision: 1,
  tickRate: TICK_RATE,
  events,
  setup: (_rng, { width, height }: { width: number; height: number }) => newGame(width, height),
  actions: {
    turn: {
      description: "Turn the ship for one tick",
      args: { direction: ["left", "right"] },
      available: flying,
      run: ({ ship, ...state }, { direction }) =>
        ({ ...state, ship: { ...ship, angle: ship.angle + (direction === "left" ? -1 : 1) * SHIP_TURN_SPEED * TICK } }),
    },
    thrust: {
      description: "Accelerate for one tick",
      available: flying,
      run({ ship, ...state }, _args, ctx) {
        ctx.emit("thrust");
        const push = SHIP_THRUST * TICK;
        return { ...state, ship: { ...ship, vx: ship.vx + cos(ship.angle) * push, vy: ship.vy + sin(ship.angle) * push } };
      },
    },
    shoot: {
      description: "Fire forward",
      available: (state) => !state.ship.alive ? flying(state) : state.ship.cooldown <= 0 || "The gun is not ready",
      run({ ship, bullets, ...state }) {
        const [dx, dy] = [cos(ship.angle), sin(ship.angle)];
        return {
          ...state,
          ship: { ...ship, cooldown: SHOOT_COOLDOWN },
          bullets: [...bullets, {
            x: ship.x + dx * SHIP_SIZE * 0.6, y: ship.y + dy * SHIP_SIZE * 0.6,
            vx: dx * BULLET_SPEED + ship.vx * 0.3, vy: dy * BULLET_SPEED + ship.vy * 0.3, life: BULLET_LIFETIME,
          }],
        };
      },
    },
    restart: { description: "Start again", run: ({ fieldW, fieldH }) => newGame(fieldW, fieldH) },
  },
  systems: [
    {
      id: "level",
      run(state, { rng }) {
        if (state.gameOver || state.asteroids.length > 0) return state;
        const level = state.level + 1;
        const { fieldW, fieldH, ship } = state;
        const asteroids = Array.from({ length: 3 + level }, () => {
          const { x, y } = asteroidSpawnPosition(rng, fieldW, fieldH, ship.x, ship.y);
          return newAsteroid(rng, x, y, 0);
        });
        return { ...state, level, asteroids };
      },
    },
    {
      id: "motion",
      after: ["level"],
      run(state) {
        const { ship, lives, bullets, asteroids, fieldW, fieldH } = state;
        if (state.gameOver) return state;
        const waited = { ...ship, timer: ship.timer - TICK };
        const ready = !ship.alive && waited.timer <= 0;
        return {
          ...state,
          ship: ship.alive ? moveShip(state) : ready && lives > 0 ? { ...newShip(fieldW, fieldH), cooldown: ship.cooldown } : waited,
          gameOver: ready && lives === 0,
          bullets: bullets.map((bullet) => drift({ ...bullet, life: bullet.life - TICK }, state)).filter(({ life }) => life > 0),
          asteroids: asteroids.map((asteroid) => drift({ ...asteroid, angle: asteroid.angle + asteroid.spin * TICK }, state)),
        };
      },
    },
    {
      id: "hits",
      after: ["motion"],
      run(state, { rng, emit }) {
        let { ship, asteroids, score, lives } = state;
        const bullets = state.bullets.filter((bullet) => {
          const hit = asteroids.find((asteroid) => touches(bullet, asteroid, ASTEROID_SIZES[asteroid.size]));
          if (!hit) return true;
          const { x, y, size } = hit;
          score += (size + 1) * 100;
          emit("explosion", { x, y, radius: ASTEROID_SIZES[size] });
          const pieces = size < 2 ? [newAsteroid(rng, x, y, size + 1), newAsteroid(rng, x, y, size + 1)] : [];
          asteroids = [...asteroids.filter((asteroid) => asteroid !== hit), ...pieces];
          return false;
        });
        if (ship.alive && ship.timer <= 0 && asteroids.some((asteroid) => touches(ship, asteroid, ASTEROID_SIZES[asteroid.size] + SHIP_SIZE * 0.4))) {
          emit("explosion", { x: ship.x, y: ship.y, radius: SHIP_SIZE });
          ship = { ...ship, alive: false, timer: RESPAWN_TIME };
          lives--;
        }
        return { ...state, ship, asteroids, bullets, score, lives };
      },
    },
  ],
});
