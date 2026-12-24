// Node 24. Runs every demo on the native host and on the headless host, and compares what each frame submits.
// HOST_BENCH=<binary> node scripts/compare-hosts.mjs [demo path filter]
//
// Frames are digested where the engine hands them to its host (runtime/host/types.ts). The native host runs in
// embedded V8 with the ops of `arcane dev`. The headless host runs twice: in embedded V8 without a window, as in
// `arcane test`, and in Node.
import { execFileSync } from "node:child_process";
import { existsSync, globSync, readFileSync } from "node:fs";
import { cpus } from "node:os";

const bench = process.env.HOST_BENCH ?? "target/release/examples/host_bench";
if (!existsSync(bench)) {
  console.error(`No host_bench at ${bench}. Run cargo build --release -p arcane-core --example host_bench, or set HOST_BENCH`);
  process.exit(1);
}
const FRAMES = 120;
const KEYS = "ArrowRight,Space,ArrowDown,Enter,ArrowLeft,ArrowUp";
const EVERY = 5;

/** Checked in embedded V8 only. Node has no physics. */
const NOT_IN_NODE = { "physics-playground/physics-playground.ts": "needs physics" };

const run = (file, args) => execFileSync(file, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 2 ** 28 });
const lastJson = (text) => JSON.parse(text.trim().split("\n").at(-1));
const inV8 = (entry, ...args) => lastJson(run(bench, ["headless", entry, "--frames", FRAMES, "--warmup", 0, "--keys", KEYS,
  "--every", EVERY, "--install", "scripts/host/fixed-inputs.ts", ...args])).report;
const trace = ["--install", "scripts/host/trace.ts"];
const same = (a, b) => {
  const first = a.findIndex((value, index) => value !== b[index]);
  return first < 0 && a.length === FRAMES && b.length === FRAMES ? "same" : `differs at frame ${first}`;
};
const why = (error) => String(error.stderr ?? error).split("\n").find((line) => /Error|panicked|message/.test(line))?.trim().slice(0, 120)
  ?? String(error).split("\n")[0];

const demos = globSync("demos/**/*.ts").sort().filter((path) =>
  !path.endsWith(".test.ts") && /\bonFrame\(|\bstartSceneManager\(/.test(readFileSync(path, "utf8"))
  && path.includes(process.argv[2] ?? ""));

console.log(`${FRAMES} frames, a key every ${EVERY}, ${cpus()[0].model}, Node ${process.version}\n`);
console.log("| Demo | Calls per frame | Most frequent | Headless in V8 | Headless in Node | Distinct frames |");
console.log("| --- | ---: | --- | --- | --- | ---: |");
let compared = 0, failed = 0;
for (const entry of demos) {
  const name = entry.replace(/^demos\//, "");
  try {
    const { frames } = inV8(entry, "--prelude", "scripts/host/count-ops.js");
    const steady = frames.slice(1);
    const total = {};
    for (const frame of steady) for (const op in frame) total[op] = (total[op] ?? 0) + frame[op].calls / steady.length;
    const calls = Object.values(total).reduce((a, b) => a + b, 0);
    const top = Object.entries(total).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([op, n]) => `${op.slice(3)} ${n.toFixed(0)}`).join(", ");

    const native = inV8(entry, ...trace);
    const results = [same(native, inV8(entry, "--without-window", ...trace))];
    results.push(NOT_IN_NODE[name] ? `not run: ${NOT_IN_NODE[name]}`
      : same(native, lastJson(run(process.execPath, ["scripts/host/run-headless.mjs", entry, FRAMES, KEYS, EVERY])).digests));
    compared++;
    if (results.some((result) => result.startsWith("differs"))) failed++;
    console.log(`| ${name} | ${calls.toFixed(0)} | ${top} | ${results.join(" | ")} | ${new Set(native).size} |`);
  } catch (error) {
    failed++;
    console.log(`| ${name} | | | FAILED: ${why(error)} | | |`);
  }
}
console.log(`\n${compared} of ${demos.length} demos compared, ${failed} differ or failed`);
process.exitCode = failed || !compared ? 1 : 0;
