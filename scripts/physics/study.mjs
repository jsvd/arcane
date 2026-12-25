// Node 24. The measurements of docs/rfcs/0002-physics-in-the-world.md. Run it from any folder.
//
//   node scripts/physics/study.mjs exact     the solver in TypeScript against the engine's, bit for bit
//   node scripts/physics/study.mjs times     time of a tick, size of a snapshot and of a recording
//   node scripts/physics/study.mjs state     ways to keep bodies in a state, and the time to go back
//   node scripts/physics/study.mjs window    edit the rules in a real window while the game runs
//   node scripts/physics/study.mjs browser   play in Chromium, and compare with Node
//
// `exact` and `times` compile rust/ into CARGO_TARGET_DIR. `times` then needs all of V8, which takes a while.
// `window` needs ARCANE_BIN, xvfb-run and a Vulkan driver, and `browser` needs Chromium.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { cpus, loadavg, tmpdir } from "node:os";
import { join } from "node:path";
import { buildBrowser } from "../../runtime/browser/build.mjs";
import { openWindow, root, sleep } from "../agent/window.mjs";
import { findChrome, launch, serve, SOFTWARE_GPU } from "../../runtime/browser/chrome.mjs";
import { traces } from "../parity/traces.ts";
import { createWorld, step } from "../../runtime/sim/index.ts";
import { playLifts, playMix, playYard } from "./script.ts";
import { yard } from "./yard.ts";

const here = join(root, "scripts/physics");
const target = process.env.CARGO_TARGET_DIR ?? join(root, "target");
const scratch = mkdtempSync(join(tmpdir(), "arcane-physics-"));
process.on("exit", () => rmSync(scratch, { recursive: true, force: true }));
const run = (command, args, options) => execFileSync(command, args, { encoding: "utf8", maxBuffer: 2 ** 28, ...options });

function buildRust(...options) {
  // The crate stands apart from the workspace but uses its versions
  copyFileSync(join(root, "Cargo.lock"), join(here, "rust/Cargo.lock"));
  run("cargo", ["build", "--quiet", "-j2", ...options], { cwd: join(here, "rust"), stdio: ["ignore", "inherit", "inherit"] });
  return join(target, options.includes("--release") ? "release" : "debug", "physics-study");
}

/** Play a script in Rust. Returns its report, and the bytes of the motion that it wrote. */
function playRust(program, variant, name, script, env = {}) {
  const path = join(scratch, name);
  writeFileSync(path, script);
  const report = JSON.parse(run(program, ["run", variant, path], { env: { ...process.env, ...env } }));
  return { report, path, motion: readFileSync(`${path}.${variant}`) };
}

const FIELDS = ["x", "y", "angle", "vx", "vy", "spin", "still", "asleep"];
/** Where two motions first differ. Rust goes on counting while a body sleeps, which nothing reads. */
function firstDifference(mine, bytes) {
  const theirs = new Float64Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
  let at = 0;
  for (const [tick, numbers] of mine.entries()) {
    for (let i = 0; i < numbers.length; i++, at++) {
      const counting = i % 8 === 6 && numbers[i + 1] === 1 && theirs[at] >= numbers[i];
      if (!Object.is(numbers[i], theirs[at]) && !counting) {
        return `tick ${tick + 1}, body ${Math.floor(i / 8)}, ${FIELDS[i % 8]}: ${numbers[i]} in TypeScript, ${theirs[at]} in Rust`;
      }
    }
  }
  return at === theirs.length ? null : `${at} numbers in TypeScript, ${theirs.length} in Rust`;
}

