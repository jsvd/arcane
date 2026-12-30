// Node 24. Draw one color with every call that takes a color, and read each back from the native window and from Chromium.
// ARCANE_BIN=target/debug/arcane node scripts/check-colors.mjs [folder for the pictures]
//
// Needs a GPU or a software driver, and xvfb-run on Linux, like smoke-demos.mjs, and Chromium, like check-browser.mjs. The scene is
// scripts/browser/scenes/colors.ts. check-browser.mjs --native compares whole pictures. This one says what they have to show.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { decodePng } from "../runtime/assets/png.mjs";
import { buildBrowser } from "../runtime/browser/build.mjs";
import { openWindow, root } from "./agent/window.mjs";
import { findChrome, launch, serve, SOFTWARE_GPU } from "../runtime/browser/chrome.mjs";
import { CALLS, CELL, cellAt, COLORS } from "./browser/scenes/colors.ts";

const SCENE = join(root, "scripts/browser/scenes/colors.ts");
/**
 * What shows something else than the color, for each of COLORS. Worked out by hand with the formula of the standard,
 * IEC 61966-2-1: light = ((c + 0.055) / 1.055) ^ 2.4 for c above 0.04, where c is the channel divided by 255.
 */
const OTHERS = {
  // Light times light: 100 on rgb(200, 160, 60) is 0.127 * (0.578, 0.352, 0.045). 200 * 100 / 255 would be 78
  "tint on a colored texture": [[77, 60, 17], [180, 53, 3]],
  // Half the light. Half the number would be 50
  "opacity 0.5 over black": [[71, 71, 71], [169, 64, 26]],
  // Between two colors go colors, and not light: half the number
  "gradient() from black, halfway": [[50, 50, 50], [115, 45, 20]],
  "a particle from black, halfway": [[50, 50, 50], [115, 45, 20]],
  // Lights are amounts of light. Half of it on white
  "lightSpace(), ambient 0.5 on white": [[188, 188, 188], [188, 188, 188]],
};

/** The color that fills most of each cell, apart from its black backdrop. Edges of shapes and letters are others. */
function shown(png) {
  const { width, data } = decodePng(png);
  const scale = width / 800; // More than 1 for a window on a Retina screen
  const at = (x, y) => { const i = (Math.floor(y) * width + Math.floor(x)) * 4; return [...data.subarray(i, i + 3)]; };
  const cells = Object.keys(CALLS).map((name, i) => {
    const { x, y } = cellAt(i);
    const counts = new Map();
    for (let dy = 0; dy < CELL * scale; dy++) for (let dx = 0; dx < CELL * scale; dx++) {
      const color = at(x * scale + dx, y * scale + dy).join();
      if (color !== "0,0,0") counts.set(color, (counts.get(color) ?? 0) + 1);
    }
    const [most] = [...counts].sort((a, b) => b[1] - a[1]);
    return [name, most ? most[0].split(",").map(Number) : [0, 0, 0]];
  });
  return Object.fromEntries([["setBackgroundColor()", at(5 * scale, 5 * scale)], ...cells]);
}

const hosts = {
  async "native window"(pictures) {
    const window = await openWindow(SCENE);
    try {
      for (const keys of [[], ["c"], ["e"]]) {
        const { image } = await window.call("play_frames", { steps: [{ keys, frames: 1 }, { frames: 2 }], capture: true });
        pictures.push(Buffer.from(image, "base64"));
      }
    } finally {
      window.close();
    }
  },
  async browser(pictures) {
    const server = await serve({ "/colors/": buildBrowser({ entry: SCENE, debug: true }).files });
    const browser = await launch(SOFTWARE_GPU);
    try {
      const page = await browser.open();
      await page.go(`${server.url}/colors/`);
      await page.until("window.__arcanePage?.firstFrame > 0", "the first frame");
      for (const key of [null, "c", "e"]) {
        if (key) await page.key(key);
        await page.frames(3);
        pictures.push(await page.screenshot());
      }
    } finally {
      await browser.close();
      await server.close();
    }
  },
};

const folder = process.argv[2];
if (folder) mkdirSync(folder, { recursive: true });
let failed = 0;
for (const [host, take] of Object.entries(hosts)) {
  if (host === "browser" && !findChrome()) continue;
  const pictures = [];
  await take(pictures);
  const wrong = [];
  pictures.forEach((png, i) => {
    const which = Math.min(i, 1);
    if (folder) writeFileSync(join(folder, `${host.replace(" ", "-")}-${i}.png`), png);
    for (const [call, got] of Object.entries(shown(png))) {
      const want = OTHERS[call]?.[which] ?? COLORS[which];
      if (got.some((value, channel) => Math.abs(value - want[channel]) > 1)) {
        wrong.push(`${call} shows ${got.join(", ")} instead of ${want.join(", ")}${i === 2 ? ", behind an effect" : ""}`);
      }
    }
  });
  assert.equal(pictures.length, 3);
  failed += wrong.length;
  console.log(wrong.length ? `FAIL  ${host}\n      ${wrong.join("\n      ")}`
    : `ok    ${host}: ${Object.keys(CALLS).length + 1} calls show ${COLORS.map((color) => `rgb(${color.join(", ")})`).join(" and ")} as they should, also behind an effect`);
}
if (!failed && !findChrome()) {
  console.log("The browser was not checked: there is no Chromium. Install one, or set CHROME_PATH");
  process.exit(77);
}
process.exitCode = failed ? 1 : 0;
