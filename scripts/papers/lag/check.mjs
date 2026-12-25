// Node 24. Plays the marionette in Chromium with software rendering on a screen of a phone: do the buttons work, and how
// long does the script take?
//
//   node scripts/papers/lag/check.mjs [folder for pictures]
//
// Needs Chromium, as check-browser.mjs. Half a minute.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildBrowser } from "../../../runtime/browser/build.mjs";
import { launch, serve, SOFTWARE_GPU } from "../../../runtime/browser/chrome.mjs";
import { newJumper, shapesOf, stepJumper } from "./puppet.ts";

const folder = process.argv[2];
if (folder) mkdirSync(folder, { recursive: true });
const build = (file) => buildBrowser({ entry: join(import.meta.dirname, file), title: "Weight for a marionette" }).files;
const site = await serve({ "/lag/": build("index.ts"), "/strip/": build("strip.ts") });
const chrome = await launch(SOFTWARE_GPU);
const errors = (tab) => tab.log.filter((line) => !line.startsWith("warning"));
const STARTED = "performance.getEntriesByName('arcane:first-frame').length";
try {
  const phone = await chrome.open({ width: 390, height: 844, scale: 2, touch: true });
  await phone.go(`${site.url}/lag/`);
  await phone.until(STARTED);
  const middleOf = (text) => phone.evaluate(`(({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 }))([...document.querySelectorAll("nav button")].find((b) => b.textContent === ${JSON.stringify(text)}).getBoundingClientRect())`);
  const press = async (text) => {
    await phone.touches("touchStart", [await middleOf(text)]);
    await phone.frames(3);
    await phone.touches("touchEnd", []);
  };
  await press("Jump");
  if (folder) writeFileSync(join(folder, "lag-phone.png"), await phone.screenshot());
  await press("Weight: on");
  await phone.until("[...document.querySelectorAll('nav button')].some((b) => b.textContent === 'Weight: off')", "the switch to change its text");
  await press("Take a hit");
  assert.deepEqual(errors(phone), []);
  await phone.close();

  if (folder) {
    const strip = await chrome.open({ width: 1130, height: 490 });
    await strip.go(`${site.url}/strip/`);
    await strip.until(STARTED);
    await strip.frames(2);
    writeFileSync(join(folder, "lag-strip.png"), await strip.screenshot());
    assert.deepEqual(errors(strip), []);
  }
} finally {
  await chrome.close();
  await site.close();
}

// What it costs in script, in Node: the same moments, drawn with the lag and without it
const still = { dx: 0, attack: false, jump: false, hit: false };
let jumper = newJumper(400, 400);
const moments = Array.from({ length: 300 }, (_, i) => jumper = stepJumper(jumper, { ...still, jump: i % 60 === 0, hit: i % 60 === 45 }, 800));
const rounds = Array.from({ length: 15 }, () => [false, true].map((lags) => {
  const start = performance.now();
  for (const moment of moments) shapesOf(moment, lags);
  return (performance.now() - start) / moments.length;
})).slice(5);
const median = (list) => list.sort((a, b) => a - b)[Math.floor(list.length / 2)];
const [plain, lagging] = [0, 1].map((i) => median(rounds.map((round) => round[i])));
const vertices = shapesOf(jumper, true).reduce((sum, shape) => sum + shape.vertices.length / 2, 0);
console.log(`ok. ${vertices} vertices of a figure take ${plain.toFixed(3)} ms of script, and ${lagging.toFixed(3)} ms with the lag`);
