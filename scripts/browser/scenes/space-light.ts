/** Light in space: boxes with holes that stop it, an upright picture, relief, glow, cutouts and sprites without a place. */
import {
  addPointLight, createMaterial, drawSprite, lightSpace, onFrame, setAmbientLight, setBackgroundColor, setCamera, uploadRgbaTexture, withMask,
} from "../../../runtime/rendering/index.ts";
import type { MaterialId, TextureId } from "../../../runtime/rendering/index.ts";
import { drawOrder, pickSpots, spaceToPixels, tileParts } from "../../../runtime/spatial/index.ts";
import type { Volume } from "../../../runtime/spatial/index.ts";
import { drawCircle, drawRect, rgb } from "../../../runtime/ui/index.ts";

const VIEW = { tileW: 128, tileH: 64, tileZ: 64 };
const box = (id: string, x0: number, y0: number, x1: number, y1: number, bottom: number, top: number, holes?: Volume["holes"]): Volume =>
  ({ id, area: { x0, y0, x1, y1 }, bottom, top, ...(holes && { holes }) });
const solids = [
  box("ground", 0, 0, 256, 256, -16, 0),
  box("roof", 0, 0, 256, 128, 112, 128, [{ x0: 64, y0: 64, x1: 128, y1: 128 }]),
  box("pillar", 192, 160, 224, 192, 0, 80),
  box("wall", 0, 128, 16, 256, 0, 96),
];

type Look = { textureId: TextureId; materialId?: MaterialId; x: number; y: number; w: number; h: number };
/** A part of a box in gray stone, cut out where a click would hit it. */
function lookOf(part: Volume): Look {
  const { area: { x0, y0, x1, y1 }, bottom, top, id } = part;
  const at = (x: number, y: number, z: number) => spaceToPixels(x, y, z, VIEW);
  const [x, y] = [Math.floor(at(x0, y1, top).x), Math.floor(at(x0, y0, top).y)];
  const [w, h] = [Math.ceil(at(x1, y0, top).x) - x, Math.ceil(at(x1, y1, bottom).y) - y];
  const color = new Uint8Array(w * h * 4), relief = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const [px, py] = [i % w, Math.floor(i / w)];
    if (pickSpots([part], x + px + 0.5, y + py + 0.5, VIEW).length) color.set([210, 200 - (px >> 3) % 2 * 20, 190, 255], i * 4);
    relief.set([(px >> 2) % 4 === 0 ? 180 : 128, (py >> 2) % 4 === 0 ? 170 : 128, 240, 255], i * 4);
  }
  const name = `${id} ${x0} ${y0}`;
  const look: Look = { textureId: uploadRgbaTexture(name, w, h, color), x, y, w, h };
  if (id === "ground") look.materialId = createMaterial({ normal: { name: `${name} relief`, width: w, height: h, pixels: relief } });
  return look;
}
const parts = solids.flatMap(tileParts);
const looks = parts.map(lookOf);
const depths = drawOrder(parts, VIEW);
const gem = createMaterial({ emissive: { name: "gem", width: 1, height: 1, pixels: new Uint8Array([90, 20, 160, 255]) } });

onFrame(() => {
  setBackgroundColor(rgb(20, 20, 30));
  setCamera(-390, -190, 1);
  // These light only what has no place
  setAmbientLight(0.5, 0.5, 0.5);
  addPointLight(320, 40, 120, 1, 1, 0.2, 0.8);

  parts.forEach((part, i) => drawSprite({ ...looks[i], depth: depths[i], inSpace: part, opacity: part.id === "roof" ? 0.75 : 1 }));
  const stand = (x: number, y: number, more: object) => {
    const foot = spaceToPixels(x, y, 0, VIEW);
    const inSpace = { area: { x0: x - 12, y0: y - 12, x1: x + 12, y1: y + 12 }, bottom: 0, top: 56, upright: true };
    drawSprite({ color: rgb(230, 230, 230), x: foot.x - 12, y: foot.y - 56, w: 24, h: 56, layer: 1, inSpace, ...more });
  };
  stand(150, 210, {});
  stand(100, 100, { materialId: gem });
  withMask(() => drawCircle(spaceToPixels(230, 230, 0, VIEW).x, spaceToPixels(230, 230, 0, VIEW).y - 30, 18), () => stand(230, 230, { flipX: true }));

  drawSprite({ color: rgb(200, 200, 200), x: 280, y: 0, w: 100, h: 100, layer: 2 });
  drawRect(10, 10, 60, 20, { color: rgb(200, 200, 200), screenSpace: true });

  lightSpace({
    solids, view: VIEW, ambient: { r: 0.05, g: 0.05, b: 0.09 }, shadows: "rays",
    lights: [{ x: 96, y: 96, z: 200, radius: 420, g: 0.8, b: 0.5, intensity: 6 }, { x: 120, y: 220, z: 40, radius: 260, r: 0.3, g: 0.6, intensity: 1.2 }],
  });
});
