// Node 24. Compare the engine's interpolator with hand-made in-between frames of the knight.
// node scripts/evaluate-interpolation.mjs [out.png]
//
// Nothing of this runs in a game. The picture has a column for each case: first key, second key, hand-made, blend, follow.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { compareFrames } from "../runtime/assets/compare.ts";
import { GENERATORS } from "../runtime/assets/generators.ts";
import { createImage, crop, paste } from "../runtime/assets/image.ts";
import { cellRect } from "../runtime/assets/sheet.ts";
import { encodePng } from "../runtime/assets/png.mjs";
import { openWorkspace } from "../runtime/assets/build.mjs";

const files = openWorkspace(join(dirname(fileURLToPath(import.meta.url)), "../demos/knight/assets"));
const manifest = JSON.parse(files.text("knight.assets.json"));
const { frame, sources } = manifest;
const { colors } = sources.drawn.params;
const drawn = GENERATORS["pixel-text"].generate([{ name: "knight.txt", text: files.text("knight.txt") }], sources.drawn.params, frame);
const cell = (index) => crop(drawn, cellRect(drawn, frame, index));
const rgba = (text) => [1, 3, 5].map((at) => parseInt(text.slice(at, at + 2), 16)).concat(255);
const features = { eyes: rgba(colors.e), blade: rgba(colors.w) };

// The interpolator gets the two keys. It never sees the hand-made frame.
export const cases = [
  { name: "walk 0 to 2", keys: [0, 2], handMade: cell(1) },
  { name: "walk 2 to 0", keys: [2, 0], handMade: cell(3) },
  { name: "attack 6 to 7", keys: [6, 7], handMade: files.image("fixes/swing-0.png") },
];

export function evaluate() {
  return cases.flatMap(({ name, keys, handMade }) => ["first key", "blend", "follow"].map((method) => {
    // Repeating the first key is what a game without in-betweens shows.
    const image = method === "first key" ? cell(keys[0])
      : GENERATORS.interpolate.generate([{ name: "drawn", image: drawn }], { method, pairs: [keys] }, frame);
    return { name, method, image, ...compareFrames(image, handMade, keys.map(cell), features) };
  }));
}

if (import.meta.main) {
  const results = evaluate();
  const signed = (value) => (value > 0 ? `+${value.toFixed(1)}` : value.toFixed(1));
  console.log("| Case | Method | Visible by hand | Missing | Extra | Recolored | Soft | New colors | Eyes | Blade | Foot x, y |");
  console.log("| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const r of results) {
    const pair = ([mine, theirs]) => `${mine} of ${theirs}`;
    console.log(`| ${[r.name, r.method, r.visible, r.missing, r.extra, r.recolored, r.soft, r.newColors,
      pair(r.features.eyes), pair(r.features.blade), `${signed(r.footX)}, ${signed(r.footY)}`].join(" | ")} |`);
  }
  if (process.argv[2]) {
    const rows = (test) => test.keys.map(cell).concat(test.handMade, results.filter((r) => r.name === test.name && r.method !== "first key").map((r) => r.image));
    const picture = createImage(cases.length * frame.w, 5 * frame.h);
    cases.forEach((test, x) => rows(test).forEach((image, y) => paste(picture, image, x * frame.w, y * frame.h)));
    writeFileSync(process.argv[2], encodePng(picture));
  }
}
