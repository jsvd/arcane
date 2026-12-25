// Node 24. Open the page and the blind playtest of the enemy experiment on a phone of 390 by 844 pixels in Chromium,
// play both versions with fingers alone, and compare every turn with Node.
//   node scripts/check-enemy-page.mjs [folder for pictures]
// It needs Chromium like check-browser.mjs, and says nothing about real phones.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brief, proposed, rooms } from "../demos/roguelike/experiments/run/playtest-data.ts";
import { createPlaytest } from "../demos/roguelike/experiments/run/playtest.ts";
import { DEFAULT_ENEMY_RULES } from "../demos/roguelike/roguelike.ts";
import { buildBrowser } from "../runtime/browser/build.mjs";
import { findChrome, launch, serve, SOFTWARE_GPU } from "../runtime/browser/chrome.mjs";
import { buildPage } from "./tune-enemy.mjs";

if (!findChrome()) {
  console.error("There is no Chromium. Install one, or set CHROME_PATH");
  process.exit(77);
}
const pictures = process.argv[2];
if (pictures) mkdirSync(pictures, { recursive: true });
const folder = mkdtempSync(join(tmpdir(), "arcane-page-"));
buildPage(folder);
const ENTRY = new URL("../demos/roguelike/experiments/run/playtest-visual.ts", import.meta.url).pathname;
const server = await serve({
  // The public files as they are written, and a build that answers what its world is
  "/skeleton/": { get: (name) => readFileSync(join(folder, name)) },
  "/debug/": buildBrowser({ entry: ENTRY, debug: true }).files,
});
const browser = await launch(SOFTWARE_GPU);

try {
  const phone = await browser.open({ width: 390, height: 844, touch: true });
  const shoot = async (name) => { if (pictures) writeFileSync(join(pictures, `${name}.png`), await phone.screenshot()); };
  const middleOf = (selector) => phone.evaluate(`(() => {
    const { left, top, width, height } = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
    return { x: left + width / 2, y: top + height / 2 }; })()`);
  const button = async (key) => {
    await phone.touches("touchStart", [await middleOf(`nav button[data-key="${key}"]`)]);
    await phone.touches("touchEnd", []);
    await phone.frames(2);
  };

  await phone.go(`${server.url}/skeleton/`);
  await shoot("page");
  const [height, width] = await phone.evaluate("[Math.ceil(document.body.getBoundingClientRect().height), document.documentElement.scrollWidth]");
  assert.ok(width <= 390, `The page is ${width} pixels wide, and the phone has 390`);
  console.log(`ok    the page fits the width of a phone, and is ${(height / 844).toFixed(1)} screens long`);
  const { x, y } = await middleOf("a.play");
  await phone.tap(x, y).catch(() => {}); // The page is gone before it can say that it was clicked
  await phone.until('location.pathname === "/skeleton/play/index.html"', "the page of the playtest");
  await phone.until("performance.getEntriesByName('arcane:first-frame').length", "the first frame of the public playtest");
  await phone.frames(3);
  await shoot("play-start");
  assert.deepEqual(await phone.evaluate("Object.keys(window).filter((name) => /arcane/i.test(name))"), []);
  console.log("ok    its button opens the public playtest, which has no agent to ask");

  await phone.go(`${server.url}/debug/`);
  await phone.until("window.__arcanePage?.firstFrame > 0", "the first frame");
  const probe = (name) => phone.evaluate(`__arcaneAgent.observe({ probes: ["${name}"] }).probes.${name}`);
  const world = () => phone.evaluate("(() => { const { tick, state: { player, entities, phase } } = __arcaneAgent.captureSnapshot(); return { tick, player, entities, phase }; })()");
  // Chance has given A to one of the two. The revision of the rules says which, and only a debug build tells it
  const swapped = await probe("versionId") !== 1 + DEFAULT_ENEMY_RULES.alertRadius * 10 + DEFAULT_ENEMY_RULES.restEvery;
  const node = createPlaytest({ experiment: brief, original: DEFAULT_ENEMY_RULES, proposed, rooms, swapped });
  const same = async (where) => {
    const { turn: tick, player, entities, phase } = node.level;
    assert.deepEqual(await world(), JSON.parse(JSON.stringify({ tick, player, entities, phase })), where);
  };
  const KEYS = { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight", wait: "Space" };
  let turns = 0;
  const walk = async (...directions) => {
    for (const direction of directions) {
      await button(KEYS[direction]);
      node.act(direction);
      await same(`turn ${++turns}`);
    }
  };
  await walk("wait", "right", "up", "down", "up", "left");
  await shoot("play-met");
  await button("v");
  assert.equal(await probe("answer"), null);
  await button("h");
  node.startHere();
  await button("Tab");
  node.other();
  await same("the other version at the same point");
  await walk("right", "right", "down", "down");
  await shoot("play-other");
  assert.deepEqual(await probe("view"), JSON.parse(JSON.stringify(node.view)));
  await button("n");
  node.nextRoom();
  await walk("down");
  await button("v");
  node.reveal();
  assert.deepEqual(await probe("answer"), node.answer);
  await shoot("play-revealed");
  console.log(`ok    ${turns} turns with fingers alone are the same as in Node, over both versions, a new start point and a new room`);

  await phone.resize(844, 390);
  await phone.frames(3);
  await shoot("play-sideways");
  assert.deepEqual(await phone.evaluate("__arcanePage.problems"), []);
  assert.deepEqual(phone.log.filter((line) => /^(error|exception)/.test(line)), []);
  assert.deepEqual(server.missing, []);
  console.log(`      ${browser.version}, software rendering`);
} finally {
  await browser.close();
  await server.close();
  rmSync(folder, { recursive: true, force: true });
}
