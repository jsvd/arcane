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
import { binary, openWindow, root } from "./agent/window.mjs";
import { findChrome, launch, serve, SOFTWARE_GPU } from "../runtime/browser/chrome.mjs";
import { newProject } from "./browser/project.mjs";
import { buildBrowser } from "../runtime/browser/build.mjs";
import { FRAME, openPage, playSteps } from "../runtime/browser/play.mjs";
import { LOOSE_NUMBERS, traces } from "./parity/traces.ts";

if (!findChrome()) {
  console.error("There is no Chromium. Install one, or set CHROME_PATH");
  process.exit(77);
}

const GATEHOUSE = "demos/two-storey-encounter/encounter-visual.ts";
const HUNT = "demos/two-storey-ruin/hunt-visual.ts";
const slashes = (path) => path.replaceAll("\\", "/"); // Windows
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
  "/tools/platformer/": build("demos/gamepad-platformer/gamepad-platformer.ts", { debug: true, title: "Pad", icon: join(root, "scripts/browser/scenes/disk.png") }),
  "/tools/cat/": build("demos/museum-cat/src/visual.ts", { debug: true }),
  "/tools/gatehouse/": build(GATEHOUSE, { debug: true }),
  "/tools/unknown/": build("scripts/browser/unknown.ts", { debug: true, allow: ['the effect "glitter"'] }),
  "/tools/device/": build("scripts/browser/device.ts", { debug: true }),
  "/tools/roguelike/": build("demos/roguelike/roguelike-visual.ts", { debug: true }),
  "/tools/stick/": build("scripts/browser/stick.ts", { debug: true }),
  "/tools/loading/": build("scripts/browser/loading.ts", { debug: true, include: ["scenes/picture.png", "scenes/lossless.webp", "scenes/opaque.webp"] }),
  "/tools/levels/": build("scripts/browser/levels.ts", { debug: true }),
  "/tools/leaving/": build("scripts/browser/leaving.ts", { debug: true }),
  "/tools/words/": build(HUNT, { debug: true, words: join(root, "scripts/browser/words.json") }),
  "/tools/replay/": build("scripts/browser/replay.ts", { debug: true }),
};
/** Still pictures. Each is compared with the native window. */
const SCENES = ["basics", "pictures", "frames", "masks", "materials", "meshes", "targets", "effects", "sdf", "gi", "lights", "space-light", "mist", "shapes"];
for (const name of SCENES) builds[`/scenes/${name}/`] = build(`scripts/browser/scenes/${name}.ts`, { debug: true });
const server = await serve(builds);
const browser = await launch([...SOFTWARE_GPU, "--autoplay-policy=document-user-activation-required"]);
const agent = (question) => `__arcaneAgent.${question}`;
/**
 * Watch for something short, such as a jump, from now on and in every frame. Call what it returns to wait for it. Asking
 * from here now and then is not enough: on a computer that stands still for a second, the jump is over by the next question.
 */
