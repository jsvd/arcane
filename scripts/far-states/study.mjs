// Node 24. The study of #209. What it plays was committed before it first ran: games.ts, plan.ts and far.ts.
//
//   node scripts/far-states/study.mjs [game...]     play and print one line for each run, as JSON
//   node scripts/far-states/study.mjs --table FILE  the table from those lines
import { readFileSync } from "node:fs";
import { checkExample } from "../../runtime/testing/index.ts";
import { plant, subjects } from "./games.ts";
import { PLAN, SEEDS, STEPS } from "./plan.ts";
import { ways } from "./ways.mjs";

/** The planted game, once it is clear that the plan's hand-written play gets to the defect with its last step and no sooner. */
export function planted(name) {
  const subject = subjects[name];
  const game = plant(subject, defectOf(name));
  const report = (rules) => checkExample(rules, { seed: PLAN[name].seed, options: subject.options }, PLAN[name].play)
    .results.find(({ property }) => property.id === subject.breaks);
  const [found, healthy] = [report(game), report(subject.game)];
  const steps = found.counterexample?.original.recording.ticks.length + 1;
  if (steps !== PLAN[name].play.length) throw new Error(`${name}: the play does not get to the defect with its last step, but after ${steps}`);
  if (healthy.verdict !== "passed-within-bounds") throw new Error(`${name}: the play breaks the game without the defect too`);
  return game;
}

export function defectOf(name) {
  const defect = subjects[name].defects.find((one) => one.name === PLAN[name].defect);
  if (!defect) throw new Error(`${name} has no defect "${PLAN[name].defect}"`);
  return defect;
}

/** How many kinds a way reached in the game as it is, and after how many steps it broke the one with the defect. */
export async function run(name, way, seed, steps = STEPS) {
  const { game, options, cell, breaks } = subjects[name];
  const { length } = PLAN[name];
  const kinds = new Set();
  let played = 0;
  await ways[way]({ game, options, cell, seed, steps, length }, (_before, after) => { played++; kinds.add(cell(after)); });
  if (played !== steps) throw new Error(`${way} played ${played} of ${steps} steps`);

  const broken = plant(subjects[name], defectOf(name));
  const { state: holds } = game.invariants.find(({ id }) => id === breaks);
  let looked = 0, foundAfter = null;
  await ways[way]({ game: broken, options, cell, seed, steps, length }, (_before, after) => {
    looked++;
    if (foundAfter === null && holds(after) !== true) foundAfter = looked;
  });
  return { game: name, way, seed, steps, kinds: kinds.size, foundAfter };
}

function table(lines) {
  const rows = lines.trim().split("\n").map((line) => JSON.parse(line));
  const middle = (numbers) => { const sorted = numbers.toSorted((a, b) => a - b); return (sorted[(sorted.length - 1) >> 1] + sorted[sorted.length >> 1]) / 2; };
  console.log("| Game | Way | Kinds, median (range) | Defect found | After steps |\n| --- | --- | ---: | ---: | --- |");
  for (const name of Object.keys(PLAN)) {
    for (const way of Object.keys(ways)) {
      const some = rows.filter((row) => row.game === name && row.way === way);
      const kinds = some.map((row) => row.kinds);
      const found = some.map(({ foundAfter }) => foundAfter).filter((after) => after !== null).sort((a, b) => a - b);
      console.log(`| ${name} | ${way} | ${middle(kinds)} (${Math.min(...kinds)}–${Math.max(...kinds)}) | ${found.length} of ${some.length} | ${found.join(", ") || "—"} |`);
    }
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args[0] === "--table") table(readFileSync(args[1], "utf8"));
  else {
    for (const name of args.length ? args : Object.keys(PLAN)) {
      planted(name);
      for (const seed of SEEDS) for (const way of Object.keys(ways)) console.log(JSON.stringify(await run(name, way, seed)));
    }
  }
}
