/**
 * Rules of a pinball table: three balls, three bumpers, two slings, five targets and three lanes at the top.
 *
 * Everything that moves is a body in the state. Flippers are bodies of the kind `moved`: they go as the rules say, and hit the ball.
 */
import { addBody, applyImpulse, createBox, createKind, createPhysics, getBody, removeBody, setBody, stepPhysics } from "../../runtime/bodies/index.ts";
import type { Physics, Point } from "../../runtime/bodies/index.ts";
import { cos, defineGame, sin } from "../../runtime/sim/index.ts";

export const WIDTH = 480, HEIGHT = 800;
export const BALL_RADIUS = 9;
const GRAVITY = 620;
/** Of the table: where the lane begins, where a new ball waits, and where one is lost. */
export const LANE_X = 432, START = [447, 742] as const, LOST_Y = HEIGHT + 30;
const FULL_PULL = 60;
const BALLS = 3;

/** A flipper turns around its thick end. At rest it hangs down, and it takes four ticks to go up. */
export const FLIPPERS = { left: { x: 146, y: 694, side: 1 }, right: { x: 306, y: 694, side: -1 } } as const;
export type Side = keyof typeof FLIPPERS;
export const FLIPPER_LENGTH = 64;
const REST = 0.5, UP = -0.52, TURN = 18;

export const BUMPERS = [{ id: "bumper-0", x: 152, y: 262 }, { id: "bumper-1", x: 296, y: 262 }, { id: "bumper-2", x: 224, y: 356 }] as const;
export const BUMPER_RADIUS = 27;
export const SLINGS: Readonly<Record<"sling-left" | "sling-right", readonly Point[]>> = {
  "sling-left": [[72, 500], [122, 612], [72, 584]],
  "sling-right": [[380, 500], [380, 584], [330, 612]],
};
export const TARGETS = [
  { id: "target-0", x: 34, y: 392 }, { id: "target-1", x: 34, y: 430 }, { id: "target-2", x: 34, y: 468 },
  { id: "target-3", x: 418, y: 411 }, { id: "target-4", x: 418, y: 449 },
] as const;
/** Lanes at the top. A ball that goes through lights one. */
export const LANES = [176, 224, 272] as const;
const LANE_Y = 150;

const line = createKind({ type: "circle", radius: 1 }, { type: "fixed" }); // Replaced for each wall below
const flipperPoints = (side: 1 | -1): Point[] => {
  const thick = [[-6, -8], [2, -10], [FLIPPER_LENGTH - 4, -5], [FLIPPER_LENGTH, 0], [FLIPPER_LENGTH - 4, 5], [2, 10], [-6, 8]] as const;
  return side === 1 ? thick.map(([x, y]) => [x, y]) : thick.map(([x, y]): Point => [-x, y]).reverse();
};
const flipper = {
  left: createKind({ type: "polygon", points: flipperPoints(1) }, { type: "moved", mass: 1e6, bounce: 0.2, friction: 0.3 }),
  right: createKind({ type: "polygon", points: flipperPoints(-1) }, { type: "moved", mass: 1e6, bounce: 0.2, friction: 0.3 }),
};
const steel = createKind({ type: "circle", radius: BALL_RADIUS }, { bounce: 0.35, friction: 0.1 });
const bumper = createKind({ type: "circle", radius: BUMPER_RADIUS }, { type: "fixed", bounce: 0.6 });
const target = createKind({ type: "box", halfW: 5, halfH: 17 }, { type: "fixed", bounce: 0.5 });
const post = createKind(createBox(4, 24), { type: "fixed", bounce: 0.4 });
/** It slopes, so that a ball rolls off it to the left. */
export const GATE: readonly Point[] = [[-18, 6], [16, -14], [16, -6], [-18, 14]];
const gate = createKind({ type: "polygon", points: GATE }, { type: "fixed", friction: 0.05 });

/** Lines of the table that never change, as pairs of points. The picture draws the same ones. */
export const WALLS: readonly (readonly [Point, Point])[] = [
  // The arc at the top, which leads a new ball around to the left
  ...Array.from({ length: 18 }, (_, i) => {
    const at = (k: number): Point => [241 + 223 * cos(Math.PI + Math.PI * k / 18), 210 + 192 * sin(Math.PI + Math.PI * k / 18)];
    return [at(i), at(i + 1)] as const;
  }),
  [[18, 210], [18, 612]], [[18, 612], [140, 690]], // Left side, and the way down to the flipper
  [[LANE_X, 250], [LANE_X, 612]], [[LANE_X, 612], [312, 690]], [[LANE_X, 612], [LANE_X, 760]],
  [[464, 210], [464, 760]], [[LANE_X, 758], [464, 758]], // The lane of a new ball
];

