// Node 24. Play the two-storey encounter everywhere and compare every turn with the headless rules.
//
//   node scripts/check-two-storey.mjs                    every route through the agent of the entry file, headless
//   node scripts/check-two-storey.mjs --window           the same in a native window, with captures. Needs ARCANE_BIN and xvfb-run
//   node scripts/check-two-storey.mjs --browser          the same in Chromium, with keys, on a phone with its buttons alone, and with captures
//   node scripts/check-two-storey.mjs --out <folder>     where captures and traces go. Default: target/two-storey
//   node scripts/check-two-storey.mjs --keep             write history/revision-<n>.json once, before the rules change
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { encounter } from "../demos/two-storey-encounter/encounter.ts";
import { record, traceLine, traceOf } from "../demos/two-storey-encounter/evidence.ts";
import { keyFor, routes } from "../demos/two-storey-encounter/routes.ts";
import { openSaves, saveRules } from "../demos/two-storey-encounter/saves.ts";
import { createMemoryStorage } from "../runtime/persistence/index.ts";
import { encodeRecording, seek } from "../runtime/sim/index.ts";
import { playFrame } from "../runtime/testing/index.ts";
import { openWindow, root } from "./agent/window.mjs";
import { findChrome, launch, serve, SOFTWARE_GPU } from "../runtime/browser/chrome.mjs";
import { buildBrowser } from "../runtime/browser/build.mjs";

const { values: options } = parseArgs({ options: {
  window: { type: "boolean" }, browser: { type: "boolean" }, keep: { type: "boolean" }, out: { type: "string" },
} });
const out = resolve(options.out ?? join(root, "target/two-storey"));
mkdirSync(out, { recursive: true });
const ENTRY = "demos/two-storey-encounter/encounter-visual.ts";

/** Turns of a route after which a save is kept: on the stairs, in the middle of both fights, and with a broken floor. */
const SAVES = [["fight", 6], ["fight", 11], ["shield", 12], ["trick", 28]];

/** The world after some turns of a route. */
const worldAfter = (route, turns) => seek(encounter, record(routes[route]), turns);

/** What an old version of the game leaves behind. It is written once and never again, so that later rules meet the real thing. */
function keep() {
  const file = join(root, `demos/two-storey-encounter/history/revision-${encounter.revision}.json`);
  if (existsSync(file)) throw new Error(`${file} exists. Raise the revision of the rules, or it would no longer be what that revision did`);
  const played = Object.entries(routes).map(([name, actions]) => [name, { recording: encodeRecording(record(actions)), trace: traceOf(actions) }]);
  const saves = SAVES.map(([route, turns]) => {
    const storage = createMemoryStorage();
    const store = openSaves(storage);
    const saved = store.save(worldAfter(route, turns), { label: `${route}, turn ${turns}` });
    assert.ok(saved.ok, saved.message);
    return { route, turns, text: store.readRaw() };
  });
  writeFileSync(file, `${JSON.stringify({ revision: encounter.revision, saveVersion: saveRules.version, routes: Object.fromEntries(played), saves }, null, 1)}\n`);
  console.log(`Wrote ${file}`);
}

/** Turns that show something: the start, the guard, the bat, the broken floor, the dazed guard and each end. */
const PICTURES = { fight: [0, 9, 11, 19], shield: [20], trick: [18, 26, 27, 32, 36], defeat: [11] };
const SAVE_AT = 10;

/** Play every route and compare each turn. `play` does an action as a player or an agent does it, and returns the world. */
async function compare(where, { restart, act, world, save, load, picture }) {
  const traces = {};
  for (const [name, actions] of Object.entries(routes)) {
    const expected = traceOf(actions);
    await restart();
    const lines = [traceLine(await world())];
    const shoot = async (turn) => { if (picture && PICTURES[name].includes(turn)) writeFileSync(join(out, `${where}-${name}-${turn}.png`), await picture()); };
    await shoot(0);
    for (const [i, action] of actions.entries()) {
      await act(action, (await world()).state);
      lines.push(traceLine(await world()));
      await shoot(i + 1);
      if (i + 1 !== SAVE_AT || !save) continue;
      // Save in the middle, start over, load, and go on
      await save();
      await restart();
      assert.equal(traceLine(await world()), expected[0]);
      await load();
      assert.equal(traceLine(await world()), expected[SAVE_AT], `${where}, ${name}: the save has another world`);
    }
    assert.deepEqual(lines, expected, `${where}, ${name}`);
    traces[name] = lines;
    console.log(`ok    ${where}: ${name}, ${actions.length} turns${save ? `, over a save in turn ${SAVE_AT}` : ""}: ${lines.at(-1)}`);
  }
  writeFileSync(join(out, `${where}-trace.json`), `${JSON.stringify(traces, null, 1)}\n`);
}

