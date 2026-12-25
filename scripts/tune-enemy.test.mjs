import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { readLog } from "../demos/roguelike/experiments/run/harness.ts";
import { changesSince, hashFiles, openLog } from "./tune-enemy.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const folder = mkdtempSync(join(tmpdir(), "arcane-tune-"));
after(() => rmSync(folder, { recursive: true, force: true }));

test("a process that is killed in the middle leaves a log that the next one goes on with", () => {
  const file = join(folder, "run.jsonl");
  const url = (path) => JSON.stringify(new URL(path, import.meta.url).href);
  // Baseline and control only, on seeds that were played for the brief
  const session = (killAt) => spawnSync(process.execPath, ["--input-type=module", "-e", `
    import description from ${url("../demos/roguelike/experiments/skeleton-disengage.json")} with { type: "json" };
    import { loadExperiment, revisionOf } from ${url("../demos/roguelike/experiments/experiment.ts")};
    import { createHarness, playSeed } from ${url("../demos/roguelike/experiments/run/harness.ts")};
    import { openLog } from ${url("./tune-enemy.mjs")};
    const brief = loadExperiment(description, description.revision);
    const experiment = { ...brief, seeds: { ...brief.seeds, tuning: brief.seeds.baseline.slice(0, 6) } };
    const { entries, write } = openLog(${JSON.stringify(file)});
    if (!entries.length) {
      const open = { event: "open", experiment: brief.revision, proposals: revisionOf({ proposals: [] }), commit: "" };
      entries.push(open);
      write(open);
    }
    let played = 0;
    createHarness(experiment, [], entries, { write, now: () => performance.now(), changedFiles: () => [], commit: "",
      play: (...args) => ++played > ${killAt} ? process.kill(process.pid, "SIGKILL") : playSeed(...args) }).tune();
  `], { encoding: "utf8" });

  const killed = session(4);
  // Windows has no signals, and a killed process ends with 1
  assert.deepEqual([killed.signal, killed.status], process.platform === "win32" ? [null, 1] : ["SIGKILL", null], killed.stderr);
  appendFileSync(file, '{"event":"seed","seed":10'); // and a line that was half written
  const { status, stderr } = session(Infinity);
  assert.equal(status, 0, stderr);
  const { runs, trials, stop } = readLog(openLog(file).entries);
  assert.deepEqual(runs.map((run) => [run.id, run.status, run.trials]), [
    ["baseline", "cut-off", 16], ["baseline", "finished", 24], ["passive-skeleton", "finished", 24],
  ]);
  assert.deepEqual([trials, stop], [64, null]);
});

test("a change to the game, a test, a goal, a contract or the engine is seen, and one to the run is not", () => {
  const copy = join(folder, "copy");
  for (const path of ["runtime/sim", "demos/roguelike", "scripts/promises"]) cpSync(join(root, path), join(copy, path), { recursive: true });
  const before = hashFiles(copy);
  const edits = {
    "demos/roguelike/roguelike.ts": "demos/roguelike/roguelike.ts",
    "demos/roguelike/encounter.test.ts": "demos/roguelike/encounter.test.ts",
    "demos/roguelike/experiments/skeleton-disengage.json": "demos/roguelike/experiments/skeleton-disengage.json",
    "demos/roguelike/failures/new.json": "demos/roguelike/failures/new.json",
    "scripts/promises/checks.ts": "scripts/promises/",
    "runtime/sim/step.ts": "runtime/",
  };
  for (const [path, reported] of Object.entries(edits)) {
    const file = join(copy, path);
    const text = path.endsWith("new.json") ? "" : readFileSync(file, "utf8");
    writeFileSync(file, `${text} `);
    assert.deepEqual(changesSince(before, hashFiles(copy)), [reported]);
    if (path.endsWith("new.json")) rmSync(file);
    else writeFileSync(file, text);
  }
  appendFileSync(join(copy, "demos/roguelike/experiments/run/harness.ts"), " ");
  assert.deepEqual(changesSince(before, hashFiles(copy)), []);
});
