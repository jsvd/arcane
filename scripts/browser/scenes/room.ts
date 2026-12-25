/** A floor with a wall and a pillar in gray stone, for scenes. */
import { drawSprite, uploadRgbaTexture } from "../../../runtime/rendering/index.ts";
import { pickSpots, spaceToPixels } from "../../../runtime/spatial/index.ts";
import type { Volume } from "../../../runtime/spatial/index.ts";

export const VIEW = { tileW: 128, tileH: 64, tileZ: 64 };
const box = (id: string, x0: number, y0: number, x1: number, y1: number, bottom: number, top: number): Volume => ({ id, area: { x0, y0, x1, y1 }, bottom, top });
/** From the back to the front. */
export const solids: readonly Volume[] = [
  box("ground", 0, 0, 320, 320, -16, 0),
  box("wall", 96, 128, 224, 144, 0, 80),
  box("pillar", 256, 128, 288, 160, 0, 120),
];

/** Draw a box as a sprite that is cut out where it is, on layer 0. */
export function drawPart(part: Volume): void {
  const { area: { x0, y0, x1, y1 }, bottom, top, id } = part;
  const at = (x: number, y: number, z: number) => spaceToPixels(x, y, z, VIEW);
  const [x, y] = [Math.floor(at(x0, y1, top).x), Math.floor(at(x0, y0, top).y)];
  const [w, h] = [Math.ceil(at(x1, y0, top).x) - x, Math.ceil(at(x1, y1, bottom).y) - y];
  let texture = textures.get(id);
  if (texture === undefined) {
    const color = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) if (pickSpots([part], x + i % w + 0.5, y + Math.floor(i / w) + 0.5, VIEW).length) color.set([150, 150, 160, 255], i * 4);
    textures.set(id, texture = uploadRgbaTexture(id, w, h, color));
  }
  drawSprite({ textureId: texture, x, y, w, h, inSpace: part });
}
const textures = new Map<string, number>();
