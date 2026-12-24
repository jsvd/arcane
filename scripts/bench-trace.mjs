// Node 24. What tracing costs, for the numbers in docs/simulation.md.
// node scripts/bench-trace.mjs [folder of another checkout, to compare its plain step]
import { execFileSync } from "node:child_process";
import { cpus, loadavg } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = join(fileURLToPath(import.meta.url), "../..");
const ROUNDS = 5;
const HOUR = 60 * 60 * 60;

/** Modes of the encounter and of breakout. The fields are what a person would ask about. */
const modes = {
  "off": null,
  "one field": { encounter: { fields: ["state.game.entities[*].hp"] }, breakout: { fields: ["state.score"] } },
  "whole state": { encounter: {}, breakout: {} },
};

/** Runs in a process of its own, so that no case inherits another's heap or compiled code. */
async function measure(root, workload, mode) {
  const load = (path) => import(pathToFileURL(join(root, path)).href);
  const sim = await load("runtime/sim/index.ts");
  const stepper = (game) => modes[mode] ? sim.createTracer(game, modes[mode][workload]) : { step: (world, actions) => sim.step(game, world, actions) };

  if (workload === "encounter") {
    // The route that ends with the skeleton hit, 6 steps, played many times. Each run has a tracer of its own.
    const { encounter, routes } = await load("demos/roguelike/encounter.ts");
    const times = [];
    for (let run = 0; run < 6_000; run++) {
      let world = sim.createWorld(encounter, { seed: 1 });
      const from = performance.now();
      const { step } = stepper(encounter);
      for (const action of routes.damage) world = step(world, [action]).world;
      times.push((performance.now() - from) * 1000 / routes.damage.length);
    }
    const warm = times.slice(1_000).sort((a, b) => a - b);
    return { step: warm[Math.floor(warm.length / 2)], heap: 0, held: 0 };
  }
  // One hour of a real-time game, to see that memory stays bounded.
  const { breakout } = await load("demos/breakout/breakout.ts");
  let world = sim.createWorld(breakout, { seed: 1, options: { width: 800, height: 600 } });
  globalThis.gc();
  const before = process.memoryUsage().heapUsed;
  const tracer = stepper(breakout);
  const from = performance.now();
  for (let tick = 0; tick < HOUR; tick++) {
    world = tracer.step(world, [{ type: "move", direction: tick % 240 < 120 ? "left" : "right" },
      ...(tick % 60 ? [] : [{ type: "launch" }, { type: "restart" }])]).world;
  }
  const step = (performance.now() - from) * 1000 / HOUR;
  globalThis.gc();
  globalThis.gc();
  // `tracer` is used after this, so what it holds counts.
  const heap = process.memoryUsage().heapUsed - before;
  return { step, heap: heap / 2 ** 20, held: tracer.held ?? 0 };
}

if (process.argv[2] === "--measure") {
  const [root, workload, mode] = process.argv.slice(3);
  console.log(JSON.stringify(await measure(root, workload, mode)));
} else {
  const other = process.argv[2] && resolve(process.argv[2]);
  const cases = ["encounter", "breakout"].flatMap((workload) => [
    ...(other ? [[other, workload, "off", "off, in the other checkout"]] : []),
    ...Object.keys(modes).map((mode) => [here, workload, mode, mode]),
  ]);
  const results = cases.map(() => []);
  // Every case once per round, so that a busy moment does not hit only one of them.
  for (let round = 0; round < ROUNDS; round++) {
    for (const [i, [root, workload, mode]] of cases.entries()) {
      const text = execFileSync(process.execPath,
        ["--no-warnings", "--expose-gc", fileURLToPath(import.meta.url), "--measure", root, workload, mode], { encoding: "utf8" });
      results[i].push(JSON.parse(text));
    }
  }
  const middle = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
  console.table(cases.map(([, workload, , label], i) => {
    const steps = results[i].map(({ step }) => step);
    return {
      workload, tracing: label, "µs per step": middle(steps).toFixed(2),
      range: `${Math.min(...steps).toFixed(2)}–${Math.max(...steps).toFixed(2)}`,
      "heap MiB": middle(results[i].map(({ heap }) => heap)).toFixed(1), held: results[i][0].held,
    };
  }));
  console.log(`Medians of ${ROUNDS} runs, Node ${process.version}, ${cpus().length} cores, load ${loadavg()[0].toFixed(1)}`);
}
