/**
 * Rules of the physics playground: things that fall, stack, swing and spring.
 *
 * The bodies are a part of the state, so this file runs in Node, in a browser and in a window, and the game can go back.
 */
import {
  addBody, addJoint, addPin, applyImpulse, bodiesAt, createBox, createKind, createPhysics, getBody, removeBody, setBody, stepPhysics,
} from "../../runtime/physics/index.ts";
import type { Force, Kind, Physics } from "../../runtime/physics/index.ts";
import { defineGame } from "../../runtime/sim/index.ts";
import type { Rng } from "../../runtime/state/index.ts";

export const THINGS = ["box", "ball", "marbles", "seesaw", "rope", "lift", "spring", "tower"] as const;
export type Thing = (typeof THINGS)[number];
/** More would make a tick too slow for a phone. */
export const MOST_BODIES = 160;

const GRAVITY = 400;
/** How much of the floor is in the room. */
const FLOOR = 20;
const LIFT_SPEED = 60;
/** How much of its speed something that hangs loses in a second, and how much of its spin everything round loses. */
const AIR = 0.6, SPIN_LOSS = 1;
const wall = (halfW: number, halfH: number) => createKind({ type: "box", halfW, halfH }, { type: "fixed", bounce: 0.2, friction: 0.8 });
/** Half of how thick a wall is. What is pressed into one comes out on its nearest side, and that has to be the room. */
const THICK = 200;
/** What nobody may take out. */
export const WALLS: readonly string[] = ["floor", "ceiling", "left", "right"];
/** How much room a thing needs to the left, to the right, above and below the spot where it is put. */
const NEEDS: Readonly<Record<Thing, readonly [number, number, number, number]>> = {
  box: [43, 43, 43, 43],
  ball: [20, 20, 20, 20],
  marbles: [29, 29, 9, 29],
  seesaw: [81, 81, 6, 16],
  rope: [5, 132, 5, 5],
  lift: [130, 130, 8, 8],
  spring: [12, 12, 5, 122],
  tower: [104, 104, 40, 10],
};
const hook = createKind({ type: "circle", radius: 5 }, { type: "fixed" });
const link = createKind({ type: "circle", radius: 4 }, { mass: 0.5, bounce: 0.1 });
const plank = createKind(createBox(80, 6), { mass: 3, bounce: 0.2, friction: 0.7 });
const lift = createKind(createBox(50, 8), { type: "moved", bounce: 0.1, friction: 0.9 });
const weight = createKind({ type: "circle", radius: 12 });
const brick = createKind(createBox(20, 10), { mass: 2, bounce: 0.05, friction: 0.7 });

export type PlaygroundState = Readonly<{
  physics: Physics;
  width: number;
  height: number;
  /** How many bodies were ever made. It names the next one. */
  made: number;
  /** The way of each lift. */
  lifts: Readonly<Record<string, Readonly<{ from: number; to: number }>>>;
  /** Hard hits in the last tick, for sounds and sparks. */
  hits: number;
}>;

function begin(width: number, height: number): PlaygroundState {
  let physics = createPhysics({ gravity: { x: 0, y: GRAVITY } });
  const across = wall(width / 2 + THICK * 2, THICK), upright = wall(THICK, height / 2 + THICK);
  physics = addBody(physics, { id: "floor", kind: across, x: width / 2, y: height - FLOOR + THICK });
  // Without gravity everything would leave through the top
  physics = addBody(physics, { id: "ceiling", kind: across, x: width / 2, y: -THICK });
  physics = addBody(physics, { id: "left", kind: upright, x: -THICK, y: height / 2 });
  physics = addBody(physics, { id: "right", kind: upright, x: width + THICK, y: height / 2 });
  return { physics, width, height, made: 0, lifts: {}, hits: 0 };
}

/** What a finger can take out: everything but the walls. */
const loose = (s: PlaygroundState, x: number, y: number) => bodiesAt(s.physics, x, y).find((id) => !WALLS.includes(id));
const FULL = "The room is full. Take something out";
/** Things that do not fit any more would be pressed into the walls. Round and tilted ones leave gaps, so two thirds is full. */
function hasRoom({ physics, width, height }: PlaygroundState): boolean {
  const things = physics.bodies.filter(({ kind }) => kind.type !== "fixed");
  const taken = things.reduce((sum, { kind: { shape } }) => {
    if (shape.type === "circle") return sum + 3.14 * shape.radius * shape.radius;
    // All others are boxes around their middle
    const [halfW, halfH] = shape.type === "box" ? [shape.halfW, shape.halfH] : shape.points[0].map(Math.abs);
    return sum + 4 * halfW * halfH;
  }, 0);
  return things.length < MOST_BODIES && taken < width * (height - FLOOR) * 2 / 3;
}

