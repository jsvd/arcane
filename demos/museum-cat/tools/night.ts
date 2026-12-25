/**
 * Plays the whole night in a browser, with two thumbs on the glass of a phone, and says whether each room took the page as many
 * ticks as the rules. The ways are those of src/pilot.ts. It needs Node 24 and a Chromium, and no graphics card.
 *
 *   node demos/museum-cat/tools/night.ts          all five rooms, some minutes
 *   node demos/museum-cat/tools/night.ts 1        only the first
 *   node demos/museum-cat/tools/night.ts 5 600    a picture of each page, and one after every 600 ticks of a room, in .arcane/night
 *
 * The clock of the page waits for each frame, so nothing is lost on a slow computer. It is drawn in fewer pixels than on a phone.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildBrowser } from "../../../runtime/browser/build.mjs";
import { FRAME, openPage } from "../../../runtime/browser/play.mjs";
import { LEVEL_IDS } from "../src/level.ts";
import { createPilot, WAYS } from "../src/pilot.ts";
import { createThumbs } from "../src/thumbs.ts";
import type { Touch } from "../src/thumbs.ts";
import { currentProgress, currentShell, currentWorld } from "../src/visual.ts";

/** So many ticks with these fingers on the glass, and then a picture if it has a name. */
type Press = { touches: readonly Touch[]; ticks: number; picture?: string };

/** A frame of a page runs at most five ticks. */
const MOST = 5;

/** Plays the first rooms here, and takes down what the thumbs do. */
function playNight(rooms: number, every: number, size: Readonly<{ width: number; height: number }>): Press[] {
  const presses: Press[] = [];
  let before = "", shown = "title";
  const { frame, press, tapOn, waitFor } = createThumbs(size, 2, { dt: FRAME / 1000, watch: (touches) => {
    const { page } = currentShell(), { level, clock } = currentWorld().state, last = presses.at(-1);
    if (last && page !== shown) { last.picture = `${level}-${page}`; shown = page; }
    else if (last && every > 0 && page === "play" && clock > 0 && clock % every === 0) last.picture = `${level}-${clock}`;
    const now = JSON.stringify([page, touches]);
    // In a menu time counts in frames, so there they stay as they are.
    if (last && !last.picture && page === "play" && now === before && last.ticks < MOST) last.ticks++;
    else presses.push({ touches, ticks: 1 });
    before = now;
  } });
  frame();
  tapOn("play");
  LEVEL_IDS.slice(0, rooms).forEach((id, i) => {
    waitFor("play");
    press([]); // The thumb comes down first, and then it pushes.
    WAYS[id][0](createPilot(() => currentWorld().state, press));
    waitFor("won");
    for (let n = 0; n < 20; n++) frame();
    if (i + 1 < LEVEL_IDS.length) { if (i + 1 < rooms) tapOn("next"); }
    else { tapOn("end"); for (let n = 0; n < 20; n++) frame(); }
  });
  presses.at(-1)!.picture = "the-end";
  return presses;
}

const [rooms, every] = [process.argv[2] ?? LEVEL_IDS.length, process.argv[3] ?? 0].map(Number);
const { files } = buildBrowser({ entry: fileURLToPath(new URL("../src/visual.ts", import.meta.url)), title: "The Museum Cat" });
const page = await openPage({ get: (name: string) => files.get(name) }, { size: "upright" });
try {
  await page.call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  const [left, top, width, height] = await page.evaluate(`(({ left, top, width, height }) => [left, top, width, height])(document.querySelector("canvas").getBoundingClientRect())`);
  const presses = playNight(rooms, every, { width, height });
  if (every > 0) mkdirSync(".arcane/night", { recursive: true });
  await page.stopClock();
  for (const { touches, ticks, picture } of presses) {
    await page.play({ touches: touches.map(({ id, x, y }) => ({ id, x: left + x, y: top + y })) });
    await page.evaluate(`__play(${ticks * FRAME})`);
    if (picture && every > 0) writeFileSync(`.arcane/night/${picture}.png`, await page.picture());
  }
  const saved: string = await page.evaluate(`Object.entries(localStorage).find(([key]) => key.includes("progress"))?.[1] ?? ""`);
  const best = Object.entries(currentProgress().best);
  const same = best.filter(([id, ticks]) => saved.replaceAll("\\", "").includes(`"${id}",${ticks}`));
  for (const one of best) console.log(`${one[0]}: ${one[1]} ticks, and in the page ${same.includes(one) ? "the same" : "NOT the same"}`);
  await page.collect();
  for (const problem of page.problems) console.log(`page: ${problem}`);
  if (best.length !== rooms || same.length !== rooms || page.problems.length > 0) process.exitCode = 1;
} finally {
  await page.close();
}
