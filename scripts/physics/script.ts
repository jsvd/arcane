// Writes what a game does to its physics as lines of text, for the program in rust/. Bodies are numbered as they come.
import { cos, createWorld, sin, step } from "../../runtime/sim/index.ts";
import { createRng } from "../../runtime/state/index.ts";
import type { Physics, Point, Shape } from "../../runtime/bodies/index.ts";
import { addBody, addJoint, applyImpulse, createBox, createPhysics, createKind, getBody, removeBody, removeJoint, stepPhysics } from "../../runtime/bodies/index.ts";
import { played, yard } from "./yard.ts";

/** Follows the physics of a game from tick to tick. */
export function createScript() {
  const lines: string[] = [];
  const bodies = new Map<string, number>();
  const joints = new Map<string, number>();
  let [made, joined] = [0, 0];

  return {
    lines,
    /** Write the difference between two states without a tick between them. */
    edits(before: Physics | null, after: Physics): void {
      if (!before) lines.push(`gravity ${after.gravity.x} ${after.gravity.y}`);
      const old = new Set(before?.joints.map(({ id }) => id));
      const kept = new Set(after.joints.map(({ id }) => id));
      const alive = new Set(after.bodies.map(({ id }) => id));
      for (const { id, a, b } of before?.joints ?? []) {
        // Rust takes the joints of a removed body away itself
        if (!kept.has(id) && alive.has(a) && alive.has(b)) lines.push(`cut ${joints.get(id)}`);
      }
      for (const { id } of before?.bodies ?? []) if (!alive.has(id)) lines.push(`remove ${bodies.get(id)}`);
      const known = new Map(before?.bodies.map((body) => [body.id, body]));
      for (const { id, kind, x, y, angle, vx, vy, spin } of after.bodies) {
        const was = known.get(id);
        if (was) {
          if (was.vx !== vx || was.vy !== vy) lines.push(`hit ${bodies.get(id)} ${(vx - was.vx) * kind.mass} ${(vy - was.vy) * kind.mass}`);
          continue;
        }
        bodies.set(id, made++);
        const { type, shape, bounce, friction, mass, layer, mask } = kind;
        const form = shape.type === "circle" ? [0, shape.radius] : shape.type === "box" ? [1, shape.halfW, shape.halfH]
          : [shape.points.length, ...shape.points.flat()];
        lines.push(`body ${["fixed", "free", "moved"].indexOf(type)} ${[bounce, friction, mass, layer, mask, x, y, angle, vx, vy, spin, ...form].join(" ")}`);
      }
      for (const { id, a, b, hold, spring = { frequency: 0, damping: 0 } } of after.joints) {
        if (old.has(id)) continue;
        joints.set(id, joined++);
        const pair = [bodies.get(a), bodies.get(b), spring.frequency, spring.damping];
        lines.push("length" in hold ? `length ${[...pair, hold.length].join(" ")}` : `pin ${[...pair, ...hold.pinA, ...hold.pinB].join(" ")}`);
      }
    },
    tick(): void {
      lines.push("tick");
    },
  };
}

/** The bodies as Rust writes them. */
export const motionOf = ({ bodies }: Physics): number[] =>
  bodies.flatMap(({ x, y, angle, vx, vy, spin, still, asleep }) => [x, y, angle, vx, vy, spin, still, asleep ? 1 : 0]);

/** The measured run of the yard, as a script and as motion. */
export function playYard(bodies: number, ticks: number) {
  const script = createScript();
  const motion: number[][] = [];
  let world = createWorld(yard, { seed: 1, options: { bodies } });
  script.edits(null, world.state.physics);
  const { systems: _, ...still } = yard;
  for (let tick = 1; tick <= ticks; tick++) {
    // The actions alone, to see what they change
    const actions = played(tick, bodies);
    if (actions.length > 0) script.edits(world.state.physics, step({ ...still, systems: [] }, world, actions).world.state.physics);
    world = step(yard, world, actions).world;
    script.tick();
    motion.push(motionOf(world.state.physics));
  }
  return { script: `${script.lines.join("\n")}\n`, motion, world };
}

/** Random bodies of every shape, with joints of every kind, that are hit, removed and replaced. */
export function playMix(seed: number, ticks: number) {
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
  const script = createScript();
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
  let before: Physics | null = null;
  for (let tick = 1; tick <= ticks; tick++) {
    if (tick % 25 === 0) {
      physics = removeBody(physics, rng.pick(physics.bodies.filter(({ kind: { type } }) => type === "free")).id);
      if (rng.int(0, 1) && physics.joints.length > 0) physics = removeJoint(physics, rng.pick(physics.joints).id);
      add();
    }
    script.edits(before, physics);
    before = physics = stepPhysics(physics, 1 / 60).physics;
    script.tick();
    motion.push(motionOf(physics));
  }
  return { script: `${script.lines.join("\n")}\n`, motion };
}

/** Slow lifts that go down, up and sideways, stop, and start again. Each carries a box, a ball and a stack of three, and a chain hangs from it. */
export function playLifts(ticks: number) {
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
  const script = createScript();
  const motion: number[][] = [];
  let before: Physics | null = null;
  for (let tick = 1; tick <= ticks; tick++) {
    // A stop for two seconds after every two seconds
    if (tick > 1 && tick % 120 === 1) for (const [i, [vx, vy]] of ways.entries()) {
      const way = getBody(physics, `lift-${i}`).vy === 0 && getBody(physics, `lift-${i}`).vx === 0 ? 1 : -1;
      physics = applyImpulse(physics, `lift-${i}`, vx * way, vy * way);
    }
    script.edits(before, physics);
    before = physics = stepPhysics(physics, 1 / 60).physics;
    script.tick();
    motion.push(motionOf(physics));
  }
  return { script: `${script.lines.join("\n")}\n`, motion, physics };
}

/** Every kind of body and joint, as scripts for Rust and as motion of the solver in TypeScript. */
export const scenes: Readonly<Record<string, () => { script: string; motion: number[][] }>> = {
  ...Object.fromEntries([10, 100, 500].map((bodies) => [`yard with ${bodies} bodies`, () => playYard(bodies, bodies === 500 ? 300 : 600)])),
  ...Object.fromEntries([1, 2, 3, 4, 5].map((seed) => [`random mix ${seed}`, () => playMix(seed, 400)])),
  "slow lifts": () => playLifts(600),
};
