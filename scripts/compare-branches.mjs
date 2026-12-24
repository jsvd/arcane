// Node 24. Play the roguelike encounter with two sets of rules from the same turn, and write a manifest of each.
// node scripts/compare-branches.mjs [--rules retreat] [--options '{"retreatBelow":4}'] [--tick 2] [--route damage]
//                                   [--policy fighter] [--refused stop|skip|fighter] [--field state.game.player.hp] [--out folder]
// node scripts/compare-branches.mjs --replay <first.json> <second.json>     play both again in a new process
//
// The first branch always has the usual rules. With --rules unchanged, both do, and nothing may differ.
// To play on in one of them, or to take pictures, use the viewer: see demos/roguelike/README.md.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { parseArgs } from "node:util";
import { encounter, routes } from "../demos/roguelike/encounter.ts";
import { encounterEnded, encounterRules, encounterWith, fighter } from "../demos/roguelike/encounter-rules.ts";
import { createRecorder, step } from "../runtime/sim/index.ts";
import { branchesText, branchManifests, compareBranches, replayBranches } from "../runtime/testing/index.ts";

const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  rules: { type: "string", default: "retreat" }, options: { type: "string", default: "{}" }, tick: { type: "string", default: "2" },
  route: { type: "string", default: "damage" }, policy: { type: "string" }, refused: { type: "string", default: "stop" },
  field: { type: "string" }, out: { type: "string" }, replay: { type: "boolean" },
} });

function known(kind, name, all) {
  if (!Object.hasOwn(all, name)) throw new Error(`Unknown ${kind} "${name}". Use ${Object.keys(all).join(", ")}`);
  return all[name];
}

function compare() {
  const { route, rules: name, tick, policy, refused, field, out } = values;
  const policies = { fighter };
  const recorder = createRecorder(encounter, { seed: 1 });
  for (const action of known("route", route, routes)) recorder.record(step(encounter, recorder.world, [action]));
  const options = { ...known("rules", name, encounterRules.sets), ...JSON.parse(values.options) };
  const recording = recorder.recording();
  const comparison = compareBranches(encounter, recording, {
    tick: Number(tick), field, ended: encounterEnded, maxSteps: 60,
    branches: [{ name: "usual", game: encounterWith({}) }, { name, options, game: encounterWith(options) }],
    play: policy ? { policy: known("policy", policy, policies) }
      : { inputs: recording.ticks.slice(Number(tick)), refused: known("answer to a refused input", refused, { stop: "stop", skip: "skip", ...policies }) },
  });
  console.log(branchesText(comparison));
  if (!out) return;
  mkdirSync(out, { recursive: true });
  const files = branchManifests(comparison).map((manifest) => {
    const file = join(out, `${manifest.name}.json`);
    const lines = Object.entries(manifest).map(([name, value]) => `  ${JSON.stringify(name)}: ${JSON.stringify(value)}`);
    writeFileSync(file, `{\n${lines.join(",\n")}\n}\n`);
    return file;
  });
  console.log(`\nTo see this again:\nnode ${relative(process.cwd(), import.meta.filename)} --replay ${files.join(" ")}`);
}

function replayFiles(files) {
  if (files.length !== 2) throw new Error("Give the two files of one comparison");
  const manifests = files.map((file) => JSON.parse(readFileSync(file, "utf8")));
  const first = replayBranches(encounterWith, manifests);
  const names = manifests.map(({ name }) => name).join(" and ");
  if (!first) return console.log(`Reproduced: ${names} play the same to the end`);
  const [field] = first.fields;
  console.log(`Reproduced: ${names} part at tick ${first.tick}` +
    (field ? `. ${field.path} is ${field.values.map((value) => JSON.stringify(value) ?? "missing").join(" and ")}` : `, after the end of ${first.ended}`));
}

try {
  if (values.replay) replayFiles(positionals);
  else compare();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
