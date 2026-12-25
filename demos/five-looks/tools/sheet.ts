/** Puts many pictures on one sheet. */
import type { Picture } from "./sculpt.ts";

/** As the engine names the parts of a picture that it writes. */
export const pngOf = ({ w, h, pixels }: Picture) => ({ width: w, height: h, data: pixels });

/** The part of a picture that is not empty, and where it begins. */
export function trimmed({ w, h, pixels }: Picture): { picture: Picture; left: number; top: number } {
  let [x0, y0, x1, y1] = [w, h, 0, 0];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (pixels[(y * w + x) * 4 + 3] === 0) continue;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1);
  }
  if (x1 <= x0) return { picture: { w: 1, h: 1, pixels: new Uint8Array(4) }, left: 0, top: 0 };
  const cut = new Uint8Array((x1 - x0) * (y1 - y0) * 4);
  for (let y = y0; y < y1; y++) cut.set(pixels.subarray((y * w + x0) * 4, (y * w + x1) * 4), (y - y0) * (x1 - x0) * 4);
  return { picture: { w: x1 - x0, h: y1 - y0, pixels: cut }, left: x0, top: y0 };
}

/** Places pictures in rows on a sheet, the tall ones first, with a gap so that they do not bleed into each other. */
export function sheetOf(pictures: readonly Picture[], width: number): { sheet: Picture; at: (readonly [number, number])[] } {
  const GAP = 2;
  const order = pictures.map((_, i) => i).sort((a, b) => pictures[b].h - pictures[a].h || a - b);
  const at: (readonly [number, number])[] = [];
  let [x, y, row] = [GAP, GAP, 0];
  for (const i of order) {
    const { w, h } = pictures[i];
    if (x + w + GAP > width) { x = GAP; y += row + GAP; row = 0; }
    at[i] = [x, y];
    x += w + GAP;
    row = Math.max(row, h);
  }
  const height = y + row + GAP;
  const pixels = new Uint8Array(width * height * 4);
  pictures.forEach((picture, i) => {
    for (let r = 0; r < picture.h; r++) {
      pixels.set(picture.pixels.subarray(r * picture.w * 4, (r + 1) * picture.w * 4), ((at[i][1] + r) * width + at[i][0]) * 4);
    }
  });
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
  return { sheet: { w: width, h: height, pixels }, at };
}