async function watch(page, condition) {
  await page.evaluate(`(() => {
    globalThis.seen = false;
    const look = () => { seen ||= !!(${condition}); if (!seen) requestAnimationFrame(look); };
    look();
  })()`);
  return (what) => page.until("seen", what);
}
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

  // A whole room takes minutes on the CPU: demos/museum-cat/tools/night.ts
  async "the museum cat begins its first room on a phone, and follows the thumb"() {
    const { menuLayout, touchLayout } = await import("../demos/museum-cat/src/layout.ts");
    const size = { width: 390, height: 844 };
    const page = await open("/tools/cat/", { ...size, touch: true });
    const [play] = menuLayout("title", 3, size).items;
    await page.tap(Math.round(play.x + play.w / 2), Math.round(play.y + play.h / 2));
    await page.until(agent("inspect('clock')"), "the first tick of the room", 90);
    const start = await page.evaluate(agent("inspect('cat')"));
    const { stick } = touchLayout(size);
    const thumb = (x) => ({ id: 1, x: Math.round(x), y: Math.round(stick.y) });
    await page.touches("touchStart", [thumb(stick.x)]);
    await page.touches("touchMove", [thumb(stick.x + stick.r)]);
    await page.until(agent(`inspect('cat').x > ${start.x + 20}`), "a cat that walks to the right", 90);
    await page.touches("touchEnd", []);
    assert.equal(await page.evaluate(agent("inspect('level')")), "first-vase");
    if (pictures) writeFileSync(join(pictures, "museum-cat.png"), await page.screenshot());
    await closeClean(page);
  },
  async "a new project is built with its own files and played"() {
    const folder = mkdtempSync(join(tmpdir(), "arcane-project-"));
    try {
      // As a user would: with an image in assets/, and the command of the project. --debug lets us look inside
      const project = newProject(join(folder, "game"));
      cpSync(join(root, "scripts/browser/scenes/soft.png"), join(project, "src/assets/soft.png"));
      const source = readFileSync(join(project, "src/visual.ts"), "utf8");
      assert.match(source, /game\.onFrame\(\(ctx\) => \{/);
      writeFileSync(join(project, "src/visual.ts"), `import { drawSprite, loadTexture } from "@arcane/runtime/rendering";
const soft = loadTexture("assets/soft.png");
${source.replace("game.onFrame((ctx) => {", "$&\n  drawSprite({ textureId: soft, x: 0, y: 0, w: 64, h: 64, layer: 1000, screenSpace: true });")}`);
      const built = spawnSync(process.execPath, [join(root, "runtime/browser/build.mjs"), "src/visual.ts", "--out", "dist/web", "--debug"], { cwd: project, encoding: "utf8" });
      assert.equal(built.status, 0, built.stderr);
      const out = join(project, "dist/web");
      const paths = globSync("**/*", { cwd: out }).map(slashes).filter((path) => statSync(join(out, path)).isFile());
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

  async "a loading screen is told what is there, and which file is not"() {
    const page = await open("/tools/loading/");
    const told = JSON.parse(await page.until(`(() => { const told = ${agent("inspect('told')")}; return told.at(-1)?.progress === 1 && JSON.stringify(told); })()`, "the pictures"));
    assert.deepEqual(told[0], { progress: 0, loaded: 0, failed: [] });
    for (const { progress, loaded, failed } of told) assert.equal(progress * 4, loaded + failed.length);
    assert.deepEqual(told.at(-1), { progress: 1, loaded: 3, failed: ["scenes/gone.webp"] });
    await page.frames(3);
    const { at } = picture(await page.screenshot());
    assert.deepEqual([at(62, 6), at(332, 32)], [at(162, 6), [255, 0, 255]], "without loss, both formats look the same, and what is missing is pink");
    assert.ok(at(62, 6)[0] > 200, `${at(62, 6)}`);
    const problems = await page.evaluate("__arcanePage.problems");
    assert.equal(problems.length, 1);
    assert.match(problems[0], /gone\.webp/);
    await page.close();
    // The one file that this check wanted to be missing
    assert.deepEqual(server.missing.splice(0).map((path) => path.split("/files/")[1]), ["scenes/gone.webp"]);
    return `${told.length} frames, progress ${[...new Set(told.map(({ progress }) => progress))].join(", ")}`;
  },

  async "twelve levels take no more memory than two"() {
    const page = await browser.open();
    // How many pictures of this size there are. Nothing else in the game has it
    await page.call("Page.addScriptToEvaluateOnNewDocument", { source: `
      window.pictures = { made: 0, there: 0 };
      const create = GPUDevice.prototype.createTexture;
      GPUDevice.prototype.createTexture = function (what) {
        const texture = create.call(this, what);
        if (what.size[0] === 64 && what.size[1] === 64) {
          pictures.made++; pictures.there++;
          const destroy = texture.destroy;
          texture.destroy = () => { pictures.there--; destroy.call(texture); };
        }
        return texture;
      };` });
    builds["/tools/levels/"].get("index.html");
    await page.go(`${server.url}/tools/levels/`);
    await page.until(`window.__arcaneAgent && ${agent("inspect('level')")} === 12`, "the last level");
    await page.frames(5);
    // What both levels use stays, and the other picture is loaded again for each level
    assert.deepEqual(await page.evaluate("pictures"), { made: 14, there: 2 });
    await closeClean(page);
  },

  async "a field of the page gets its keys, and the game does not"() {
    const page = await open("/tools/hunt/");
    const hero = () => page.evaluate(agent("inspect('hero')"));
    const before = await hero();
    await page.evaluate("void document.body.append(Object.assign(document.createElement('textarea'), { id: 'field' }))");
    await page.evaluate("document.querySelector('#field').focus()");
    for (const key of ["a", " ", "'", "/", "b", "c"]) await page.key(key, { code: key === " " ? "Space" : `Key${key}` });
    // Without this number a browser does not delete
    for (const type of ["rawKeyDown", "keyUp"]) await page.call("Input.dispatchKeyEvent", { type, key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
    await page.key("ArrowUp");
    await page.frames(2);
    assert.equal(await page.evaluate("document.querySelector('#field').value"), "a '/b");
    assert.deepEqual(await hero(), before);
    await page.evaluate("document.querySelector('#field').blur()");
    await page.key("ArrowUp");
    await page.frames(2);
    assert.notDeepEqual(await hero(), before);
    await closeClean(page);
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
    const page = await open("/tools/breakout/");
    const paddle = agent("inspect('paddleX')");
    const start = await page.evaluate(paddle);
    await page.key("ArrowLeft", { frames: 10 });
    await page.frames(2);
    const left = await page.evaluate(paddle);
    assert.ok(left < start - 20, `the paddle went from ${start} to ${left}`);
    await page.frames(5);
    assert.equal(await page.evaluate(paddle), left, "the key is still down");

    // On a game without buttons, whose picture fills the page
    const plain = await open("/tools/sprites/", { touch: true });
    const touches = "__arcanePage.host.readFrame().touches";
    await plain.touches("touchStart", [{ x: 100, y: 200, id: 1 }, { x: 300, y: 50, id: 2 }]);
    assert.deepEqual(await plain.evaluate(touches), [{ id: 1, x: 100, y: 200 }, { id: 2, x: 300, y: 50 }]);
    await plain.touches("touchMove", [{ x: 110, y: 210, id: 1 }, { x: 300, y: 50, id: 2 }]);
    assert.deepEqual(await plain.evaluate(touches), [{ id: 1, x: 110, y: 210 }, { id: 2, x: 300, y: 50 }]);
    await plain.touches("touchEnd", []);
    assert.deepEqual(await plain.evaluate(touches), []);
    await closeClean(plain);

    await page.resize(500, 700, 2);
    await page.frames(3);
    // It has room for 800 by 600 at any size, so the picture is five eighths as large
    assert.deepEqual(await page.evaluate("__arcanePage.host.readFrame().viewport"), { width: 800, height: 1120, scale: 1.25 });
    assert.deepEqual(await page.evaluate("[document.querySelector('canvas').width, document.querySelector('canvas').height]"), [1000, 1400]);
    // The counter in the top right corner moves with the edge
    const { at } = picture(await page.screenshot());
    const lit = [];
    for (let x = 700; x < 1000; x++) for (let y = 12; y < 32; y++) if (at(x, y)[2] > 200) lit.push(x);
    assert.ok(Math.min(...lit) >= 848 && Math.min(...lit) < 862, `the counter starts at ${Math.min(...lit)}`);
    await closeClean(page);
  },

  async "buttons on the screen hold their keys, also two at once, until the finger leaves them"() {
    const page = await open("/tools/platformer/", { width: 390, height: 844, touch: true });
    const frame = "(({ keysDown, touches, mouse }) => ({ keysDown, touches, mouse: mouse.pressed }))(__arcanePage.host.readFrame())";
    const player = agent("inspect('player')");
    await page.until(`${player}.onGround`, "the player to land");
    const boxes = "[document.querySelector('canvas'), ...document.querySelectorAll('nav button')].map((e) => e.getBoundingClientRect().toJSON())";
    const keys = async () => (await page.evaluate(frame)).keysDown;
    const middle = async (key) => {
      const { x, y, width, height } = await page.evaluate(`document.querySelector('nav button[data-key="${key}"]').getBoundingClientRect().toJSON()`);
      return { x: x + width / 2, y: y + height / 2 };
    };
    // The notch and the line at the bottom of a phone
    await page.call("Emulation.setSafeAreaInsetsOverride", { insets: { top: 47, bottom: 34 } });
    await page.frames(2);
    const inside = await page.evaluate(boxes);
    assert.equal(inside[0].top, 47);
    assert.ok(inside.slice(1).every(({ bottom }) => bottom <= 844 - 34), "under the line at the bottom");
    await page.call("Emulation.setSafeAreaInsetsOverride", { insets: {} });
    // Upright, sideways and small: large enough for a finger, on the screen, and beside the picture
    for (const [width, height] of [[844, 390], [320, 568], [390, 844]]) {
      await page.resize(width, height);
      await page.frames(2);
      const [canvas, ...buttons] = await page.evaluate(boxes);
      assert.equal(buttons.length, 4);
      for (const box of buttons) {
        assert.ok(box.width >= 44 && box.height >= 44, `${box.width} x ${box.height}`);
        assert.ok(box.left >= 0 && box.top >= 0 && box.right <= width && box.bottom <= height, `outside of ${width} x ${height}`);
        assert.ok(box.left >= canvas.right || box.right <= canvas.left || box.top >= canvas.bottom, "over the picture");
      }
    }

    const right = { ...await middle("d"), id: 1 };
    const jump = { ...await middle("Space"), id: 2 };
    const start = await page.evaluate(player);
    const flight = await watch(page, `(({ x, y }) => x > ${start.x} + 5 && y < ${start.y} - 5)(${player})`);
    await page.touches("touchStart", [right]);
    await page.frames(3);
    await page.touches("touchStart", [right, jump]);
    await flight("a jump to the right");
    // The game sees keys, and neither a finger nor a mouse. Only now, because this takes the presses of a frame away
    assert.deepEqual(await page.evaluate(frame), { keysDown: ["d", "Space"], touches: [], mouse: [] });

    // The thumb slides from a button onto the picture. It is released, and stays so when the thumb comes back
    // Browsers hand moves over with the next frame
    const slide = async (points) => {
      await page.touches("touchMove", points);
      await page.frames(2);
    };
    const away = { ...jump, y: 200 };
    await slide([right, away]);
    assert.deepEqual(await keys(), ["d"]);
    await slide([right, jump]);
    assert.deepEqual(await keys(), ["d"]);
    // On the cross it changes the direction, and comes back
    const left = { ...await middle("a"), id: 1 };
    await slide([left, jump]);
    assert.deepEqual(await keys(), ["a"]);
    await slide([{ ...left, y: 300 }, jump]);
    assert.deepEqual(await keys(), []);
    await slide([right, jump]);
    assert.deepEqual(await keys(), ["d"]);
    // A page that is no longer in front would never hear of the release
    await page.evaluate("void window.dispatchEvent(new Event('blur'))");
    await slide([left, jump]);
    assert.deepEqual(await keys(), []);
    assert.equal(await page.evaluate("document.querySelectorAll('.held').length"), 0);
    await page.touches("touchEnd", []);
    await closeClean(page);

    // No buttons where nobody touches the screen, or where the game has none
    const desk = await open("/tools/platformer/");
    const visible = "[...document.querySelectorAll('nav button')].filter((e) => e.checkVisibility()).length";
    assert.equal(await desk.evaluate(visible), 0);
    await closeClean(desk);
    const plain = await open("/tools/sprites/", { width: 390, height: 844, touch: true });
    assert.deepEqual(await plain.evaluate("[document.querySelectorAll('nav button').length, document.querySelector('canvas').clientHeight]"), [0, 844]);
    await closeClean(plain);
  },

  async "a debug build starts with what its address says, and names what the game does not know"() {
    const playerIn = async (query) => {
      const page = await browser.open();
      await page.go(`${server.url}/tools/roguelike/${query}`);
      await page.until(READY, `the first frame with ${query}`);
      const [at, problems] = [await page.evaluate(agent("inspect('player.pos')")), await page.evaluate("__arcanePage.problems")];
      await page.close();
      return { at, problems };
    };
    // The middle of the first room, as `arcane describe --set dungeon=7` says it
    assert.deepEqual(await playerIn(""), { at: { x: 4, y: 4 }, problems: [] });
    assert.deepEqual(await playerIn("?dungeon=7"), { at: { x: 3, y: 4 }, problems: [] });
    assert.deepEqual(await playerIn("?dungen=7"), { at: { x: 4, y: 4 }, problems: ['The game has no start option "dungen". It has dungeon'] });
  },

  async "a stick on the screen comes to the thumb, and is pushed gently or all the way"() {
    const page = await open("/tools/stick/", { width: 390, height: 844, touch: true });
    const area = () => page.evaluate("document.querySelector('#stick').getBoundingClientRect().toJSON()");
    const seen = async () => { await page.frames(3); return page.evaluate("({ ...seen })"); };
    for (const [width, height] of [[844, 390], [320, 568], [390, 844]]) {
      await page.resize(width, height);
      await page.frames(2);
      const box = await area();
      const others = await page.evaluate("[document.querySelector('canvas'), ...document.querySelectorAll('#buttons button')].map((e) => e.getBoundingClientRect().toJSON())");
      assert.ok(box.left >= 0 && box.right <= width && box.bottom <= height && box.width >= 112 && box.height >= 168, JSON.stringify(box));
      for (const other of others) assert.ok(other.left >= box.right || other.right <= box.left || other.bottom <= box.top || other.top >= box.bottom, `over something on ${width} x ${height}`);
    }
    const { left, top } = await area();
    const at = (x, y, id = 1) => ({ x: left + x, y: top + y, id });
    const rest = { right: 0, down: 0, isRight: false, jumps: false, pad: false };
    const slide = async (...points) => { await page.touches("touchMove", points); return seen(); };

    // Not in the middle, and nothing happens until the thumb moves
    await page.touches("touchStart", [at(70, 90)]);
    assert.deepEqual(await seen(), rest);
    const near = (is, right, down) => assert.ok(Math.abs(is.right - right) < 0.03 && Math.abs(is.down - down) < 0.03, JSON.stringify(is));
    const gentle = await slide(at(84, 90));
    near(gentle, 0.25, 0);
    assert.equal(gentle.isRight, false);
    assert.equal((await slide(at(126, 90))).right, 1);
    // A second finger on it changes nothing, and one on a button counts beside it
    await page.touches("touchStart", [at(126, 90), at(20, 20, 2)]);
    assert.equal((await seen()).right, 1);
    await page.touches("touchEnd", []);
    await page.touches("touchStart", [at(70, 90)]);
    await slide(at(126, 90));
    const button = await page.evaluate(`document.querySelector('#buttons button[data-key="j"]').getBoundingClientRect().toJSON()`);
    const jump = { x: button.x + button.width / 2, y: button.y + button.height / 2, id: 3 };
    await page.touches("touchStart", [at(126, 90), jump]);
    const both = await seen();
    assert.deepEqual([both.right, both.isRight, both.jumps], [1, true, true]);
    // Out of its area it still holds, and turns around at once
    near(await slide(at(70, -300), jump), 0, -1);
    near(await slide(at(70, -200), jump), 0, 0.49);
    await page.touches("touchEnd", []);
    assert.deepEqual(await seen(), rest);
    // A page that is no longer in front would never hear of the release
    await page.touches("touchStart", [at(60, 90)]);
    assert.equal((await slide(at(10, 90))).right, -0.893);
    await page.evaluate("void window.dispatchEvent(new Event('blur'))");
    assert.deepEqual(await slide(at(5, 90)), rest);
    await page.touches("touchEnd", []);
    await closeClean(page);
  },

  async "a game knows a phone while it loads, a touch screen from the first touch on, and whether to move less"() {
    const seen = "window.seen";
    const phone = await open("/tools/device/", { width: 390, height: 844, touch: true });
    assert.deepEqual(await phone.evaluate(seen), ["touch true, reduced motion false"]);
    // What is beside the picture has the color of the game too
    const around = "getComputedStyle(document.documentElement).backgroundColor";
    const lit = "[...document.querySelectorAll('nav button.lit')].map((button) => button.textContent)";
    assert.deepEqual([await phone.evaluate(around), await phone.evaluate(lit)], ["rgb(200, 100, 50)", []]);
    // A setting of the system, which can change while the game runs
    await phone.call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await phone.until(`${seen}.length === 2`, "less motion");
    assert.equal((await phone.evaluate(seen))[1], "touch true, reduced motion true");
    assert.deepEqual([await phone.evaluate(around), await phone.evaluate(lit)], ["rgb(10, 20, 30)", ["Paw"]]);
    await closeClean(phone);

    const laptop = await open("/tools/device/");
    await laptop.evaluate("void document.querySelector('canvas').dispatchEvent(new TouchEvent('touchstart', { bubbles: true }))");
    await laptop.until(`${seen}.length === 2`, "the first touch");
    assert.deepEqual(await laptop.evaluate(seen), ["touch false, reduced motion false", "touch true, reduced motion false"]);
    await closeClean(laptop);
  },

  async "a key of the game fills the whole screen, and the same key leaves it"() {
    const page = await open("/tools/device/");
    for (const whole of [true, false]) {
      await page.key("f");
      await page.until(`window.wholeScreen === ${whole} && !!document.fullscreenElement === ${whole}`, `the whole screen: ${whole}`);
    }
    await closeClean(page);
  },

  async "a game gets one last frame when the page is hidden or closed, and can still save in it"() {
    const page = await open("/tools/leaving/");
    const saved = () => page.evaluate(`JSON.parse(localStorage.getItem("arcane:/tools/leaving/:left"))`);
    await page.call("Input.dispatchKeyEvent", { type: "keyDown", key: "a", code: "KeyA", text: "a" });
    await page.frames(3);
    assert.equal(await saved(), null);
    // Another tab in front of this one. It hides a page, and that page gets no more frames
    const other = await browser.open();
    await other.call("Page.bringToFront");
    await page.until("document.hidden", "the page to be hidden");
    assert.deepEqual(await saved(), { left: 1, dt: 0, held: false });
    await page.evaluate("void window.dispatchEvent(new Event('pagehide'))");
    assert.equal((await saved()).left, 1, "a page that is hidden and then closed has left once");
    await page.call("Page.bringToFront");
    await page.until("!document.hidden", "the page to come back");
    await page.frames(3);
    // To another page. It has the same storage
    await page.go(`${server.url}/tools/hunt/`);
    assert.equal((await saved()).left, 2);
    await other.close();
    await page.close();
  },

  async "play.mjs plays a build frame by frame, with the same result as in Node"() {
    await import("../demos/gamepad-platformer/gamepad-platformer.ts");
    const node = globalThis.__arcaneAgent;
    // Which keys are held for how many frames: land, run, jump on, turn around
    const game = [[[], 60], [["d"], 25], [["d", "Space"], 20], [["d"], 40], [[], 5], [["a"], 30], [["Space"], 3], [[], 60]];
    const page = await openPage(builds["/tools/platformer/"], { size: "upright" });
    const buttons = await page.evaluate(`Object.fromEntries([...document.querySelectorAll("nav button")].map((button) => {
      const { x, y, width, height } = button.getBoundingClientRect(); return [button.dataset.key, { x: x + width / 2, y: y + height / 2 }]; }))`);
    await page.stopClock();
    const state = () => page.evaluate(agent("inspect('player')"));
    // The page has played some frames before its clock stopped. From here on both start again
    await page.evaluate("void __arcaneAgent.rewind()");
    node.rewind();
    const places = new Set();
    for (const [keys, frames] of game) {
      await page.play({ touches: keys.map((key) => ({ id: key.charCodeAt(0), ...buttons[key] })), frames });
      for (let i = 0; i < frames; i++) playFrame({ dt: FRAME / 1000, keysDown: keys, keysPressed: i === 0 ? keys : [] });
      assert.deepEqual(await state(), node.inspect("player"), `after ${frames} frames with ${keys.join(" and ") || "nothing"}`);
      places.add(JSON.stringify(await state()));
    }
    assert.ok(places.size > 5, "it moved");
    const pictures = [];
    const printed = [];
    await playSteps(page, ["here", { frames: 2 }, { key: "a", for: 0.5 }, { print: "document.title" }, { reload: true }, "again"],
      { take: (name, png) => pictures.push([name, decodePng(png).width]), print: (value) => printed.push(value) });
    assert.deepEqual([pictures, printed], [[["here", 780], ["again", 780]], ["Pad"]]);
    await assert.rejects(playSteps(page, [{ jump: 1 }], {}), /Nobody knows the step \{"jump":1\}\. There are tap, hold/);
    await page.close();
    assert.deepEqual(page.problems, []);
  },

  async "a game can be installed on a home screen"() {
    const page = await open("/tools/platformer/");
    const { errors, url, data } = await page.call("Page.getAppManifest");
    assert.deepEqual(errors, []);
    const { name, start_url } = JSON.parse(data);
    assert.deepEqual([name, new URL(start_url, url).pathname], ["Pad", "/tools/platformer/"]);
    // Every reason that Chromium has against it
    assert.deepEqual((await page.call("Page.getInstallabilityErrors")).installabilityErrors, []);
    await closeClean(page);
  },

  async "a gamepad plays"() {
    const page = await open("/tools/platformer/");
    await page.evaluate(`void (window.pad = { id: "Test Pad (STANDARD GAMEPAD Vendor: 0000 Product: 0000)", connected: true, mapping: "standard",
      axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) },
      navigator.getGamepads = () => [null, window.pad])`);
    const player = agent("inspect('player')");
    await page.until(`${player}.onGround`, "the player to land");
    const start = await page.evaluate(player);
    await page.evaluate("void (window.pad.axes[0] = -1)");
    await page.until(`${player}.x < ${start.x} - 5`, "a step to the left");
    const flight = await watch(page, `${player}.vy < 0 && ${player}.y < ${start.y} - 5`);
    await page.evaluate("void (window.pad.axes[0] = 0, window.pad.buttons[0] = { pressed: true, value: 1 })");
    await flight("a jump");
    // A frame that must not read gamepads plays on without them
    await page.evaluate("void (navigator.getGamepads = () => { throw new Error('denied'); })");
    await page.frames(2);
    assert.equal(await page.evaluate("__arcanePage.host.readFrame().gamepad.count"), 0);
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
    const sound = await watch(page, "__arcanePage.audio.playing === 1");
    await page.key(" ", { code: "Space" });
    await sound("the jump sound to start");
    await page.until("__arcanePage.audio.playing === 0", "the jump sound to end");
    await closeClean(page);
  },

  async "shapes have smooth edges and no seams, on screens with one and with two pixels for each one"() {
    const page = await open("/scenes/shapes/");
    const notes = [];
    for (const ratio of [1, 2]) {
      await page.resize(800, 600, ratio);
      await page.frames(3);
      const { at } = picture(await page.screenshot());
      /** Every color in a part of the picture, from units, with the number of its pixels. */
      const colors = ([x0, y0, x1, y1], inside = () => true) => {
        const found = new Map();
        for (let y = y0 * ratio; y < y1 * ratio; y++) for (let x = x0 * ratio; x < x1 * ratio; x++) {
          if (inside((x + 0.5) / ratio, (y + 0.5) / ratio)) found.set(at(x, y).join(), (found.get(at(x, y).join()) ?? 0) + 1);
        }
        return found;
      };
      // Half of the light is 188. Inside, nothing shows where the halves of a disc and the triangles of a line meet
      const only = (what, found, value) => assert.deepEqual([...found.keys()], [`${value},${value},${value}`], `${what}, ratio ${ratio}`);
      only("two halves", colors([10, 10, 110, 110], (x, y) => Math.hypot(x - 60, y - 60) < 48), 255);
      only("two halves with opacity 0.5", colors([130, 10, 230, 110], (x, y) => Math.hypot(x - 180, y - 60) < 48), 188);
      // It goes along (3, 2) through (320, 60)
      only("a line with opacity 0.5", colors([290, 30, 350, 90], (x, y) => Math.abs((x - 320) * 2 - (y - 60) * 3) / Math.sqrt(13) < 8), 188);
      const edge = colors([415, 5, 525, 115]);
      const between = [...edge].filter(([color]) => color !== "0,0,0" && color !== "255,255,255").reduce((sum, [, count]) => sum + count, 0);
      // Its sides are 298 units long, and one of them crosses at least so many rows or columns
      assert.ok(between > 200 * ratio, `${between} pixels of the triangle are between the two colors, ratio ${ratio}`);
      assert.ok(edge.size >= 5, `${edge.size} colors`);
      const box = colors([555, 5, 645, 115]);
      assert.deepEqual([box.size, box.get("255,255,255")], [2, 80 * 100 * ratio ** 2], `the rectangle, ratio ${ratio}`);
      notes.push(`${between} pixels between the two colors with ratio ${ratio}`);
    }
    await closeClean(page);
    return notes.join(", ");
  },

  async "what a browser cannot show is said"() {
    const page = await open("/tools/unknown/");
    await page.evaluate("void window.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: { mapping: '' } }))");
    const said = await page.evaluate("__arcanePage.unsupported.map(({ feature }) => feature)");
    assert.deepEqual(said.sort(), ["a gamepad without the standard mapping", 'the effect "glitter"']);
    for (const feature of said) assert.ok(page.log.some((line) => line.startsWith(`warning: [arcane] Not supported in a browser: ${feature}.`)), feature);
    await closeClean(page);

    const bare = await launch();
    try {
      const page = await bare.open();
      // A computer with a GPU has WebGPU also without switches
      await page.call("Page.addScriptToEvaluateOnNewDocument", { source: "GPU.prototype.requestAdapter = async () => null;" });
      await page.go(`${server.url}/games/hunt/`);
      const text = await page.until("!document.querySelector('#message').hidden && document.querySelector('#message').innerText");
      assert.match(text, /needs WebGPU/);
    } finally {
      await bare.close();
    }
  },

  async "the page says why it cannot start in the language of the player, or of the game"() {
    const noDevice = "GPU.prototype.requestAdapter = async () => null;";
    const reads = (...languages) => `Object.defineProperty(navigator, "languages", { get: () => ${JSON.stringify(languages)} });`;
    const told = async (source) => {
      const page = await browser.open();
      await page.call("Page.addScriptToEvaluateOnNewDocument", { source });
      await page.go(`${server.url}/tools/words/`);
      const text = await page.until("!document.querySelector('#message').hidden && document.querySelector('#message').innerText", "the message");
      const said = [await page.evaluate("document.documentElement.lang"), text, await page.evaluate("document.querySelector('nav').getAttribute('aria-label')")];
      await page.close();
      return said;
    };
    const portuguese = "Este jogo precisa de WebGPU, e este browser não encontrou nenhuma placa gráfica para ele.";
    assert.deepEqual(await told(noDevice + reads("pt-PT", "en")), ["pt", portuguese, "Comandos"]);
    assert.deepEqual(await told(noDevice + reads("de", "en")), ["en", "This game needs WebGPU, and this browser found no graphics device for it.", "Controls"]);
    // The game chooses while the page waits, as one does whose player changes the language
    const later = "GPU.prototype.requestAdapter = async () => { document.documentElement.lang = 'pt-PT'; return null; };";
    assert.equal((await told(later + reads("en")))[1], portuguese);
  },

  async "a browser that does not answer whether it has a graphics device leaves no blank page"() {
    // As a Chromium without a graphics card does. This one answers after a while
    const page = await browser.open();
    await page.call("Page.addScriptToEvaluateOnNewDocument", { source: `
      const ask = GPU.prototype.requestAdapter;
      GPU.prototype.requestAdapter = async function () { await new Promise((done) => { window.answer = done; }); return ask.call(this); };` });
    await page.go(`${server.url}/tools/hunt/`);
    const hidden = "document.querySelector('#message').hidden";
    const text = await page.until(`!${hidden} && document.querySelector('#message').innerText`, "the page to say what it waits for", 15);
    assert.match(text, /not said yet whether it has a graphics device/);
    await page.evaluate("answer()");
    await page.until(READY, "the first frame after a late answer");
    assert.equal(await page.evaluate(hidden), true);
    await closeClean(page);
  },

  "whole games are the same as in Node, tick by tick": () => replayGames("/tools/replay/"),
};

/** Recordings of Node, on the page at this path. */
async function replayGames(path) {
  const page = await open(path);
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
}

/** Where to write the pictures that are compared, to look at them. */
const pictures = process.env.ARCANE_PICTURES;
const native = {};
/** Pixels of a picture of a window for each unit of the game: 2 on a Retina screen. The page is opened with the same. */
const scaleOf = (png) => decodePng(png).width / 800;
/** Two drivers may cover pixels on the edges of shapes differently. `rows` are those to compare, from and to, in units of the game. */
function compare(name, shot, expected, rows = [0, 600]) {
  if (pictures) for (const [host, png] of [["browser", shot], ["native", expected]]) writeFileSync(join(pictures, `${name}-${host}.png`), png);
  const [mine, theirs, scale] = [picture(shot), picture(expected), scaleOf(expected)];
  assert.deepEqual([mine.width, mine.height, theirs.width, theirs.height], [800, 600, 800, 600].map((size) => size * scale));
  const [from, to] = rows.map((row) => row * scale);
  let [far, most] = [0, 0];
  for (let y = from; y < to; y++) for (let x = 0; x < theirs.width; x++) {
    const [a, b] = [mine.at(x, y), theirs.at(x, y)];
    const apart = Math.max(...a.map((value, i) => Math.abs(value - b[i])));
    most = Math.max(most, apart);
    if (apart > 8) far++;
  }
  const all = theirs.width * (to - from);
  assert.ok(far < all * 0.002, `${far} pixels differ by more than 8 of 255, the most by ${most}`);
  return `${far} of ${all} pixels differ by more than 8 of 255, the most by ${most}`;
}
native["whole games are the same as in Node from one script"] = async () => {
  const out = mkdtempSync(join(tmpdir(), "one-script-"));
  try {
    const { status, stderr } = spawnSync(binary, ["web", "scripts/browser/replay.ts", "--one-script", "--debug", "--out", join(out, "web")], { cwd: root, encoding: "utf8" });
    assert.equal(status, 0, stderr);
    const files = new Map(globSync("**/*.*", { cwd: join(out, "web") }).map((path) => [slashes(path), readFileSync(join(out, "web", path))]));
    assert.deepEqual([...files.keys()].sort(), ["index.html", "main.js", "manifest.json"]);
    builds["/one/"] = files;
    return await replayGames("/one/");
  } finally {
    rmSync(out, { recursive: true });
  }
};
for (const name of SCENES) native[`${name} looks like in the native window`] = async () => {
  const window = await openWindow(join(root, `scripts/browser/scenes/${name}.ts`));
  let image = "", before;
  try {
    // Until nothing changes any more: its images have to arrive, and mist moves for 12 frames
    do [before, image] = [image, (await window.call("capture_frame")).image];
    while (image !== before);
  } finally {
    window.close();
  }
  const expected = Buffer.from(image, "base64");
  const page = await open(`/scenes/${name}/`, { scale: scaleOf(expected) });
  await page.frames(16); // For the same reasons
  const shot = await page.screenshot();
  await closeClean(page);
  return compare(name, shot, expected);
};
native["the gatehouse in its light looks like in the native window"] = async () => {
  const LIGHTS = ["off", "rays", "floors"];
  const keysFor = (light) => light === "off" ? [] : ["t"];
  /** Without the texts, whose edges alone would be more than the tolerance. */
  const building = [125, 485];
  // One after the other: both draw on the CPU, and a window did not get enough of it beside a page.
  // The mouse is in a corner in both, because the way to it is drawn
  const window = await openWindow(join(root, GATEHOUSE));
  const expected = {};
  try {
    for (const light of LIGHTS) {
      const { image } = await window.call("play_frames", { steps: [{ keys: keysFor(light), frames: 1, mouse: { x: 1, y: 1 } }, { frames: 1 }], capture: true });
      expected[light] = Buffer.from(image, "base64");
    }
  } finally {
    window.close();
  }
  const page = await open("/tools/gatehouse/", { scale: scaleOf(expected.off) });
  await page.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 });
  const notes = [];
  for (const light of LIGHTS) {
    for (const key of keysFor(light)) await page.key(key);
    await page.frames(3);
    notes.push(`${light}: ${compare(`gatehouse-${light}`, await page.screenshot(), expected[light], building)}`);
  }
  await closeClean(page);
  return notes.join("\n      ");
};

/** Demos that players cannot get, and the reason that the build gives. docs/browser.md names them. */
const NOT_BUILT = {
  "demos/roguelike/encounter-visual.ts": /--debug/,
};
const demos = {};
// As scripts/smoke-demos.mjs finds them
const entries = globSync("demos/**/*.ts", { cwd: root }).map(slashes).filter((path) => !path.endsWith(".test.ts")
  && /^\s*(\w+\.)?(onFrame|startSceneManager)\(/m.test(readFileSync(join(root, path), "utf8"))).sort();
for (const entry of entries) demos[entry] = async () => {
  const refused = NOT_BUILT[entry];
  const publicBuild = build(entry);
  if (refused) assert.throws(() => publicBuild.get("index.html"), refused);
  else publicBuild.get("index.html");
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
