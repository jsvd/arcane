/**
 * A stone wall made of numbers: its colors, its normal map and glowing runes. All three images have
 * the same layout, so any part of them can be drawn as an atlas frame.
 */
import { createMaterial, uploadRgbaTexture, type MaterialId, type TextureId } from "../../runtime/rendering/index.ts";

/** Pixels per side. The wall repeats after this. */
export const WALL_SIZE = 128;
const BRICK_W = 32;
const BRICK_H = 16;

/** A number from 0 to 1 that depends only on its arguments. */
function noise(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 0xffffffff;
}

/** The brick that a pixel is on, and how far the pixel is from the nearest edge of it. */
function brickAt(x: number, y: number) {
  const row = Math.floor(y / BRICK_H);
  const shifted = x + (row % 2) * (BRICK_W / 2);
  const inX = shifted % BRICK_W;
  const inY = y % BRICK_H;
  return {
    column: Math.floor(shifted / BRICK_W) % (WALL_SIZE / BRICK_W), row,
    edge: Math.min(inX, BRICK_W - 1 - inX, inY, BRICK_H - 1 - inY),
  };
}

/** Height of the surface in pixels: bevelled bricks with a rough face, and mortar between them. */
function heightAt(x: number, y: number): number {
  const px = (x + WALL_SIZE) % WALL_SIZE;
  const py = (y + WALL_SIZE) % WALL_SIZE;
  return Math.min(brickAt(px, py).edge, 3) * 0.9 + noise(px >> 1, py >> 1, 1) * 0.8;
}

const RUNES = ["#.#\n###\n.#.\n.#.\n###", "###\n#..\n##.\n#..\n#..", ".#.\n#.#\n#.#\n.#.\n###"].map((rows) => rows.split("\n"));

/** Whether a rune is cut into the wall here. Every tenth brick has one, two pixels per dot. */
function runeAt(x: number, y: number): boolean {
  const { column, row } = brickAt(x, y);
  if ((row * 4 + column) % 10 !== 1) return false;
  const inX = ((x + (row % 2) * (BRICK_W / 2)) % BRICK_W) - 13;
  const inY = (y % BRICK_H) - 3;
  return RUNES[row % RUNES.length][inY >> 1]?.[inX >> 1] === "#";
}

/** Pixels with an alpha of 255, or 0 where `hole` says so. */
function image(texel: (x: number, y: number) => [number, number, number], hole = (_x: number, _y: number) => false): Uint8Array {
  const pixels = new Uint8Array(WALL_SIZE * WALL_SIZE * 4);
  for (let y = 0; y < WALL_SIZE; y++) {
    for (let x = 0; x < WALL_SIZE; x++) pixels.set([...texel(x, y), hole(x, y) ? 0 : 255], (y * WALL_SIZE + x) * 4);
  }
  return pixels;
}

/** Two windows with round tops, 28 wide. The left one is at `WINDOW`. */
export const WINDOW = { x: 18, y: 24, w: 28, h: 72 };
const windowAt = (x: number, y: number): boolean => {
  const inX = (x % 64) - WINDOW.x + 0.5;
  const inY = y - WINDOW.y + 0.5;
  const r = WINDOW.w / 2;
  return inX > 0 && inX < WINDOW.w && inY < WINDOW.h && (inY > r || Math.hypot(inX - r, inY - r) < r);
};

/** A direction as a texel of a normal map. 128 is zero, and green is up. */
export function encodeNormal(right: number, up: number, out: number): [number, number, number] {
  const length = Math.hypot(right, up, out);
  return [right, up, out].map((n) => Math.round(128 + (n / length) * 127)) as [number, number, number];
}

/** The slope of the surface. A surface that rises to the right faces left. */
export const wallNormals = (): Uint8Array => image((x, y) =>
  encodeNormal(heightAt(x - 1, y) - heightAt(x + 1, y), heightAt(x, y + 1) - heightAt(x, y - 1), 2));

/** `windowsId` is the same wall with holes. */
export function createWall(): { textureId: TextureId; windowsId: TextureId; materialId: MaterialId } {
  const side = { width: WALL_SIZE, height: WALL_SIZE };
  const stone = (x: number, y: number): [number, number, number] => {
    const { column, row, edge } = brickAt(x, y);
    const shade = (edge === 0 ? 95 : 165 + noise(column, row, 2) * 40) - noise(x, y, 3) * 18;
    return [shade, shade * 0.96, shade * 0.9];
  };
  return {
    textureId: uploadRgbaTexture("stone-wall", WALL_SIZE, WALL_SIZE, image(stone)),
    windowsId: uploadRgbaTexture("stone-wall-windows", WALL_SIZE, WALL_SIZE, image(stone, windowAt)),
    materialId: createMaterial({
      normal: { name: "stone-wall-normal", ...side, pixels: wallNormals() },
      emissive: { name: "stone-wall-runes", ...side, pixels: image((x, y) => runeAt(x, y) ? [60, 200, 255] : [0, 0, 0]) },
    }),
  };
}
