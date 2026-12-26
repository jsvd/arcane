// A small game with everything that the study measures: stacks, a rope, a seesaw and balls that come and go.
import { defineGame } from "../../runtime/sim/index.ts";
import { addBody, addJoint, createBox, createPhysics, applyImpulse, createKind, addPin, removeBody, removeJoint, stepPhysics } from "../../runtime/physics/index.ts";
import type { Physics } from "../../runtime/physics/index.ts";

export const crate = createKind(createBox(12, 12), { friction: 0.6, bounce: 0.1 });
const wall = (halfW: number, halfH: number) => createKind({ type: "box", halfW, halfH }, { type: "fixed" });
const post = createKind({ type: "circle", radius: 3 }, { type: "fixed", mask: 0 });
const plank = createKind(createBox(60, 5), { mass: 2 });
const link = createKind({ type: "circle", radius: 5 }, { mass: 0.5, mask: 0 });
export const ball = createKind({ type: "circle", radius: 9 }, { bounce: 0.6, friction: 0.3 });

type State = Readonly<{ physics: Physics; balls: readonly string[]; dropped: number; knocks: number }>;

/** Where the ropes, the stacks and the balls of a yard are. `bodies` counts those that can move. */
function build(bodies: number): State {
  const links = Math.round(bodies * 0.2);
  const crates = Math.round(bodies * 0.4);
  const balls = bodies - 1 - links - crates;
  const width = Math.max(500, 200 + Math.ceil(crates / 5) * 50);
  let physics = createPhysics({ gravity: { x: 0, y: 400 } });
  physics = addBody(physics, { id: "floor", kind: wall(width / 2 + 40, 20), x: width / 2, y: 420 });
  physics = addBody(physics, { id: "left", kind: wall(20, 300), x: -20, y: 120 });
  physics = addBody(physics, { id: "right", kind: wall(20, 300), x: width + 20, y: 120 });

  physics = addBody(physics, { id: "post", kind: post, x: 90, y: 370 });
  physics = addBody(physics, { id: "plank", kind: plank, x: 90, y: 370 });
  physics = addPin(physics, "seesaw", "post", "plank", [90, 370]);

  for (let i = 0; i < links; i++) {
    const [rope, at] = [Math.floor(i / 10), i % 10];
    const x = 30 + rope * 180;
    if (at === 0) physics = addBody(physics, { id: `hook-${rope}`, kind: post, x, y: 60 });
    physics = addBody(physics, { id: `link-${i}`, kind: link, x: x + 14 * (at + 1), y: 60 });
    physics = addJoint(physics, { id: `rope-${i}`, a: at === 0 ? `hook-${rope}` : `link-${i - 1}`, b: `link-${i}`, hold: { length: 14 } });
  }
  for (let i = 0; i < crates; i++) {
    physics = addBody(physics, { id: `crate-${i}`, kind: crate, x: 200 + Math.floor(i / 5) * 50, y: 388 - (i % 5) * 24 });
  }
  let state: State = { physics, balls: [], dropped: 0, knocks: 0 };
  for (let i = 0; i < balls; i++) state = drop(state, 40 + i * 23 % (width - 60), 200 - Math.floor(i * 23 / (width - 60)) * 25);
  return state;
}

function drop(s: State, x: number, y: number): State {
  const id = `ball-${s.dropped}`;
  return { ...s, physics: addBody(s.physics, { id, kind: ball, x, y }), balls: [...s.balls, id], dropped: s.dropped + 1 };
}

export const yard = defineGame({
  id: "yard",
  revision: 1,
  tickRate: 60,
  // A ball hits the seesaw, and does not just lie on it
  events: { knock: { a: "string", b: "string" } },
  setup: (_rng, { bodies }: { bodies: number }) => build(bodies),
  actions: {
    drop: {
      description: "Drop a new ball, and take away the oldest one",
      args: { x: "number" },
      available: (s) => s.balls.length > 0 || "There are no balls",
      run(s, { x }) {
        const [oldest, ...balls] = s.balls;
        return drop({ ...s, balls, physics: removeBody(s.physics, oldest) }, x, 40);
      },
    },
    kick: {
      description: "Hit a crate",
      args: { x: "number", y: "number" },
      run: (s, { x, y }) => ({ ...s, physics: applyImpulse(s.physics, "crate-0", x, y) }),
    },
    cut: {
      description: "Cut the first rope",
      available: (s) => s.physics.joints.some(({ id }) => id === "rope-0") || "It is already cut",
      run: (s) => ({ ...s, physics: removeJoint(s.physics, "rope-0") }),
    },
  },
  systems: [{
    id: "physics",
    run(s, ctx) {
      const { physics, contacts } = stepPhysics(s.physics, 1 / 60);
      for (const { a, b, push } of contacts) if (push > 50 && a === "plank" && b.startsWith("ball")) ctx.emit("knock", { a, b });
      return { ...s, physics };
    },
  }],
  reactions: [{ id: "count", on: "knock", run: (s) => ({ ...s, knocks: s.knocks + 1 }) }],
});

/** What a player does in the measured runs: a new ball every third of a second, sometimes a kick, and one cut. */
export function played(tick: number, bodies: number) {
  const width = Math.max(500, 200 + Math.ceil(Math.round(bodies * 0.4) / 5) * 50);
  return [
    ...(tick % 20 === 10 ? [{ type: "drop", x: 40 + tick * 37 % (width - 60) } as const] : []),
    ...(tick % 120 === 60 ? [{ type: "kick", x: 90, y: -120 } as const] : []),
    ...(tick === 150 ? [{ type: "cut" } as const] : []),
  ];
}
