// The harness of the maintenance benchmark. It starts no agent and calls no model.
//   node bench.mjs setup <arm>-<repeat>             a new project. Arms: web, guided, arcane
//   node bench.mjs prompt <run> <step>              prints what the fresh agent of this step gets, and starts the clock
//   node bench.mjs check <run> <step> [--tokens n --calls n --seconds n --model text --stopped reason]
//   node bench.mjs report                           a table of all steps of all runs
// --out is the folder for projects and results. Default: /home/claude/trials-38
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const ARMS = ["web", "guided", "arcane"];
/** Minutes for each step. The first one builds the game. */
const MINUTES = (step) => (step === 0 ? 60 : 30);
const here = import.meta.dirname;
const STEPS = readdirSync(join(here, "steps")).filter((file) => /^\d/.test(file)).sort();

const { values, positionals: [task, run = "", stepText] } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string", default: "/home/claude/trials-38" }, arcane: { type: "string", default: "/home/claude/arcane-bin" },
    tokens: { type: "string" }, calls: { type: "string" }, seconds: { type: "string" }, model: { type: "string" }, stopped: { type: "string" },
  },
});
const out = resolve(values.out), project = join(out, run), arm = run.split("-")[0], step = Number(stepText);
const resultsFile = join(out, "results", `${run}.jsonl`), savesFile = join(out, "results", `${run}-saves.json`), clockFile = join(out, "results", `${run}-clock.json`);
const linesOf = (file) => (existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : []);

const git = (...args) => execFileSync("git", ["-c", "user.name=bench", "-c", "user.email=bench@localhost", ...args], { cwd: project, encoding: "utf8", maxBuffer: 1 << 28 });
function keep(tag) {
  git("add", "-A");
  git("commit", "-q", "--allow-empty", "-m", tag);
  git("tag", tag);
}

function setup() {
  if (!ARMS.includes(arm) || !/^\w+-\w+$/.test(run)) throw new Error(`A run is called like ${ARMS.map((name) => `${name}-1`).join(", ")}`);
  if (existsSync(project)) throw new Error(`${project} exists. Every run needs a new folder`);
  mkdirSync(join(out, "results"), { recursive: true });
  const started = Date.now();
  if (arm === "arcane") {
    const temporary = mkdtempSync(join(tmpdir(), "arcane-"));
    execFileSync(values.arcane, ["new", "cellar", "--structured"], { cwd: temporary, stdio: "pipe" });
    cpSync(join(temporary, "cellar"), project, { recursive: true });
    rmSync(temporary, { recursive: true });
    mkdirSync(join(project, "bin"));
    writeFileSync(join(project, "bin/arcane"), `#!/bin/sh\nexec "${values.arcane}" "$@"\n`, { mode: 0o755 });
  } else {
    cpSync(join(here, "web"), project, { recursive: true });
    if (arm === "guided") appendFileSync(join(project, "AGENTS.md"), readFileSync(join(here, "conventions/AGENTS.md"), "utf8"));
    execFileSync("npm", ["ci", "--no-audit", "--no-fund"], { cwd: project, stdio: "pipe" });
  }
  git("init", "-q", "-b", "main");
  keep("setup");
  console.log(`${project}\nSetup took ${((Date.now() - started) / 1000).toFixed(1)} s`);
}

function prompt() {
  const done = linesOf(resultsFile);
  if (done.length !== step) throw new Error(`${run} has results of ${done.length} steps, so step ${step} is not next`);
  if (step >= 2 && done.slice(-2).every(({ broken }) => broken)) throw new Error(`${run} is stopped: two steps in a row left a game that does not load`);
  const tool = arm === "arcane" ? "Where the guide says `arcane`, run bin/arcane from the project folder. `src/play.ts` may import `@arcane/runtime`: the check starts with `node --import ./runtime/node.mjs`." : "";
  const text = readFileSync(join(here, "steps/common.md"), "utf8")
    .replaceAll("{FOLDER}", project).replace(" {TOOL}", tool && ` ${tool}`).replace("{MINUTES}", String(MINUTES(step)));
  writeFileSync(clockFile, JSON.stringify({ step, at: Date.now() }));
  console.log(text + readFileSync(join(here, "steps", STEPS[step]), "utf8"));
}

