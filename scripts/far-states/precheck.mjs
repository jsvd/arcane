// Node 24. How a defect was chosen for each game, before the study: `node scripts/far-states/precheck.mjs [game]`.
//
// Only random play runs here, with seeds that the study does not use. For each length of a game it counts how many of
// 20 seeds get to each defect. The study takes the deepest defect that the best length finds in 2 to 7 of 20 seeds,
// and plays random games of that length. The prototype is not looked at.
//
// The first version took up to 10 of 20, and the deepest defect of the encounter was found by 10. Twice as often is
// then all of the time, so the rule of #209 could hardly be met whatever the prototype does. Two deeper ones were added.
import { subjects } from "./games.ts";
import { STEPS } from "./plan.ts";
import { ways } from "./ways.mjs";

const SEEDS = Array.from({ length: 20 }, (_, i) => 101 + i);
const LENGTHS = [100, 400, 1600];

for (const name of process.argv[2] ? [process.argv[2]] : Object.keys(subjects)) {
  const { game, options, cell, defects } = subjects[name];
  const found = defects.map(() => LENGTHS.map(() => 0));
  for (const [column, length] of LENGTHS.entries()) {
    for (const seed of SEEDS) {
      // Up to the first time that it happens, a game with the defect is the same as one without
      const open = new Set(defects.keys());
      ways.random({ game, options, cell, seed, steps: STEPS, length }, (before, after) => {
        for (const i of open) if (defects[i].happens(before, after)) { found[i][column]++; open.delete(i); }
      });
    }
  }
  console.log(`\n${name}: found in ${SEEDS.length} seeds with ${STEPS} steps, in games of up to ${LENGTHS.join(", ")} steps`);
  let chosen = false;
  for (const [i, counts] of found.entries()) {
    const best = Math.max(...counts);
    const take = !chosen && best >= 2 && best <= 7;
    chosen ||= take;
    console.log(`${counts.map((count) => String(count).padStart(3)).join(" ")}  ${defects[i].name}${take ? `  <- length ${LENGTHS[counts.indexOf(best)]}` : ""}`);
  }
}