const args = ({ type, ...rest }) => [type, JSON.stringify(rest)];
const snapshot = "(() => { const { state, tick } = __arcaneAgent.captureSnapshot(); return { state, tick }; })()";

async function headless() {
  await import(`../${ENTRY}`);
  const agent = globalThis.__arcaneAgent;
  const press = (key) => playFrame({ keysPressed: [key] });
  await compare("headless", {
    restart: () => press("r"), save: () => press("s"), load: () => press("l"),
    act: (action) => assert.equal(agent.executeAction(...args(action)).status, "committed"),
    world: () => agent.captureSnapshot(),
  });
}

/** The agent plays over MCP in a real window. A key in the frames of `play_frames` restarts, saves and loads. */
async function nativeWindow() {
  const window = await openWindow(join(root, ENTRY));
  const must = async (name, input) => {
    const { isError, body, image } = await window.call(name, input);
    assert.ok(!isError && body.ok !== false, `${name}: ${JSON.stringify(body)}`);
    return { body, image };
  };
  const press = (key) => must("play_frames", { steps: [{ keys: [key], frames: 1 }, { frames: 1 }] });
  try {
    await compare("native", {
      restart: () => press("r"), save: () => press("s"), load: () => press("l"),
      act: ({ type, ...rest }) => must("execute_action", { name: type, args: rest }),
      world: async () => {
        const { body: { tick } } = await must("observe", {});
        return { tick, state: (await must("get_state")).body };
      },
      picture: async () => Buffer.from((await must("capture_frame")).image, "base64"),
    });
    assert.doesNotMatch(window.log, /panicked|Validation Error|callback error|Script error/i);
  } finally {
    window.close();
  }
}

/** Real keys and fingers in Chromium. The debug build answers what the world is. */
async function inBrowser() {
  const server = await serve({ "/gatehouse/": buildBrowser({ entry: join(root, ENTRY), debug: true }).files });
  const browser = await launch(SOFTWARE_GPU);
  try {
    const open = async (options) => {
      const page = await browser.open(options);
      await page.go(`${server.url}/gatehouse/`);
      await page.until("window.__arcanePage?.firstFrame > 0", "the first frame");
      return page;
    };
    const closeClean = async (page) => {
      assert.deepEqual(await page.evaluate("__arcanePage.problems"), []);
      assert.deepEqual(page.log.filter((line) => /^(error|exception)/.test(line)), []);
      assert.deepEqual(server.missing, []);
      await page.close();
    };
    const page = await open();
    const press = async (key) => {
      await page.key(key === "Space" ? " " : key, /^\d$/.test(key) ? { code: `Digit${key}` } : key === "Space" ? { code: "Space" } : {});
      await page.frames(2);
    };
    await compare("browser", {
      restart: () => press("r"), save: () => press("s"), load: () => press("l"),
      act: (action, { hero }) => press(keyFor(action, hero.at)),
      world: () => page.evaluate(snapshot),
      picture: () => page.screenshot(),
    });
    await closeClean(page);

    const phone = await open({ width: 390, height: 844, touch: true });
    const tap = async (key) => {
      const { x, y } = await phone.evaluate(`(() => {
        const { left, top, width, height } = document.querySelector('nav button[data-key="${key}"]').getBoundingClientRect();
        return { x: left + width / 2, y: top + height / 2 }; })()`);
      await phone.touches("touchStart", [{ x, y }]);
      await phone.touches("touchEnd", []);
      await phone.frames(2);
    };
    await compare("phone", {
      restart: () => tap("r"), save: () => tap("s"), load: () => tap("l"),
      act: (action, { hero }) => tap(keyFor(action, hero.at)),
      world: () => phone.evaluate(snapshot),
      picture: () => phone.screenshot(),
    });
    await phone.resize(844, 390);
    await phone.frames(3);
    writeFileSync(join(out, "phone-sideways.png"), await phone.screenshot());
    await closeClean(phone);
    console.log(`      ${browser.version}`);
  } finally {
    await browser.close();
    await server.close();
  }
}

if (options.keep) keep();
else {
  await headless();
  if (options.window) await nativeWindow();
  if (options.browser) {
    if (!findChrome()) throw new Error("There is no Chromium. Install one, or set CHROME_PATH");
    await inBrowser();
  }
  console.log(`Traces${options.window || options.browser ? " and captures" : ""} are in ${out}`);
}
