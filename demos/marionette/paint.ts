/**
 * The pictures of the puppet, painted pixel by pixel, so that the demo needs no files. It knows nothing of bones:
 * each part has a rectangle in the sheet and a place on the puppet at rest, and the meshes are laid over them.
 */

type Color = readonly [number, number, number];
/** Distance to the edge of a shape, below 0 inside. */
type Shape = (x: number, y: number) => number;

/** Where a part is in the sheet, and where the top left corner of that rectangle is on the puppet, whose feet are at 0, 0. */
export type Part = Readonly<{ u: number; v: number; w: number; h: number; x: number; y: number }>;

export const SHEET = { width: 256, height: 256 };
export const PARTS = {
  arm: { u: 0, v: 0, w: 28, h: 92, x: -14, y: -164 },
  leg: { u: 32, v: 0, w: 44, h: 108, x: -16, y: -106 },
  body: { u: 80, v: 0, w: 60, h: 92, x: -30, y: -168 },
  head: { u: 144, v: 0, w: 72, h: 80, x: -32, y: -240 },
  cape: { u: 0, v: 112, w: 72, h: 112, x: -58, y: -160 },
} satisfies Record<string, Part>;
/** Pictures of what a hand holds, with the point that it grips. Both point to the right. */
export const TOOLS = {
  sword: { x: 80, y: 112, w: 96, h: 28, pivot: { x: 14, y: 14 } },
  torch: { x: 80, y: 144, w: 48, h: 16, pivot: { x: 12, y: 8 } },
};
/** Four frames of a flame in a row, for a plain sprite animation. */
export const FLAME = { width: 32, height: 40, frames: 4 };

const INK: Color = [38, 26, 48];
const CLOTH: Color = [52, 116, 122];
const SKIN: Color = [236, 188, 148];
const RED: Color = [186, 58, 62];
const GOLD: Color = [232, 184, 84];
const LEATHER: Color = [120, 76, 52];
const STEEL: Color = [196, 208, 222];

/** A line that is `ra` thick at one end and `rb` at the other. */
const limb = (ax: number, ay: number, ra: number, bx: number, by: number, rb: number): Shape => (x, y) => {
  const [dx, dy] = [bx - ax, by - ay];
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return Math.sqrt((x - ax - dx * t) ** 2 + (y - ay - dy * t) ** 2) - ra - (rb - ra) * t;
};
const disc = (cx: number, cy: number, r: number): Shape => (x, y) => Math.sqrt((x - cx) ** 2 + (y - cy) ** 2) - r;
const box = (x0: number, y0: number, x1: number, y1: number): Shape => (x, y) => Math.max(x0 - x, x - x1, y0 - y, y - y1);
const both = (a: Shape, b: Shape): Shape => (x, y) => Math.max(a(x, y), b(x, y));

class Canvas {
  readonly pixels: Uint8Array;
  readonly width: number;
  readonly height: number;
  constructor(width: number, height: number) {
    [this.width, this.height] = [width, height];
    this.pixels = new Uint8Array(width * height * 4);
  }

  /** Paint a shape with an ink outline, lighter towards the upper left. Shapes are placed in the rectangle at `u, v`. */
  fill({ u, v, w, h }: { u: number; v: number; w: number; h: number }, shape: Shape, color: Color, outline = 2): void {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const distance = shape(x + 0.5, y + 0.5);
        if (distance > 0) continue;
        const slope = shape(x - 2.5, y - 1.5) - distance; // Above 0 where the edge towards the light is near
        const light = distance > -outline ? 0 : 0.92 + 0.05 * slope;
        const at = ((v + y) * this.width + u + x) * 4;
        color.forEach((channel, i) => { this.pixels[at + i] = light === 0 ? INK[i] : Math.min(255, channel * light); });
        this.pixels[at + 3] = 255;
      }
    }
  }
}

export function paintSheet(): Uint8Array {
  const canvas = new Canvas(SHEET.width, SHEET.height);
  const { arm, leg, body, head, cape } = PARTS;

  canvas.fill(cape, both(limb(50, 4, 14, 24, 96, 38), box(2, 2, 70, 108)), RED);
  canvas.fill(cape, both(limb(50, 4, 14, 24, 96, 38), box(2, 97, 70, 108)), GOLD);

  canvas.fill(arm, limb(14, 14, 11, 14, 74, 8), CLOTH);
  canvas.fill(arm, limb(14, 60, 10, 14, 66, 10), GOLD);
  canvas.fill(arm, disc(14, 79, 10), SKIN);

  canvas.fill(leg, limb(16, 14, 13, 16, 90, 10), LEATHER);
  canvas.fill(leg, limb(16, 66, 12, 16, 96, 10), INK);
  canvas.fill(leg, both(limb(16, 97, 11, 33, 99, 9), box(0, 0, 44, 106)), [84, 60, 88]);

  canvas.fill(body, limb(30, 24, 21, 30, 66, 23), CLOTH);
  canvas.fill(body, both(limb(30, 24, 21, 30, 66, 23), box(0, 58, 60, 68)), LEATHER);
  canvas.fill(body, disc(34, 63, 7), GOLD);

  canvas.fill(head, limb(32, 66, 9, 32, 76, 9), SKIN);
  canvas.fill(head, limb(30, 46, 24, 36, 46, 24), SKIN);
  canvas.fill(head, limb(58, 50, 5, 63, 52, 4), SKIN);
  canvas.fill(head, both(limb(24, 34, 22, 40, 32, 20), box(0, 0, 72, 38)), RED);
  canvas.fill(head, limb(6, 38, 5, 66, 36, 5), GOLD);
  canvas.fill(head, limb(18, 14, 8, 4, 6, 4), RED);
  canvas.fill(head, disc(48, 47, 4), INK);
  canvas.fill(head, limb(46, 62, 1.5, 54, 60, 1.5), INK);

  const [sword, torch] = [TOOLS.sword, TOOLS.torch].map(({ x, y, w, h }) => ({ u: x, v: y, w, h }));
  canvas.fill(sword, limb(24, 14, 7, 90, 14, 4), STEEL);
  canvas.fill(sword, limb(6, 14, 4, 24, 14, 4), LEATHER);
  canvas.fill(sword, limb(26, 4, 4, 26, 24, 4), GOLD);
  canvas.fill(torch, limb(4, 8, 4, 38, 8, 5), LEATHER);
  canvas.fill(torch, limb(38, 8, 7, 41, 8, 7), INK);
  return canvas.pixels;
}

export function paintFlame(): Uint8Array {
  const { width, height, frames } = FLAME;
  const canvas = new Canvas(width * frames, height);
  [0, 5, 1, -4].forEach((lean, i) => {
    const frame = { u: i * width, v: 0, w: width, h: height };
    canvas.fill(frame, limb(16, 28, 10, 16 + lean, 8 + i % 2 * 4, 2), [240, 120, 50], 0);
    canvas.fill(frame, limb(16, 30, 6, 16 + lean / 2, 18, 2), [255, 222, 120], 0);
  });
  return canvas.pixels;
}
