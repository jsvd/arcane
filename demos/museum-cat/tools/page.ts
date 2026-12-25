/**
 * Everything that is painted on one page, to look at after `bake.ts`:
 *
 *   node demos/museum-cat/tools/page.ts .arcane/museum-cat.png
 *
 * Of what moves and turns there is one direction with all steps, and all directions with one step.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { crop } from "../../../runtime/assets/image.ts";
import { pageOf } from "../../../runtime/assets/page.ts";
import type { Shown } from "../../../runtime/assets/page.ts";
import { decodePng, encodePng } from "../../../runtime/assets/png.mjs";
import { FRAMES, SHEETS } from "../src/frames.ts";

/** Half to the viewer */
const SIDE = 2;
const sheets = Object.fromEntries(Object.keys(SHEETS).map((name) => [name, decodePng(readFileSync(new URL(`../assets/${name}.png`, import.meta.url)))]));
const groups = new Map<string, Shown & { pictures: ReturnType<typeof crop>[] }>();
const names = Object.keys(FRAMES).filter((name) => FRAMES[name][0] in SHEETS).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
for (const name of names) {
  const [sheet, x, y, w, h] = FRAMES[name];
  const [, what, step, side] = /^([a-z]+\.[a-z]+)\.(\d+)\.(\d+)$/.exec(name) ?? [];
  const titles = what === undefined ? [name] : [...(Number(side) === SIDE ? [`${what} steps`] : []), ...(step === "0" ? [`${what} sides`] : [])];
  for (const title of titles) {
    if (!groups.has(title)) groups.set(title, { sheet, name: title, pictures: [] });
    groups.get(title)!.pictures.push(crop(sheets[sheet], { x, y, w, h }));
  }
}
const file = resolve(process.argv[2] ?? ".arcane/museum-cat.png");
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, encodePng(pageOf([...groups.values()].filter(({ name, pictures }) => !name.endsWith("steps") || pictures.length > 1))));
console.log(file);