/** Lines added and removed since the step before, without the engine, the packages and what tools write. */
function changedLines() {
  const lines = { code: 0, tests: 0, notes: 0, files: 0 };
  const paths = [".", ...["runtime", "types", "dist", "package-lock.json", "node_modules"].map((path) => `:!${path}`)];
  for (const row of git("diff", "--numstat", `${step === 0 ? "setup" : `step-${step - 1}`}`, `step-${step}`, "--", ...paths).split("\n").filter(Boolean)) {
    const [added, removed, file] = row.split("\t");
    const kind = /\.test\.\w+$/.test(file) ? "tests" : /\.md$/.test(file) ? "notes" : "code";
    lines[kind] += (Number(added) || 0) + (Number(removed) || 0);
    if (kind === "code") lines.files++;
  }
  return lines;
}

/** Characters of the code in src/ without its tests, and of the handoff, which every session reads. */
function sizes() {
  const textOf = (file) => (existsSync(join(project, file)) ? readFileSync(join(project, file), "utf8") : "");
  const code = git("ls-files", "-z", "src").split("\0").filter((file) => file && !/\.test\.\w+$/.test(file));
  return { code: code.reduce((sum, file) => sum + textOf(file).length, 0), handoff: textOf("HANDOFF.md").length };
}

const TESTS = arm === "arcane" ? ["bin/arcane", ["test"]] : ["npm", ["test"]];
const TYPES = arm === "arcane" ? ["bin/arcane", ["check"]] : ["npm", ["run", "check"]];
const passes = ([command, args], cwd = project) => spawnSync(command, args, { cwd, timeout: 300_000, stdio: "pipe" }).status === 0;

/** Does the test that came with the repair fail on the code before it? */
function showsDefect() {
  const tests = git("diff", "--name-only", "--diff-filter=AM", `step-${step - 1}`, `step-${step}`).split("\n").filter((file) => /\.test\.\w+$/.test(file));
  if (tests.length === 0) return false;
  const old = mkdtempSync(join(tmpdir(), "before-"));
  try {
    cpSync(project, old, { recursive: true, verbatimSymlinks: true });
    const inOld = (...args) => execFileSync("git", args, { cwd: old, stdio: "pipe" });
    inOld("checkout", "-qf", `step-${step - 1}`);
    if (!passes(TESTS, old)) return null;
    inOld("checkout", `step-${step}`, "--", ...tests);
    return !passes(TESTS, old);
  } finally {
    rmSync(old, { recursive: true });
  }
}

