// Node 24. Check in the pixels of a real window where the camera puts the world. It fails if anything is
// off by half a viewport, which a test without a window can only calculate.
// ARCANE_BIN=target/debug/arcane node scripts/check-camera-window.mjs
//
// Needs a GPU or a software driver, and xvfb-run on Linux, like smoke-demos.mjs.
import assert from "node:assert/strict";
import { join } from "node:path";
import { decodeWindow, openWindow, root } from "./agent/window.mjs";

const window = await openWindow(join(root, "scripts/agent/camera.ts"));
try {
  const { width, height } = (await window.get("/state")).viewport;
  const HUD = [10, 60];
  // The top-left corners of the 20 by 20 squares that have to be on the screen
  const views = [
    ["default", "d", [[0, 0], [210, 140], HUD]],
    ["scroll", "s", [[10, 40], HUD]],
    ["follow", "f", [[width / 2 - 10, height / 2 - 10], HUD]],
  ];
  for (const [name, key, corners] of views) {
    const { image } = await window.call("play_frames", { steps: [{ frames: 1, keys: [key] }], capture: true });
    const { at } = decodeWindow(image);
    // The middle of each 10 by 10 cell, so that edges do not matter
    const lit = [];
    for (let y = 5; y < height; y += 10) for (let x = 5; x < width; x += 10) if (at(x, y)[0] > 127) lit.push(`${x},${y}`);
    const expected = corners.flatMap(([x, y]) => [[5, 5], [15, 5], [5, 15], [15, 15]].map(([dx, dy]) => `${x + dx},${y + dy}`));
    assert.deepEqual(lit.sort(), expected.sort(), `${name}: the squares are not where the guide says`);
    console.log(`ok    ${name}: squares at ${corners.map((corner) => corner.join(",")).join(" and ")} in ${width} by ${height}`);
  }
  assert.doesNotMatch(window.log, /\[frame\] Error|panicked|\[watchdog\]|Render error/);
} catch (error) {
  console.error(window.log);
  throw error;
} finally {
  window.close();
}
