// Node 24. Compare a lit, animated character behind a wall with openings, in a real window, with reference pictures.
// ARCANE_BIN=target/debug/arcane node scripts/check-character.mjs [folder for the pictures]
//
// Needs a GPU or a software driver, and xvfb-run on Linux, like smoke-demos.mjs. The references are painted here, pixel by pixel, from the
// numbers in agent/character-window.ts and the light formula in docs/architecture.md. They use nothing of the engine.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { decodePng, decodeWindow, openWindow, root } from "./agent/window.mjs";

const out = process.argv[2];
if (out) mkdirSync(out, { recursive: true });

const AMBIENT = 0.2;
const LAMP = { y: 260, radius: 420, color: [1, 0.8, 0.6], intensity: 0.7 };
/** The normal of the character where nothing is turned: right, up and to the viewer. */
const LEAN = [204, 166, 217].map((channel) => (channel - 128) / 127);
/** Pixels this close, in units of the game, to an edge may go either way. */
const EDGE = 1.5;
const TOLERANCE = 3;

/** Distance to the edge of a rectangle, negative inside. */
const toRect = (x, y, x0, y0, x1, y1) => Math.max(x0 - x, x - x1, y0 - y, y - y1);

/** What is seen at the middle of a pixel: a name, its color and how far its picture is turned. Null close to an edge. */
function seen(x, y, time) {
  const turn = 0.9 - 2.1 * time;
  const [across, down] = [x - (340 + 100 * time), y - 440];
  // Into the arm, which hangs on the shoulder at (0, -100)
  const [along, beside] = [
    across * Math.cos(turn) + (down + 100) * Math.sin(turn),
    -across * Math.sin(turn) + (down + 100) * Math.cos(turn),
  ];
  const wall = toRect(x, y, 240, 240, 620, 460);
  const opening = Math.min(Math.hypot(x - 400, y - 340) - 70, toRect(x, y, 500, 280, 560, 400));
  const arm = toRect(along, beside, 0, -10, 110, 10);
  const body = toRect(across, down, -24, -120, 24, 0);
  if ([wall, opening, arm, body].some((distance) => Math.abs(distance) < EDGE)) return null;
  if (wall < 0 && opening > 0) return { name: "wall", color: [150, 160, 170] };
  if (arm < 0) return { name: "arm", color: [240, 200, 80], turn };
  if (body < 0) return { name: "body", color: [90, 200, 120], turn: 0 };
  return { name: "background" };
}

/** Images hold sRGB. Light is worked out in amounts, and a screen takes sRGB again. */
const amount = (channel) => (channel <= 10 ? channel / 255 / 12.92 : ((channel / 255 + 0.055) / 1.055) ** 2.4);
const shown = (light) => Math.round(255 * (light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055));

/** The color of a pixel, by the formula in docs/architecture.md#materials. */
function painted({ name, color, turn }, x, y, time) {
  if (name === "background") return [0, 0, 0];
  const [dx, dy, height] = [280 + 240 * time - x, LAMP.y - y, LAMP.radius / 2];
  const near = Math.max(0, 1 - Math.hypot(dx, dy) / LAMP.radius);
  let facing = 1;
  if (turn !== undefined) {
    const length = Math.hypot(...LEAN);
    const [right, up, out] = LEAN.map((part) => part / length);
    const normal = [right * Math.cos(turn) + up * Math.sin(turn), right * Math.sin(turn) - up * Math.cos(turn), out];
    facing = Math.max(0, (normal[0] * dx + normal[1] * dy + normal[2] * height) / height);
  }
  const light = near * near * (3 - 2 * near) * LAMP.intensity * facing;
  return color.map((channel, i) => shown(amount(channel) * Math.min(1, AMBIENT + LAMP.color[i] * light)));
}

const window = await openWindow(join(root, "scripts/agent/character-window.ts"));
try {
  for (const [i, time] of [0, 0.5, 1].entries()) {
    const { body, image } = await window.call("play_frames", { steps: [{ keys: [String(i + 1)], frames: 2 }], capture: true });
    assert.equal(body.probes?.time, time, JSON.stringify(body));
    if (out) writeFileSync(join(out, `character-${i + 1}.png`), Buffer.from(image, "base64"));
    const { width, height, at } = decodePng(image);
    const { scale } = decodeWindow(image);
    assert.deepEqual([width, height], [800 * scale, 600 * scale]);
    const counts = { background: 0, wall: 0, arm: 0, body: 0, edge: 0 };
    let most = 0;
    for (let row = 0; row < height; row++) {
      for (let column = 0; column < width; column++) {
        const [x, y] = [(column + 0.5) / scale, (row + 0.5) / scale];
        const thing = seen(x, y, time);
        counts[thing?.name ?? "edge"]++;
        if (!thing) continue;
        const [is, want] = [at(column, row), painted(thing, x, y, time)];
        const apart = Math.max(...want.map((value, channel) => Math.abs(value - is[channel])));
        most = Math.max(most, apart);
        assert.ok(apart <= TOLERANCE, `time ${time}: ${thing.name} at ${column}, ${row} is ${is}, and ${want} in the reference`);
      }
    }
    // A picture without one of them would test less than it says
    for (const name of ["wall", "arm", "body"]) assert.ok(counts[name] > 500, `only ${counts[name]} pixels of the ${name} are seen at time ${time}`);
    assert.ok(counts.edge < width * height * 0.02, `${counts.edge} pixels are close to an edge`);
    console.log(`ok    time ${time}: ${counts.body} pixels of the body, ${counts.arm} of the arm and ${counts.wall} of the wall, at most ${most} of 255 off. ${counts.edge} at edges were left out`);
  }
  assert.doesNotMatch(window.log, /\[frame\] Error|panicked|\[watchdog\]|Render error/);
} catch (error) {
  console.error(window.log.slice(-6000));
  throw error;
} finally {
  window.close();
}
