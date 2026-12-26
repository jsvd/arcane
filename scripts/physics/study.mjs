// Node 24. The measurements of docs/rfcs/0002-physics-in-the-world.md. Run it from any folder.
//
//   node scripts/physics/study.mjs exact     the solver in TypeScript against the engine's, bit for bit
//   node scripts/physics/study.mjs times     time of a tick, size of a snapshot and of a recording
//   node scripts/physics/study.mjs wasm      the engine's solver as WebAssembly: bits, and times in Node, embedded V8 and Chromium
//   node scripts/physics/study.mjs playground  time of a tick of the physics playground with 115 awake bodies
//   node scripts/physics/study.mjs state     ways to keep bodies in a state, and the time to go back
//   node scripts/physics/study.mjs window    edit the rules in a real window while the game runs
//   node scripts/physics/study.mjs browser   play in Chromium, and compare with Node
//
// `exact`, `times` and `wasm` compile rust/ into CARGO_TARGET_DIR. `times` and `wasm` then need all of V8, which takes a while.
// `wasm` also needs `rustup target add wasm32-unknown-unknown`. With Ubuntu's packages rustc-1.97, lld and
// libstd-rust-1.97-dev-wasm32 instead, set RUSTC=rustc-1.97 and CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_LINKER=wasm-ld.
// Flags for the module alone go into CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS, and WASM_OPT names a wasm-opt to run on it.
// `wasm Node V8 Chromium` times only the hosts that you name. A file among them, such as an older solve.ts, has a solve() to time too.
// `window` needs ARCANE_BIN, xvfb-run and a Vulkan driver, and `browser` needs Chromium.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { cpus, loadavg, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { buildBrowser } from "../../runtime/browser/build.mjs";
import { openWindow, root, sleep } from "../agent/window.mjs";
import { findChrome, launch, serve, SOFTWARE_GPU } from "../../runtime/browser/chrome.mjs";
import { solve } from "../../runtime/bodies/solve.ts";
import { playground as playgroundRules } from "../../demos/physics-playground/playground.ts";
import { traces } from "../parity/traces.ts";
import { createWorld, step } from "../../runtime/sim/index.ts";
import { motionOf, playLifts, playMix, playYard } from "./script.ts";
import { WARM, openSolver, ways } from "./wasm.ts";
import { played, yard } from "./yard.ts";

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

/** Every kind of body and joint, as scripts for Rust and as motion of the solver in TypeScript. */
const scenes = {
  ...Object.fromEntries([10, 100, 500].map((bodies) => [`yard with ${bodies} bodies`, () => playYard(bodies, bodies === 500 ? 300 : 600)])),
  ...Object.fromEntries([1, 2, 3, 4, 5].map((seed) => [`random mix ${seed}`, () => playMix(seed, 400)])),
  "slow lifts": () => playLifts(600),
};

