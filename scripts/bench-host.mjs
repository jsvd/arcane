// Node 24, Linux. The measurements in docs/audits/host-boundaries.md.
// HOST_BENCH=<host_bench> ARCANE=<arcane> node scripts/bench-host.mjs [raw.json]
// The window sections need xvfb-run and a Vulkan driver. Set SKIP_WINDOW to leave them out.
import { execFileSync, spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { cpus, loadavg, release } from "node:os";
import { performance } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";

const bench = process.env.HOST_BENCH ?? "target/release/examples/host_bench";
const arcane = process.env.ARCANE ?? "target/release/arcane";
const ROGUELIKE = "demos/roguelike/roguelike-visual.ts";
const HEX = "demos/hex-strategy/hex-strategy.ts";
const SCENE = "scripts/host/sprite-scene.ts";
const KEYS = ["--keys", "ArrowRight,ArrowDown,ArrowLeft,ArrowUp,Space", "--every", "10"];
const XVFB = ["-a", "-s", "-screen 0 1280x800x24"];
// `host_bench` takes the first value of a repeated flag, so a run's own arguments come before the defaults.
const raw = {
  cpu: cpus()[0].model, cores: cpus().length, kernel: release(), node: process.version,
  arcane, load: loadavg(), runs: {},
};

const quantile = (values, q) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * q))];
const p = (values) => `${quantile(values, 0.5).toFixed(0)} / ${quantile(values, 0.95).toFixed(0)}`;
const parse = (text) => JSON.parse(text.trim().split("\n").at(-1));
/** Runs are repeated in turn, so a busy spell on the machine does not land on one candidate. */
function repeat(times, candidates) {
  const all = {};
  for (let i = 0; i < times; i++) for (const [name, run] of Object.entries(candidates)) {
    const result = run();
    const into = (all[name] ??= { ...result, samples: {} });
    for (const [stage, values] of Object.entries(result.samples)) (into.samples[stage] ??= []).push(...values);
  }
  Object.assign(raw.runs, all);
  return all;
}
const headless = (entry, ...args) => () =>
  parse(execFileSync(bench, ["headless", entry, ...args, "--frames", "600", "--warmup", "300"], { encoding: "utf8" }));
