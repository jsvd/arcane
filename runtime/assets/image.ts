/** Pixels of an image: RGBA, 8 bits each, not premultiplied, rows from the top. */
export type Image = Readonly<{ width: number; height: number; data: Uint8Array }>;

/** A rectangle in whole pixels. (0, 0) is the top-left corner and y increases downward. */
export type Rect = Readonly<{ x: number; y: number; w: number; h: number }>;

/** An empty image. */
export function createImage(width: number, height: number): Image {
  return { width, height, data: new Uint8Array(width * height * 4) };
}

/** Red, green, blue and alpha of one pixel. Outside the image everything is transparent. */
export function pixel({ width, height, data }: Image, x: number, y: number): [number, number, number, number] {
  if (x < 0 || y < 0 || x >= width || y >= height) return [0, 0, 0, 0];
  const at = (y * width + x) * 4;
  return [data[at], data[at + 1], data[at + 2], data[at + 3]];
}

/** Copy a part of an image. */
export function crop(image: Image, { x, y, w, h }: Rect): Image {
  const part = createImage(w, h);
  for (let row = 0; row < h; row++) {
    const from = ((y + row) * image.width + x) * 4;
    part.data.set(image.data.subarray(from, from + w * 4), row * w * 4);
  }
  return part;
}

/** Replace the pixels of `target` from (x, y) with those of `image`, transparent ones included. */
export function paste(target: Image, image: Image, x: number, y: number): void {
  for (let row = 0; row < image.height; row++) {
    const from = row * image.width * 4;
    target.data.set(image.data.subarray(from, from + image.width * 4), ((y + row) * target.width + x) * 4);
  }
}

/** The smallest rectangle around all pixels that are not fully transparent, or null if there are none. */
export function visibleBounds(image: Image): Rect | null {
  let [left, top, right, bottom] = [image.width, image.height, -1, -1];
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      if (pixel(image, x, y)[3] === 0) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = y;
    }
  }
  return right < 0 ? null : { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}

/** Light by sRGB value, and back in steps that are finer than one value. */
export const LIGHT = Float64Array.from({ length: 256 }, (_, i) => (i <= 10.31475 ? i / 3294.6 : ((i / 255 + 0.055) / 1.055) ** 2.4));
const STEPS = 1 << 16;
const VALUE = Uint8Array.from({ length: STEPS + 1 }, (_, i) => {
  const light = i / STEPS;
  return Math.round(255 * (light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055));
});
/** The sRGB value from 0 to 255 of light from 0 to 1. */
export const encodeLight = (light: number): number => VALUE[Math.round(Math.min(light, 1) * STEPS)];

/**
 * Make a picture smaller. A pixel becomes the average of the light that falls on it.
 *
 * @returns `light` has red, green and blue from 0 to 1 times alpha, and then alpha. encodeLight() makes a color of it.
 */
export function shrinkLight({ width, height, data }: Image, scale: number): { width: number; height: number; light: Float64Array } {
  const [w, h] = [Math.max(1, Math.ceil(width * scale)), Math.max(1, Math.ceil(height * scale))];
  // First each row, and then each column
  const rows = new Float32Array(w * height * 4);
  const covers = (size: number) => {
    const parts: { from: number; weights: number[] }[] = [];
    for (let i = 0; i < size; i++) {
      const [start, end] = [i / scale, (i + 1) / scale];
      const from = Math.floor(start);
      const weights: number[] = [];
      for (let k = from; k < end; k++) weights.push((Math.min(end, k + 1) - Math.max(start, k)) * scale);
      parts.push({ from, weights });
    }
    return parts;
  };
  covers(w).forEach(({ from, weights }, x) => {
    for (let y = 0; y < height; y++) {
      const to = (y * w + x) * 4;
      for (let k = 0; k < weights.length && from + k < width; k++) {
        const at = (y * width + from + k) * 4;
        const alpha = data[at + 3] / 255 * weights[k];
        if (!alpha) continue;
        rows[to] += LIGHT[data[at]] * alpha;
        rows[to + 1] += LIGHT[data[at + 1]] * alpha;
        rows[to + 2] += LIGHT[data[at + 2]] * alpha;
        rows[to + 3] += alpha;
      }
    }
  });
  const light = new Float64Array(w * h * 4);
  covers(h).forEach(({ from, weights }, y) => {
    for (let x = 0; x < w; x++) {
      let [r, g, b, a] = [0, 0, 0, 0];
      for (let k = 0; k < weights.length && from + k < height; k++) {
        const at = ((from + k) * w + x) * 4;
        r += rows[at] * weights[k];
        g += rows[at + 1] * weights[k];
        b += rows[at + 2] * weights[k];
        a += rows[at + 3] * weights[k];
      }
      light.set([r, g, b, a], (y * w + x) * 4);
    }
  });
  return { width: w, height: h, light };
}