function exact() {
  const [debug, release] = [buildRust(), buildRust("--release")];
  console.log(`Sines and cosines of this system that are not the nearest 32-bit number, and all that were tried: ${run(release, ["sine"]).trim()}`);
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

/** Bodies, measured ticks and runs. */
const SIZES = [[10, 3_000, 5], [100, 300, 5], [500, 100, 5]];
/** Other programs only ever make it slower. So each part of a run counts with its fastest time, and the programs take turns. */
const fastest = (runs) => runs[0].reduce((sum, _, i) => sum + Math.min(...runs.map((parts) => parts[i])), 0) / runs[0].length;

function times() {
  const program = buildRust("--release", "--features", "v8");
  console.log(`${cpus().length} × ${cpus()[0].model}, Node ${process.version}, load ${loadavg()[0].toFixed(1)}. Microseconds per tick, from tick 201 on`);
  const file = join(scratch, "bench.ts");
  const merge = (runs) => Object.fromEntries(Object.entries(runs[0]).map(([key, first]) =>
    [key, !Array.isArray(first) ? first : Math.round(fastest(runs.map((one) => one[key])) * 10) / 10]));
  for (const [bodies, ticks, runs] of SIZES) {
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

async function wasm() {
  const native = buildRust("--release", "--features", "v8");
  const triple = "wasm32-unknown-unknown";
  buildRust("--release", "--example", "wasm", "--target", triple);
  const built = join(target, triple, "release/examples/wasm.wasm");
  const { WASM_OPT, CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS: flags } = process.env;
  const module = WASM_OPT ? join(scratch, "optimized.wasm") : built;
  if (WASM_OPT) run(WASM_OPT, ["-O4", "--all-features", built, "-o", module]);
  const bytes = readFileSync(module);
  console.log(`${run(process.env.RUSTC ?? "rustc", ["--version"]).trim()}, flags "${flags ?? ""}"${WASM_OPT ? ", wasm-opt -O4" : ""}. ` +
    `The module has ${bytes.length} bytes, ${gzipSync(bytes).length} with gzip`);

  // The same scripts in the native program and in the module
  for (const [name, play] of Object.entries(scenes)) {
    const { script } = play();
    const [first, ...ticks] = script.split("tick\n");
    const gravity = first.slice(0, first.indexOf("\n"));
    const said = ["exact", "engine"].map((variant) => {
      const solver = openSolver(bytes, variant);
      solver.empty(gravity);
      const motion = [first.slice(gravity.length + 1), ...ticks.slice(0, -1)].map((edits) => {
        if (edits) solver.edit(edits);
        solver.step();
        return solver.motion();
      });
      const theirs = playRust(native, variant, `wasm-${name.replaceAll(" ", "-")}`, script).motion;
      const mine = Buffer.concat(motion);
      assert.equal(mine.length, theirs.length);
      const other = mine.equals(theirs) ? -1 : mine.findIndex((byte, i) => byte !== theirs[i]);
      if (variant === "exact") assert.equal(other, -1, `${name} in 64 bits`);
      let tick = 0;
      for (let at = 0; other >= 0 && at + motion[tick].length <= other; tick++) at += motion[tick].length;
      return `${variant} ${other < 0 ? "same bits" : `differs from tick ${tick + 1}`}`;
    });
    console.log(`${name}, module against native: ${said.join(", ")}`);
  }

  // Plain physics in and out. Each solver goes on from its own result, and the game changes both in the same way
  const { systems: _, ...rules } = yard;
  for (const [bodies, ticks] of [[10, 600], [100, 600], [500, 300]]) {
    const solver = openSolver(bytes);
    let mine = createWorld(yard, { seed: 1, options: { bodies } });
    let theirs = mine;
    let numbers = 0;
    for (let tick = 1; tick <= ticks; tick++) {
      const next = (world, solve) => {
        const { state, ...rest } = step({ ...rules, systems: [] }, world, played(tick, bodies)).world;
        return { ...rest, state: { ...state, physics: solve(state.physics) } };
      };
      mine = next(mine, (physics) => solve(physics, 1 / 60).physics);
      theirs = next(theirs, solver.solve);
      const [one, two] = [mine, theirs].map(({ state }) => motionOf(state.physics));
      assert.deepEqual(two, one, `tick ${tick}`);
      numbers += one.length;
    }
    console.log(`yard with ${bodies} bodies, plain numbers in and out: ${numbers} numbers of ${ticks} ticks are the same bits as in solve.ts`);
  }

  const names = ["Node", "V8", "Chromium"];
  const named = process.argv.slice(3);
  const other = named.filter((name) => !names.includes(name)).map((path) => resolve(path))[0];
  const wanted = (name) => !names.some((name) => named.includes(name)) || named.includes(name);
  const all = [...ways, ...(other ? ["other"] : [])];
  const file = join(scratch, "wasm-bench.ts");
  const scripts = Object.fromEntries(SIZES.map(([bodies, ticks]) => {
    const path = join(scratch, `${bodies}.script`);
    writeFileSync(path, playYard(bodies, WARM + ticks).script);
    return [bodies, path];
  }));
  const call = (way, bodies, ticks, read, readBytes, clock, print) => writeFileSync(file, `import { timeSolver } from ${JSON.stringify(join(here, "wasm.ts"))};\n` +
    (way === "other" ? `import { solve } from ${JSON.stringify(other)};\n` : "") +
    `${print}(JSON.stringify(timeSolver(${JSON.stringify(way === "other" ? "solve.ts" : way)}, ${readBytes}(${JSON.stringify(module)}), ${read}(${JSON.stringify(scripts[bodies])}), ` +
    `${bodies}, ${ticks}, ${clock}${way === "other" ? ", solve" : ""})));`);
  const hosts = {
    Node(...what) {
      call(...what, '((path) => process.getBuiltinModule("fs").readFileSync(path, "utf8"))', 'process.getBuiltinModule("fs").readFileSync',
        "() => performance.now()", "console.log");
      return JSON.parse(run(process.execPath, ["--no-warnings", file]));
    },
    V8(...what) {
      const ops = "Deno.core.ops.op_study_";
      call(...what, `${ops}read`, `${ops}read_bytes`, `() => ${ops}cpu() / 1000`, `${ops}say`);
      return JSON.parse(run(native, ["v8", file]));
    },
  };
  let server;
  if (wanted("Chromium") && findChrome()) {
    const { files } = buildBrowser({ entry: join(here, "wasm-page.ts"), debug: true });
    // Only the modules. The page of a game draws all the time, which takes the time of the others
    const [entry] = [...files.keys()].filter((name) => name.endsWith("wasm-page.js"));
    const page = Buffer.from(`<!doctype html><script type="module" src="${entry}"></script>`);
    server = await serve({
      "/page/": files.set("index.html", page),
      "/solver/": new Map([["solver.wasm", bytes], ...SIZES.map(([bodies]) => [`${bodies}.script`, readFileSync(scripts[bodies])])]),
    });
    hosts.Chromium = async (way, bodies, ticks) => {
      if (way === "other") return null;
      const chrome = await launch();
      try {
        const page = await chrome.open();
        await page.go(`${server.url}/page/`);
        await page.until("window.__time", "the page");
        return await page.evaluate(`__time(${JSON.stringify(way)}, ${bodies}, ${ticks})`);
      } finally {
        await chrome.close();
      }
    };
  } else if (wanted("Chromium")) console.log("SKIPPED: there is no Chromium");
  try {
    console.log(`${cpus().length} × ${cpus()[0].model}, Node ${process.version}, load ${loadavg()[0].toFixed(1)}. Milliseconds for a tick of the solver alone, from tick ${WARM + 1} on`);
    for (const [bodies, ticks, runs] of SIZES) {
      const results = {};
      for (let i = 0; i < runs; i++) {
        for (const variant of ["engine", "exact"]) {
          const { step } = JSON.parse(run(native, ["run", variant, scripts[bodies]]));
          (results[`native, ${variant}`] ??= []).push(step.map((micros) => micros / 1000));
        }
        for (const [host, time] of Object.entries(hosts).filter(([name]) => wanted(name))) for (const way of all) {
          const parts = await time(way, bodies, ticks);
          if (parts) (results[`${host}: ${way}`] ??= []).push(parts);
        }
      }
      console.log(`${bodies} bodies, ${runs} runs`);
      for (const [name, runs] of Object.entries(results)) console.log(`  ${name}: ${fastest(runs).toFixed(3)}`);
    }
    console.log(`Load ${loadavg()[0].toFixed(1)} at the end`);
  } finally {
    await server?.close();
  }
}

/** What has to stay below 4 ms on the maintainer's computer: a whole tick with at least 100 awake bodies. */
function playground() {
  const [width, height] = [1200, 800];
  let world = createWorld(playgroundRules, { seed: 7, options: { width, height } });
  const times = [], counts = [];
  for (let tick = 0; tick < 3_000; tick++) {
    const things = world.state.physics.bodies.filter(({ kind }) => kind.type === "free");
    const awake = things.filter(({ asleep }) => !asleep).length;
    const actions = [];
    // Fill the room, and then kick at one spot after the other, so that nothing falls asleep
    if (things.length < 115 && tick % 3 === 0) {
      actions.push({ type: "spawn", thing: tick % 2 ? "box" : "ball", x: 60 + (tick * 97) % (width - 120), y: 60 + (tick * 31) % 200 });
    } else if (tick % 8 === 0) actions.push({ type: "kick", x: 60 + (tick * 53) % (width - 120), y: height - 60 - (tick * 17) % 120 });
    const from = performance.now();
    world = step(playgroundRules, world, actions).world;
    if (tick > 600 && awake >= 100) {
      times.push(performance.now() - from);
      counts.push(awake);
    }
  }
  times.sort((a, b) => a - b);
  const at = (part) => times[Math.floor((times.length - 1) * part)].toFixed(2);
  console.log(`${cpus()[0].model}, Node ${process.version} for ${process.platform} ${process.arch}. ${times.length} ticks with ` +
    `${Math.min(...counts)} to ${Math.max(...counts)} awake bodies: median ${at(0.5)} ms, 95% below ${at(0.95)} ms, slowest ${at(1)} ms, ` +
    `${times.filter((time) => time > 4).length} above 4 ms`);
}

function state() {
  const file = join(scratch, "state.ts");
  writeFileSync(file, `import { measureState } from ${JSON.stringify(join(here, "bench.ts"))};\nconsole.log(JSON.stringify(measureState(Number(process.argv[2])), null, 1));`);
  console.log("Milliseconds, in Node");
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

const modes = { exact, times, wasm, playground, state, window, browser };
const mode = modes[process.argv[2]];
if (!mode) {
  console.error(`Use one of ${Object.keys(modes).join(", ")}`);
  process.exit(2);
}
mkdirSync(scratch, { recursive: true });
await mode();
