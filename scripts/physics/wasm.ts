// The engine's physics as WebAssembly, which rust/src/wasm.rs makes. Two ways to use it: a world that stays inside,
// and plain physics in and out, which could take the place of solve(). See docs/rfcs/0002-physics-in-the-world.md
import type { Physics } from "../../runtime/bodies/index.ts";
import { solve } from "../../runtime/bodies/solve.ts";
import { createWorld, step } from "../../runtime/sim/index.ts";
import { played, yard } from "./yard.ts";

/** `engine` has the 32 bits of the engine, `exact` the 64 bits of solve.ts. */
export type Variant = "engine" | "exact";
type Exports = Record<string, (...args: number[]) => number> & { memory: { buffer: ArrayBuffer } };
declare const WebAssembly: {
  Module: new (bytes: Uint8Array) => unknown;
  Instance: new (module: unknown, imports: object) => { exports: unknown };
};

export function openSolver(bytes: Uint8Array, variant: Variant = "exact") {
  const wasm = new WebAssembly.Instance(new WebAssembly.Module(bytes), {}).exports as Exports;
  /** Scripts are ASCII, and embedded V8 has no TextEncoder. */
  function give(text: string): void {
    const at = wasm.text(text.length);
    const into = new Uint8Array(wasm.memory.buffer, at, text.length);
    for (let i = 0; i < text.length; i++) into[i] = text.charCodeAt(i);
  }
  return {
    /** A world that stays inside, played with the lines of script.ts. */
    empty(gravity: string): void {
      give(gravity);
      wasm[`${variant}_empty`]();
    },
    edit(lines: string): void {
      give(lines);
      wasm[`${variant}_edit`]();
    },
    step: () => { wasm[`${variant}_step`](); },
    /** Eight numbers of 64 bits for each body, as the native program writes them. */
    motion(): Uint8Array {
      const length = wasm[`${variant}_motion`]();
      return new Uint8Array(wasm.memory.buffer, wasm.motion(), length).slice();
    },

    /**
     * What `solve(physics, 1 / 60).physics` returns, without keeping anything inside. It leaves out the contacts and
     * forces, which Rust does not have in this form. `pushes` come in another order, which changes nothing.
     */
    solve(physics: Physics): Physics {
      const numbers = write(physics);
      // First the room, because more memory is another buffer
      const at = wasm.input(numbers.length);
      new Float64Array(wasm.memory.buffer, at, numbers.length).set(numbers);
      const length = wasm[`${variant}_plain`]();
      return read(physics, new Float64Array(wasm.memory.buffer, wasm.output(), length));
    },
  };
}

/** The order in which rust/src/plain.rs reads. */
function write({ gravity, bodies, joints, pushes }: Physics): number[] {
  const to = [gravity.x, gravity.y, bodies.length];
  for (const { kind: { type, shape, bounce, friction, mass, layer, mask }, x, y, angle, vx, vy, spin, still, asleep } of bodies) {
    to.push(type === "fixed" ? 0 : type === "free" ? 1 : 2);
    if (shape.type === "circle") to.push(0, shape.radius);
    else if (shape.type === "box") to.push(1, shape.halfW, shape.halfH);
    else {
      to.push(shape.points.length);
      for (const [x, y] of shape.points) to.push(x, y);
    }
    to.push(bounce, friction, mass, layer, mask, x, y, angle, vx, vy, spin, still, asleep ? 1 : 0);
  }
  const places = new Map(bodies.map(({ id }, i) => [id, i]));
  to.push(joints.length);
  for (const { a, b, hold, spring } of joints) {
    to.push("length" in hold ? 0 : 1, places.get(a)!, places.get(b)!, spring?.frequency ?? 0, spring?.damping ?? 0);
    if ("length" in hold) to.push(hold.length);
    else to.push(...hold.pinA, ...hold.pinB);
  }
  to.push(pushes.length / 5);
  for (const number of pushes) to.push(number);
  return to;
}

function read(physics: Physics, from: Float64Array): Physics {
  const bodies = physics.bodies.map((body, i) => {
    const at = i * 8;
    const [x, y, angle, vx, vy, spin] = [from[at], from[at + 1], from[at + 2], from[at + 3], from[at + 4], from[at + 5]];
    const asleep = from[at + 7] === 1;
    // Rust goes on counting while a body sleeps, which nothing reads
    const still = asleep && body.asleep ? body.still : from[at + 6];
    const same = x === body.x && y === body.y && angle === body.angle && vx === body.vx && vy === body.vy &&
      spin === body.spin && still === body.still && asleep === body.asleep;
    return same ? body : { id: body.id, kind: body.kind, x, y, angle, vx, vy, spin, still, asleep };
  });
  return { ...physics, bodies, pushes: Array.from(from.subarray(physics.bodies.length * 8)) };
}

/** Ticks before the measured ones. */
export const WARM = 200;
const PARTS = 10;
export const ways = ["solve.ts", "kept, engine", "kept, exact", "plain, engine", "plain, exact"] as const;

/**
 * Milliseconds of the solver alone, for each tenth of `ticks`. `clock` gives milliseconds. For a world that is kept,
 * the edits of a tick are not counted, as in the native program.
 */
export function timeSolver(way: (typeof ways)[number], bytes: Uint8Array, script: string, bodies: number, ticks: number, clock: () => number, other = solve): number[] {
  const [how, variant] = way.split(", ") as [string, Variant];
  const solver = openSolver(bytes, variant);
  let run: (tick: number) => void;
  let prepare = (_tick: number): void => {};
  if (how === "kept") {
    const [first, ...edits] = script.split("tick\n");
    const gravity = first.slice(0, first.indexOf("\n"));
    edits.unshift(first.slice(gravity.length + 1));
    solver.empty(gravity);
    prepare = (tick) => { if (edits[tick - 1]) solver.edit(edits[tick - 1]); };
    run = solver.step;
  } else {
    let world = createWorld(yard, { seed: 1, options: { bodies } });
    const states = Array.from({ length: WARM + ticks }, (_, i) => {
      const { physics } = world.state;
      world = step(yard, world, played(i + 1, bodies)).world;
      return physics;
    });
    run = how === "plain" ? (tick) => { solver.solve(states[tick - 1]); } : (tick) => { other(states[tick - 1], 1 / 60); };
  }
  const times = Array.from({ length: PARTS }, () => 0);
  for (let tick = 1; tick <= WARM + ticks; tick++) {
    prepare(tick);
    const from = clock();
    run(tick);
    if (tick > WARM) times[Math.floor((tick - WARM - 1) / (ticks / PARTS))] += (clock() - from) / (ticks / PARTS);
  }
  return times;
}
