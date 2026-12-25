// Node 24. Run the enemy experiment of demos/roguelike/experiments, one stage at a time, and look at what it found.
//
//   node scripts/tune-enemy.mjs open        measure the baseline again, and note the files that must stay as they are
//   node scripts/tune-enemy.mjs tune        baseline, control and every proposal on the tuning seeds
//   node scripts/tune-enemy.mjs choose      rank what passed
//   node scripts/tune-enemy.mjs held-out    the chosen one on the held-out seeds. This works once
//   node scripts/tune-enemy.mjs status      what the log says
//   node scripts/tune-enemy.mjs check       play everything again, with the engine's corpus runner too, and compare
//   node scripts/tune-enemy.mjs page [--out dist/skeleton]      the page for the decision, and the blind playtest beside it
//   node scripts/tune-enemy.mjs compare [--seed 3001] [--player random-legal] [--turn 0]     one game in both versions
//
// Each stage needs a commit of the one before, so that the history shows the order. The log is run/run.jsonl. A
// stage that was cut off goes on with the same command, and what it had used stays used. Nothing here applies a proposal.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, globSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import description from "../demos/roguelike/experiments/skeleton-disengage.json" with { type: "json" };
import { loadExperiment, revisionOf } from "../demos/roguelike/experiments/experiment.ts";
import { playAgain, reportedRuns } from "../demos/roguelike/experiments/run/findings.ts";
import { createHarness, readLog } from "../demos/roguelike/experiments/run/harness.ts";
import { factsOf, pageHtml } from "../demos/roguelike/experiments/run/page.ts";
import { corpusPlan, ended, players, pursuitWith } from "../demos/roguelike/experiments/run/pursuit.ts";
import { buildBrowser, writeBuild } from "../runtime/browser/build.mjs";
import { branchesText, compareBranches, playCorpus } from "../runtime/testing/index.ts";

/** The revision that was approved in ../demos/roguelike/experiments/experiment.test.ts. */
const APPROVED = "fnv1a64-5239ca7d3d86d97f";
const root = fileURLToPath(new URL("..", import.meta.url));
const RUN = "demos/roguelike/experiments/run";
const LOG = join(root, RUN, "run.jsonl");
const PROTECTED = join(root, RUN, "protected.json");

/** Read a log. A line that was cut off by a crash is taken out of the file. */
export function openLog(file) {
  const text = existsSync(file) ? readFileSync(file, "utf8") : "";
  const whole = text.slice(0, text.lastIndexOf("\n") + 1);
  if (whole !== text) writeFileSync(file, whole);
  return {
    entries: whole.split("\n").filter(Boolean).map((line) => JSON.parse(line)),
    write: (entry) => appendFileSync(file, `${JSON.stringify(entry)}\n`),
  };
}

/**
 * Hashes of what no proposal may change: the game, its tests, its goals and contracts, and the engine. One for each
 * file of the game, and one for each of the other folders.
 */
export function hashFiles(folder = root) {
  const files = (pattern) => globSync(pattern, { cwd: folder }).map((path) => path.replaceAll("\\", "/")).filter((path) => statSync(join(folder, path)).isFile() && !path.startsWith(`${RUN}/`)).sort();
  const hash = (paths) => paths.reduce((all, path) => all.update(`${path}\0`).update(readFileSync(join(folder, path))), createHash("sha256")).digest("hex").slice(0, 16);
  return {
    ...Object.fromEntries(files("demos/roguelike/**/*").map((path) => [path, hash([path])])),
    "runtime/": hash(files("runtime/**/*")),
    "scripts/promises/": hash(files("scripts/promises/**/*")),
  };
}

export function changesSince(before, now) {
  return [...new Set([...Object.keys(before), ...Object.keys(now)])].filter((path) => before[path] !== now[path]);
}

const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const readProposals = () => JSON.parse(readFileSync(join(root, RUN, "proposals.json"), "utf8"));
const changedFiles = () => changesSince(JSON.parse(readFileSync(PROTECTED, "utf8")).files, hashFiles());
const experiment = loadExperiment(description, APPROVED);

/** Everything but the log has to be committed, and the log of the stage before too. */
function assertCommitted({ log = true } = {}) {
  const loose = git("status", "--porcelain", "--", "demos/roguelike", "runtime", "scripts").split("\n").filter(Boolean)
    .filter((line) => log || !line.endsWith("run.jsonl"));
  if (loose.length) throw new Error(`Commit this first, so that the history shows the order:\n${loose.join("\n")}`);
}