function exact() {
  const [debug, release] = [buildRust(), buildRust("--release")];
  console.log(`Sines and cosines of this system that are not the nearest 32-bit number, and all that were tried: ${run(release, ["sine"]).trim()}`);
  const scenes = {
    ...Object.fromEntries([10, 100, 500].map((bodies) => [`yard with ${bodies} bodies`, () => playYard(bodies, bodies === 500 ? 300 : 600)])),
    ...Object.fromEntries([1, 2, 3, 4, 5].map((seed) => [`random mix ${seed}`, () => playMix(seed, 400)])),
    "slow lifts": () => playLifts(600),
  };
  for (const [name, play] of Object.entries(scenes)) {
    const { script, motion } = play();
    const file = name.replaceAll(" ", "-");
    const { motion: bytes } = playRust(release, "exact", file, script);
    assert.equal(firstDifference(motion, bytes), null, name);
    const notes = [];
    if (motion[0].length < 2_000) {
      const same = (variant, env) => {
        const [one, two] = env ? [playRust(release, variant, file, script), playRust(release, variant, file, script, env)]
          : [playRust(debug, variant, file, script), playRust(release, variant, file, script)];
        return one.motion.equals(two.motion) ? "same" : "DIFFERENT";
      };
      notes.push(`Rust debug and release: ${same("exact")} for this one, ${same("engine")} for the engine's own`);
      notes.push(`engine on a processor without FMA: ${same("engine", { GLIBC_TUNABLES: "glibc.cpu.hwcaps=-FMA,-FMA4,-AVX2" })}`);
    }
    // A control: a comparison that cannot fail says nothing
    const spoiled = Buffer.from(bytes);
    spoiled[spoiled.length - 8 * 8] ^= 1;
    assert.match(firstDifference(motion, spoiled), new RegExp(`tick ${motion.length}, body \\d+, x: `));
    console.log(`${name}: ${bytes.length / 8} numbers of ${motion.length} ticks are the same bits. ${notes.join(". ")}`);
  }
}

function times() {
  const program = buildRust("--release", "--features", "v8");
  console.log(`${cpus().length} × ${cpus()[0].model}, Node ${process.version}, load ${loadavg()[0].toFixed(1)}. Microseconds of CPU time per tick, from tick 201 on`);
  const file = join(scratch, "bench.ts");
  // Other programs only ever make it slower. So each part of a run counts with its fastest time, and the programs take turns
  const merge = (runs) => Object.fromEntries(Object.entries(runs[0]).map(([key, first]) => [key, !Array.isArray(first) ? first
    : Math.round(first.reduce((sum, _, i) => sum + Math.min(...runs.map((one) => one[key][i])), 0) / first.length * 10) / 10]));
  for (const [bodies, ticks, runs] of [[10, 3_000, 5], [100, 300, 5], [500, 100, 3]]) {
    const { path } = playRust(program, "engine", `yard-${bodies}`, playYard(bodies, 200 + ticks).script);
    const call = (print) => writeFileSync(file, `import { measure } from ${JSON.stringify(join(here, "bench.ts"))};\n` +
      `${print}(JSON.stringify(measure(${bodies}, ${ticks}, ${JSON.stringify(path)})));`);
    const all = Array.from({ length: runs }, () => {
      const [engine, exact] = ["engine", "exact"].map((variant) => run(program, ["run", variant, path]));
      call("console.log");
      const node = run(process.execPath, ["--no-warnings", file]);
      call("Deno.core.ops.op_study_say");
      return { engine, exact, node, v8: run(program, ["v8", file]) };
    });
    const times = Object.fromEntries(Object.keys(all[0]).map((name) => [name, merge(all.map((one) => JSON.parse(one[name])))]));
    writeFileSync(file, `import { recorded } from ${JSON.stringify(join(here, "bench.ts"))};\n` +
      `console.log(JSON.stringify([0, 60, 10, 1].map((every) => ({ every, ...recorded(${bodies}, every) }))));`);
    const recordings = JSON.parse(run(process.execPath, ["--no-warnings", "--expose-gc", file]));
    console.log(JSON.stringify({ bodies, ...times, recordings }));
  }
}

