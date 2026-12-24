// Node 24. Build games for browsers and play them in a real Chromium.
//
//   node scripts/check-browser.mjs             controls, saves, sound, messages, and whole games against Node
//   node scripts/check-browser.mjs --native    only compare pictures with those of the native window
//   node scripts/check-browser.mjs --demos     only build every demo that opens a window, and look for errors
//   node scripts/check-browser.mjs --timings   only measure download, cold start and frames
//                       --only=<text>        only checks with this in their name
//
// Needs Chromium: CHROME_PATH, or one in the usual places. It draws on the CPU, so no GPU is needed, and its
// times say nothing about real hardware. --native also needs ARCANE_BIN, xvfb-run and a Vulkan driver, and
// ARCANE_PICTURES=<folder> keeps its pictures.
// scripts/check-parity.mjs plays the same recordings from Node in embedded V8.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, globSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decodeRecording } from "../runtime/sim/index.ts";
import { encodeSnapshot } from "../runtime/state/index.ts";
import { playFrame } from "../runtime/testing/index.ts";
import { decodePng } from "../runtime/assets/png.mjs";
import { openWindow, root } from "./agent/window.mjs";
import { findChrome, launch, serve, SOFTWARE_GPU } from "./browser/chrome.mjs";
import { newProject } from "./browser/project.mjs";
import { buildBrowser } from "../runtime/browser/build.mjs";
import { LOOSE_NUMBERS, traces } from "./parity/traces.ts";

if (!findChrome()) {
  console.error("There is no Chromium. Install one, or set CHROME_PATH");
  process.exit(77);
}

const HUNT = "demos/two-storey-ruin/hunt-visual.ts";
/** The files of a build, made when a page first asks for one. */
function build(entry, options) {
  let files;
  return { get: (name) => (files ??= buildBrowser({ entry: join(root, entry), ...options }).files).get(name) };
}
const builds = {
  "/games/hunt/": build(HUNT),
  "/tools/hunt/": build(HUNT, { debug: true }),
  "/tools/breakout/": build("demos/breakout/breakout-visual.ts", { debug: true }),
  "/tools/sprites/": build("demos/sprite-demo/sprite-demo.ts", { debug: true }),
  "/tools/unknown/": build("scripts/browser/unknown.ts", { debug: true, allow: ['the effect "glitter"'] }),
  "/tools/replay/": build("scripts/browser/replay.ts", { debug: true }),
};
/** Still pictures. Each is compared with the native window. */
const SCENES = ["basics", "masks", "materials", "meshes", "targets", "effects", "sdf", "gi", "lights"];
for (const name of SCENES) builds[`/scenes/${name}/`] = build(`scripts/browser/scenes/${name}.ts`, { debug: true });
const server = await serve(builds);
const browser = await launch([...SOFTWARE_GPU, "--autoplay-policy=document-user-activation-required"]);
const agent = (question) => `__arcaneAgent.${question}`;
const READY = "window.__arcanePage?.firstFrame > 0";

/** Open a debug build and wait for its first frame. */
async function open(path, options) {
  builds[path].get("index.html"); // An error in a build belongs to this check, and not to the server
  const page = await browser.open(options);
  await page.go(server.url + path);
  await page.until(READY, `the first frame of ${path}`);
  return page;
}

/** Nothing may be missing or broken. */
async function closeClean(page) {
  assert.deepEqual(await page.evaluate("__arcanePage.problems"), []);
  assert.deepEqual(page.log.filter((line) => /^(error|exception)/.test(line)), []);
  await page.close();
}

