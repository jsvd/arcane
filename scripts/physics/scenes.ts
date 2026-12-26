// Scenes with every kind of body and joint. motion.test.ts keeps their motion the same to the last bit.
import { cos, createWorld, sin, step } from "../../runtime/sim/index.ts";
import { createRng } from "../../runtime/state/index.ts";
import type { Physics, Point, Shape } from "../../runtime/physics/index.ts";
import { addBody, addJoint, applyImpulse, createBox, createPhysics, createKind, getBody, removeBody, removeJoint, stepPhysics } from "../../runtime/physics/index.ts";
import { played, yard } from "./yard.ts";

/** Everything about the bodies that a tick changes. */
export const motionOf = ({ bodies }: Physics): number[] =>
  bodies.flatMap(({ x, y, angle, vx, vy, spin, still, asleep }) => [x, y, angle, vx, vy, spin, still, asleep ? 1 : 0]);

/** The measured run of the yard. */
export function playYard(bodies: number, ticks: number): number[][] {
  const motion: number[][] = [];
  let world = createWorld(yard, { seed: 1, options: { bodies } });
  for (let tick = 1; tick <= ticks; tick++) {
    world = step(yard, world, played(tick, bodies)).world;
    motion.push(motionOf(world.state.physics));
  }
  return motion;
}

/** Random bodies of every shape, with joints of every kind, that are hit, removed and replaced. */
export function playMix(seed: number, ticks: number): number[][] {
  const rng = createRng(seed);
  const between = (low: number, high: number) => low + rng.float() * (high - low);
  const corners = (count: number, radius: number): Point[] =>
    Array.from({ length: count }, (_, i) => [radius * cos(2 * Math.PI * i / count), radius * sin(2 * Math.PI * i / count)]);
  const shapes: (() => Shape)[] = [
    () => ({ type: "circle", radius: between(4, 14) }),
    () => ({ type: "box", halfW: between(4, 16), halfH: between(4, 16) }),
    () => createBox(between(4, 20), between(4, 12)),
    () => ({ type: "polygon", points: corners(rng.int(3, 7), between(6, 16)) }),
  ];
  const motion: number[][] = [];
  let physics = createPhysics({ gravity: { x: between(-40, 40), y: between(100, 600) } });
  for (const [x, y, halfW, halfH] of [[200, 320, 220, 20], [-20, 150, 20, 200], [420, 150, 20, 200]]) {
    physics = addBody(physics, { id: `wall-${x}`, kind: createKind({ type: "box", halfW, halfH }, { type: "fixed" }), x, y });
  }
  physics = addBody(physics, { id: "slope", kind: createKind(createBox(60, 6), { type: "fixed" }), x: 120, y: 250, angle: 0.4 });
  physics = addBody(physics, { id: "lift", kind: createKind(createBox(30, 5), { type: "moved" }), x: 300, y: 260, vy: -8, spin: 0.2 });
  let made = 0;
  function add(): void {
    const look = createKind(rng.pick(shapes)(), { mass: between(0.3, 5), bounce: between(0, 0.9), friction: between(0, 1) });
    const id = `b${made++}`;
    physics = addBody(physics, { id, kind: look, x: between(20, 380), y: between(-40, 200), angle: look.shape.type === "box" ? 0 : between(-3, 3), vx: between(-200, 200), vy: between(-200, 200), spin: look.shape.type === "box" ? 0 : between(-6, 6) });
    const other = rng.pick(physics.bodies);
    if (other.id === id || rng.int(1, 3) > 1) return;
    const { id: at, x, y } = physics.bodies.at(-1)!;
    const spring = rng.int(0, 1) ? { frequency: between(1, 6), damping: between(0, 1) } : undefined;
    const hold = rng.int(0, 1) ? { length: between(10, 80) } : { pinA: [0, 0] as const, pinB: [x - other.x, y - other.y] as const };
    physics = addJoint(physics, { id: `j-${at}`, a: at, b: other.id, hold, ...(spring ? { spring } : {}) });
  }
  for (let i = 0; i < 25; i++) add();
  for (let tick = 1; tick <= ticks; tick++) {
    if (tick % 25 === 0) {
      physics = removeBody(physics, rng.pick(physics.bodies.filter(({ kind: { type } }) => type === "free")).id);
      if (rng.int(0, 1) && physics.joints.length > 0) physics = removeJoint(physics, rng.pick(physics.joints).id);
      add();
    }
    physics = stepPhysics(physics, 1 / 60).physics;
    motion.push(motionOf(physics));
  }
  return motion;
}

/** Slow lifts that go down, up and sideways, stop, and start again. Each carries a box, a ball and a stack of three, and a chain hangs from it. */
export function playLifts(ticks: number): number[][] {
  const lift = createKind({ type: "box", halfW: 100, halfH: 10 }, { type: "moved" });
  const kinds = { box: createKind(createBox(10, 10), { bounce: 0 }), ball: createKind({ type: "circle", radius: 10 }, { bounce: 0 }) };
  const link = createKind({ type: "circle", radius: 3 }, { mask: 0 });
  const ways: Point[] = [[0, 5], [0, -5], [5, 0], [0, 0.5], [0, 30]];
  let physics = createPhysics({ gravity: { x: 0, y: 400 } });
  for (const [i, [vx, vy]] of ways.entries()) {
    const x = i * 1000;
    physics = addBody(physics, { id: `lift-${i}`, kind: lift, x, y: 110, vx, vy });
    for (const [n, [kind, dx, y]] of ([["box", -60, 90], ["ball", 0, 90], ["box", 60, 90], ["box", 60, 70], ["box", 60, 50]] as const).entries()) {
      physics = addBody(physics, { id: `rider-${i}-${n}`, kind: kinds[kind], x: x + dx, y });
    }
    for (let n = 0; n < 3; n++) {
      physics = addBody(physics, { id: `link-${i}-${n}`, kind: link, x, y: 140 + n * 30 });
      physics = addJoint(physics, { id: `chain-${i}-${n}`, a: n === 0 ? `lift-${i}` : `link-${i}-${n - 1}`, b: `link-${i}-${n}`, hold: { length: 30 } });
    }
  }
  const motion: number[][] = [];
  for (let tick = 1; tick <= ticks; tick++) {
    // A stop for two seconds after every two seconds
    if (tick > 1 && tick % 120 === 1) for (const [i, [vx, vy]] of ways.entries()) {
      const way = getBody(physics, `lift-${i}`).vy === 0 && getBody(physics, `lift-${i}`).vx === 0 ? 1 : -1;
      physics = applyImpulse(physics, `lift-${i}`, vx * way, vy * way);
    }
    physics = stepPhysics(physics, 1 / 60).physics;
    motion.push(motionOf(physics));
  }
  return motion;
}

export const scenes: Readonly<Record<string, () => number[][]>> = {
  ...Object.fromEntries([10, 100, 500].map((bodies) => [`yard with ${bodies} bodies`, () => playYard(bodies, bodies === 500 ? 300 : 600)])),
  ...Object.fromEntries([1, 2, 3, 4, 5].map((seed) => [`random mix ${seed}`, () => playMix(seed, 400)])),
  "slow lifts": () => playLifts(600),
};