const windowed = (entry, ...args) => () =>
  parse(execFileSync("xvfb-run", [...XVFB, bench, "window", entry, ...args, "--frames", "300", "--warmup", "60"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const install = (name) => ["--install", `scripts/host/${name}.ts`];

console.log(`${raw.cores} × ${raw.cpu}, Linux ${raw.kernel}, Node ${raw.node}, load ${raw.load[0].toFixed(1)}`);
console.log("All numbers are p50 / p95 in µs unless stated\n");

// --- One crossing ---
const COSTS = ["jsCall", "setCamera", "isKeyDown", "getCamera", "submitSprite", "triangle", "shaderParam"];
const costs = repeat(3, { "op costs": headless("scripts/host/op-costs.ts", "--stages", COSTS.map((f) => `${f}()`).join(), "--frames", "40", "--warmup", "20") });
console.log(costs["op costs"].debug ? "DEBUG BUILD\n" : "Release build\n");
console.log("| Call | ns each |\n| --- | ---: |");
for (const f of COSTS) console.log(`| ${f} | ${(quantile(costs["op costs"].samples[`${f}()`], 0.5) / 10).toFixed(0)} |`);

// --- Script side of a frame ---
const FRAME_RUNS = 15;
const frames = repeat(FRAME_RUNS, {
  "roguelike, unchanged": headless(ROGUELIKE, ...KEYS),
  "roguelike, prototype": headless(ROGUELIKE, ...KEYS, ...install("native")),
  "hex-strategy, unchanged": headless(HEX),
  "hex-strategy, prototype": headless(HEX, ...install("native")),
  "encounter, unchanged": headless("demos/roguelike/encounter-visual.ts"),
  "encounter, prototype": headless("demos/roguelike/encounter-visual.ts", ...install("native")),
});
console.log("\n| Frame | Sprites | Shapes | Sync input | Script, no turn | Median of each run, lowest to highest | Script, with a turn | Drain |\n| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
for (const [name, { sprites, geometry, samples: s }] of Object.entries(frames)) {
  const size = s.script.length / FRAME_RUNS;
  const runs = Array.from({ length: FRAME_RUNS }, (_, i) => quantile(s.script.slice(i * size, (i + 1) * size), 0.5));
  console.log(`| ${name} | ${sprites} | ${geometry} | ${p(s.input)} | ${p(s.script)} | ${Math.min(...runs).toFixed(0)} to ${Math.max(...runs).toFixed(0)} | ${s.script_turn ? p(s.script_turn) : "—"} | ${p(s.drain)} |`);
}

// --- A sprite-heavy frame, by stage ---
const stages = ["simulate()", "draw()", "flush()", "drawUnbatched()"];
const scene = repeat(5, {
  "1,000 sprites": headless(SCENE, "--stages", ["0", ...stages].join()),
  "10,000 sprites": headless(SCENE, "--stages", ["0", ...stages].join(), ...install("sprites-10000")),
});
console.log("\n| Sprites | Empty script | Simulate | Pack in TypeScript | Cross into Rust | Pack and cross one by one |\n| --- | ---: | ---: | ---: | ---: | ---: |");
for (const [name, { samples: s }] of Object.entries(scene)) {
  console.log(`| ${name} | ${["0", ...stages].map((stage) => p(s[stage])).join(" | ")} |`);
}

// --- Startup and memory without a window ---
const starts = repeat(10, { startup: headless(ROGUELIKE, "--frames", "1", "--warmup", "0") }).startup;
const ms = (values) => `${(quantile(values, 0.5) / 1000).toFixed(0)} / ${(quantile(values, 0.95) / 1000).toFixed(0)}`;
console.log(`\nStartup of the roguelike in ms: isolate ${ms(starts.samples.isolate)}, transpile and load ${ms(starts.samples.load)}, first frame ${ms(starts.samples.script)}`);
const isolates = parse(execFileSync(bench, ["reload", ROGUELIKE, "--reloads", "100"], { encoding: "utf8" }));
raw.runs["reload, no window"] = isolates;
const mib = (kib) => (kib / 1024).toFixed(0);
const at = (list, ...indices) => indices.map((i) => `${i}: ${mib(list[i])}`).join(", ");
console.log(`Resident MiB after reload, isolate and bridge only: ${at(isolates.rssKiB, 0, 10, 50, 100)}`);

if (process.env.SKIP_WINDOW) process.exit();

// --- Render and present ---
const render = repeat(3, {
  "window, roguelike": windowed(ROGUELIKE, ...KEYS),
  "window, 1,000 sprites": windowed(SCENE),
  "window, 10,000 sprites": windowed(SCENE, ...install("sprites-10000")),
});
const parts = ["upload", "acquire", "sort", "encode", "queue_submit", "gpu_wait", "present"];
console.log(`\nSoftware GPU\n\n| Frame | ${parts.join(" | ")} | Sum of p50 | render_frame and wait |\n| --- |${" ---: |".repeat(parts.length + 2)}`);
for (const [name, { samples: s }] of Object.entries(render)) {
  const sum = parts.reduce((total, part) => total + quantile(s[part], 0.5), 0);
  console.log(`| ${name} | ${parts.map((part) => p(s[part])).join(" | ")} | ${sum.toFixed(0)} | ${p(s.render_frame_and_gpu)} |`);
}

// --- The real command ---
const PORT = 9471;
const url = (path) => `http://127.0.0.1:${PORT}${path}`;
async function dev(entry, env, body) {
  const start = performance.now();
  const child = spawn("xvfb-run", [...XVFB, arcane, "dev", entry, "--inspector", String(PORT)], {
    env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "ignore"], detached: true,
  });
  // xvfb-run sends both streams to its output.
  let log = "";
  child.stdout.on("data", (chunk) => { log += chunk; });
  try {
    // The inspector answers from the frame callback, so the first answer means a frame has run.
    for (;;) {
      const answer = await fetch(url("/health")).catch(() => null);
      if (answer?.ok) break;
      if (child.exitCode !== null || performance.now() - start > 120_000) throw new Error("arcane dev did not start");
      await sleep(5);
    }
    return await body(performance.now() - start, child, () => log.split("Reload successful").length - 1);
  } finally {
    process.kill(-child.pid);
    await sleep(500);
  }
}
const skip = { ARCANE_SKIP_TYPE_CHECK: "1" };
const cold = [], checked = [];
for (let i = 0; i < 10; i++) {
  cold.push(await dev(ROGUELIKE, skip, (elapsed) => elapsed));
  if (i < 5) checked.push(await dev(ROGUELIKE, {}, (elapsed) => elapsed));
}
Object.assign(raw.runs, { "arcane dev, start ms": cold, "arcane dev, start with type check ms": checked });
console.log(`\narcane dev to the first answered frame in ms: ${p(cold)}, with the type check ${p(checked)}`);

const live = await dev("scripts/host/dev-probe.ts", skip, async (_, child, reloads) => {
  await sleep(15_000);
  const intervals = (await (await fetch(url("/state"))).json()).slice(120).map((dt) => dt * 1e6);
  // The window's process is a grandchild: xvfb-run, then arcane.
  const pid = execFileSync("pgrep", ["-g", String(child.pid), "-f", "^\\S*arcane dev"], { encoding: "utf8" }).trim().split("\n").at(-1);
  const resident = () => Number(readFileSync(`/proc/${pid}/status`, "utf8").match(/VmRSS:\s+(\d+)/)[1]);
  const rssKiB = [resident()], reloadMs = [], before = reloads();
  for (let i = 0; i < 100; i++) {
    const start = performance.now();
    await fetch(url("/simulate"), { method: "POST", body: "__hot_reload__" });
    await fetch(url("/health"));
    reloadMs.push(performance.now() - start);
    await sleep(100);
    rssKiB.push(resident());
  }
  return { intervals, rssKiB, reloadMs, reloads: [before, reloads()] };
});
raw.runs["arcane dev, live"] = live;
console.log(`arcane dev frame interval: ${p(live.intervals)} over ${live.intervals.length} frames`);
console.log(`arcane dev reload in ms: ${p(live.reloadMs)}`);
console.log(`arcane dev resident MiB after requested reload: ${at(live.rssKiB, 0, 10, 50, 100)}`);
console.log(`arcane dev reloads: ${live.reloads[0]} before the first request, ${live.reloads[1]} after 100 requests`);
console.log(`\nLoad at the end ${loadavg()[0].toFixed(1)}`);

if (process.argv[2]) {
  writeFileSync(process.argv[2], JSON.stringify(raw, (_, value) => typeof value === "number" ? Number(value.toPrecision(4)) : value));
}
