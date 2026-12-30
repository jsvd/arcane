// Node 24. Compare stacked isometric floors in a real window with reference frames, and play the ruin with clicks.
// ARCANE_BIN=target/debug/arcane node scripts/check-stacked-floors.mjs
//
// Needs a GPU or a software driver, and xvfb-run on Linux, like smoke-demos.mjs. The three frames in demos/two-storey-ruin/bridge-frames.ts were
// made by lines of sight and not by the renderer. They must be there with every camera.
import assert from "node:assert/strict";
import { join } from "node:path";
import { FRAMES } from "../demos/two-storey-ruin/bridge-frames.ts";
import { frameText, namedColor } from "../demos/two-storey-ruin/bridge.ts";
import { RUIN_VIEW } from "../demos/two-storey-ruin/ruin.ts";
import { spaceToPixels } from "../runtime/spatial/index.ts";
import { decodePng, decodeWindow, openWindow, root } from "./agent/window.mjs";

const FAILED = /\[frame\] Error|panicked|\[watchdog\]|Render error/;

async function withWindow(entry, use) {
  const window = await openWindow(join(root, entry));
  try {
    await use(window);
    assert.doesNotMatch(window.log, FAILED);
  } catch (error) {
    console.error(window.log);
    throw error;
  } finally {
    window.close();
  }
}

await withWindow("scripts/agent/bridge-window.ts", async (window) => {
  const picture = async (...keys) => {
    const { body, image } = await window.call("play_frames", { steps: [{ keys, frames: 2 }], capture: true });
    assert.equal(body.ok, true, JSON.stringify(body));
    return { ...decodePng(image), scale: decodeWindow(image).scale, camera: body.probes.camera };
  };

  for (const [i, frame] of FRAMES.entries()) {
    for (const key of ["a", "b", "c"]) {
      const { at, width, height, scale, camera } = await picture(String(i + 1), key);
      const text = frameText((x, y) => {
        const [sx, sy] = [x - camera.x, y - camera.y].map((along) => Math.floor(along * camera.zoom * scale));
        assert.ok(sx >= 0 && sy >= 0 && sx < width && sy < height, `(${x}, ${y}) is not in view of camera ${key}`);
        return namedColor(...at(sx, sy));
      });
      assert.equal(text, frame, `frame ${i + 1} with camera ${key}`);
    }
  }
  console.log("ok    three frames over and under a bridge, each with three cameras");

  const [plain, hud] = [await picture("2", "a"), await picture("2", "a", "h")];
  let covered = 0;
  for (let y = 0; y < hud.height; y++) {
    for (let x = 0; x < hud.width; x++) {
      const [now, before] = [hud.at(x, y), plain.at(x, y)];
      const [left, top] = [x / hud.scale, y / hud.scale];
      const inside = left >= 300 && left < 360 && top >= 200 && top < 240;
      if (inside && before.some((channel) => channel > 0)) covered++;
      if (now.some((channel, i) => channel !== (inside ? 255 : before[i]))) assert.fail(`${now} at ${x}, ${y} with the HUD, ${before} without`);
    }
  }
  assert.ok(covered > 1000, "the HUD is not over the scene");
  console.log("ok    the HUD is above the scene, whose layer is higher");

  for (const key of ["a", "b", "c"]) {
    const [old, now, empty] = [await picture("o", key), await picture("n", key), await picture(key)];
    assert.ok(old.data.equals(now.data), `a flat map differs from drawIsoTilemap with camera ${key}`);
    assert.ok(!old.data.equals(empty.data), "nothing was drawn");
  }
  console.log("ok    a flat map has the same pixels as with drawIsoTilemap, with three cameras");
});

await withWindow("demos/two-storey-ruin/hunt-visual.ts", async (window) => {
  let camera;
  const play = async (...steps) => {
    const { body } = await window.call("play_frames", { steps: [...steps, { frames: 1 }], paths: ["hero", "space.solids.1.holes"] });
    assert.equal(body.ok, true, JSON.stringify(body));
    camera = body.probes.camera;
    return body;
  };
  /** The pixel of the window at the middle of a tile at some height. */
  const over = (gx, gy, z) => {
    const { x, y } = spaceToPixels(gx * 64 + 32, gy * 64 + 32, z, RUIN_VIEW);
    return { x: Math.floor((x - camera.x) * camera.zoom), y: Math.floor((y - camera.y) * camera.zoom) };
  };
  const pointed = async (at) => (await play({ mouse: at, frames: 1 })).frames[0].probes.pointed;
  const click = async (at) => (await play({ mouse: { ...at, buttons: [0] }, frames: 1 })).view.hero;

  await play({ frames: 1 });
  const [opening, solid] = [over(3, 3, 192), over(3, 4, 192)];
  assert.deepEqual(await pointed(opening), { surface: "ground", gx: 0, gy: 0 });
  assert.deepEqual(await pointed(solid), { surface: "upper", gx: 3, gy: 4 });
  await play({ keys: ["Tab"], frames: 1 });
  assert.deepEqual(await pointed(solid), { surface: "ground", gx: 0, gy: 1 });
  await play({ keys: ["Tab"], frames: 1 }, { frames: 1 }, { keys: ["Tab"], frames: 1 });
  assert.deepEqual(await pointed(solid), { surface: "upper", gx: 3, gy: 4 });
  // The hero stands at (0, 4). Both clicks are one step of a way that movement found.
  assert.deepEqual(await click(opening), { surface: "ground", gx: 0, gy: 3 });
  assert.deepEqual(await click(solid), { surface: "ground", gx: 1, gy: 3 });
  console.log("ok    clicks through the opening, on the solid floor and with a chosen floor");
});