export type PinballState = Readonly<{
  physics: Physics;
  phase: "ready" | "playing" | "over";
  /** Balls that are left, with the one on the table. */
  balls: number;
  score: number;
  /** Grows with each full set of lanes. */
  times: number;
  /** How far the spring is pulled, from 0 to 1. */
  pull: number;
  lit: readonly boolean[];
  /** What was asked for in this tick. The rules below take it back. */
  held: Readonly<{ left: boolean; right: boolean; pull: boolean }>;
}>;

function table(): Physics {
  let physics = createPhysics({ gravity: { x: 0, y: GRAVITY } });
  WALLS.forEach(([[x0, y0], [x1, y1]], i) => {
    const [dx, dy] = [x1 - x0, y1 - y0];
    const length = Math.sqrt(dx * dx + dy * dy);
    const kind = createKind(createBox(length / 2 + 2, 3), { ...line, bounce: 0.3, friction: 0.1 });
    // Points instead of an angle, so that nothing has to be worked out from one
    const [ux, uy] = [dx / length, dy / length];
    const points = [[-length / 2 - 2, -3], [length / 2 + 2, -3], [length / 2 + 2, 3], [-length / 2 - 2, 3]].map(([a, b]): Point => [a * ux - b * uy, a * uy + b * ux]);
    physics = addBody(physics, { id: `wall-${i}`, kind: { ...kind, shape: { type: "polygon", points } }, x: (x0 + x1) / 2, y: (y0 + y1) / 2 });
  });
  for (const x of [152, 200, 248, 296]) physics = addBody(physics, { id: `post-${x}`, kind: post, x, y: LANE_Y });
  for (const { id, x, y } of BUMPERS) physics = addBody(physics, { id, kind: bumper, x, y });
  for (const [id, points] of Object.entries(SLINGS)) {
    const [x, y] = [points.reduce((sum, [px]) => sum + px, 0) / 3, points.reduce((sum, [, py]) => sum + py, 0) / 3];
    physics = addBody(physics, { id, kind: createKind({ type: "polygon", points: points.map(([px, py]): Point => [px - x, py - y]) }, { type: "fixed", bounce: 0.4 }), x, y });
  }
  for (const side of ["left", "right"] as const) {
    const { x, y, side: way } = FLIPPERS[side];
    physics = addBody(physics, { id: side, kind: flipper[side], x, y, angle: REST * way });
  }
  return addTargets(physics);
}

function addTargets(physics: Physics): Physics {
  for (const { id, x, y } of TARGETS) physics = addBody(physics, { id, kind: target, x, y });
  return physics;
}

const has = (physics: Physics, id: string): boolean => physics.bodies.some((body) => body.id === id);
const without = (physics: Physics, id: string): Physics => has(physics, id) ? removeBody(physics, id) : physics;

/** A new ball in its lane, whose gate is open. */
function serve(s: PinballState): PinballState {
  const physics = addBody(without(without(s.physics, "ball"), "gate"), { id: "ball", kind: steel, x: START[0], y: START[1] });
  return { ...s, physics, phase: "ready", pull: 0 };
}

const IDLE = { left: false, right: false, pull: false };
const begin = (): PinballState =>
  serve({ physics: table(), phase: "ready", balls: BALLS, score: 0, times: 1, pull: 0, lit: [false, false, false], held: IDLE });

