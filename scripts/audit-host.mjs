// Node 24. Generates the op inventory and backs the claims in docs/audits/host-boundaries.md.
// node scripts/audit-host.mjs [--ops]
// ARCANE and HOST_BENCH name the two binaries. Without them the probes that need them are skipped.
// Each claim records what the code does today. A failure means the audit is out of date.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, globSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
const read = (path) => readFileSync(path, "utf8");

let failures = 0;
function claim(id, text, actual, expected) {
  try {
    assert.deepEqual(actual, expected);
    console.log(`ok    ${id}  ${text}`);
  } catch {
    failures++;
    console.log(`STALE ${id}  ${text}\n      expected ${JSON.stringify(expected)}\n      actual   ${JSON.stringify(actual)}`);
  }
}

// --- Ops, from the Rust source ---

const ops = new Map();
const extensions = new Map();
for (const path of globSync("core/src/scripting/*.rs")) {
  const code = read(path);
  for (const [, kind, name] of code.matchAll(/#\[(?:deno_core::)?op2(\(fast\))?\]\s*(?:#\[\w+\]\s*)*(?:pub )?fn (op_\w+)/g)) {
    ops.set(name, { name, file: path.split("/").at(-1), fast: Boolean(kind) });
  }
  for (const [, name, list] of code.matchAll(/extension!\(\s*(\w+),\s*ops = \[([^\]]*)\]/g)) {
    extensions.set(name, list.match(/op_\w+/g));
  }
}

/** Extensions a function passes to the runtime it creates. */
const registered = (path, start) => {
  const code = read(path);
  const from = code.indexOf(start);
  return new Set([...code.slice(from).match(/extensions: vec!\[([^\]]*)\]/)[1].matchAll(/(\w+_ext)::init/g)]
    .flatMap(([, extension]) => extensions.get(extension)));
};
const hosts = {
  test: registered("core/src/scripting/test_runner.rs", "async fn run_test_file_async"),
  describe: registered("core/src/scripting/runtime.rs", "pub fn new_with_import_map"),
  dev: registered("core/src/scripting/runtime.rs", "pub fn new_with_render_bridge_and_import_map"),
};

const runtimeFiles = globSync("runtime/**/*.ts").filter((path) => !path.endsWith(".test.ts"));
const callers = (name) => runtimeFiles.filter((path) => new RegExp(`\\b${name}\\b`).test(read(path)));

// First match wins. The last column is a judgement, not something the source can tell.
const groups = [
  ["Input", /key|mouse|gamepad|touch/, "DOM events, Gamepad API"],
  ["Frame clock and viewport", /delta_time|viewport|scale_factor/, "requestAnimationFrame, ResizeObserver"],
  ["Camera, background", /camera|background/, "Plain TypeScript state"],
  ["Sprites", /sprite_batch|clear_sprites/, "WebGPU. The packed buffer can be used as it is"],
  ["Shapes and SDF", /op_geo|op_sdf/, "WebGPU. The WGSL can be reused"],
  ["Tilemaps", /tile/, "Plain TypeScript, drawn as sprites"],
  ["Lighting and GI", /light|_gi|emissive|occluder/, "WebGPU. GI needs compute"],
  ["Shaders, effects, targets", /shader|effect|render_target/, "WebGPU. The WGSL can be reused"],
  ["Textures", /texture/, "fetch and createImageBitmap, both asynchronous"],
  ["Text", /msdf/, "Plain TypeScript metrics, WGSL shader"],
  ["Audio", /sound|volume|pitch|instance|spatial/, "Web Audio, after a user gesture"],
  ["Persistence", /file/, "localStorage. IndexedDB would break the synchronous API"],
  ["Physics snapshot", /physics_state|physics_body_count/, "Same as physics"],
  ["Physics", null, "Compile the Rust module to WebAssembly"],
  ["Particles (Rust)", /emitter/, "None needed. The TypeScript emitters are the ones games use"],
  ["Agent, tests, UUID", /agent|report_test|uuid/, "Built in or trivial"],
];
const groupOf = (op) => groups.find(([, pattern]) => (pattern ? pattern.test(op.name) : op.file === "physics_ops.rs"))?.[0];
const members = Map.groupBy(ops.values(), groupOf);

console.log("| Operations | Ops | Called by | `arcane test` | `describe`, `inspect` | `arcane dev` | In a browser |");
console.log("| --- | ---: | --- | --- | --- | --- | --- |");
for (const [group, , browser] of groups) {
  const list = members.get(group);
  const has = (host) => {
    const count = list.filter(({ name }) => hosts[host].has(name)).length;
    return count === list.length ? "Yes" : count === 0 ? "No" : `${count} of ${list.length}`;
  };
  const modules = [...new Set(list.flatMap(({ name }) => callers(name)).map((path) => path.split("/")[1]))].join(", ");
  console.log(`| ${group} | ${list.length} | ${modules || "None"} | ${has("test")} | ${has("describe")} | ${has("dev")} | ${browser} |`);
}
if (process.argv.includes("--ops")) {
  for (const [group] of groups) for (const { name, file, fast } of members.get(group)) {
    const where = Object.keys(hosts).filter((host) => hosts[host].has(name)).join(" ") || "nowhere";
    console.log(`${group.padEnd(26)} ${name.padEnd(32)} ${file.padEnd(17)} ${fast ? "fast" : "slow"}  ${where.padEnd(18)} ${callers(name).join(" ") || "-"}`);
  }
}
console.log();

// --- Inventory claims (N) ---

claim("N1", "every op belongs to one group", members.get(undefined)?.map(({ name }) => name) ?? [], []);
claim("N2", "ops per host", { all: ops.size, test: hosts.test.size, describe: hosts.describe.size, dev: hosts.dev.size },
  { all: 116, test: 2, describe: 25, dev: 111 });
