// Node 24. The numbers about recordings in docs/simulation.md.
// node scripts/bench-recording.mjs keep   What a long run costs, with and without a bound
// node scripts/bench-recording.mjs seek   How fast seek is, and what checkpoints cost
import { execFileSync } from "node:child_process";
import { cpus, loadavg } from "node:os";

import { breakout } from "../demos/breakout/breakout.ts";
import { encounter } from "../demos/roguelike/encounter.ts";
import { generatedRoguelike } from "../demos/roguelike/generated.ts";
import { createRecorder, createWorld, defineGame, encodeRecording, seek, step } from "../runtime/sim/index.ts";
import { createRng } from "../runtime/state/rng.ts";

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

const DIRECTIONS = ["up", "down", "left", "right"];
const seeks = {
  "encounter": {
    game: encounter, start: { seed: 1 }, ticks: 100, actions: (rng) => [{ type: "move", direction: rng.pick(["up", "down", "left"]) }],
  },
  "generated roguelike": {
    game: generatedRoguelike, start: { seed: 1, options: { dungeon: 1 } }, ticks: 1_000, actions: (rng) => [{ type: "move", direction: rng.pick([...DIRECTIONS, "wait"]) }],
  },
  "breakout": { ...workloads.breakout, ticks: 36_000, actions: (_rng, tick) => workloads.breakout.actions(tick) },
};
const INTERVALS = [0, 600, 60, 10, 1];

function measureSeek(name, interval) {
  const { game, start, ticks, actions } = seeks[name];
  const rng = createRng(1);
  createWorld(game, start);
  globalThis.gc();
  const before = process.memoryUsage().heapUsed;
  const recorder = createRecorder(game, start, interval ? { checkpointEvery: interval } : {});
  // An action that is refused takes no time in a turn-based game, so the run ends when the game does.
  for (let i = 0; i < ticks * 3 && recorder.world.tick < ticks; i++) {
    recorder.record(step(game, recorder.world, actions(rng, i)));
  }
  globalThis.gc();
  globalThis.gc();
  const heap = process.memoryUsage().heapUsed - before;
  const recording = recorder.recording();
  const last = recorder.world.tick;
  const times = Array.from({ length: interval ? 210 : 40 }, () => {
    const tick = rng.int(0, last);
    const from = performance.now();
    seek(game, recording, tick);
    return performance.now() - from;
  }).slice(10);
  return { last, heap, text: encodeRecording(recording).length, median: quantile(times, 0.5), p95: quantile(times, 0.95) };
}

const [, script, mode, ...names] = process.argv;
if (mode === "case") {
  const [kind, name, option] = names;
  console.log(JSON.stringify(kind === "seek" ? measureSeek(name, Number(option)) : measure(name, option)));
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

if (mode === "seek") {
  console.log("| Game | Checkpoint every | Heap | Encoded | Seek, median | p95 |\n| --- | ---: | ---: | ---: | ---: | ---: |");
  for (const name of Object.keys(seeks)) for (const interval of INTERVALS) {
    const { last, heap, text, median, p95 } = medians("seek", name, String(interval));
    if (interval > last) continue;
    console.log(`| ${name}, ${last.toLocaleString("en")} ticks | ${interval || "—"} | ${mib(heap)} | ${mib(text)} | ${median.toFixed(2)} ms | ${p95.toFixed(2)} ms |`);
  }
  process.exit();
}
console.log("| Game | Recorder | Ticks held | Heap | Per tick held | Step early / late | p99 | A step that drops |\n| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |");
for (const [workload, { ticks }] of Object.entries(workloads)) {
  for (const recorder of Object.keys(recorders)) {
    const { held, heap, early, late, p99, drop } = medians("keep", workload, recorder);
    console.log(`| ${workload}, ${ticks.toLocaleString("en")} ticks | ${recorder} | ${held.toLocaleString("en")} | ${mib(heap)} | ` +
      `${held ? `${(heap / held).toFixed(0)} B` : "—"} | ${early.toFixed(1)} / ${late.toFixed(1)} µs | ` +
      `${p99.toFixed(0)} µs | ${drop === null ? "—" : `${drop.toFixed(0)} µs`} |`);
  }
}
