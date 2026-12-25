// Node 24. Draws the balcony of docs/audits/lighting-elevation.md with lightSpace() in a real window, reads every frame back
// and measures it like the methods of the study.
// ARCANE_BIN=target/debug/arcane node scripts/lighting/check-rays.mjs [folder for pictures]
//
// Needs a GPU or a software driver, and xvfb-run on Linux, like smoke-demos.mjs, and the references, about five minutes on two cores the first time.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { decodePng, openWindow, root } from "../agent/window.mjs";
import { play, VARIANTS } from "./balcony.ts";
import { behindWall, poolOf, regionsOf, stray } from "./measure.ts";
import { floors, shadowRays } from "./methods.ts";
import { loadReference } from "./references.mjs";
import { HEIGHT, surfacesOf, WIDTH } from "./view.ts";

const folder = process.argv[2];
if (folder) mkdirSync(folder, { recursive: true });
const study = JSON.parse(readFileSync(new URL("../../docs/audits/lighting-elevation/results.json", import.meta.url), "utf8"));
/** Of rays-window.ts. The study has a second, brighter one for the upper storey. */
const AMBIENT = 0.00336;
/** What a channel of the window says about light. */
const decode = Float32Array.from({ length: 256 }, (_, value) => value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
const encode = (light) => Math.round(255 * (light <= 0.0031308 ? light * 12.92 : 1.055 * Math.min(1, light) ** (1 / 2.4) - 0.055));
const average = (list) => list.reduce((a, b) => a + b, 0) / list.length;
const percent = (part) => `${(100 * part).toFixed(2)}%`;

const window = await openWindow(join(root, "scripts/lighting/rays-window.ts"));
try {
  const shoot = async (variant, frame, method) => {
    const keys = [String(variant + 1), ...[..."abcdef"].filter((_, bit) => frame >> bit & 1), ...(method === "floors" ? ["z"] : [])];
    const { body, image } = await window.call("play_frames", { steps: [{ keys, frames: 2 }], capture: true });
    assert.equal(body.ok, true, JSON.stringify(body));
    assert.equal(body.probes.report.shadows, method);
    assert.deepEqual(body.probes.report.leftOut, { lights: 0, boxes: 0 });
    const { at } = decodePng(image);
    if (folder && frame === 24) writeFileSync(join(folder, `${method}-${VARIANTS[variant]}.png`), Buffer.from(image, "base64"));
    return Uint8Array.from({ length: WIDTH * HEIGHT }, (_, i) => at(i % WIDTH, Math.floor(i / WIDTH))[0]);
  };

  const rows = {};
  for (const [method, inStudy, copy] of [["rays", "shadow-rays", shadowRays], ["floors", "floors", floors]]) {
    const closedLights = [];
    for (const [v, variant] of VARIANTS.entries()) {
      const shielded = [], behind = [];
      let added = 0, addedCopy = 0, addedRight = 0, pixels = 0, off = 0, worst = 0;
      for (const [i, shot] of play(variant).entries()) {
        const { state } = shot;
        const closed = { state: { ...state, variant: "closed" } };
        const [view, right] = [surfacesOf(state), loadReference(shot)];
        const channels = await shoot(v, i, method);
        const light = Float32Array.from(channels, (channel) => decode[channel]);
        if (v === 0) closedLights.push(light);

        // The copy in TypeScript with the same ambient light, and stones that are normal maps
        const expected = copy(view, state, [AMBIENT, AMBIENT], "normals").light;
        for (const pixel of view.pixels) {
          const difference = Math.abs(channels[pixel] - encode(expected[pixel]));
          pixels++;
          if (difference > 2) off++;
          worst = Math.max(worst, difference);
        }

        const regions = regionsOf(view, right);
        shielded.push(stray(regions.shielded, light, right.light));
        if (variant === "closed") continue;
        const noShade = loadReference(closed);
        if (variant === "wall") {
          const region = behindWall(view, [right, noShade]);
          if (region.length) behind.push(stray(region, light, right.light));
        }
        if (variant === "opening") {
          const before = surfacesOf(closed.state);
          const copyBefore = copy(before, closed.state, [AMBIENT, AMBIENT], "normals").light;
          for (const pixel of poolOf(regions, [view, before], [right, noShade])) {
            added += light[pixel] - closedLights[i][pixel];
            addedCopy += expected[pixel] - copyBefore[pixel];
            addedRight += right.light[pixel] - noShade.light[pixel];
          }
        }
      }
      const { strayShielded, strayBehindWall, openingAdds } = study[variant].results[inStudy];
      const measured = {
        "stray under the balcony": percent(average(shielded) / study.unit), "in the study": percent(strayShielded / study.unit),
        ...(variant === "wall" && { "stray behind the wall": percent(average(behind) / study.unit), "in the study ": percent(strayBehindWall / study.unit) }),
        ...(variant === "opening" && { "the opening adds": percent(added / addedRight), "in the study  ": percent(openingAdds), "copy": percent(addedCopy / addedRight) }),
        "pixels over 2 of 255 from the copy": `${off} of ${pixels}`, worst,
      };
      rows[`${method}, ${variant}`] = measured;
      console.log(`${method}, ${variant}`, measured);
      if (method === "rays") {
        assert.ok(average(shielded) / study.unit < 0.01, "too much light under the balcony");
        if (variant === "wall") assert.ok(average(behind) / study.unit < 0.01, "too much light behind the wall");
        if (variant === "opening") assert.ok(added / addedRight > 0.85, "too little light through the opening");
      }
      assert.ok(off / pixels < 0.01, "the engine draws something else than the copy");
    }
  }
  console.table(rows);
  assert.doesNotMatch(window.log, /\[frame\] Error|panicked|\[watchdog\]|Render error|Validation Error/);
} catch (error) {
  console.error(window.log);
  throw error;
} finally {
  window.close();
}
