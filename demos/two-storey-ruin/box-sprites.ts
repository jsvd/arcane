/** Boxes as sprites with a depth, for everything in the ruin and on the bridge. */
import { drawSprite, uploadRgbaTexture } from "../../runtime/rendering/index.ts";
import type { TextureId } from "../../runtime/rendering/index.ts";
import { pickSpots, pickSurfaces, spaceToPixels } from "../../runtime/spatial/index.ts";
import type { Box } from "../../runtime/spatial/index.ts";
import type { rgb } from "../../runtime/ui/index.ts";
import { RUIN_VIEW } from "./ruin.ts";

export type Color = ReturnType<typeof rgb>;
export type BoxLook = {
  tint: Color;
  layer: number;
  depth: number;
  opacity?: number;
  /** Leave out every second strip of 4 pixels, as in a fence. */
  gaps?: boolean;
};

/** The pixels around a box, as a sprite. They are whole numbers when its sides are multiples of 4 units. */
function boundsOf({ area: { x0, y0, x1, y1 }, bottom, top }: Box): { x: number; y: number; w: number; h: number } {
  const { x } = spaceToPixels(x0, y1, top, RUIN_VIEW);
  const { y } = spaceToPixels(x0, y0, top, RUIN_VIEW);
  return { x, y, w: spaceToPixels(x1, y0, top, RUIN_VIEW).x - x, h: spaceToPixels(x1, y1, bottom, RUIN_VIEW).y - y };
}

/** Three gray faces of a box, to be tinted. A pixel is a part of it exactly where a click would hit it. */
function boxTexture(columns: number, rows: number, height: number, gaps: boolean): TextureId {
  const box = { id: "box", area: { x0: 0, y0: 0, x1: columns, y1: rows }, bottom: 0, top: height };
  const { x, y, w, h } = boundsOf(box);
  const corner = spaceToPixels(columns, rows, 0, RUIN_VIEW).x;
  const pixels = new Uint8Array(w * h * 4);
  for (let row = 0; row < h; row++) {
    for (let column = 0; column < w; column++) {
      const [px, py] = [x + column + 0.5, y + row + 0.5];
      if ((gaps && column % 8 >= 4) || !pickSpots([box], px, py, RUIN_VIEW).length) continue;
      const light = pickSurfaces([box], px, py, RUIN_VIEW).length ? 255 : px < corner ? 150 : 110;
      pixels.set([light, light, light, 255], (row * w + column) * 4);
    }
  }
  return uploadRgbaTexture(`box ${columns} ${rows} ${height} ${gaps}`, w, h, pixels);
}

const textures = new Map<string, TextureId>();

export function drawBox(box: Box, { tint, layer, depth, opacity = 1, gaps = false }: BoxLook): void {
  const { area: { x0, y0, x1, y1 }, bottom, top } = box;
  const size = [x1 - x0, y1 - y0, top - bottom] as const;
  const key = `${size} ${gaps}`;
  if (!textures.has(key)) textures.set(key, boxTexture(...size, gaps));
  drawSprite({ textureId: textures.get(key)!, ...boundsOf(box), tint, opacity, layer, depth, inSpace: box });
}
