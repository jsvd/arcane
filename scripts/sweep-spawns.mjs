// Node 24. Check roguelike enemy spawns for seeds 1 to 10,000.
// Run from the repository root: node scripts/sweep-spawns.mjs
import { createRoguelikeGame } from "../demos/roguelike/roguelike.ts";
import { spawnProblems } from "../demos/roguelike/spawn-check.ts";

const seeds = 10_000;
const failures = [];
const start = performance.now();
for (let seed = 1; seed <= seeds; seed++) {
  const problems = spawnProblems(createRoguelikeGame(seed));
  if (problems.length) failures.push({ seed, problems });
}
const elapsed = ((performance.now() - start) / 1000).toFixed(2);
console.log(`${seeds} seeds, ${failures.length} with bad spawns, ${elapsed} s`);
if (failures.length) {
  console.log(failures.slice(0, 5));
  process.exitCode = 1;
}
