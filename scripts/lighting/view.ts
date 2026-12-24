/** What the camera sees: the surface behind each pixel, in the isometric view of the two-storey ruin. */
import { FLOOR, STOREY, volumesOf } from "./balcony.ts";
import type { Balcony } from "./balcony.ts";
import { RELIEF_SIZE } from "./relief.ts";
import { hit, nearest, NORMALS, packBoxes, UP } from "./trace.ts";
import type { Boxes } from "./trace.ts";

export const WIDTH = 336;
export const HEIGHT = 320;
/** Pixel of the view at the left top corner of the picture. */
export const CORNER = { x: -168, y: -172 };

/** Where a point in space is drawn, in pixels of the picture. The same as `spaceToPixels` with `RUIN_VIEW`. */
export const toPicture = (x: number, y: number, z: number) =>
  ({ x: (x - y) / 2 - CORNER.x, y: (x + y) / 4 - 16 - z / 2 - CORNER.y });

export type Surfaces = Readonly<{
  boxes: Boxes;
  /** Pixels that show something, and the point, face and box for each entry of this list. */
  pixels: Int32Array;
  points: Float32Array;
  faces: Uint8Array;
  owners: Uint8Array;
  storeys: Uint8Array;
  /** Whether the surface has the stones of relief.ts. */
  stones: Uint8Array;
}>;

/** How far rays start from their surface. */
export const LIFT = 0.01;

export function surfacesOf(state: Balcony): Surfaces {
  const boxes = packBoxes(volumesOf(state));
  const pixels: number[] = [], points: number[] = [], faces: number[] = [], owners: number[] = [];
  for (let py = 0; py < HEIGHT; py++) {
    for (let px = 0; px < WIDTH; px++) {
      // Everything on this line is drawn at the middle of this pixel.
      const start = 1000;
      const across = 2 * (px + 0.5 + CORNER.x), down = 4 * (py + 0.5 + CORNER.y + 16 + start / 2);
      const [x, y] = [(across + down) / 2, (down - across) / 2];
      const t = nearest(boxes, x, y, start, -1, -1, -1);
      if (t === Infinity) continue;
      const [nx, ny, nz] = NORMALS[hit.face];
      pixels.push(py * WIDTH + px);
      points.push(x - t + nx * LIFT, y - t + ny * LIFT, start - t + nz * LIFT);
      faces.push(hit.face);
      owners.push(hit.box);
    }
  }
  const stony = boxes.ids.map((id) => id === "ground" || id === "balcony");
  return {
    boxes, pixels: Int32Array.from(pixels), points: Float32Array.from(points), faces: Uint8Array.from(faces), owners: Uint8Array.from(owners),
    storeys: Uint8Array.from(faces, (_, i) => points[i * 3 + 2] >= STOREY ? 1 : 0),
    stones: Uint8Array.from(faces, (face, i) => face === UP && stony[owners[i]] ? 1 : 0),
  };
}

/** Texel of the stones at a point of a floor. */
export const texelAt = (x: number, y: number) => (Math.floor(y) & RELIEF_SIZE - 1) * RELIEF_SIZE + (Math.floor(x) & RELIEF_SIZE - 1);

export { FLOOR };
