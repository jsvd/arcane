import { pixel, visibleBounds } from "./image.ts";
import type { Image } from "./image.ts";

/** How a generated frame differs from a hand-made one. All counts are pixels. */
export type FrameComparison = Readonly<{
  /** Visible in the hand-made frame. */
  visible: number;
  /** Neither solid nor fully transparent: fringes and ghosts. */
  soft: number;
  /** Colors that neither key frame has. */
  newColors: number;
  /** Visible only in the hand-made frame. */
  missing: number;
  /** Visible only in the generated frame. */
  extra: number;
  /** Visible in both with another color. */
  recolored: number;
  /** How far the lowest visible row is below that of the hand-made frame. Negative is above. */
  footY: number;
  /** How far the middle of the lowest row is to the right of that of the hand-made frame. */
  footX: number;
  /** Pixels of each named color, generated and hand-made. */
  features: Readonly<Record<string, readonly [generated: number, handMade: number]>>;
}>;

const colorAt = (image: Image, x: number, y: number) => pixel(image, x, y).join();

/** The lowest visible row and the middle of its pixels. */
function foot(image: Image): { x: number; y: number } {
  const bounds = visibleBounds(image);
  if (!bounds) return { x: NaN, y: NaN };
  const y = bounds.y + bounds.h - 1;
  const xs = Array.from({ length: image.width }, (_, x) => x).filter((x) => pixel(image, x, y)[3] > 0);
  return { x: xs.reduce((sum, x) => sum + x, 0) / xs.length, y };
}

/**
 * Compare a generated frame with a hand-made one of the same size. `keys` are the frames that the generator had.
 * `features` names colors to count, such as the eyes, as `[red, green, blue, alpha]`.
 */
export function compareFrames(
  generated: Image, handMade: Image, keys: readonly Image[], features: Readonly<Record<string, readonly number[]>> = {},
): FrameComparison {
  const known = new Set(keys.flatMap((key) => Array.from({ length: key.width * key.height }, (_, i) => colorAt(key, i % key.width, Math.floor(i / key.width)))));
  const counts = { visible: 0, soft: 0, newColors: 0, missing: 0, extra: 0, recolored: 0 };
  const found = Object.fromEntries(Object.keys(features).map((name) => [name, [0, 0] as [number, number]]));
  for (let y = 0; y < handMade.height; y++) {
    for (let x = 0; x < handMade.width; x++) {
      const [mine, theirs] = [colorAt(generated, x, y), colorAt(handMade, x, y)];
      const [a, b] = [pixel(generated, x, y)[3], pixel(handMade, x, y)[3]];
      if (b > 0) counts.visible++;
      if (a > 0 && a < 255) counts.soft++;
      if (a > 0 && !known.has(mine)) counts.newColors++;
      if (a === 0 && b > 0) counts.missing++;
      if (a > 0 && b === 0) counts.extra++;
      if (a > 0 && b > 0 && mine !== theirs) counts.recolored++;
      for (const [name, color] of Object.entries(features)) {
        if (mine === color.join()) found[name][0]++;
        if (theirs === color.join()) found[name][1]++;
      }
    }
  }
  const [mine, theirs] = [foot(generated), foot(handMade)];
  return { ...counts, footY: mine.y - theirs.y, footX: mine.x - theirs.x, features: found };
}
