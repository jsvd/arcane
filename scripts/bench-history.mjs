// Node 24. Measure what the store's unbounded history retains (#61).
// node --expose-gc scripts/bench-history.mjs
import assert from "node:assert/strict";
import { loadavg } from "node:os";
import { performance } from "node:perf_hooks";
import { createObserverRegistry, createRng, createStore, transaction, update } from "../runtime/state/index.ts";
import { createRoguelikeGame, movePlayer } from "../demos/roguelike/roguelike.ts";

if (typeof globalThis.gc !== "function") throw new Error("Run with --expose-gc");

/** The same commit as store.dispatch, without the history entry. The store has no such option. */
function createUnrecorded(initial) {
  let state = initial;
  const observers = createObserverRegistry();
  return {
    getState: () => state,
    getHistory: () => [],
    dispatch(mutations) {
      const before = state;
      const result = transaction(before, mutations);
      if (result.valid) {
        state = result.state;
        observers.notify(before, state, result.diff);
      }
      return result;
    },
  };
}

const damage = () => update("player.hp", (hp) => hp - 1);
const player = () => ({ player: { hp: 1_000_000 } });
const rng = createRng(1);

const workloads = [
  { name: "Update one field", dispatches: 100_000, initial: player, mutation: damage },
  { name: "Update one field, closure holds a new 64 KB array", dispatches: 2_000, initial: player, mutation: () => {
    const path = Array.from({ length: 8_192 }, () => rng.float());
    return update("player.hp", (hp) => hp - Math.ceil(path[0]));
  } },
  // What the generated roguelike would retain if its turns went through the store.
  { name: "One roguelike turn as a custom mutation", dispatches: 500, initial: () => createRoguelikeGame(1), mutation: (i) => ({
    type: "move", path: "root", description: "Move", apply: (game) => movePlayer(game, i % 2 ? "left" : "right"),
  }) },
];

function heapUsed() {
  globalThis.gc();
  globalThis.gc();
  return process.memoryUsage().heapUsed;
}

function run({ dispatches, initial, mutation }, create) {
  const before = heapUsed();
  const store = create(initial());
  const latency = new Float64Array(dispatches);
  for (let i = 0; i < dispatches; i++) {
    const mutations = [mutation(i)];
    const start = performance.now();
    const { valid } = store.dispatch(mutations);
    latency[i] = performance.now() - start;
    if (!valid) throw new Error("Unexpected rejection");
  }
  const retained = heapUsed() - before;
  const percentile = (values, p) => values.toSorted()[Math.floor(values.length * p)] * 1000;
  const tenth = dispatches / 10;
  return {
    state: store.getState(),
    entries: store.getHistory().length,
    retained,
    first: percentile(latency.subarray(tenth, tenth * 2), 0.5),
    last: percentile(latency.subarray(-tenth), 0.5),
    p99: percentile(latency, 0.99),
  };
}

const median = (values) => values.toSorted((a, b) => a - b)[values.length >> 1];
const ROUNDS = 5;
console.log(`Node ${process.version}, load average ${loadavg()[0].toFixed(1)}, median of ${ROUNDS} runs. Latency in µs per dispatch.`);
console.log("| Workload | Recording | Entries | Heap after GC | Per entry | Median, 2nd tenth | Median, last tenth | p99 |");
console.log("| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |");
for (const workload of workloads) {
  const modes = { on: createStore, off: createUnrecorded };
  const runs = { on: [], off: [] };
  for (let round = 0; round <= ROUNDS; round++) {
    const results = {};
    for (const mode of round % 2 ? ["off", "on"] : ["on", "off"]) {
      const { state, ...result } = run(workload, modes[mode]);
      results[mode] = state.player.hp;
      if (round > 0) runs[mode].push(result);
    }
    assert.equal(results.on, results.off);
  }
  for (const mode of ["on", "off"]) {
    const of = (key) => median(runs[mode].map((result) => result[key]));
    const entries = of("entries");
    console.log(`| ${workload.name} (${workload.dispatches.toLocaleString("en")}) | ${mode} | ${entries.toLocaleString("en")} | ${(of("retained") / 2 ** 20).toFixed(1)} MiB | ${entries ? `${(of("retained") / entries / 1024).toFixed(2)} KiB` : "none"} | ${of("first").toFixed(1)} | ${of("last").toFixed(1)} | ${of("p99").toFixed(1)} |`);
  }
}
