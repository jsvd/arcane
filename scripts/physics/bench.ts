// The time of one tick, in Node and in embedded V8. bench.mjs runs it in both.
// In embedded V8 that is CPU time, as in the native program. In Node it is the clock on the wall, which also counts what other
// programs do: process.threadCpuUsage() moves in steps of 4 ms on Linux, and process.cpuUsage() counts other threads too.
import { _hashWorld } from "../../runtime/sim/compare.ts";
import { createRecorder, createWorld, encodeRecording, seek, step } from "../../runtime/sim/index.ts";
import { _seal } from "../../runtime/sim/values.ts";
import { solve } from "../../runtime/bodies/solve.ts";
import type { Physics } from "../../runtime/bodies/index.ts";
import { played, yard } from "./yard.ts";

declare const process: { memoryUsage(): { heapUsed: number } };
declare const performance: { now(): number };
declare const gc: undefined | (() => void);
type Ops = Record<string, (...args: any[]) => any>;
const ops: Ops | undefined = (globalThis as { Deno?: { core: { ops: Ops } } }).Deno?.core.ops;
/** Microseconds. */
const clock = ops ? () => ops.op_study_cpu() as number : () => performance.now() * 1000;

/** Ticks before the measured ones. */
const WARM = 200;
const PARTS = 10;

/** Times of one size. `script` is a file with the same run for the Rust world. */
export function measure(bodies: number, ticks: number, script: string) {
  /** Mean time of a tick in each tenth of the run. study.mjs keeps the least of each over several runs. */
  function time(run: (tick: number) => void): number[] {
    for (let tick = 1; tick <= WARM; tick++) run(tick);
    return Array.from({ length: PARTS }, (_, part) => {
      const from = clock();
      for (let i = 1; i <= ticks / PARTS; i++) run(WARM + part * ticks / PARTS + i);
      return (clock() - from) / (ticks / PARTS);
    });
  }
  const start = { seed: 1, options: { bodies } };
  let world = createWorld(yard, start);
  const result: Record<string, number | number[]> = {};
  // Each part alone, on the worlds of one run
  const worlds = Array.from({ length: WARM + ticks }, (_, i) => world = step(yard, world, played(i + 1, bodies)).world);
  result.solver = time((tick) => solve(worlds[tick - 1].state.physics, 1 / 60));

  world = createWorld(yard, start);
  result.step = time((tick) => { world = step(yard, world, played(tick, bodies)).world; });
  const recorder = createRecorder(yard, start);
  result["step, recorded"] = time((tick) => recorder.record(step(yard, recorder.world, played(tick, bodies))));

  if (ops) {
    const [first, ...edits] = (ops.op_study_read(script) as string).split("tick\n");
    const gravity = first.slice(0, first.indexOf("\n"));
    edits.unshift(first.slice(gravity.length + 1));
    let bytes: Uint8Array = ops.op_study_empty(gravity);
    result["Rust, bytes"] = time((tick) => { bytes = ops.op_study_step_bytes(bytes, edits[tick - 1]); });
    let text: string = ops.op_study_text(ops.op_study_empty(gravity));
    result["Rust, text"] = time((tick) => { text = ops.op_study_step_text(text, edits[tick - 1]); });
    result["Rust, read motion"] = time(() => { ops.op_study_motion(text); });
    result["snapshot bytes"] = bytes.length;
    result["snapshot text"] = text.length;
  }
  return result;
}

/** What a recording of ten seconds takes, with a world at some of the ticks. */
export function recorded(bodies: number, checkpointEvery: number) {
  gc?.();
  const before = ops ? 0 : process.memoryUsage().heapUsed;
  const recorder = createRecorder(yard, { seed: 1, options: { bodies } }, checkpointEvery ? { checkpointEvery } : {});
  for (let tick = 1; tick <= 600; tick++) recorder.record(step(yard, recorder.world, played(tick, bodies)));
  gc?.();
  const heap = ops ? 0 : process.memoryUsage().heapUsed - before;
  return { heap, text: encodeRecording(recorder.recording()).length };
}

/** Ways to keep the same numbers in a state. All of them are plain data. */
const FORMS: Record<string, (physics: Physics) => unknown> = {
  "bodies as objects, pushes as one list": ({ bodies, pushes }) => ({ bodies: bodies.map((body) => ({ ...body })), pushes: [...pushes] }),
  "bodies and pushes as objects": ({ bodies, pushes }) => ({
    bodies: bodies.map((body) => ({ ...body })),
    pushes: Array.from({ length: pushes.length / 5 }, (_, i) => {
      const [a, b, corner, push, rub] = pushes.slice(i * 5, i * 5 + 5);
      return { a, b, corner, push, rub };
    }),
  }),
  "everything as one list": ({ bodies, pushes }) => [
    ...bodies.flatMap(({ x, y, angle, vx, vy, spin, still }) => [x, y, angle, vx, vy, spin, still]), ...pushes,
  ],
};

/** Milliseconds to freeze and hash a new state in each form, to go back in a recording, and for a yard at rest. */
export function measureState(bodies: number) {
  const start = { seed: 1, options: { bodies } };
  const result: Record<string, number> = { bodies };
  const mean = (count: number, run: (i: number) => void) => {
    const from = clock();
    for (let i = 0; i < count; i++) run(i);
    return Math.round((clock() - from) / count / 10) / 100;
  };
  let world = createWorld(yard, start);
  const states = Array.from({ length: 200 }, (_, i) => world = step(yard, world, played(i + 1, bodies)).world);
  for (const [name, form] of Object.entries(FORMS)) {
    const made = [...states, ...states].map(({ state }) => form(state.physics));
    result[name] = mean(made.length, (i) => _hashWorld({ state: _seal(made[i]), rng: world.rng, tick: i }));
  }
  for (const checkpointEvery of [60, 10]) {
    const recorder = createRecorder(yard, start, { checkpointEvery });
    for (let tick = 1; tick <= 300; tick++) recorder.record(step(yard, recorder.world, played(tick, bodies)));
    const recording = recorder.recording();
    result[`seek, a world every ${checkpointEvery} ticks`] = mean(40, (i) => { seek(yard, recording, 1 + i * 7); });
  }
  world = createWorld(yard, start);
  for (let tick = 1; tick <= 1_200; tick++) world = step(yard, world, []).world;
  result["bodies that sleep"] = world.state.physics.bodies.filter(({ asleep }) => asleep).length;
  result["step while they sleep"] = mean(300, () => { world = step(yard, world, []).world; });
  return result;
}
