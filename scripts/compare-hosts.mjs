// Runs every demo through three hosts and compares what each frame submits.
// HOST_BENCH=<binary> node scripts/compare-hosts.mjs [demo path filter]
//
// A: unchanged engine against the prototype's native host, hashed in Rust after the ops ran.
// B: the native host in embedded V8 against the memory host in Node, digested at the interface.
import { execFileSync } from "node:child_process";
import { globSync, readFileSync } from "node:fs";
import { cpus } from "node:os";

const bench = process.env.HOST_BENCH ?? "target/release/examples/host_bench";
const FRAMES = 120;
const KEYS = "ArrowRight,Space,ArrowDown,Enter,ArrowLeft,ArrowUp";
const EVERY = 5;

/** The ops that scripts/host/host.ts implements. A demo that uses others is not a fair comparison. */
const source = readFileSync("scripts/host/host.ts", "utf8");
const portable = new Set([...source.matchAll(/^ {4}(op_\w+):/gm)].map(([, name]) => name));

const run = (file, args) => execFileSync(file, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const lastJson = (text) => JSON.parse(text.trim().split("\n").at(-1));
const install = (...names) => ["fixed-inputs", ...names].flatMap((name) => ["--install", `scripts/host/${name}.ts`]);
const native = (entry, ...args) => lastJson(run(bench, ["headless", entry, "--frames", FRAMES, "--warmup", 0, "--keys", KEYS, "--every", EVERY, ...args]));
const same = (a, b) => {
  const first = a.findIndex((value, index) => value !== b[index]);
  return first < 0 && a.length === FRAMES && b.length === FRAMES ? "same" : `differs at frame ${first}`;
};

const demos = globSync("demos/**/*.ts").sort().filter((path) =>
  !path.endsWith(".test.ts") && /\bonFrame\(|\bstartSceneManager\(/.test(readFileSync(path, "utf8"))
  && path.includes(process.argv[2] ?? ""));

console.log(`${FRAMES} frames, a key every ${EVERY}, ${cpus()[0].model}, Node ${process.version}\n`);
console.log("| Demo | Calls per frame | Most frequent | Prototype calls | A | B | Distinct frames |");
console.log("| --- | ---: | --- | ---: | --- | --- | ---: |");
let compared = 0, failed = 0;
for (const entry of demos) {
  const name = entry.replace(/^demos\//, "");
  try {
    const counted = (...args) => native(entry, ...args, "--prelude", "scripts/host/count-ops.js").report;
    const { loading, frames } = counted(...install());
    const steady = frames.slice(1);
    const total = {};
    for (const frame of steady) for (const op in frame) total[op] = (total[op] ?? 0) + frame[op].calls / steady.length;
    const sum = (ops) => Object.values(ops).reduce((a, b) => a + b, 0);
    const top = Object.entries(total).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([op, n]) => `${op.slice(3)} ${n.toFixed(0)}`).join(", ");
    const missing = [...new Set([loading, ...frames].flatMap(Object.keys))].filter((op) => !portable.has(op));
    if (missing.length) {
      console.log(`| ${name} | ${sum(total).toFixed(0)} | ${top} | | needs ${missing.map((op) => op.slice(3)).join(", ")} | | |`);
      continue;
    }
    const after = counted(...install("native")).frames.slice(1);
    const calls = after.reduce((all, frame) => all + sum(Object.fromEntries(Object.entries(frame).map(([op, { calls }]) => [op, calls]))), 0) / after.length;
    const unchanged = native(entry, "--hash", ...install()).hashes;
    const a = same(unchanged, native(entry, "--hash", ...install("native")).hashes);
    const traced = native(entry, ...install("trace-on", "native")).report;
    const b = same(traced, lastJson(run(process.execPath, ["scripts/host/run-memory.mjs", entry, FRAMES, KEYS, EVERY])).digests);
    compared++;
    if (a !== "same" || b !== "same") failed++;
    console.log(`| ${name} | ${sum(total).toFixed(0)} | ${top} | ${calls.toFixed(0)} | ${a} | ${b} | ${new Set(unchanged).size} |`);
  } catch (error) {
    const alias = /ERR_MODULE_NOT_FOUND/.test(error.stderr) && "its package alias does not resolve in Node";
    const reason = alias || (String(error.stderr ?? error).match(/message: Some\("([^"]*)"/)?.[1] ?? String(error).split("\n")[0]);
    console.log(`| ${name} | | | | does not run: ${reason.split("\\n")[0].slice(0, 90)} | | |`);
  }
}
console.log(`\n${compared} demos compared, ${failed} differ`);
process.exitCode = failed ? 1 : 0;
