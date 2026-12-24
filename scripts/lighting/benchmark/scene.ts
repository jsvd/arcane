/**
 * What the benchmark draws: stone ground over the whole picture, lit in different ways. Every pixel is drawn once and
 * reached by every lamp. A real game draws many pixels more than once, so it pays more. The boxes are thin plates that
 * float over the ground, which count for "rays" and "floors" alike. They shade few pixels, so nearly every pixel is
 * tested against all of them, the worst case.
 */
import {
  addOccluder, addPointLight, createMaterial, disableGlobalIllumination, drawSprite, enableGlobalIllumination, lightSpace,
  setAmbientLight, setBackgroundColor, setCamera, uploadRgbaTexture,
} from "../../../runtime/rendering/index.ts";
import type { MaterialId, TextureId } from "../../../runtime/rendering/index.ts";
import { pixelsToSpace } from "../../../runtime/spatial/index.ts";
import type { Volume } from "../../../runtime/spatial/index.ts";

export type Light = {
  kind: "none" | "points" | "normals" | "gi" | "floors" | "rays";
  lamps: number;
  /** Only "floors" and "rays" have some. */
  boxes: number;
};
/** Logical pixels. */
export type View = { width: number; height: number };

export const LAMPS = [1, 4, 8];
export const BOXES = [4, 16, 64, 256];
const plain = (kind: Light["kind"], lamps: number): Light => ({ kind, lamps, boxes: 0 });
export const NO_LIGHT = plain("none", 0);
/** About a real level: the gatehouse has 14 boxes and 2 lamps. */
export const TYPICAL: Light = { kind: "rays", lamps: 4, boxes: 16 };
/** Each kind goes from little to much work. */
export const LIGHTS: readonly Light[] = [
  NO_LIGHT, ...LAMPS.map((lamps) => plain("points", lamps)), ...LAMPS.map((lamps) => plain("normals", lamps)), plain("gi", 4),
  ...(["floors", "rays"] as const).flatMap((kind) => BOXES.flatMap((boxes) => LAMPS.map((lamps) => ({ kind, lamps, boxes })))),
];

export const sameLight = (a: Light, b: Light) => a.kind === b.kind && a.lamps === b.lamps && a.boxes === b.boxes;

const VIEW = { tileW: 128, tileH: 64, tileZ: 64 };
const STONE = 64;
const LAMP_HEIGHT = 256;
const FAR = 1e5;
const GROUND: Volume = { id: "ground", area: { x0: -FAR, y0: -FAR, x1: FAR, y1: FAR }, bottom: -16, top: 0 };

/** Spread `count` points evenly over the picture. The same ones every time. */
function spread(count: number, { width, height }: View): { x: number; y: number }[] {
  // Steps of the plastic number never line up, whatever the count
  return Array.from({ length: count }, (_, i) => ({ x: (0.5 + (i + 1) * 0.7548776662) % 1 * width, y: (0.5 + (i + 1) * 0.5698402910) % 1 * height }));
}

/** Load the stones. Returns a function that draws the picture `copies` times on top of itself in the current frame. */
export function loadScene(): (light: Light, view: View, copies?: number) => void {
  const color = new Uint8Array(STONE * STONE * 4), relief = new Uint8Array(STONE * STONE * 4);
  for (let i = 0; i < STONE * STONE; i++) {
    const [x, y] = [i % 32, Math.floor(i / STONE) % 32];
    const joint = x === 0 || y === 0;
    color.set(joint ? [120, 115, 110, 255] : [205, 200, 190, 255], i * 4);
    relief.set([x < 3 ? 80 : x > 28 ? 176 : 128, y < 3 ? 176 : y > 28 ? 80 : 128, 230, 255], i * 4);
  }
  const textureId: TextureId = uploadRgbaTexture("benchmark stone", STONE, STONE, color);
  const materialId: MaterialId = createMaterial({ normal: { name: "benchmark relief", width: STONE, height: STONE, pixels: relief } });

  return (light, view, copies = 1) => {
    const { kind, lamps, boxes } = light;
    const inSpace = kind === "floors" || kind === "rays";
    setBackgroundColor({ r: 0, g: 0, b: 0 });
    setCamera(0, 0);
    const places = spread(lamps, view);

    if (kind === "gi") enableGlobalIllumination();
    else disableGlobalIllumination();
    if (kind === "none") setAmbientLight(1, 1, 1);
    else setAmbientLight(0.1, 0.1, 0.15);
    if (inSpace) {
      const at = ({ x, y }: { x: number; y: number }, z: number) => ({ ...pixelsToSpace(x, y, z, VIEW), z });
      const solids = spread(boxes, view).map((place, i): Volume => {
        const { x, y } = at(place, 24);
        return { id: `plate ${i}`, area: { x0: x - 4, y0: y - 4, x1: x + 4, y1: y + 4 }, bottom: 24, top: 28 };
      });
      const report = lightSpace({
        solids, view: VIEW, ambient: { r: 0.1, g: 0.1, b: 0.15 }, shadows: kind,
        lights: places.map((place) => ({ ...at(place, LAMP_HEIGHT), radius: FAR, g: 0.8, b: 0.6, intensity: 16 / lamps })),
      });
      if (report.boxes !== boxes || report.lights !== lamps) throw new Error(`The engine left out lights or boxes: ${JSON.stringify(report)}`);
    } else {
      const radius = Math.max(view.width, view.height) * 1.5;
      for (const { x, y } of places) addPointLight(x, y, radius, 1, 0.8, 0.6, 1 / lamps);
      if (kind === "gi") for (const { x, y } of spread(16, view)) addOccluder({ x: x - 8, y: y - 8, width: 16, height: 16 });
    }

    const relit = inSpace || kind === "normals";
    // One sprite, so that a hundred copies cost script and the corners of sprites next to nothing
    const ground = { textureId, x: 0, y: 0, w: view.width, h: view.height, tileW: STONE, tileH: STONE };
    for (let copy = 0; copy < copies; copy++) drawSprite({ ...ground, ...(relit && { materialId }), ...(inSpace && { inSpace: GROUND }) });
  };
}