const played = {
  async "the hunt is won by touch in the public build, which has no debug controls"() {
    // The same module on the headless host says where to tap. Its camera and picture depend on the window
    await import("../demos/two-storey-ruin/hunt-visual.ts");
    const { spaceToPixels } = await import("../runtime/spatial/index.ts");
    const { RUIN_VIEW } = await import("../demos/two-storey-ruin/ruin.ts");
    const node = globalThis.__arcaneAgent;
    const heights = { ground: 0, "stairs.1": 48, "stairs.2": 96, "stairs.3": 144, upper: 192 };
    const viewport = { width: 800, height: 600, scale: 1 };
    const tapAt = ([surface, gx, gy]) => {
      const { camera } = playFrame({ viewport });
      const { x, y } = spaceToPixels(gx * 64 + 32, gy * 64 + 32, heights[surface], RUIN_VIEW);
      return { x: Math.round((x - camera.x) * camera.zoom), y: Math.round((y - camera.y) * camera.zoom) };
    };
    const ground = [
      [0, 3], [1, 3], [2, 3], [3, 3], [3, 4], [4, 4], [3, 4], [2, 4], [2, 3], [1, 3],
      [1, 2], [1, 1], [1, 0], [2, 0], [3, 0], [3, 1], [3, 2], [3, 3], [3, 4], [4, 4],
    ].map((tile) => ["ground", ...tile]);
    const stairs = [["stairs.1", 4, 3], ["stairs.2", 4, 2], ["stairs.3", 4, 1]];
    const above = [4, 3, 2, 1, 0].map((gx) => ["upper", gx, 0]);
    // Tab shows only the ground, then only the upper floor
    const moves = ["Tab", ...ground, ...stairs, "Tab", "Tab", ...above];

    const page = await browser.open({ touch: true });
    if (process.env.THROTTLE) await page.call("Emulation.setCPUThrottlingRate", { rate: Number(process.env.THROTTLE) });
    await page.go(`${server.url}/games/hunt/`);
    // Before that nothing listens, and on a slow machine it takes a while
    await page.until("performance.getEntriesByName('arcane:first-frame').length", "the first frame of the public build");
    assert.equal(await page.evaluate("document.querySelector('#message').hidden"), true);
    assert.deepEqual(await page.evaluate("Object.keys(window).filter((name) => /arcane/i.test(name))"), []);
    for (const move of moves) {
      if (typeof move === "string") {
        playFrame({ viewport, keysPressed: [move] });
        await page.key(move);
      } else {
        const { x, y } = tapAt(move);
        playFrame({ viewport, mouse: { x, y, down: [], pressed: [0] } });
        await page.tap(x, y);
      }
      await page.frames(2);
    }
    assert.equal(node.inspect("phase"), "escaped", "Node did not win with these taps");

    // The public build answers no questions, but its save file has the world
    const saved = () => page.evaluate("Object.entries(localStorage)");
    await page.key("s");
    await page.frames(2);
    const [[key, text], ...more] = await saved();
    assert.deepEqual(more, []);
    assert.ok(key.startsWith("arcane:/games/hunt/:ruin_hunt_"), key);
    playFrame({ viewport, keysPressed: ["s"] });
    const { host } = await import("../runtime/host/index.ts");
    const world = (file) => JSON.stringify(JSON.parse(file), (name, value) => name === "timestamp" ? undefined : value);
    assert.equal(world(text), world(host.storage.read(host.storage.list()[0])), "The browser has another world than Node");
    await page.close();
  },

  async "a new project is built with its own files and played"() {
    const folder = mkdtempSync(join(tmpdir(), "arcane-project-"));
    try {
      // As a user would: with an image in assets/, and the command of the project. --debug lets us look inside
      const project = newProject(join(folder, "game"));
      cpSync(join(root, "scripts/browser/scenes/soft.png"), join(project, "assets/soft.png"));
      const source = readFileSync(join(project, "src/visual.ts"), "utf8");
      assert.match(source, /game\.onFrame\(\(ctx\) => \{/);
      writeFileSync(join(project, "src/visual.ts"), `import { drawSprite, loadTexture } from "@arcane/runtime/rendering";
const soft = loadTexture("../assets/soft.png");
${source.replace("game.onFrame((ctx) => {", "$&\n  drawSprite({ textureId: soft, x: 0, y: 0, w: 64, h: 64, layer: 1000, screenSpace: true });")}`);
      const built = spawnSync("npm", ["run", "--silent", "web", "--", "--debug"], { cwd: project, encoding: "utf8" });
      assert.equal(built.status, 0, built.stderr);
      const out = join(project, "dist/web");
      const paths = globSync("**/*", { cwd: out }).filter((path) => statSync(join(out, path)).isFile());
      builds["/project/"] = new Map(paths.map((path) => [path, readFileSync(join(out, path))]));
      const page = await open("/project/");
      await page.frames(10);
      const { at } = picture(await page.screenshot());
      assert.deepEqual([at(16, 16), at(48, 16), at(16, 48), at(48, 48)], [[188, 188, 188], [60, 60, 60], [230, 120, 40], [40, 120, 230]]);
      await closeClean(page);
      return built.stdout.trim().replace(/^.*: /, "");
    } finally {
      rmSync(folder, { recursive: true });
    }
  },

  async "a save survives a reload"() {
    const page = await open("/tools/hunt/");
    await page.key("ArrowUp");
    await page.frames(2);
    const before = await page.evaluate(agent("captureSnapshot().state"));
    assert.deepEqual(before.hero, { surface: "ground", gx: 0, gy: 3 });
    await page.key("s");
    await page.frames(2);
    await page.go("about:blank");
    await page.go(`${server.url}/tools/hunt/`);
    await page.until(READY);
    assert.deepEqual(await page.evaluate(agent("inspect('hero')")), { surface: "ground", gx: 0, gy: 4 });
    await page.key("l");
    await page.frames(2);
    assert.deepEqual(await page.evaluate(agent("captureSnapshot().state")), before);
    // Another game on the same site does not see it
    const other = await open("/tools/breakout/");
    assert.deepEqual(await other.evaluate("__arcanePage.host.storage.list()"), []);
    await closeClean(other);
    await closeClean(page);
  },

  async "keys, fingers and the window size reach the game"() {
    const page = await open("/tools/breakout/", { touch: true });
    const paddle = agent("inspect('paddleX')");
    const start = await page.evaluate(paddle);
    await page.key("ArrowLeft", { frames: 10 });
    await page.frames(2);
    const left = await page.evaluate(paddle);
    assert.ok(left < start - 20, `the paddle went from ${start} to ${left}`);
    await page.frames(5);
    assert.equal(await page.evaluate(paddle), left, "the key is still down");

    const touches = "__arcanePage.host.readFrame().touches";
    await page.touches("touchStart", [{ x: 100, y: 200, id: 1 }, { x: 300, y: 50, id: 2 }]);
    assert.deepEqual(await page.evaluate(touches), [{ x: 100, y: 200 }, { x: 300, y: 50 }]);
    await page.touches("touchMove", [{ x: 110, y: 210, id: 1 }, { x: 300, y: 50, id: 2 }]);
    assert.deepEqual(await page.evaluate(touches), [{ x: 110, y: 210 }, { x: 300, y: 50 }]);
    await page.touches("touchEnd", []);
    assert.deepEqual(await page.evaluate(touches), []);

    await page.resize(500, 700, 2);
    await page.frames(3);
    assert.deepEqual(await page.evaluate("__arcanePage.host.readFrame().viewport"), { width: 500, height: 700, scale: 2 });
    assert.deepEqual(await page.evaluate("[document.querySelector('canvas').width, document.querySelector('canvas').height]"), [1000, 1400]);
    // The counter in the top right corner moves with the edge
    const { at } = picture(await page.screenshot());
    const lit = [];
    for (let x = 700; x < 1000; x++) for (let y = 20; y < 50; y++) if (at(x, y)[2] > 200) lit.push(x);
    assert.ok(Math.min(...lit) >= 758 && Math.min(...lit) < 775, `the counter starts at ${Math.min(...lit)}`);
    await closeClean(page);
  },

  async "images are shown, and sound starts with the first key"() {
    const page = await open("/tools/sprites/");
    await page.frames(10);
    const { at, width, height } = picture(await page.screenshot());
    const colors = new Set();
    for (let y = height / 2 - 48; y < height / 2 + 48; y += 3) for (let x = width / 2 - 48; x < width / 2 + 48; x += 3) colors.add(at(x, y).join());
    assert.ok(colors.size > 10, `the character has ${colors.size} colors`);
    assert.equal(await page.evaluate("__arcanePage.audio.state"), "suspended");
    await page.key("ArrowLeft");
    await page.until("__arcanePage.audio.state === 'running'", "audio after a key");
    assert.equal(await page.evaluate("__arcanePage.audio.playing"), 0);
    await page.key(" ", { code: "Space" });
    await page.until("__arcanePage.audio.playing === 1", "the jump sound to start");
    await page.until("__arcanePage.audio.playing === 0", "the jump sound to end");
    await closeClean(page);
  },

  async "what a browser cannot show is said"() {
    const page = await open("/tools/unknown/");
    await page.evaluate("void window.dispatchEvent(new Event('gamepadconnected'))");
    const said = await page.evaluate("__arcanePage.unsupported.map(({ feature }) => feature)");
    assert.deepEqual(said.sort(), ["gamepads", 'the effect "glitter"']);
    for (const feature of said) assert.ok(page.log.some((line) => line.startsWith(`warning: [arcane] Not supported in a browser: ${feature}.`)), feature);
    await closeClean(page);

    const bare = await launch();
    try {
      const page = await bare.open();
      await page.go(`${server.url}/games/hunt/`);
      const text = await page.until("!document.querySelector('#message').hidden && document.querySelector('#message').innerText");
      assert.match(text, /needs WebGPU/);
    } finally {
      await bare.close();
    }
  },

  async "whole games are the same as in Node, tick by tick"() {
    const page = await open("/tools/replay/");
    const replay = (name, text) => page.evaluate(`__replay(${JSON.stringify(name)}, ${JSON.stringify(text)})`);
    let ticks = 0;
    const notes = [];
    for (const [name, trace] of Object.entries(traces)) {
      const text = trace.record();
      ticks += decodeRecording(text).ticks.length;
      const difference = await replay(name, text);
      if (name === LOOSE_NUMBERS) {
        notes.push(difference ? `Expected: ${difference.split(". ")[0]}` : "The other functions of Math were the same too");
        continue;
      }
      assert.equal(difference, null, `${name}: ${difference}. The recording is from Node ${process.version}`);
    }
    // A control: the smallest change of one number has to be noticed
    const recording = decodeRecording(traces["number stress"].record());
    const { ball } = recording.checkpoints[200].state;
    recording.checkpoints[200].state.ball = { ...ball, x: ball.x + 2 ** (Math.floor(Math.log2(Math.abs(ball.x))) - 52) };
    const difference = await replay("number stress", encodeSnapshot(recording));
    assert.match(String(difference), /200.*state\.ball\.x/s);
    await closeClean(page);
    return [`${Object.keys(traces).length - 1} runs, ${ticks} ticks`, ...notes, `Control: ${difference}`].join("\n      ");
  },

};

/** Where to write the pictures that are compared, to look at them. */
const pictures = process.env.ARCANE_PICTURES;
const native = {};
for (const name of SCENES) native[`${name} looks like in the native window`] = async () => {
  const page = await open(`/scenes/${name}/`);
  await page.frames(10); // Its images have to arrive
  const shot = await page.screenshot();
  await closeClean(page);
  const window = await openWindow(join(root, `scripts/browser/scenes/${name}.ts`));
  let expected;
  try {
    expected = Buffer.from((await window.call("capture_frame")).image, "base64");
  } finally {
    window.close();
  }
  if (pictures) for (const [host, png] of [["browser", shot], ["native", expected]]) writeFileSync(join(pictures, `${name}-${host}.png`), png);
  const [mine, theirs] = [picture(shot), picture(expected)];
  assert.deepEqual([mine.width, mine.height], [theirs.width, theirs.height]);
  let [far, most] = [0, 0];
  for (let y = 0; y < theirs.height; y++) for (let x = 0; x < theirs.width; x++) {
    const [a, b] = [mine.at(x, y), theirs.at(x, y)];
    const apart = Math.max(...a.map((value, i) => Math.abs(value - b[i])));
    most = Math.max(most, apart);
    if (apart > 8) far++;
  }
  const share = far / (theirs.width * theirs.height);
  // Two drivers may cover pixels on the edges of shapes differently
  assert.ok(share < 0.002, `${far} pixels differ by more than 8 of 255, the most by ${most}`);
  return `${far} of ${theirs.width * theirs.height} pixels differ by more than 8 of 255, the most by ${most}`;
};

/** Demos that players cannot get, and the reason that the build gives. docs/browser.md names them. */
const NOT_BUILT = {
  "demos/physics-playground/physics-playground.ts": /There is no physics in Node and in a browser/,
  "demos/roguelike/encounter-visual.ts": /--debug/,
};
const demos = {};
// As scripts/smoke-demos.sh finds them
const entries = globSync("demos/**/*.ts", { cwd: root }).filter((path) => !path.endsWith(".test.ts")
  && /^\s*(\w+\.)?(onFrame|startSceneManager)\(/m.test(readFileSync(join(root, path), "utf8"))).sort();
for (const entry of entries) demos[entry] = async () => {
  const refused = NOT_BUILT[entry];
  const publicBuild = build(entry);
  if (refused) assert.throws(() => publicBuild.get("index.html"), refused);
  else publicBuild.get("index.html");
  if (/physics/.test(refused)) return "not built";
  const path = `/${entry}/`;
  builds[path] = build(entry, { debug: true });
  const page = await open(path);
  // Global illumination takes seconds for each frame on a CPU
  await page.evaluate(`new Promise((done) => {
    let left = 20; const end = performance.now() + 5000;
    const next = () => left-- && performance.now() < end ? requestAnimationFrame(next) : done(); next(); })`);
  const png = await page.screenshot();
  if (pictures) writeFileSync(join(pictures, `${entry.replaceAll("/", "-")}.png`), png);
  const { at, width, height } = picture(png);
  const colors = new Set();
  for (let y = 0; y < height; y += 7) for (let x = 0; x < width; x += 7) colors.add(at(x, y).join());
  assert.ok(colors.size > 1, "the picture has one color");
  assert.deepEqual(await page.evaluate("__arcanePage.unsupported"), []);
  await closeClean(page);
  return refused && "only with --debug";
};

const timings = {};
for (const path of ["hunt", "breakout", "sprites"]) timings[path] = async () => {
  builds[`/tools/${path}/`].get("index.html"); // Building takes time too
  const [starts, median] = [[], (list) => list.toSorted((a, b) => a - b)[list.length >> 1]];
  let line;
  for (let i = 0; i < 5; i++) {
    const cold = await launch(SOFTWARE_GPU);
    const page = await cold.open();
    server.reset();
    await page.go(`${server.url}/tools/${path}/`);
    await page.until(READY);
    starts.push(await page.evaluate("__arcanePage.firstFrame"));
    await page.frames(60);
    const intervals = await page.evaluate(`new Promise((done) => {
      const list = []; let last = performance.now();
      const next = (now) => { list.push(now - last); last = now; list.length < 120 ? requestAnimationFrame(next) : done(list); };
      requestAnimationFrame(next); })`);
    line = `${server.sent >> 10} KB with gzip, ${median(intervals).toFixed(1)} ms between frames, ${median(await page.evaluate("__arcanePage.scriptTimes")).toFixed(1)} ms of script`;
    await cold.close();
  }
  return `first frame after ${median(starts).toFixed(0)} ms (${Math.min(...starts).toFixed(0)} to ${Math.max(...starts).toFixed(0)}, 5 cold starts), ${line}`;
};

/** The pixels of a PNG. */
function picture(png) {
  const { width, height, data } = decodePng(png);
  return { width, height, at: (x, y) => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 3)] };
}

let failed = 0;
try {
  const only = process.argv.find((arg) => arg.startsWith("--only="))?.slice(7) ?? "";
  for (const [name, check] of Object.entries(process.argv.includes("--native") ? native
    : process.argv.includes("--demos") ? demos : process.argv.includes("--timings") ? timings : played)) {
    if (!name.includes(only)) continue;
    try {
      const note = await check();
      console.log(`ok    ${name}${note ? `\n      ${note}` : ""}`);
    } catch (error) {
      failed++;
      console.log(`FAIL  ${name}\n${error.stack}`);
    }
  }
  assert.deepEqual(server.missing, [], "files that were asked for and not found");
  console.log(`${browser.version}, Node ${process.version}. ${failed ? `${failed} FAILED` : "All passed"}`);
} finally {
  await browser.close();
  await server.close();
}
process.exitCode = failed ? 1 : 0;
