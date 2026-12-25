/** Draws frames of the painted sheets. `tools/bake.ts` makes them. */
import { drawSprite, loadTexture } from "../../../runtime/rendering/index.ts";
import type { SpriteOptions } from "../../../runtime/rendering/index.ts";
import type { Color } from "../../../runtime/ui/index.ts";
import type { Direction } from "./level.ts";
import { DIRECTIONS, FRAMES, RES, SHEETS } from "./frames.ts";
import type { Frame, Sheet } from "./frames.ts";

const textures = new Map<Sheet, number>();
const textureOf = (sheet: Sheet): number => {
  let id = textures.get(sheet);
  if (id === undefined) {
    id = loadTexture(`../assets/${sheet}.png`, { filtering: "linear" });
    textures.set(sheet, id);
  }
  return id;
};

export function frameOf(name: string): Frame {
  const frame = FRAMES[name];
  if (!frame) throw new Error(`There is no picture "${name}". Add it to tools/bake.ts and run it`);
  return frame;
}

/** Which of the painted sides shows a figure that looks this way. */
export const sideOf = ({ dx, dy }: Direction): number =>
  ((Math.round((Math.atan2(dy, dx) / (2 * Math.PI)) * DIRECTIONS) % DIRECTIONS) + DIRECTIONS) % DIRECTIONS;

/** `high` makes it higher or lower, and its point on the floor stays. */
type Look = Readonly<{ tint?: Color; scale?: number; high?: number }> & Pick<SpriteOptions, "layer" | "depth" | "opacity" | "rotation" | "screenSpace" | "shaderId">;

/** Draws a frame with its point on the floor at x, y in pixels at zoom 1. */
export function drawFrame(name: string, x: number, y: number, { scale = 1, high = 1, ...look }: Look): void {
  const [sheet, sx, sy, w, h, left, top] = frameOf(name);
  const [sheetW, sheetH] = SHEETS[sheet];
  drawSprite({
    textureId: textureOf(sheet), x: x + left * scale, y: y + top * scale * high, w: (w / RES) * scale, h: (h / RES) * scale * high,
    uv: { x: sx / sheetW, y: sy / sheetH, w: w / sheetW, h: h / sheetH }, ...look,
  });
}

/** Loads all sheets, so that none is loaded in the middle of a game. */
export function loadPictures(): void {
  for (const sheet of Object.keys(SHEETS) as Sheet[]) textureOf(sheet);
}
