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
