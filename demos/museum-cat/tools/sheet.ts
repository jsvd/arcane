/** Puts many pictures on one sheet. */
import { createImage, crop, paste, visibleBounds } from "../../../runtime/assets/image.ts";
import type { Image } from "../../../runtime/assets/image.ts";

/** The part of a picture that is not empty, and where it begins. */
export function trimmed(whole: Image): { picture: Image; left: number; top: number } {
  const bounds = visibleBounds(whole);
  return bounds ? { picture: crop(whole, bounds), left: bounds.x, top: bounds.y } : { picture: createImage(1, 1), left: 0, top: 0 };
}

/** Places pictures in rows on a sheet, the tall ones first, with a gap so that they do not bleed into each other. */
export function sheetOf(pictures: readonly Image[], width: number): { sheet: Image; at: (readonly [number, number])[] } {
  const GAP = 2;
  const order = pictures.map((_, i) => i).sort((a, b) => pictures[b].height - pictures[a].height || a - b);
  const at: (readonly [number, number])[] = [];
  let [x, y, row] = [GAP, GAP, 0];
  for (const i of order) {
    const { width: w, height: h } = pictures[i];
    if (x + w + GAP > width) { x = GAP; y += row + GAP; row = 0; }
    at[i] = [x, y];
    x += w + GAP;
    row = Math.max(row, h);
  }
  const height = y + row + GAP;
  const sheet = createImage(width, height), pixels = sheet.data;
  pictures.forEach((picture, i) => paste(sheet, picture, ...at[i]));
  // Color without alpha beside every edge, so that smooth filtering does not mix in black.
  for (let pass = 0; pass < 2; pass++) {
    const before = pixels.slice();
    for (let py = 1; py < height - 1; py++) for (let px = 1; px < width - 1; px++) {
      const p = (py * width + px) * 4;
      if (before[p + 3] || before[p] || before[p + 1] || before[p + 2]) continue;
      for (const q of [p - 4, p + 4, p - width * 4, p + width * 4]) {
        if (!before[q + 3] && !before[q] && !before[q + 1] && !before[q + 2]) continue;
        pixels.set(before.subarray(q, q + 3), p);
        break;
      }
    }
  }
  return { sheet, at };
}