export const pinball = defineGame({
  id: "pinball",
  tickRate: 60,
  events: {
    hit: { what: ["bumper", "sling", "target", "lane"], id: "string", x: "number", y: "number", points: "int" },
    launched: { pull: "number" }, bonus: { why: "string", points: "int" }, lost: { left: "int" }, over: { score: "int" },
  },
  setup: begin,
  actions: {
    flip: {
      description: "Hold a flipper up during this tick",
      args: { side: ["left", "right"] },
      available: (s) => s.phase !== "over" || "The game is over",
      run: (s, { side }) => ({ ...s, held: { ...s.held, [side]: true } }),
    },
    pull: {
      description: "Pull the spring back during this tick. Let go to shoot",
      available: (s) => s.phase === "ready" || "No ball waits in the lane",
      run: (s) => ({ ...s, held: { ...s.held, pull: true } }),
    },
    restart: { description: "Start a new game", available: (s) => s.phase === "over" || "This game still goes on", run: begin },
  },
  systems: [{
    id: "flippers",
    run(s) {
      let { physics } = s;
      for (const side of ["left", "right"] as const) {
        const { side: way } = FLIPPERS[side];
        const { angle, spin } = getBody(physics, side);
        // Both are worked out as if for the left one
        const [now, goal] = [angle * way, s.held[side] ? UP : REST];
        const next = Math.abs(goal - now) <= TURN / 60 ? (goal - now) * 60 : Math.sign(goal - now) * TURN;
        if (next * way !== spin) physics = setBody(physics, side, { spin: next * way });
      }
      return physics === s.physics ? s : { ...s, physics };
    },
  }, {
    id: "spring",
    run(s, ctx): PinballState {
      if (s.phase !== "ready") return s;
      if (s.held.pull) return { ...s, pull: Math.min(1, s.pull + 1 / FULL_PULL) };
      if (s.pull === 0) return s;
      ctx.emit("launched", { pull: s.pull });
      return { ...s, physics: setBody(s.physics, "ball", { vy: -(500 + 800 * s.pull) }), phase: "playing", pull: 0 };
    },
  }, {
    id: "physics",
    after: ["flippers", "spring"],
    run(s, ctx): PinballState {
      const { physics: moved, contacts } = stepPhysics(s.physics, 1 / 60);
      let physics = moved;
      for (const { a, b, nx, ny, at: [x, y] } of contacts) {
        const [id, way] = a === "ball" ? [b, -1] : [a, 1];
        if (a !== "ball" && b !== "ball") continue;
        const [what] = id.split("-");
        if (what === "bumper") {
          physics = applyImpulse(physics, "ball", nx * way * 260, ny * way * 260);
          ctx.emit("hit", { what, id, x, y, points: 100 * s.times });
        } else if (what === "sling") {
          // Only the long side has a spring
          if (nx * way * (id === "sling-left" ? 1 : -1) < 0.5 || ny * way > 0) continue;
          physics = applyImpulse(physics, "ball", nx * way * 320, ny * way * 320);
          ctx.emit("hit", { what, id, x, y, points: 50 * s.times });
        } else if (what === "target") {
          physics = removeBody(physics, id);
          ctx.emit("hit", { what, id, x, y, points: 500 * s.times });
        }
      }
      return { ...s, physics, held: IDLE };
    },
  }, {
    id: "table",
    after: ["physics"],
    run(s, ctx): PinballState {
      if (s.phase === "over") return s;
      const ball = getBody(s.physics, "ball");
      let next = s;
      // The gate shuts behind a ball that has left its lane. One that was too weak falls back and may try again
      if (s.phase === "playing" && !has(s.physics, "gate")) {
        if (ball.x < LANE_X - 14) next = { ...next, physics: addBody(next.physics, { id: "gate", kind: gate, x: 449, y: 232 }) };
        else if (ball.y > START[1] - 6 && ball.vy >= 0) next = { ...next, phase: "ready" };
      }
      LANES.forEach((x, i) => {
        if (next.lit[i] || Math.abs(ball.x - x) > 18 || Math.abs(ball.y - LANE_Y) > 14) return;
        next = { ...next, lit: next.lit.map((on, k) => on || k === i) };
        ctx.emit("hit", { what: "lane", id: `lane-${i}`, x, y: LANE_Y, points: 250 * s.times });
      });
      if (next.lit.every(Boolean)) {
        ctx.emit("bonus", { why: "All lanes", points: 2_000 * s.times });
        next = { ...next, lit: [false, false, false], times: Math.min(5, next.times + 1) };
      }
      // They come back when the ball is not in the way
      if (!TARGETS.some(({ id }) => has(next.physics, id)) && ball.x > 60 && ball.x < 390) {
        ctx.emit("bonus", { why: "All targets", points: 5_000 * s.times });
        next = { ...next, physics: addTargets(next.physics) };
      }
      if (ball.y < LOST_Y) return next;
      const balls = s.balls - 1;
      ctx.emit("lost", { left: balls });
      if (balls > 0) return serve({ ...next, balls });
      ctx.emit("over", { score: s.score });
      return { ...next, balls, phase: "over", physics: without(next.physics, "ball") };
    },
  }],
  reactions: [
    { id: "count-hits", on: "hit", run: (s, { points }) => ({ ...s, score: s.score + points }) },
    { id: "count-bonus", on: "bonus", run: (s, { points }) => ({ ...s, score: s.score + points }) },
  ],
  invariants: [{
    id: "ball-stays-on-the-table",
    description: "The ball leaves the table only at the bottom",
    state(s) {
      const ball = s.physics.bodies.find(({ id }) => id === "ball");
      return !ball || (ball.x > 12 && ball.x < 470 && ball.y > 12) || `The ball is at ${ball.x}, ${ball.y}`;
    },
  }],
});
