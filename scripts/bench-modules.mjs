// Node 24. Time a step of the encounter, alone and with armor and poison. Each process gives the time that the
// fastest tenth of its games stays under, which other programs disturb least. The result is the median of 9 processes.
// node scripts/bench-modules.mjs [path of another checkout, to time its encounter and breakout too]
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

/** Microseconds per step of one game in one checkout, after a warm-up. */
async function measure(checkout, name) {
  const load = (path) => import(join(checkout, path));
  const { createWorld, step } = await load("runtime/sim/index.ts");
  const { encounter, routes } = await load("demos/roguelike/encounter.ts");
  const fight = [...routes.damage, { type: "equip" }, { type: "equip" }];
  const [game, start, ticks] = name === "breakout"
    ? [(await load("demos/breakout/breakout.ts")).breakout, { seed: 1, options: { width: 800, height: 600 } },
      Array.from({ length: 600 }, (_, i) => i === 0 ? [{ type: "launch" }] : [{ type: "move", direction: i % 100 < 50 ? "left" : "right" }])]
    : [name === "encounter" ? encounter : (await load("demos/roguelike/modules/game.ts")).hardEncounter, { seed: 1 }, fight.map((action) => [action])];
  const samples = [];
  const until = performance.now() + 1500;
  for (let i = 0; performance.now() < until; i++) {
    let world = createWorld(game, start);
    const before = performance.now();
    for (const actions of ticks) world = step(game, world, actions).world;
    if (i > 200 || name === "breakout") samples.push((performance.now() - before) * 1000 / ticks.length);
  }
  return samples.sort((a, b) => a - b)[Math.floor(samples.length / 10)];
}

if (process.argv[2] === "--one") {
  console.log(await measure(process.argv[3], process.argv[4]));
} else {
  const other = process.argv[2] && resolve(process.argv[2]);
  const cases = [
    ["encounter", root], ["encounter with modules", root], ["breakout", root],
    ...(other ? ["encounter", ...(existsSync(join(other, "demos/roguelike/modules")) ? ["encounter with modules"] : []), "breakout"].map((name) => [name, other]) : []),
  ];
  // One process each, taking turns, so that a busy moment hits all of them
  const times = cases.map(() => []);
  for (let round = 0; round < 9; round++) {
    cases.forEach(([name, checkout], i) => {
      const { stdout, stderr } = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--one", checkout, name], { encoding: "utf8" });
      if (!stdout) throw new Error(stderr);
      times[i].push(Number(stdout));
    });
  }
  cases.forEach(([name, checkout], i) => {
    const all = times[i].map((time) => time.toFixed(1)).sort((a, b) => a - b);
    console.log(`${name}${checkout === root ? "" : ` in ${checkout}`}: ${median(times[i]).toFixed(1)} µs per step (${all[0]} to ${all.at(-1)})`);
  });
}
