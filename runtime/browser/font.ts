/** Textures of the built-in font, made from its glyphs as font.rs and msdf.rs do. */
export type Pixels = { width: number; height: number; rgba: Uint8Array };

const COLUMNS = 16;
const ROWS = 6;
/** Pixels around a glyph in the distance field, and how far it reaches. */
const PAD = 4;

/** Whether a pixel of a glyph is set. `glyphs` has a byte for each of the 8 rows, with the left pixel highest. */
const isSet = (glyphs: Uint8Array, glyph: number, x: number, y: number) =>
  x >= 0 && x < 8 && y >= 0 && y < 8 && ((glyphs[glyph * 8 + y] >> (7 - x)) & 1) === 1;

function atlas(cell: number, pixel: (glyph: number, x: number, y: number) => readonly number[]): Pixels {
  const width = COLUMNS * cell;
  const height = ROWS * cell;
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const glyph = Math.floor(y / cell) * COLUMNS + Math.floor(x / cell);
      rgba.set(pixel(glyph, x % cell, y % cell), (y * width + x) * 4);
    }
  }
  return { width, height, rgba };
}

export function bitmapFont(glyphs: Uint8Array): Pixels {
  return atlas(8, (glyph, x, y) => isSet(glyphs, glyph, x, y) ? [255, 255, 255, 255] : [0, 0, 0, 0]);
}

export function distanceFont(glyphs: Uint8Array): Pixels {
  return atlas(8 + 2 * PAD, (glyph, x, y) => {
    const [px, py] = [x - PAD + 0.5, y - PAD + 0.5];
    const inside = isSet(glyphs, glyph, Math.floor(px), Math.floor(py));
    const distance = Math.fround(Math.sqrt(squaredDistanceToEdge(glyphs, glyph, px, py)));
    const value = Math.fround(0.5 + (inside ? distance : -distance) / (2 * PAD));
    const byte = Math.trunc(Math.fround(Math.min(Math.max(value, 0), 1) * 255));
    return [byte, byte, byte, 255];
  });
}

/** To the nearest side between a pixel that is set and one that is not. */
function squaredDistanceToEdge(glyphs: Uint8Array, glyph: number, px: number, py: number): number {
  const outside = (value: number, low: number) => Math.max(low - value, 0, value - low - 1);
  let nearest = Infinity;
  for (let y = -1; y <= 8; y++) {
    for (let x = -1; x <= 8; x++) {
      const set = isSet(glyphs, glyph, x, y);
      if (set !== isSet(glyphs, glyph, x + 1, y)) nearest = Math.min(nearest, (px - x - 1) ** 2 + outside(py, y) ** 2);
      if (set !== isSet(glyphs, glyph, x, y + 1)) nearest = Math.min(nearest, (py - y - 1) ** 2 + outside(px, x) ** 2);
    }
  }
  return nearest;
}
