// Node 24. Does the light benchmark time the graphics chip, and nothing else? Tries both of its methods in Chromium with
// software rendering on work whose proportions are known, with a script that sleeps, and as a whole page.
// node scripts/lighting/check-benchmark.mjs [folder for pictures]
//
// Its times say nothing about a real graphics chip. Needs Chromium, as check-browser.mjs. Two to five minutes on two cores.
// ARCANE_BIN=target/debug/arcane adds the native window. It needs what smoke-demos.mjs needs.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildBrowser } from "../../runtime/browser/build.mjs";
import { launch, serve, SOFTWARE_GPU } from "../../runtime/browser/chrome.mjs";
import { openWindow, root, sleep } from "../agent/window.mjs";

const folder = process.argv[2];
if (folder) mkdirSync(folder, { recursive: true });
const save = (name, png) => folder && writeFileSync(join(folder, `${name}.png`), png);
const ROUNDS = 15;
/** Milliseconds that a script wastes for each picture. */
const SLEEP = 100;
const near = (value, expected, tolerance, what) =>
  assert.ok(Math.abs(value / expected - 1) <= tolerance, `${what}: ${value.toFixed(2)}, not about ${expected}`);

const { files } = buildBrowser({ entry: join(root, "scripts/lighting/benchmark/index.ts"), title: "Light benchmark" });
const module = (name) => `/light/${[...files.keys()].find((path) => path.endsWith(`/${name}.js`))}`;
const site = await serve({ "/light/": files });
const chrome = await launch(SOFTWARE_GPU);
try {
  const tab = await chrome.open();
  await tab.go(`${site.url}/light/`);
  await tab.until("document.querySelector('#light button')");

  for (const method of ["timestamps", "slope"]) {
    const found = await tab.evaluate(`(async () => {
      const [{ createBrowserMeter }, { median, timeOne }] = await Promise.all([import("${module("browser-meter")}"), import("${module("measure")}")]);
      const problems = [];
      // As much ground as on a real screen, so that the plates shade as little of it, but few pixels for a slow renderer
      const sizeOf = (width, height) => ({ name: "small", width, height, viewport: { width: 800, height: 600, scale: width / 800 } });
      const meter = await createBrowserMeter([sizeOf(160, 120), sizeOf(320, 240)], (text) => problems.push(text), "${method}");
      const jobs = {
        none: [0, "none", 0, 0, 8], "0 boxes": [0, "rays", 1, 0, 4], "32 boxes": [0, "rays", 1, 32, 1], "64 boxes": [0, "rays", 1, 64, 1], "128 boxes": [0, "rays", 1, 128, 1],
        "2 lamps": [0, "rays", 2, 16, 1], "8 lamps": [0, "rays", 8, 16, 1], "3 copies": [0, "rays", 1, 16, 3],
        "a quarter of the pixels": [0, "rays", 1, 16, 1], "all pixels": [1, "rays", 1, 16, 1], sleeping: [0, "none", 0, 0, 1],
      };
      const lists = Object.fromEntries(Object.keys(jobs).map((name) => [name, []]));
      const { beginRenderPass } = GPUCommandEncoder.prototype;
      let slept = 0;
      // The renderer calls this once for each picture
      const slow = function (...args) {
        const start = performance.now();
        while (performance.now() - start < ${SLEEP});
        slept++;
        return beginRenderPass.apply(this, args);
      };
      for (let round = 0; round < ${ROUNDS}; round++) {
        for (const [name, [size, kind, lamps, boxes, copies]] of Object.entries(jobs)) {
          GPUCommandEncoder.prototype.beginRenderPass = name === "sleeping" ? slow : beginRenderPass;
          const job = { size, light: { kind, lamps, boxes } };
          lists[name].push(await timeOne(meter, job, copies));
        }
      }
      GPUCommandEncoder.prototype.beginRenderPass = beginRenderPass;
      const picture = async (kind) => {
        const pixels = await meter.picture({ size: 1, light: { kind, lamps: kind === "none" ? 0 : 4, boxes: ["rays", "floors", "level"].includes(kind) ? 16 : 0 } });
        return pixels.reduce((sum, value) => sum + value, 0) / pixels.length;
      };
      const light = [];
      for (const kind of ["none", "points", "normals", "gi", "floors", "rays", "level"]) light.push([kind, await picture(kind)]);
      const ms = Object.fromEntries(Object.entries(lists).map(([name, list]) => [name, median(list)]));
      // Within a round, because the renderer shares the processor with other programs, which come and go
      const ratio = (a, b, less) => median(lists[a].map((time, i) => less ? (time - lists[less][i]) / (lists[b][i] - lists[less][i]) : time / lists[b][i]));
      const ratios = {
        "2 x boxes": ratio("64 boxes", "32 boxes", "0 boxes"), "2 x boxes again": ratio("128 boxes", "64 boxes", "0 boxes"), "4 x lamps": ratio("8 lamps", "2 lamps", "none"),
        "4 x pixels": ratio("all pixels", "a quarter of the pixels"), "one of 3 copies": ratio("3 copies", "a quarter of the pixels"),
      };
      const result = { ratios, method: meter.method, rounded: meter.rounded, slept, problems, light, ms };
      meter.close();
      return JSON.stringify(result);
    })()`).then(JSON.parse);
    const { ms } = found;
    const rounded = (values) => Object.fromEntries(Object.entries(values).map(([name, value]) => [name, Number(value.toFixed(2))]));
    console.log(method, "milliseconds", rounded(ms), "ratios", rounded(found.ratios), "brightness", rounded(Object.fromEntries(found.light)));
    assert.deepEqual([found.method, found.problems], [method, []]);
    assert.ok(found.light.every(([, mean]) => mean > 80), "a picture is black");
    assert.equal(new Set(found.light.map(([, mean]) => mean.toFixed(2))).size, 7, "two kinds of light look the same");
    assert.ok(found.slept >= ROUNDS, "nothing slept");
    // If script counted, the sleep would be in there whole
    assert.ok(ms.sleeping - ms.none < SLEEP / 10, `${ms.sleeping} ms with a script that sleeps, ${ms.none} without`);
    for (const [what, expected] of Object.entries({ "2 x boxes": 2, "2 x boxes again": 2, "4 x lamps": 4, "4 x pixels": 4, "one of 3 copies": 1 })) {
      near(found.ratios[what], expected, 0.25, `${what}, ${method}`);
    }
  }
  const agree = await tab.evaluate(`(async () => {
    const [{ createBrowserMeter, fixedSize }, { median, timeOne }] = await Promise.all([import("${module("browser-meter")}"), import("${module("measure")}")]);
    const meters = [];
    for (const method of ["slope", "timestamps"]) meters.push(await createBrowserMeter([fixedSize(160, 120)], console.error, method));
    const job = { size: 0, light: { kind: "rays", lamps: 1, boxes: 64 } };
    const parts = [];
    for (let round = 0; round < ${ROUNDS}; round++) parts.push(await timeOne(meters[0], job, 1) / await timeOne(meters[1], job, 1));
    for (const meter of meters) meter.close();
    return median(parts);
  })()`);
  console.log(`The slope says ${agree.toFixed(2)} times what timestamps say`);
  near(agree, 1, 0.25, "one method against the other");

  // What makes a browser meter change its mind, or wait
  const doubts = await tab.evaluate(`(async () => {
    const { createBrowserMeter, fixedSize } = await import("${module("browser-meter")}");
    const open = () => createBrowserMeter([fixedSize(64, 48)], console.error);
    const say = ({ method, reason }) => method + ": " + reason;
    const answers = [];
    const meter = await open();
    answers.push(say(meter));
    // A page that is hidden while it measures
    const hide = (hidden) => {
      Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    };
    hide(true);
    let over = false;
    const time = meter.time({ size: 0, light: { kind: "none", lamps: 0, boxes: 0 } }, 1).then(() => { over = true; });
    await new Promise((done) => setTimeout(done, 500));
    answers.push("hidden: " + (over ? "timed" : "waits"));
    hide(false);
    await time;
    answers.push("interruptions: " + meter.interruptions);
    // Timestamps that stand still, and none at all
    const { BigInt64Array } = globalThis;
    globalThis.BigInt64Array = class { *[Symbol.iterator]() { yield 5n; yield 5n; } };
    answers.push(say(await open()));
    globalThis.BigInt64Array = BigInt64Array;
    GPUSupportedFeatures.prototype.has = () => false;
    answers.push(say(await open()));
    return JSON.stringify(answers);
  })()`).then(JSON.parse);
  assert.deepEqual(doubts, ["timestamps: ", "hidden: waits", "interruptions: 2", "slope: timestamps say 0% of the time that passes", "slope: this browser has no timestamps"]);

  // The whole page, as someone uses it. A software renderer is slow, so the page is small and leaves most of it out
  await tab.resize(120, 100);
  await tab.go(`${site.url}/light/?seconds=12`);
  await tab.until("document.querySelector('#light button')?.textContent === 'Start'");
  await tab.evaluate("document.querySelector('#light button').click()");
  await tab.until("document.querySelector('#light progress')?.value > 0", "progress", 60);
  await tab.until("document.querySelector('#light table')", "a result", 400);
  const seen = await tab.evaluate(`(async () => {
    let copied;
    navigator.clipboard.writeText = async (text) => { copied = text; };
    [...document.querySelectorAll("#light button")].find(({ textContent }) => textContent === "Copy result").click();
    return copied;
  })()`);
  console.log(seen);
  assert.match(seen, /This screen: 120x100 pixels, the game sees 800x667/);
  assert.match(seen, /1280 × 720: 1280x720 pixels/);
  assert.match(seen, /Method: Timed by the graphics chip itself/);
  assert.match(seen, /rays 16 boxes: \d/);
  assert.match(seen, /rays 256 boxes: -  -  -\nlevel 16 boxes: .*\nlevel 64 boxes: .*$/, "a picture that takes seconds was not left out");

  // Stop at once
  await tab.evaluate(`[...document.querySelectorAll("#light button")].find(({ textContent }) => textContent === "Again").click()`);
  await tab.until("[...document.querySelectorAll('#light button')].find(({ textContent }) => textContent === 'Stop')");
  await tab.evaluate("document.querySelector('#light button').click()");
  await tab.until("document.querySelector('#light button')?.textContent === 'Start'", "the start page after Stop", 120);
  assert.deepEqual(tab.log.filter((line) => !line.startsWith("warning")), []);

  // How it looks, with made-up times that need the most room
  const pages = [["upright", 390, 844], ["upright-browser", 390, 690], ["narrow", 360, 640], ["sideways", 844, 390], ["desktop", 1280, 720]];
  for (const [name, width, height] of pages) {
    await tab.resize(width, height);
    await tab.go(`${site.url}/light/`);
    await tab.until("document.querySelector('#light button')");
    save(`start-${name}`, await tab.screenshot());
    const wide = await tab.evaluate(`(async () => {
      const [{ resultView }, { LIGHTS }] = await Promise.all([import("${module("page")}"), import("${module("scene")}")]);
      const jobs = [0, 1].flatMap((size) => LIGHTS.map((light) => ({ size, light })));
      const time = ({ size, light: { kind, lamps, boxes } }, round) => (0.412 + lamps * 0.043 + (kind === "gi" ? 6.3 : 0)
        + lamps * boxes * (kind === "rays" ? 0.0338 : 0.0214)) * (size ? 0.4 : 1) * (1 + round * 0.013);
      const run = { jobs, rounds: Array.from({ length: 12 }, (_, round) => jobs.map((job) => time(job, round))), growth: 1.01, seconds: 55 };
      const about = {
        device: "made up", gpu: "made up", browser: "made up", stopped: false, interruptions: 0,
        sizes: [{ name: "This screen", width: 1080, height: 2092, viewport: { width: 800, height: 1550 } }, { name: "1280 × 720", width: 1280, height: 720, viewport: { width: 1280, height: 720 } }],
        method: "Made-up numbers, to look at the page. Nothing was timed for them.",
      };
      const page = document.createElement("div");
      page.className = "result";
      page.append(...resultView(run, about, () => {}));
      const box = document.querySelector("#light");
      box.replaceChildren(page);
      return [box.scrollWidth - box.clientWidth, box.scrollHeight - box.clientHeight];
    })()`);
    save(`result-${name}`, await tab.screenshot());
    console.log(`${name}, ${width}x${height}: ${wide[0]} pixels too wide, ${wide[1]} to scroll`);
    assert.equal(wide[0], 0, "the table is wider than the page");
    if (name === "upright") assert.equal(wide[1], 0, "the result does not fit one screen");
  }
  // The other page, which compares loops
  await tab.resize(360, 640);
  const tooWide = await tab.evaluate(`(async () => {
    const [{ loopJobs, loopView }, { LOOPS }] = await Promise.all([import("${module("page")}"), import("${module("loops")}")]);
    const jobs = loopJobs();
    const rounds = [0, 1, 2].map(() => jobs.map(({ light, loop }) => 0.4 + light.lamps * light.boxes * (0.42 - 0.01 * LOOPS.findIndex(({ name }) => name === loop))));
    const about = { device: "made up", gpu: "made up", browser: "made up", stopped: false, interruptions: 0, method: "Nothing was timed.", sizes: [{ name: "", width: 1080, height: 2092, viewport: { width: 800, height: 1550 } }] };
    const page = document.createElement("div");
    page.className = "result";
    page.append(...loopView({ jobs, rounds, growth: 1, seconds: 55 }, about, () => {}));
    const box = document.querySelector("#light");
    box.replaceChildren(page);
    return box.scrollWidth - box.clientWidth;
  })()`);
  save("loops-narrow", await tab.screenshot());
  assert.equal(tooWide, 0, "the table of the loops is wider than the page");
  if (folder) {
    await tab.resize(390, 844);
    await tab.go(`${site.url}/light/`);
    await tab.until("document.querySelector('#light button')?.textContent === 'Start'");
    await tab.evaluate("document.querySelector('#light button').click()");
    await tab.until("document.querySelector('#light progress')?.value > 0", "progress", 120);
    save("running-upright", await tab.screenshot());
  }
} finally {
  await chrome.close();
  await site.close();
}

if (process.env.ARCANE_BIN) {
  const window = await openWindow(join(root, "scripts/lighting/benchmark/window-check.ts"));
  try {
    for (let i = 0; i < 1200 && !window.log.includes("window-check:"); i++) await sleep(100);
    const { lists, twice, sleeping } = JSON.parse(/window-check: (.*)/.exec(window.log)[1]);
    console.log("native window", { twice, sleeping }, lists);
    near(twice, 2, 0.3, "twice the boxes in the window");
    near(sleeping, 1, 0.3, "a script that sleeps in the window");
  } catch (error) {
    console.error(window.log);
    throw error;
  } finally {
    window.close();
  }
} else console.log("The native window was not checked. Set ARCANE_BIN");