function open() {
  if (existsSync(LOG)) throw new Error("The run is open. A new one needs a new approved brief with new held-out seeds");
  assertCommitted();
  // The first stopping rule of the brief: the recorded numbers have to come out again
  const drift = spawnSync(process.execPath, ["scripts/measure-enemy-control.mjs"], { cwd: root, encoding: "utf8" });
  if (drift.status !== 0) throw new Error(`baseline-drift: the measurements of the brief do not come out again\n${drift.stderr}`);
  console.log(`The baseline and the control are as recorded: ${drift.stdout.trim().split("\n").at(-1)}`);
  const commit = git("rev-parse", "HEAD");
  writeFileSync(PROTECTED, `${JSON.stringify({ commit, files: hashFiles() }, null, 1)}\n`);
  openLog(LOG).write({ event: "open", experiment: experiment.revision, proposals: revisionOf({ proposals: readProposals() }), commit });
}

const percent = (share) => share === null ? "—" : `${(share * 100).toFixed(1)}%`;
const effectText = (effect) => effect ? `${percent(effect.value)} (${effect.interval?.map(percent).join(" to ") ?? "no interval"}, ${effect.n} seeds)` : "—";

function status(log) {
  for (const { id, set, rules, status, trials, ms, result } of log.runs) {
    console.log(`${set} ${id} ${JSON.stringify(rules)}: ${status}, ${trials} trials, ${(ms / 1000).toFixed(1)} s`);
    if (!result) continue;
    const { scores, threat, checks, effect, rejected } = result;
    console.log(`  disengaged ${percent(scores.disengageShare)} of ${scores.breakAwayContacts}, change ${effectText(effect)}`);
    console.log(`  threat ${threat.verdict}: hits ${percent(threat.loiterHitShare)} of the waiting heroes, keeps ${percent(threat.carelessDamageShare)} of the damage`);
    console.log(`  not for ranking: contact after ${scores.turnsToContact.toFixed(1)} turns, escapes ${percent(scores.escapeShare)}, damage ${scores.damage.toFixed(2)}`);
    console.log(`  ${checks.map(({ id, verdict, cases }) => `${id} ${verdict} (${cases})`).join(", ")}${rejected.length ? `\n  REJECTED: ${rejected.join("; ")}` : ""}`);
  }
  for (const { id, problems } of log.refused) console.log(`refused ${id}: ${problems.join("; ")}`);
  for (const { id, reason } of log.unplayed) console.log(`not played ${id}: ${reason}`);
  if (log.stop) console.log(`stopped, ${log.stop.rule}: ${log.stop.reason}`);
  if (log.choice) console.log(`choice: ${log.choice.id ?? "none"} of ${log.choice.ranking.map(({ id, disengageShare }) => `${id} ${percent(disengageShare)}`).join(", ")}`);
  if (log.conclusion) console.log(`conclusion: ${log.conclusion.recommendation ?? "no recommendation"}. ${log.conclusion.reasons.join("; ")}`);
  console.log(`${log.trials} trials, ${log.seconds.toFixed(1)} s`);
}

function stage(name) {
  // A stage that was cut off has lines that nobody could commit
  const { entries, write } = openLog(LOG);
  const cutOff = readLog(entries).runs.at(-1)?.status === "cut-off";
  assertCommitted({ log: !cutOff });
  const harness = createHarness(experiment, readProposals(), entries, {
    write, now: () => performance.now(), changedFiles, commit: git("rev-parse", "HEAD"),
  });
  harness[name]();
  status(harness.log());
}

