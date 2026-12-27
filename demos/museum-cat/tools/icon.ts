/**
 * Makes assets/icon.png, for the game as an app: the cat in front of the moon, 1024 pixels wide.
 *
 *   node demos/museum-cat/tools/icon.ts
 *
 * The card leaves 100 pixels free on each side, as the icons of macOS do.
 */
import { writeFileSync } from "node:fs";
import { createImage } from "../../../runtime/assets/image.ts";
import { cameraOf, paint } from "../../../runtime/assets/painter.ts";
import { encodePng } from "../../../runtime/assets/png.mjs";
import { sittingCat } from "./models.ts";

const SIZE = 1024, MARGIN = 100, ROUND = 185;
/** Pixels for one unit of the model, whose head is 26 units wide. */
const SCALE = 20.5;
/** Where the floor under the cat is. Far below the card, so that only head and chest are seen. */
const FLOOR = [500, 1330] as const;
const MOON = { x: 610, y: 420, r: 285 };

const { color: cat } = paint({
  parts: sittingCat({ headUp: 1 }), camera: cameraOf({ from: "side", tile: 64 * SCALE }), turn: 1.28,
  frame: { x: -FLOOR[0], y: -FLOOR[1], w: SIZE, h: SIZE }, outline: { color: [38, 22, 34], width: 10 },
});

const mix = (a: readonly number[], b: readonly number[], k: number): number[] => a.map((v, i) => v + (b[i] - v) * k);
const clamp = (v: number): number => Math.max(0, Math.min(1, v));
const icon = createImage(SIZE, SIZE);
for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
  const [cx, cy] = [x + 0.5, y + 0.5];
  // How far this pixel is outside of the card with its round corners
  const half = SIZE / 2 - MARGIN - ROUND;
  const [dx, dy] = [Math.max(0, Math.abs(cx - SIZE / 2) - half), Math.max(0, Math.abs(cy - SIZE / 2) - half)];
  const card = clamp(ROUND - Math.hypot(dx, dy) + 0.5);
  if (card === 0) continue;
  let color = mix([52, 58, 118], [22, 20, 52], clamp((cy - MARGIN) / (SIZE - 2 * MARGIN)));
  const far = Math.hypot(cx - MOON.x, cy - MOON.y);
  color = mix(color, [150, 150, 200], 0.35 * clamp(1 - (far - MOON.r) / 190) ** 2);
  color = mix(color, mix([255, 244, 206], [246, 214, 142], clamp((cy - MOON.y + MOON.r) / (2 * MOON.r))), clamp(MOON.r - far + 0.5));
  const at = (y * SIZE + x) * 4;
  color = mix(color, [...cat.data.subarray(at, at + 3)], cat.data[at + 3] / 255);
  icon.data.set([...color.map(Math.round), Math.round(card * 255)], at);
}
writeFileSync(new URL("../assets/icon.png", import.meta.url), encodePng(icon));
