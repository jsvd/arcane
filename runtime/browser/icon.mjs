// The picture of a game on the home screen of a phone, for build.mjs. Phones want certain sizes and no holes, so one
// picture is made into all of them.
import { decodePng, encodePng } from "../assets/png.mjs";

/** An iPhone takes 180. Android takes 192, and 512 while the game starts. */
export const SIZES = [180, 192, 512];

/**
 * Icons of all sizes from a square PNG, on this color: an iPhone shows black where nothing is. A small picture is
 * enlarged in whole pixels, so that pixel art stays sharp, and gets a border where that does not fill the icon.
 *
 * @param bytes {Uint8Array} @param color {{ r: number; g: number; b: number }} from 0 to 1
 * @returns {Map<number, Uint8Array>} a PNG for each size
 */
export function makeIcons(bytes, color) {
  const { width, height, data } = decodePng(bytes);
  if (width !== height) throw new Error(`An icon has to be square, and this one is ${width} × ${height}`);
  const back = [color.r, color.g, color.b].map((channel) => channel * 255);
  /** Pixels of the picture for one of the icon, or the other way around for a small one. */
  const icon = (size) => {
    const factor = width > size ? size / width : Math.floor(size / width);
    const border = Math.floor((size - width * factor) / 2);
    const pixels = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const [x0, x1, y0, y1] = [x, x + 1, y, y + 1].map((at) => (at - border) / factor);
      const sum = [0, 0, 0];
      // The average of what this pixel covers. For a small picture that is a part of a single pixel
      for (let py = Math.floor(y0); py < y1; py++) for (let px = Math.floor(x0); px < x1; px++) {
        const share = (Math.min(x1, px + 1) - Math.max(x0, px)) * (Math.min(y1, py + 1) - Math.max(y0, py)) * factor * factor;
        const at = (py * width + px) * 4;
        const alpha = px >= 0 && py >= 0 && px < width && py < width ? data[at + 3] / 255 : 0;
        for (let c = 0; c < 3; c++) sum[c] += share * (alpha ? data[at + c] * alpha + back[c] * (1 - alpha) : back[c]);
      }
      pixels.set([...sum.map(Math.round), 255], (y * size + x) * 4);
    }
    return encodePng({ width: size, height: size, data: pixels });
  };
  return new Map(SIZES.map((size) => [size, icon(size)]));
}