function state() {
  const file = join(scratch, "state.ts");
  writeFileSync(file, `import { measureState } from ${JSON.stringify(join(here, "bench.ts"))};\nconsole.log(JSON.stringify(measureState(Number(process.argv[2])), null, 1));`);
  console.log("Milliseconds of CPU time, in Node");
  for (const bodies of [100, 500]) console.log(run(process.execPath, ["--no-warnings", file, String(bodies)]));
}

async function window() {
  const copy = join(scratch, "copy");
  for (const path of ["runtime", "scripts/physics"]) cpSync(join(root, path), join(copy, path), { recursive: true });
  const rules = join(copy, "scripts/physics/yard.ts");
  const page = await openWindow(join(copy, "scripts/physics/yard-visual.ts"));
  const look = async () => (await page.call("observe", { paths: ["dropped", "physics.pushes", "physics.bodies"] })).body;
  try {
    for (let i = 0; i < 100 && !((await look()).tick > 90); i++) await sleep(100);
    await page.call("pause");
    const before = await look();
    writeFileSync(rules, readFileSync(rules, "utf8").replace("x: 90, y: -120", "x: 91, y: -120").replace("1 / 60)", "1 / 60) /* edited */"));
    const { body } = await page.call("hot_reload");
    assert.deepEqual([body.status, body.state, body.tick], ["reloaded", "kept", before.tick], JSON.stringify(body));
    const after = await look();
    assert.equal(after.world, before.world, "the world changed");
    const { body: played } = await page.call("play_frames", { steps: [{ keys: ["k"], frames: 1 }, { frames: 30 }], paths: ["physics.bodies"] });
    assert.equal(played.tick, before.tick + 31);
    const { image } = await page.call("capture_frame");
    const picture = process.argv[3];
    if (picture) writeFileSync(picture, Buffer.from(image, "base64"));
    console.log(`A window kept tick ${before.tick} and the hash ${before.world} over an edit, and played on to tick ${played.tick}`);
  } finally {
    page.close();
  }
}

async function browser() {
  assert.ok(findChrome(), "There is no Chromium. Set CHROME_PATH");
  const files = (entry) => buildBrowser({ entry: join(root, entry), debug: true }).files;
  const server = await serve({ "/yard/": files("scripts/physics/yard-visual.ts"), "/replay/": files("scripts/browser/replay.ts") });
  const chrome = await launch(SOFTWARE_GPU);
  try {
    const page = await chrome.open();
    const open = async (path) => {
      await page.go(server.url + path);
      await page.until("window.__arcanePage?.firstFrame > 0", `the first frame of ${path}`);
    };
    await open("/replay/");
    const name = "yard with physics";
    assert.equal(await page.evaluate(`__replay(${JSON.stringify(name)}, ${JSON.stringify(traces[name].record())})`), null);
    console.log(`"${name}" from Node is the same in Chromium, tick by tick`);
    await open("/yard/");
    await page.until("__arcaneAgent.captureSnapshot().tick > 60", "a second has passed");
    const { tick, state } = await page.evaluate("__arcaneAgent.captureSnapshot()");
    assert.deepEqual(await page.evaluate("__arcanePage.problems"), []);
    let world = createWorld(yard, { seed: 1, options: { bodies: 25 } });
    while (world.tick < tick) world = step(yard, world, []).world;
    assert.equal(JSON.stringify(state), JSON.stringify(world.state));
    if (process.argv[3]) writeFileSync(process.argv[3], await page.screenshot());
    console.log(`The yard runs in Chromium. At tick ${tick} it has the world that Node has`);
  } finally {
    await chrome.close();
    await server.close();
  }
}

const modes = { exact, times, state, window, browser };
const mode = modes[process.argv[2]];
if (!mode) {
  console.error(`Use one of ${Object.keys(modes).join(", ")}`);
  process.exit(2);
}
mkdirSync(scratch, { recursive: true });
await mode();