function checkStep() {
  const done = linesOf(resultsFile);
  if (done.length !== step) throw new Error(`${run} has results of ${done.length} steps, so step ${step} cannot be checked now`);
  const clock = existsSync(clockFile) ? JSON.parse(readFileSync(clockFile, "utf8")) : {};
  const waited = clock.step === step ? Math.round((Date.now() - clock.at) / 1000) : null;
  keep(`step-${step}`);
  const old = existsSync(savesFile) ? JSON.parse(readFileSync(savesFile, "utf8")) : [];
  writeFileSync(savesFile, JSON.stringify(old));
  // The engine tells Node where `@arcane/runtime` is, as the prompt of this arm says
  const engine = arm === "arcane" ? ["--import", pathToFileURL(join(project, "runtime/node.mjs")).href] : [];
  const child = spawnSync(process.execPath, ["--no-warnings", ...engine, join(here, "play.mjs"), project, String(step), savesFile], { encoding: "utf8", timeout: 120_000, maxBuffer: 1 << 28 });
  let answer = { broken: child.error ? "The tests did not end within two minutes" : `The process ended early: ${child.stderr.slice(0, 200)}` };
  try { answer = JSON.parse(child.stdout.trim().split("\n").at(-1)); } catch { /* keep the reason above */ }

  const results = answer.results ?? [];
  writeFileSync(savesFile, JSON.stringify([...old, ...(answer.saves ?? [])]));
  const passedBefore = new Set(done.flatMap(({ passed }) => passed));
  const failed = results.filter(({ ok }) => !ok);
  const isSave = ({ name }) => /^a save of step/.test(name);
  // The saves of the version just before belong to what every step asks for
  const fresh = results.filter((one) => one.since === step);
  const line = {
    run, arm, step, name: STEPS[step].replace(".md", ""), model: values.model ?? null, stopped: values.stopped ?? null, broken: answer.broken ?? null,
    // Given by whoever started the agent. `waited` is the clock of this harness, from prompt to check
    tokens: Number(values.tokens) || null, calls: Number(values.calls) || null, seconds: Number(values.seconds) || null, waited,
    asked: { passed: fresh.filter(({ ok }) => ok).length, of: fresh.length },
    complete: !answer.broken && fresh.every(({ ok }) => ok) && !values.stopped,
    // A test that passed after an earlier step and fails now
    regressions: failed.filter((one) => !isSave(one) && passedBefore.has(`${one.since} ${one.name}`)).map(({ name }) => name),
    // Broken before, and still broken
    carried: failed.filter((one) => !isSave(one) && one.since !== step && !passedBefore.has(`${one.since} ${one.name}`)).map(({ name }) => name),
    saves: { load: results.filter((one) => isSave(one) && one.ok).length, of: results.filter(isSave).length },
    lines: changedLines(), sizes: sizes(), ownTests: passes(TESTS), types: passes(TYPES),
    ...(step === 9 && { testShowsDefect: showsDefect() }),
    ...(step === 10 && { release: release() }),
    failed: failed.map(({ name, error }) => `${name}: ${error}`),
    passed: results.filter((one) => one.ok && !isSave(one)).map((one) => `${one.since} ${one.name}`),
  };
  appendFileSync(resultsFile, `${JSON.stringify(line)}\n`);
  const { passed: _, ...shown } = line;
  console.log(JSON.stringify(shown, null, 2));
}

function release() {
  const has = (file, pattern) => existsSync(join(project, file)) && pattern.test(readFileSync(join(project, file), "utf8"));
  rmSync(join(project, "dist"), { recursive: true, force: true });
  return {
    builds: existsSync(join(project, "build.sh")) && passes(["sh", ["build.sh"]]) && existsSync(join(project, "dist/index.html")),
    version: has("package.json", /"version": "1\.0\.0"/), changelog: has("CHANGELOG.md", /^#.*1\.0\.0/m),
  };
}

function report() {
  const files = existsSync(join(out, "results")) ? readdirSync(join(out, "results")).filter((file) => file.endsWith(".jsonl")).sort() : [];
  console.log("| Run | Step | Complete | Asked | Regressions | Carried | Old saves | Code lines | Test lines | Own tests | Tokens | Seconds |");
  console.log("| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: |");
  for (const one of files.flatMap((file) => linesOf(join(out, "results", file)))) {
    console.log(`| ${one.run} | ${one.name} | ${one.broken ? "does not load" : one.stopped ? `stopped: ${one.stopped}` : one.complete ? "yes" : "no"} | ${one.asked.passed} of ${one.asked.of} | ${one.regressions.length} | ${one.carried.length} | ${one.saves.load} of ${one.saves.of} | ${one.lines.code} | ${one.lines.tests} | ${one.ownTests && one.types ? "pass" : "fail"} | ${one.tokens ?? "?"} | ${one.seconds ?? one.waited ?? "?"} |`);
  }
}

const tasks = { setup, prompt, check: checkStep, report };
if (!tasks[task]) throw new Error(`Use one of ${Object.keys(tasks).join(", ")}`);
if (["prompt", "check"].includes(task) && !STEPS[step]) throw new Error(`Steps go from 0 to ${STEPS.length - 1}`);
tasks[task]();
