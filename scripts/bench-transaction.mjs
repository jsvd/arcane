// Node 24. Run with an optional baseline checkout directory for comparison.
// node scripts/bench-transaction.mjs [baseline-checkout]
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";

const current = await import("../runtime/state/transaction.ts");
const versions = [{ name: "current", runtime: current }];
const [baselineDirectory] = process.argv.slice(2);
if (baselineDirectory) {
  const baselineModule = resolve(baselineDirectory, "runtime/state/transaction.ts");
  versions.push({ name: "baseline", runtime: await import(pathToFileURL(baselineModule).href) });
}

const initialPlayer = { hp: 100, inventory: { gold: 10, bag: { potions: 2 } } };
const damagedPlayer = { ...initialPlayer, hp: 99 };
const initialState = {
  player: structuredClone(initialPlayer),
  world: Array.from({ length: 4_096 }, (_, id) => ({
    id,
    position: { x: id % 64, y: Math.floor(id / 64) },
  })),
};

const damage = { path: "player.hp", from: 100, to: 99 };
const workloads = [
  {
    name: "Scalar update",
    iterations: 60_000,
    makeMutation: ({ update }) => update("player.hp", (hp) => hp - 1),
    change: damage,
    expectedPlayer: damagedPlayer,
    requireSharedWorld: true,
  },
  {
    name: "Small object update",
    iterations: 40_000,
    makeMutation: ({ update }) => update("player.inventory", (inventory) => ({
      ...inventory,
      gold: inventory.gold + 1,
    })),
    change: { path: "player.inventory.gold", from: 10, to: 11 },
    expectedPlayer: { ...initialPlayer, inventory: { ...initialPlayer.inventory, gold: 11 } },
    requireSharedWorld: true,
  },
  {
    name: "Whole-state custom mutation",
    iterations: 12,
    makeMutation: () => ({
      type: "damage",
      path: "player.hp",
      description: "Take one point of damage",
      apply: (state) => ({ ...state, player: { ...state.player, hp: state.player.hp - 1 } }),
    }),
    change: damage,
    expectedPlayer: damagedPlayer,
    requireSharedWorld: false,
  },
];

function measure({ transaction, mutations }, workload) {
  // Reuse the same input and prebuilt mutations, with no store history.
  let result;
  const start = performance.now();
  for (let iteration = 0; iteration < workload.iterations; iteration++) {
    result = transaction(initialState, mutations);
  }
  const elapsed = performance.now() - start;

  assert.ok(result.valid, result.error?.message);
  assert.deepEqual(result.diff.entries, [workload.change]);
  assert.deepEqual(result.state.player, workload.expectedPlayer);
  if (workload.requireSharedWorld) assert.equal(result.state.world, initialState.world);
  else assert.deepEqual(result.state.world, initialState.world);
  assert.deepEqual(initialState.player, initialPlayer);
  return elapsed * 1_000 / workload.iterations;
}

const warmups = 2;
const sampleCount = 7;
console.log(`Node ${process.version} | ${initialState.world.length} unrelated world records | median of ${sampleCount} samples in µs/transaction`);
for (const workload of workloads) {
  const runs = versions.map(({ name, runtime }) => ({
    name,
    transaction: runtime.transaction,
    mutations: [workload.makeMutation(runtime)],
    samples: [],
  }));

  // Alternate which revision goes first to reduce ordering effects.
  for (let round = 0; round < warmups + sampleCount; round++) {
    const order = round % 2 === 0 ? runs : runs.toReversed();
    for (const run of order) {
      const sample = measure(run, workload);
      if (round >= warmups) run.samples.push(sample);
    }
  }

  const results = runs.map(({ name, samples }) => {
    samples.sort((left, right) => left - right);
    const median = samples[Math.floor(samples.length / 2)];
    return `${name} ${median.toFixed(3)}`;
  });
  console.log(`${workload.name} (${workload.iterations} transactions/sample) | ${results.join(" | ")}`);
}