claim("N3", "arcane test has no physics, and arcane describe does",
  [hosts.test.has("op_physics_step"), hosts.describe.has("op_physics_step")], [false, true]);

const sniffed = runtimeFiles.flatMap((path) =>
  [...read(path).matchAll(/ops\?\.(op_\w+)\s*===\s*"function"/g)].map(([, name]) => [path, name]));
claim("N4", "engine modules detect the host by looking for one op each",
  { checks: sniffed.length, modules: new Set(sniffed.map(([path]) => path)).size, ops: new Set(sniffed.map(([, name]) => name)).size },
  { checks: 30, modules: 20, ops: 24 });

claim("N5", "ops in arcane dev that no runtime module calls. The host itself uses the first two",
  [...hosts.dev].filter((name) => callers(name).length === 0),
  ["op_crypto_random_uuid", "op_agent_store_eval_result", "op_set_instance_pitch", "op_sdf_clear"]);
claim("N6", "the TypeScript wrappers of the Rust particle ops are not exported",
  read("runtime/particles/emitter.ts").match(/^export .*RustEmitter/gm), null);
claim("N7", "the physics module depends only on std and itself",
  [...new Set(globSync("core/src/physics/*.rs").flatMap((path) => [...read(path).matchAll(/^use (\w+)/gm)].map(([, crate]) => crate)))].sort(),
  ["std", "super"]);

// --- What a game observes (F) ---

const probe = {};
await import("./host/fallback-probe.ts");
probe.node = globalThis.__probe();

const arcane = process.env.ARCANE, bench = process.env.HOST_BENCH;
const run = (file, args) => {
  try {
    return execFileSync(file, args, { encoding: "utf8", env: { ...process.env, ARCANE_SKIP_TYPE_CHECK: "1" }, stdio: ["ignore", "pipe", "ignore"] });
  } catch (error) {
    return error.stdout;
  }
};
const entry = "scripts/host/fallback-probe.ts";
if (arcane) {
  probe.describe = JSON.parse(run(arcane, ["describe", entry]));
  // `arcane test` prints only failures, so the probe reports through one.
  const test = "scripts/host/probe-output.test.ts";
  writeFileSync(test, `import { it } from "../../runtime/testing/harness.ts";\nimport "./fallback-probe.ts";
it("probe", () => { throw new Error((globalThis as any).__arcaneAgent.describe()); });\n`);
  try {
    probe.test = JSON.parse(run(arcane, ["test", test]).match(/\{.*\}/)[0]);
  } finally {
    rmSync(test);
  }
}
if (bench) {
  probe.dev = JSON.parse(run(bench, ["headless", entry, "--frames", "3", "--warmup", "0", "--keys", "A", "--every", "1"])).report;
  if (existsSync("scripts/host/.arcane")) rmSync("scripts/host/.arcane", { recursive: true });
}

const observed = (pick) => Object.fromEntries(Object.entries(probe).map(([host, result]) => [host, pick(result)]));
const expected = (values) => Object.fromEntries(Object.entries(values).filter(([host]) => host in probe));
const headless = (fallback, dev) => ({ node: fallback, test: fallback, describe: fallback, dev });

claim("F1", "a camera that was set reads back as the origin, so screenToWorld is wrong without a window",
  observed(({ camera, corner }) => [camera.x, camera.y, camera.zoom, corner.x]), expected(headless([0, 0, 1, 0], [100, 50, 2, 100])));
claim("F2", "bodies share ID 0 and never move where physics is missing. 0 is also a valid body",
  observed(({ bodies, fell, x, hit }) => ({ bodies, fell, x, hit })),
  expected({
    node: { bodies: [0, 0], fell: false, x: 0, hit: null }, test: { bodies: [0, 0], fell: false, x: 0, hit: null },
    describe: { bodies: [0, 1], fell: true, x: 50, hit: 0 }, dev: { bodies: [0, 1], fell: true, x: 50, hit: 0 },
  }));
claim("F3", "tiles that were set read back as empty", observed(({ tile }) => tile), expected(headless(0, 7)));
claim("F4", "every texture has ID 0", observed(({ textures }) => textures), expected(headless([0, 0], [1, 2])));
claim("F5", "a save key with a dot is accepted in memory and rejected on disk",
  observed(({ saves }) => saves), expected(headless(
    { dotted: "saved", dashed: "saved", missing: null }, { dotted: "rejected", dashed: "saved", missing: null })));
claim("F6", "no frame runs and the clock stands still without a window",
  observed(({ frames, dt }) => [frames, dt]), expected(headless([0, 0], [3, 0.0167])));
claim("F7", "a host key named A matches isKeyDown(\"a\") through the override but not from the keyboard",
  observed(({ capitalA }) => capitalA), expected(headless({ fromKeyboard: false, fromOverride: true }, { fromKeyboard: false, fromOverride: true })));
claim("F8", "embedded V8 lacks globals that Node and browsers have", observed(({ globals }) => globals.length),
  expected({ node: 6, test: 0, describe: 0, dev: 0 }));

if (bench) {
  const tick = Number(run(bench, ["eval", "scripts/host/physics-repeat.ts", "--expr", "__firstDifference()"]));
  claim("F9", "the same pile of 60 bodies simulated twice in one isolate differs within ten ticks", tick >= 0 && tick < 10, true);
}

if (!arcane) console.log("skipped  probes in arcane test and arcane describe: set ARCANE");
if (!bench) console.log("skipped  probes against the arcane dev ops: set HOST_BENCH");
console.log(failures ? `\n${failures} stale claim(s)` : "\nAll claims hold");
process.exitCode = failures ? 1 : 0;
