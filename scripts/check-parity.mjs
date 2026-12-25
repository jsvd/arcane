// Node 24. Play the same seeded runs in Node and in Arcane's embedded V8, and compare every tick.
// ARCANE_BIN=<arcane binary> node scripts/check-parity.mjs [trace name filter]
//
// Node records each run in parity/traces.ts with the world at every tick. A test inside `arcane test`
// then replays the recording and also makes the run itself, to catch an action that only one host refuses.
// A control with one number moved by the smallest possible step must be reported, with its tick and field.
// "loose numbers" are functions that rules should not use. They are the same on Linux x64, where games may have come
// to rely on it. Elsewhere this prints where they differ.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { decodeRecording } from "../runtime/sim/index.ts";
import { encodeSnapshot } from "../runtime/state/index.ts";
import { LOOSE_NUMBERS, traces } from "./parity/traces.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const arcane = process.env.ARCANE_BIN ?? join(process.env.CARGO_TARGET_DIR ?? join(root, "target"), "debug/arcane");
if (!existsSync(arcane)) {
  console.error(`No arcane binary at ${arcane}. Run cargo build, or set ARCANE_BIN`);
  process.exit(1);
}

const names = Object.keys(traces).filter((name) => name.includes(process.argv[2] ?? ""));
if (names.length === 0) throw new Error(`No trace matches. Known: ${Object.keys(traces).join(", ")}`);
const recorded = {};
for (const name of names) {
  recorded[name] = traces[name].record();
  const { ticks } = decodeRecording(recorded[name]);
  const actions = ticks.reduce((sum, list) => sum + list.length, 0);
  console.log(`${name}: ${ticks.length} ticks, ${actions} actions`);
}
const hash = createHash("sha256").update(JSON.stringify(Object.entries(recorded).filter(([name]) => name !== LOOSE_NUMBERS)));
console.log(`Hash of these recordings, for a comparison with another system: ${hash.digest("hex").slice(0, 16)}`);

/** The smallest change a comparison has to notice. */
function control() {
  const recording = decodeRecording(traces["number stress"].record());
  const changed = recording.checkpoints[200];
  const { x } = changed.state.ball;
  changed.state.ball = { ...changed.state.ball, x: x + 2 ** (Math.floor(Math.log2(Math.abs(x))) - 52) };
  return { text: encodeSnapshot(recording), tick: 200, path: "state.ball.x", actions: recording.ticks[199] };
}

const url = (path) => JSON.stringify(pathToFileURL(join(root, path)).href);
const test = `
import { describe, it, assert } from ${url("runtime/testing/harness.ts")};
import { decodeRecording } from ${url("runtime/sim/index.ts")};
import { traces } from ${url("scripts/parity/traces.ts")};

const recorded = ${JSON.stringify(recorded)};
const control = ${JSON.stringify(control())};
const mayDiffer = ${JSON.stringify(process.platform === "linux" && process.arch === "x64" ? "" : LOOSE_NUMBERS)};

describe("embedded V8 plays the same as Node", () => {
  for (const [name, text] of Object.entries(recorded)) {
    it(name, () => {
      const { ticks } = decodeRecording(text);
      const { checked, divergence } = traces[name].replay(text);
      if (divergence && name === mayDiffer) return console.log("Expected: " + divergence.message);
      if (divergence) throw new Error(divergence.message + ". The recording is from Node, this run is embedded V8");
      assert.equal(checked, ticks.length + 1);
      const mine = decodeRecording(traces[name].record()).ticks;
      const tick = ticks.findIndex((actions, i) => JSON.stringify(actions) !== JSON.stringify(mine[i]));
      if (tick >= 0 || mine.length !== ticks.length) {
        throw new Error("Tick " + (tick + 1) + ": the hosts disagree on which actions are allowed");
      }
    });
  }
  it("control: reports one number changed by its last bit", () => {
    const { divergence } = traces["number stress"].replay(control.text);
    assert.equal(divergence?.tick, control.tick);
    assert.equal(divergence.difference.path, control.path);
    assert.deepEqual(divergence.actions, control.actions);
  });
});
`;

const dir = mkdtempSync(join(tmpdir(), "arcane-parity-"));
try {
  const file = join(dir, "parity.test.ts");
  writeFileSync(file, test);
  // The traces are type-checked with the repository. This file only carries data.
  const env = { ...process.env, ARCANE_SKIP_TYPE_CHECK: "1" };
  const { stdout, status, error } = spawnSync(arcane, ["test", file], { env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  if (error) throw error;
  console.log(stdout);
  const passed = new RegExp(`${names.length + 1} tests, ${names.length + 1} passed, 0 failed`).test(stdout);
  const same = names.length - (/^Expected: /m.test(stdout) ? 1 : 0);
  console.log(passed ? `${same} runs are the same in Node ${process.version} and embedded V8, tick by tick`
    : "The hosts differ, or the check did not run. See above");
  process.exitCode = status === 0 && passed ? 0 : 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
