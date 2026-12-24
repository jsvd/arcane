// Node 24. Run the required checks and compare what the engine promises with the reviewed copy, scripts/promises/promises.json.
// node scripts/check-promises.mjs                   fails if a check does not pass or the copy is out of date
// node scripts/check-promises.mjs --write           after a deliberate change: write the copy, then review its diff
// node scripts/check-promises.mjs --against <ref>   also list what changed since a commit, for the reviewer. CI does this
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { assertPassed } from "../runtime/testing/report.ts";
import { proofs, requiredChecks, skipped } from "./promises/checks.ts";
import { compareInventories, createInventory, describeCheck, describeRules } from "./promises/inventory.ts";
import { changedSince, sourcesOf } from "./promises/sources.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const COPY = "scripts/promises/promises.json";
const { values: { write, against } } = parseArgs({ options: { write: { type: "boolean" }, against: { type: "string" } } });

const summary = [];
/** Print a line, and keep it for the summary page of the CI run. */
function say(line) {
  console.log(line);
  summary.push(line);
}
/** Show a warning on the pull request. */
function annotate(title, message) {
  if (!process.env.GITHUB_ACTIONS) return;
  console.log(`::warning title=${title},file=${COPY}::${message.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A")}`);
}
const problems = [];
const parts = { actions: {}, promises: {}, checks: {}, skipped: {}, tests: {} };

/** The options that the limits of a report do not repeat. */
const optionsOf = (options, { limits }) => Object.fromEntries(Object.entries(options).filter(([name]) => !(name in limits)));

function addPromises(gameId, report, rules) {
  Object.assign(parts.actions, rules.actions);
  Object.assign(parts.promises, rules.promises);
  // Some checks add a promise of their own, such as the way to a goal.
  for (const { property: { id, revision, description } } of report.results) {
    if (!(id in parts.promises) && !(`${gameId}/${id}` in parts.promises)) parts.promises[id] = { revision, description };
  }
}

say("Ordinary tests, which run in the jobs for tests and faults and not here");
const faults = JSON.parse(execFileSync(process.execPath, [join(root, "scripts/check-faults.mjs"), "--list"], { encoding: "utf8" }));
for (const { name, breaks, caughtBy } of faults) parts.tests[name] = { breaks, caughtBy };
say(`  ${faults.length} faults, each with the tests that must notice it`);

say("\nBounded results, checked now. Cases outside these limits may still fail");
for (const [name, { game, module, options, run }] of Object.entries(requiredChecks)) {
  try {
    const report = run();
    assertPassed(report);
    addPromises(game.id, report, describeRules(game));
    parts.checks[name] = describeCheck(report, { module, options: optionsOf(options, report) });
    const limits = Object.entries(report.limits).map(([limit, value]) => `${limit} ${value}`).join(", ");
    say(`  ${name}: ${report.results.length} promises passed, ${report.method}, ${limits}`);
  } catch (error) {
    say(`  ${name}: NOT PASSED`);
    problems.push(`The required check "${name}" did not pass:\n${error.message}`);
  }
}

say("\nProofs, read from files and not run here");
const stale = [];
for (const [name, { game, entry, inputs, evidence, theorem, assumptions, promises }] of Object.entries(proofs)) {
  try {
    const { inputs: hashes, report } = JSON.parse(readFileSync(join(root, evidence), "utf8"));
    assertPassed(report);
    const changed = changedSince(root, hashes, [...sourcesOf(root, entry), ...inputs]);
    // The promises and the assumptions are those of the code now. Only the answers come from the run.
    const results = report.results.map((result) => changed.length ? { ...result, verdict: "stale" } : result);
    addPromises(game.id, report, {
      ...describeRules({ ...game, invariants: [] }),
      promises: Object.fromEntries(promises.map(({ id, ...promise }) => [`${game.id}/${id}`, { when: null, ...promise }])),
    });
    parts.checks[name] = describeCheck({ ...report, assumptions, results },
      { evidence, theorem: createHash("sha256").update(theorem()).digest("hex") });
    const how = `${results.length} promises, ${report.backend.name} ${report.backend.version}, ${assumptions.length} assumptions`;
    say(`  ${name}: ${changed.length ? "STALE, so nothing is proved now" : "proved"}. ${how}`);
    if (changed.length) {
      stale.push(`The proof "${name}" is stale. Changed since it ran: ${changed.join(", ")}. To run it again: node ${entry} --write`);
    }
  } catch (error) {
    say(`  ${name}: NOT READ`);
    problems.push(`The evidence for "${name}" cannot be used:\n${error.message}`);
  }
}

say("\nNot checked");
for (const [name, reason] of Object.entries(skipped)) {
  parts.skipped[name] = { reason };
  say(`  ${name}: ${reason}`);
}

const current = createInventory(parts);
const text = `${JSON.stringify(current, null, 2)}\n`;
const listed = (changes) => changes.map(({ kind, text }) => `${kind === "review" ? "REVIEW" : "more  "}  ${text}`).join("\n");
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 2 ** 26 });

// An unfinished check would show up as a removed one, so nothing is compared or written without them all.
if (problems.length === 0) {
  const recorded = existsSync(join(root, COPY)) ? JSON.parse(readFileSync(join(root, COPY), "utf8")) : createInventory(
    { actions: {}, promises: {}, checks: {}, skipped: {}, tests: {} });
  const changes = compareInventories(recorded, current);
  if (write) {
    writeFileSync(join(root, COPY), text);
    console.log(`\n${COPY}: ${changes.length} changes written. Say in the pull request why each REVIEW item is right\n${listed(changes)}`);
  } else if (changes.length > 0) {
    problems.push(`${COPY} is out of date. If the change is deliberate, run node scripts/check-promises.mjs --write and review the diff\n${listed(changes)}`);
  }
}

if (against && problems.length === 0) {
  const base = git("merge-base", "HEAD", against).trim();
  say(`\nChanges since ${base.slice(0, 7)}, for the reviewer`);
  const items = [];
  if (git("ls-tree", base, COPY) === "") items.push({ kind: "review", text: `${COPY} did not exist, so there is nothing to compare with` });
  else items.push(...compareInventories(JSON.parse(git("show", `${base}:${COPY}`)), current));
  // The same names and the same text do not show that a rule still means the same.
  const touched = new Set(git("diff", "--name-only", base).split("\n"));
  for (const [name, { module }] of Object.entries(requiredChecks)) {
    const files = [...sourcesOf(root, module)].filter((file) => touched.has(file));
    if (files.length) items.push({ kind: "review", text: `check "${name}": its rules may have changed in ${files.join(", ")}.\n` +
      "    Results from before this change do not count for it. The check ran again on the new code" });
  }
  say(items.length ? listed(items) : "None");
  for (const { kind, text } of items) if (kind === "review") annotate("Promise to review", text);
}

for (const line of stale) {
  say(`\nSTALE: ${line}`);
  annotate("Stale proof", line);
}
for (const problem of problems) say(`\nFAIL: ${problem}`);
if (problems.length === 0) say("\nok: every required check ran and passed, and the copy is up to date");
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\`\`\`\n${summary.join("\n")}\n\`\`\`\n`);
process.exitCode = problems.length ? 1 : 0;
