// Node 24. What recording a long run costs, with and without a bound. The numbers in docs/simulation.md.
// node scripts/bench-recording.mjs keep
import { execFileSync } from "node:child_process";
import { cpus, loadavg } from "node:os";

import { breakout } from "../demos/breakout/breakout.ts";
import { createRecorder, createWorld, defineGame, step } from "../runtime/sim/index.ts";

const quantile = (values, q) => values.toSorted((a, b) => a - b)[Math.floor(values.length * q)];
const HOUR = 60 * 60 * 60;

/** One number changes per tick. */
const small = defineGame({
  id: "small", revision: 1, setup: () => ({ total: 0 }),
  actions: { add: { description: "Add", args: { n: "int" }, run: (s, { n }) => ({ total: s.total + n }) } },
});
/** Every tick makes a new list of 8,192 numbers, 64 KiB, and drops the old one. */
const large = defineGame({
  id: "large", revision: 1, setup: () => ({ total: 0, field: [] }),
  actions: {
    add: { description: "Add", args: { n: "int" }, run: (s, { n }) => ({ total: s.total + n, field: Array.from({ length: 8_192 }, (_, i) => i + n + 0.5) }) },
  },
});
const add = (tick) => [{ type: "add", n: tick }];
const workloads = {
  "one field": { game: small, start: { seed: 1 }, ticks: HOUR, actions: add },
  "breakout": {
    game: breakout, start: { seed: 1, options: { width: 800, height: 600 } }, ticks: HOUR,
    actions: (tick) => [{ type: "move", direction: tick % 240 < 120 ? "left" : "right" }, ...(tick % 60 ? [] : [{ type: "launch" }, { type: "restart" }])],
  },
  "a new 64 KiB list": { game: large, start: { seed: 1 }, ticks: 8_000, actions: add },
};
const recorders = {
  "off": null,
  "default": {},
  "keep: 600": { keep: 600 },
  "keep: \"all\"": { keep: "all" },
  "keep: \"all\", checkpointEvery: 60": { keep: "all", checkpointEvery: 60 },
};

/** Runs in a process of its own, so that no case inherits another's heap or compiled code. */
function measure(workload, recorderName) {
  const { game, start, ticks, actions } = workloads[workload];
  const options = recorders[recorderName];
  let world = createWorld(game, start);
  globalThis.gc();
  const before = process.memoryUsage().heapUsed;
  const recorder = options && createRecorder(game, start, options);
  if (recorder) world = recorder.world;
  const times = new Float64Array(ticks);
  const drops = [];
  for (let tick = 0; tick < ticks; tick++) {
    const input = actions(tick);
    const first = recorder?.first;
    const from = performance.now();
    const result = step(game, world, input);
    world = result.world;
    recorder?.record(result);
    times[tick] = (performance.now() - from) * 1000;
    if (recorder?.first !== first) drops.push(times[tick]);
  }
  globalThis.gc();
  globalThis.gc();
  const heap = process.memoryUsage().heapUsed - before;
  const all = [...times];
  const tenth = ticks / 10;
  const held = recorder ? world.tick - recorder.first : 0;
  // The first tenth compiles the code, so the second one counts as early.
  return { held, heap, early: quantile(all.slice(tenth, 2 * tenth), 0.5), late: quantile(all.slice(-tenth), 0.5),
    p99: quantile(all.slice(tenth), 0.99), drop: drops.length ? quantile(drops, 0.5) : null };
}

const [, script, mode, ...names] = process.argv;
if (mode === "case") {
  const [, name, option] = names;
  console.log(JSON.stringify(measure(name, option)));
  process.exit();
}

const RUNS = 3;
/** The medians of each number over some runs, each in a process of its own. */
function medians(...args) {
  const runs = Array.from({ length: RUNS }, () => JSON.parse(execFileSync(process.execPath,
    ["--expose-gc", script, "case", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })));
  return Object.fromEntries(Object.keys(runs[0]).map((key) => [key, quantile(runs.map((run) => run[key]), 0.5)]));
}
const mib = (bytes) => `${(bytes / 2 ** 20).toFixed(1)} MiB`;
console.log(`${cpus().length} × ${cpus()[0].model}, Node ${process.version}, load ${loadavg()[0].toFixed(1)}. Medians of ${RUNS} runs\n`);

console.log("| Game | Recorder | Ticks held | Heap | Per tick held | Step early / late | p99 | A step that drops |\n| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |");
for (const [workload, { ticks }] of Object.entries(workloads)) {
  for (const recorder of Object.keys(recorders)) {
    const { held, heap, early, late, p99, drop } = medians("keep", workload, recorder);
    console.log(`| ${workload}, ${ticks.toLocaleString("en")} ticks | ${recorder} | ${held.toLocaleString("en")} | ${mib(heap)} | ` +
      `${held ? `${(heap / held).toFixed(0)} B` : "—"} | ${early.toFixed(1)} / ${late.toFixed(1)} µs | ` +
      `${p99.toFixed(0)} µs | ${drop === null ? "—" : `${drop.toFixed(0)} µs`} |`);
  }
}
