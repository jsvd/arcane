// Node 24. Checks that methods.ts and engine-gi.ts give the light that the engine draws, pixel by pixel.
// ARCANE_BIN=target/debug/arcane node scripts/lighting/check-engine.mjs
//
// Needs a GPU or a software driver, and xvfb-run on Linux, like smoke-demos.mjs.
import assert from "node:assert/strict";
import { join } from "node:path";
import { decodePng, openWindow, root } from "../agent/window.mjs";
import { play } from "./balcony.ts";
import { flatCascades, occludersOf } from "./engine-gi.ts";
import { enginePointLight } from "./methods.ts";
import { toPicture } from "./view.ts";

/** sRGB as the graphics card writes it. */
const encode = (light) => Math.round(255 * (light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055));

const window = await openWindow(join(root, "scripts/lighting/engine-window.ts"));
try {
  const { state } = play("wall")[0];
  const torch = toPicture(state.torch.x, state.torch.y, state.torch.z);
  const settings = { radius: 140, intensity: 0.5, ambient: 0.2, gi: 0.8 };
  // Green is up in the image, and here y runs down
  const [x, y, z] = [178, 98, 230].map((value) => (value - 128) / 127);
  const length = Math.hypot(x, y, z);
  const slope = [x / length, -y / length, z / length];

  for (const key of ["p", "n", "g"]) {
    const { body, image } = await window.call("play_frames", { steps: [{ keys: [key], frames: 2 }], capture: true });
    assert.equal(body.ok, true, JSON.stringify(body));
    const { width, height, at } = decodePng(image);
    const gi = key === "g" && flatCascades({ width, height, light: { ...torch, radius: 140, intensity: 0.5 }, occluders: occludersOf(state), gi: 0.8 }).light;
    let worst = 0, sum = 0, changed = 0;
    for (let py = 0; py < height; py++) {
      for (let px = 0; px < width; px++) {
        const point = enginePointLight(torch.x - px - 0.5, torch.y - py - 0.5, settings, key === "n" ? slope : undefined);
        const light = Math.min(1, Math.min(1, settings.ambient + point) * (1 + (gi ? gi[py * width + px] : 0)));
        const off = Math.abs(at(px, py)[0] - encode(light));
        worst = Math.max(worst, off);
        sum += off;
        if (Math.abs(encode(light) - encode(settings.ambient)) > 2) changed++;
      }
    }
    console.log(`${key}  ${width} x ${height}: mean difference ${(sum / width / height).toFixed(3)} of 255, worst ${worst}. ${changed} pixels are lit`);
    assert.ok(changed > 1000, "the light is not on the screen");
    assert.ok(worst <= 3, `the engine draws something else with "${key}"`);
  }
  assert.doesNotMatch(window.log, /\[frame\] Error|panicked|\[watchdog\]|Render error/);
} catch (error) {
  console.error(window.log);
  throw error;
} finally {
  window.close();
}