/** Do the whole run again without looking at the log, and compare. Then let the engine's corpus runner play it too. */
function check() {
  const { entries } = openLog(LOG);
  const recorded = readLog(entries);
  const { commit: opened, files } = JSON.parse(readFileSync(PROTECTED, "utf8"));
  const changed = changesSince(files, hashFiles());
  // Later work changes the engine. Then the results still count if every game comes out again
  if (changed.length) console.log(`STALE these changed since ${opened.slice(0, 8)}, so only what is played again below counts: ${changed.join(", ")}`);
  else console.log(`ok    the game, its tests, goals and contracts, and the engine are those of ${opened.slice(0, 8)}, from before the run: ${Object.keys(files).length} hashes`);

  const again = [entries[0]];
  const harness = createHarness(experiment, readProposals(), again, { write: (entry) => again.push(entry), now: () => 0, changedFiles: () => [], commit: "" });
  harness.tune();
  if (recorded.choice) harness.choose();
  if (recorded.choice?.id && recorded.conclusion) harness.holdOut();
  const content = (list) => list.map(({ ms, commit, ...entry }) => entry);
  assert.deepEqual(JSON.parse(JSON.stringify(content(again))), content(entries));
  console.log(`ok    ${recorded.trials} trials, their checks, the choice and the conclusion come out again`);

  const outcomes = { won: "won", dead: "lost", "turn-limit": "out-of-budget" };
  for (const { id, set, rules, seeds } of recorded.runs) {
    const { games } = playCorpus(pursuitWith(experiment, rules), corpusPlan(experiment, seeds.map(({ seed }) => seed)));
    const row = (...parts) => parts.join(" ");
    assert.deepEqual(
      games.map(({ seed, policy, outcome, steps, measures }) => row(seed, policy, outcome, steps, measures.damage)).sort(),
      seeds.flatMap(({ seed, rows }) => rows.map(([policy, outcome, turns, damage]) => row(seed, policy, outcomes[outcome], turns, damage))).sort(),
    );
    console.log(`ok    ${set} ${id}: the corpus runner gives the same ${games.length} games, and legal-movement held in all of them`);
  }
}

/** Build the page and the playtest as static files for any web server. */
export function buildPage(out, { debug = false } = {}) {
  const facts = factsOf(experiment, readLog(openLog(LOG).entries));
  writeBuild(buildBrowser({ entry: join(root, RUN, "playtest-visual.ts"), title: "Two skeletons", debug }).files, join(out, "play"));
  writeFileSync(join(out, "index.html"), pageHtml(facts, "play/index.html"));
  return facts;
}

function page({ out }) {
  mkdirSync(out, { recursive: true });
  const { away, stairs, stumbling, tuning } = buildPage(out);
  const turns = (all) => all.length ? `${(all.reduce((sum, value) => sum + value, 0) / all.length).toFixed(1)} turns (${Math.min(...all)} to ${Math.max(...all)}, ${all.length} seeds)` : "never";
  console.log(`Getting away took: original ${turns(away.original.turns)}, chosen ${turns(away.chosen.turns)}`);
  for (const { id, turns: all } of tuning) console.log(`  on the tuning seeds, ${id}: ${turns(all)}`);
  console.log(`HP lost, heading for the stairs: ${JSON.stringify(stairs)}\nHP lost, random moves: ${JSON.stringify(stumbling)}`);
  console.log(`Wrote ${out}/index.html and ${out}/play. Put the folder on any web server with https`);
}

/** Two disposable branches from one turn of a game of the original. The player goes on in each and reacts to it. */
function compare({ seed, player, turn }) {
  const [original, chosen] = reportedRuns(readLog(openLog(LOG).entries));
  const policy = players.find(({ id }) => id === player);
  if (!policy) throw new Error(`Unknown player "${player}". Use ${players.map(({ id }) => id).join(", ")}`);
  const { recording } = playAgain(experiment, original.rules, { seed: Number(seed), policy: player });
  const branch = (name, rules) => ({ name, game: pursuitWith(experiment, rules), options: rules });
  console.log(branchesText(compareBranches(pursuitWith(experiment, original.rules), recording, {
    tick: Number(turn), branches: [branch("original", original.rules), branch(chosen.id, chosen.rules)],
    play: { policy }, ended, maxSteps: experiment.budget.maxTurns,
  })));
}

const stages = {
  open, tune: () => stage("tune"), choose: () => stage("choose"), "held-out": () => stage("holdOut"),
  status: () => status(readLog(openLog(LOG).entries)), check, page, compare,
};
if (import.meta.main) {
  try {
    const { values, positionals: [name] } = parseArgs({ allowPositionals: true, options: {
      out: { type: "string", default: "dist/skeleton" }, seed: { type: "string", default: "3001" },
      player: { type: "string", default: "random-legal" }, turn: { type: "string", default: "0" },
    } });
    if (!Object.hasOwn(stages, name ?? "")) throw new Error(`Use one of ${Object.keys(stages).join(", ")}`);
    stages[name]({ ...values, out: resolve(values.out) });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
