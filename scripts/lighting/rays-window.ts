/**
 * The balcony of balcony.ts in the engine, for check-rays.mjs. White surfaces, so a pixel is its light. The floors have
 * the stones of relief.ts as normal maps. Held keys choose the picture: "1" to "3" the level, "a" to "f" the bits of the
 * number of the frame, and "z" floors instead of rays.
 */
import { registerAgent } from "../../runtime/agent/index.ts";
import { createMaterial, drawSprite, isKeyDown, lightSpace, onFrame, setBackgroundColor, setCamera, uploadRgbaTexture } from "../../runtime/rendering/index.ts";
import type { MaterialId, TextureId } from "../../runtime/rendering/index.ts";
import { createWorld, defineGame } from "../../runtime/sim/index.ts";
import { drawOrder, pickSpots, spaceToPixels, tileParts } from "../../runtime/spatial/index.ts";
import type { Volume } from "../../runtime/spatial/index.ts";
import { RUIN_VIEW } from "../../demos/two-storey-ruin/ruin.ts";
import { play, VARIANTS, volumesOf } from "./balcony.ts";
import { TORCH } from "./methods.ts";
import { normals } from "./relief.ts";
import { CORNER, texelAt } from "./view.ts";

/** Ambient light of the ground in the study. Here it is the only one. */
export const AMBIENT = 0.00336;
const shots = VARIANTS.map((variant) => play(variant));

type Look = { textureId: TextureId; materialId?: MaterialId; x: number; y: number; w: number; h: number };
const looks = new Map<string, Look>();

/** A part of a box in white, cut out where a click would hit it. */
function lookOf(part: Volume): Look {
  const key = `${part.id} ${JSON.stringify([part.area, part.bottom, part.top])}`;
  const known = looks.get(key);
  if (known) return known;
  const { area: { x0, y0, x1, y1 }, bottom, top, id } = part;
  const at = (x: number, y: number, z: number) => spaceToPixels(x, y, z, RUIN_VIEW);
  const [x, y] = [Math.floor(at(x0, y1, top).x), Math.floor(at(x0, y0, top).y)];
  const [w, h] = [Math.ceil(at(x1, y0, top).x) - x, Math.ceil(at(x1, y1, bottom).y) - y];
  const white = new Uint8Array(w * h * 4), relief = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const [px, py] = [x + i % w + 0.5, y + Math.floor(i / w) + 0.5];
    if (pickSpots([part], px, py, RUIN_VIEW).length) white.set([255, 255, 255, 255], i * 4);
    // Where a floor is seen at this pixel. pixelsToSpace would round it
    const [across, down] = [px * 2, (py + 16 + top / 2) * 4];
    const [u, v] = [(down + across) / 2, (down - across) / 2];
    const n = texelAt(u, v) * 3;
    const [nx, ny, nz] = u < x1 && v < y1 ? [normals[n], normals[n + 1], normals[n + 2]] : [0, 0, 1];
    // Right and up in the picture of a floor
    relief.set([128 + Math.round(127 * (nx - ny) * Math.SQRT1_2), 128 - Math.round(127 * (nx + ny) * Math.SQRT1_2), 128 + Math.round(127 * nz), 255], i * 4);
  }
  const look: Look = { textureId: uploadRgbaTexture(key, w, h, white), x, y, w, h };
  if (id === "ground" || id === "balcony") look.materialId = createMaterial({ normal: { name: `${key} stones`, width: w, height: h, pixels: relief } });
  looks.set(key, look);
  return look;
}

const show = defineGame({ id: "rays-window", revision: 1, setup: () => ({}), actions: {} });
let report: unknown = null;
registerAgent({ game: show, world: () => createWorld(show, { seed: 1 }), commit: () => {}, probes: { report: () => report } });

setBackgroundColor({ r: 0, g: 0, b: 0 });
onFrame(() => {
  setCamera(CORNER.x, CORNER.y);
  const variant = ["1", "2", "3"].findIndex(isKeyDown);
  if (variant < 0) return;
  const frame = [..."abcdef"].reduce((sum, key, bit) => sum + (isKeyDown(key) ? 1 << bit : 0), 0);
  const { state } = shots[variant][frame];
  const volumes = volumesOf(state);
  const parts = volumes.flatMap(tileParts);
  drawOrder(parts, RUIN_VIEW).forEach((depth, i) => drawSprite({ ...lookOf(parts[i]), depth, inSpace: parts[i] }));
  report = lightSpace({
    solids: volumes, view: RUIN_VIEW, ambient: { r: AMBIENT, g: AMBIENT, b: AMBIENT }, shadows: isKeyDown("z") ? "floors" : "rays",
    lights: [{ ...state.torch, radius: 1e5, intensity: TORCH / 64 ** 2 }], // The study has no radius
  });
});
