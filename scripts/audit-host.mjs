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

/** Ops of the extensions that a function names. */
const registered = (path, start) => {
  const code = read(path);
  const from = code.indexOf(start);
  return new Set([...code.slice(from, code.indexOf("\n}\n", from)).matchAll(/(\w+_ext)::init/g)]
    .flatMap(([, extension]) => extensions.get(extension)));
};
const hosts = {
  describe: registered("core/src/scripting/runtime.rs", "fn base_extensions()"),
};

hosts.test = hosts.describe.union(registered("core/src/scripting/test_runner.rs", "async fn run_test_file_async"));
hosts.dev = hosts.describe.union(registered("core/src/scripting/runtime.rs", "pub fn new_with_render_bridge_and_import_map"));

const runtimeFiles = globSync("runtime/**/*.ts").filter((path) => !path.endsWith(".test.ts"));
const callers = (name) => runtimeFiles.filter((path) => new RegExp(`\\b${name}\\b`).test(read(path)));

// First match wins. The last column is a judgement, not something the source can tell.
const groups = [
  ["Frame input", /read_frame/, "DOM events, Gamepad API, requestAnimationFrame, ResizeObserver"],
  ["Passes of sprites, shapes and SDF", /begin_pass|op_submit/, "WebGPU. The packed buffers and the WGSL can be used as they are"],
  ["Camera and background", /camera|background/, "WebGPU uniforms"],
  ["Lighting and GI", /light|_gi$|emissive|occluder/, "WebGPU. GI needs compute"],
  ["Shaders, effects, targets", /shader|effect|render_target/, "WebGPU. The WGSL can be reused"],
  ["Textures and fonts", /texture|atlas/, "fetch and createImageBitmap, both asynchronous"],
  ["Audio", /sound|volume|instance|spatial/, "Web Audio, after a user gesture"],
  ["Files", /file|read_text/, "localStorage. IndexedDB would break the synchronous API"],
  ["Physics", null, "Compile the Rust module to WebAssembly"],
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
  { all: 68, test: 27, describe: 26, dev: 67 });
claim("N3", "fixed: arcane test has the same physics as arcane describe",
  [hosts.test.has("op_physics_step"), hosts.describe.has("op_physics_step")], [true, true]);

const engineHosts = runtimeFiles.filter((path) => /\bDeno\??\./.test(read(path)));
claim("N4", "fixed: one module looks for the native engine, by two ops", {
  engineHosts, looksFor: [...read("runtime/host/index.ts").matchAll(/ops\?\.(op_\w+)\s*\?/g)].map(([, name]) => name),
}, { engineHosts: ["runtime/host/index.ts"], looksFor: ["op_create_physics_world", "op_read_frame"] });

claim("N5", "fixed: every op in arcane dev has a caller. The Rust side of the host uses these two",
  [...hosts.dev].filter((name) => callers(name).length === 0),
  ["op_crypto_random_uuid", "op_agent_store_eval_result"]);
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
  probe.dev = JSON.parse(run(bench, ["headless", entry, "--frames", "3", "--warmup", "0"])).report;
  if (existsSync("scripts/host/.arcane")) rmSync("scripts/host/.arcane", { recursive: true });
}

const observed = (pick) => Object.fromEntries(Object.entries(probe).map(([host, result]) => [host, pick(result)]));
const expected = (values) => Object.fromEntries(Object.entries(values).filter(([host]) => host in probe));
const everywhere = (value) => expected({ node: value, test: value, describe: value, dev: value });

claim("F1", "fixed: a camera that was set reads back, so screenToWorld is right in every host",
  observed(({ camera, corner }) => [camera.x, camera.y, camera.zoom, corner.x]), everywhere([100, 50, 2, 100]));
const simulated = { bodies: [0, 1], fell: true, x: 50, hit: 0 };
claim("F2", "fixed: bodies move, or the call says that there is no physics",
  observed(({ physics }) => physics),
  expected({
    node: "There is no physics in Node. It is part of the Arcane engine: use `arcane test` or `arcane dev`.",
    test: simulated, describe: simulated, dev: simulated,
  }));
claim("F3", "fixed: tiles that were set read back", observed(({ tile }) => tile), everywhere(7));
claim("F4", "fixed: every texture has an ID of its own", observed(({ textures }) => textures), everywhere([1, 2]));
claim("F5", "fixed: a save key with a dot is rejected in memory as on disk",
  observed(({ saves }) => saves), everywhere({ dotted: "rejected", dashed: "saved", missing: null }));
claim("F6", "without a window a frame runs only when something asks for one, such as playFrame() in a test",
  observed(({ frames, dt }) => [frames, dt]),
  expected({ node: [0, 0], test: [0, 0], describe: [0, 0], dev: [3, 0.0167] }));
claim("F8", "embedded V8 lacks globals that Node and browsers have", observed(({ globals }) => globals.length),
  expected({ node: 6, test: 0, describe: 0, dev: 0 }));

if (bench) {
  const tick = Number(run(bench, ["eval", "scripts/host/physics-repeat.ts", "--expr", "__firstDifference()"]));
  claim("F9", "the same pile of 60 bodies simulated twice in one isolate agrees for 300 ticks", tick, -1);
}

if (!arcane) console.log("skipped  probes in arcane test and arcane describe: set ARCANE");
if (!bench) console.log("skipped  probes against the arcane dev ops: set HOST_BENCH");
console.log(failures ? `\n${failures} stale claim(s)` : "\nAll claims hold");
process.exitCode = failures ? 1 : 0;