/**
 * The solver knows no air. Without this a rope swings for minutes, and its last link turns for ever, so it never falls asleep.
 * A ball would roll until it meets something.
 */
function slowing({ bodies }: Physics): Record<string, Force> {
  const forces: Record<string, Force> = {};
  for (const { id, kind: { type, shape, mass }, vx, vy, spin, asleep } of bodies) {
    if (type !== "free" || asleep || shape.type !== "circle") continue;
    const turn = -SPIN_LOSS * spin * mass * shape.radius * shape.radius / 2;
    // What flies is left alone, or it would fall more slowly
    forces[id] = id.startsWith("link") || id.startsWith("weight") ? { x: -AIR * mass * vx, y: -AIR * mass * vy, turn } : { turn };
  }
  return forces;
}

/** Add a body and name it after its kind. */
function put(s: PlaygroundState, name: string, kind: Kind, x: number, y: number): PlaygroundState {
  return { ...s, physics: addBody(s.physics, { id: `${name}-${s.made}`, kind, x, y }), made: s.made + 1 };
}
const last = ({ physics: { bodies } }: PlaygroundState): string => bodies[bodies.length - 1].id;

function ball(s: PlaygroundState, x: number, y: number, radius: number): PlaygroundState {
  return put(s, "ball", createKind({ type: "circle", radius }, { mass: radius * radius * 0.005, bounce: 0.6, friction: 0.3 }), x, y);
}

function spawn(s: PlaygroundState, thing: Thing, x: number, y: number, rng: Pick<Rng, "float">): PlaygroundState {
  switch (thing) {
    case "box": {
      const [halfW, halfH] = [15 + rng.float() * 15, 15 + rng.float() * 15];
      return put(s, "box", createKind(createBox(halfW, halfH), { mass: halfW * halfH * 0.01, friction: 0.6 }), x, y);
    }
    case "ball": return ball(s, x, y, 10 + rng.float() * 10);
    case "marbles": {
      for (let i = 0; i < 6; i++) s = ball(s, x + (i % 3 - 1) * 20, y + (i < 3 ? 0 : 20), 5 + rng.float() * 4);
      return s;
    }
    case "seesaw": {
      s = put(s, "hook", hook, x, y + 11);
      const post = last(s);
      s = put(s, "plank", plank, x, y);
      return { ...s, physics: addPin(s.physics, `pin-${s.made}`, post, last(s), [x, y + 11]) };
    }
    case "rope": {
      s = put(s, "hook", hook, x, y);
      for (let i = 1; i <= 8; i++) {
        const above = last(s);
        s = put(s, "link", link, x + i * 16, y);
        s = { ...s, physics: addJoint(s.physics, { id: `rope-${s.made}`, a: above, b: last(s), hold: { length: 16 } }) };
      }
      return s;
    }
    case "lift": {
      s = put(s, "lift", lift, x, y);
      return { ...s, physics: setBody(s.physics, last(s), { vx: LIFT_SPEED }), lifts: { ...s.lifts, [last(s)]: { from: x - 80, to: x + 80 } } };
    }
    case "spring": {
      s = put(s, "hook", hook, x, y);
      const above = last(s);
      s = put(s, "weight", weight, x, y + 110);
      const spring = { frequency: 2, damping: 0.05 };
      return { ...s, physics: addJoint(s.physics, { id: `spring-${s.made}`, a: above, b: last(s), hold: { length: 80 }, spring }) };
    }
    case "tower": {
      const base = Math.min(y + 50, s.height - 30); // On the floor, or above it
      for (let row = 0; row < 5; row++) for (let i = 0; i < 5 - row; i++) s = put(s, "brick", brick, x + (i - (4 - row) / 2) * 42, base - row * 20);
      return s;
    }
  }
}

export const playground = defineGame({
  id: "physics-playground",
  tickRate: 60,
  events: { hit: { x: "number", y: "number", push: "number" } },
  setup: (_rng, { width, height }: { width: number; height: number }) => begin(width, height),
  actions: {
    spawn: {
      description: "Put a new thing into the room",
      args: { thing: THINGS, x: "number", y: "number" },
      choices: ({ width, height }) => THINGS.flatMap((thing) => [0.2, 0.5, 0.8].map((at) => ({ thing, x: width * at, y: height * 0.25 }))),
      available: (s) => hasRoom(s) || FULL,
      run(s, { thing, x, y }, { rng }) {
        const [left, right, above, below] = NEEDS[thing];
        return spawn(s, thing, Math.max(left, Math.min(s.width - right, x)), Math.max(above, Math.min(s.height - FLOOR - below, y)), rng);
      },
    },
    launch: {
      description: "Shoot a fast ball up from the middle of the floor",
      available: (s) => hasRoom(s) || FULL,
      run(s, _args, { rng }) {
        const shot = ball(s, s.width / 2, s.height - 50, 10);
        return { ...shot, physics: setBody(shot.physics, last(shot), { vx: (rng.float() - 0.5) * 200, vy: -700 }) };
      },
    },
    kick: {
      description: "Push everything within 120 units away from a spot",
      args: { x: "number", y: "number" },
      choices: ({ width, height }) => [0.2, 0.5, 0.8].map((at) => ({ x: width * at, y: height - 40 })),
      run(s, { x, y }) {
        let { physics } = s;
        for (const body of physics.bodies) {
          const [dx, dy] = [body.x - x, body.y - y];
          const distance = Math.sqrt(dx * dx + dy * dy);
          if (body.kind.type !== "free" || distance > 120 || distance === 0) continue;
          const push = 500 * body.kind.mass * (1 - distance / 120) / distance;
          physics = applyImpulse(physics, body.id, dx * push, dy * push);
        }
        return { ...s, physics };
      },
    },
    take: {
      description: "Take out the body at a spot",
      args: { x: "number", y: "number" },
      choices: (s) => s.physics.bodies.filter(({ kind }) => kind.type === "free").slice(0, 8).map(({ x, y }) => ({ x, y })).concat({ x: 5, y: 5 }),
      available: (s, { x, y }) => loose(s, x, y) !== undefined || "There is nothing to take out",
      run(s, { x, y }) {
        const id = loose(s, x, y)!;
        const { [id]: _gone, ...lifts } = s.lifts;
        return { ...s, physics: removeBody(s.physics, id), lifts };
      },
    },
    gravity: {
      description: "Switch gravity on or off",
      run(s) {
        // Another gravity concerns those too that sleep
        const { gravity, bodies } = s.physics;
        let physics: Physics = { ...s.physics, gravity: { x: 0, y: gravity.y === 0 ? GRAVITY : 0 } };
        for (const { id, asleep } of bodies) if (asleep) physics = setBody(physics, id, {});
        return { ...s, physics };
      },
    },
    clear: { description: "Take everything out", run: (s) => begin(s.width, s.height) },
  },
  systems: [{
    id: "lifts",
    run(s) {
      let { physics } = s;
      for (const [id, { from, to }] of Object.entries(s.lifts)) {
        const { x, vx } = getBody(physics, id);
        if (x >= to && vx > 0) physics = setBody(physics, id, { vx: -LIFT_SPEED });
        if (x <= from && vx < 0) physics = setBody(physics, id, { vx: LIFT_SPEED });
      }
      return physics === s.physics ? s : { ...s, physics };
    },
  }, {
    id: "physics",
    run(s, ctx) {
      const { physics, contacts } = stepPhysics(s.physics, 1 / 60, slowing(s.physics));
      const hits = contacts.filter(({ push }) => push > 150);
      for (const { at: [x, y], push } of hits) ctx.emit("hit", { x, y, push });
      return { ...s, physics, hits: hits.length };
    },
  }],
  invariants: [{
    id: "nobody-leaves",
    description: "Every body stays in the room",
    state: (s) => s.physics.bodies.every(({ kind, x, y }) => kind.type === "fixed" || (x > -20 && x < s.width + 20 && y > -20 && y < s.height)) || "A body is outside",
  }],
});
