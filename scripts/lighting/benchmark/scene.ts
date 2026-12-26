/**
 * What the benchmark draws. Most kinds of light fall on stone ground over the whole picture. Every pixel is drawn once and
 * reached by every lamp. The boxes are thin plates that float over the ground, which count for "rays" and "floors" alike.
 * They shade few pixels, and the ground is one sprite, so nearly every pixel is tested against all of them, the worst case.
 *
 * "level" is the other end: rays among rooms that fill the picture, drawn tile by tile, with lamps that reach eight tiles.
 * Most boxes cannot stand between a tile and a lamp.
 */
import {
  addOccluder, addPointLight, createMaterial, disableGlobalIllumination, drawSprite, enableGlobalIllumination, lightSpace,
  setAmbientLight, setBackgroundColor, setCamera, uploadRgbaTexture,
} from "../../../runtime/rendering/index.ts";
import type { MaterialId, TextureId } from "../../../runtime/rendering/index.ts";
import { drawOrder, pickSpots, pixelsToSpace, spaceToPixels, tileParts, TILE_UNITS as T } from "../../../runtime/spatial/index.ts";
import type { Volume } from "../../../runtime/spatial/index.ts";

export type Light = {
  kind: "none" | "points" | "normals" | "gi" | "floors" | "rays" | "level";
  /** "none" has none, and a "level" that is only there to compare. */
  lamps: number;
  /** Only "floors", "rays" and "level" have some. */
  boxes: number;
};
/** Logical pixels. */
export type View = { width: number; height: number };

export const LAMPS = [1, 4, 8];
export const BOXES = [4, 16, 64, 256];
export const LEVEL_BOXES = [16, 64, 256];
const plain = (kind: Light["kind"], lamps: number): Light => ({ kind, lamps, boxes: 0 });
export const NO_LIGHT = plain("none", 0);
/** About a real level: the gatehouse has 14 boxes and 2 lamps. */
export const TYPICAL: Light = { kind: "rays", lamps: 4, boxes: 16 };
/** Each kind goes from little to much work. */
export const LIGHTS: readonly Light[] = [
  NO_LIGHT, ...LAMPS.map((lamps) => plain("points", lamps)), ...LAMPS.map((lamps) => plain("normals", lamps)), plain("gi", 4),
  ...(["floors", "rays"] as const).flatMap((kind) => BOXES.flatMap((boxes) => LAMPS.map((lamps) => ({ kind, lamps, boxes })))),
  ...LEVEL_BOXES.flatMap((boxes) => [0, ...LAMPS].map((lamps): Light => ({ kind: "level", lamps, boxes }))),
];
/** The same picture without light. */
export const darkOf = ({ kind, boxes }: Light): Light => kind === "level" ? { kind, lamps: 0, boxes } : NO_LIGHT;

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

const at = ({ x, y }: { x: number; y: number }, z: number) => ({ ...pixelsToSpace(x, y, z, VIEW), z });
const box = (id: string, x0: number, y0: number, x1: number, y1: number, bottom: number, top: number): Volume =>
  ({ id, area: { x0, y0, x1, y1 }, bottom, top });

/** Rooms that fill the picture, with four boxes each: walls in the north and west, a balcony along one, and a crate. */
export function levelOf(boxes: number, { width, height }: View): Volume[] {
  const rooms = boxes / 4;
  /** Tiles along a side of a room. A tile covers T * T pixels. */
  const side = Math.max(2, Math.floor(Math.sqrt(width * height / rooms) / T));
  const middle = at({ x: width / 2, y: height / 2 }, 0);
  const cells = Array.from({ length: 41 * 41 }, (_, i) => {
    const [gx, gy] = [i % 41 - 20, Math.floor(i / 41) - 20].map((cell) => cell * side) as [number, number];
    const { x, y } = spaceToPixels((gx + side / 2) * T, (gy + side / 2) * T, 0, VIEW);
    return { gx, gy, away: Math.hypot((x - width / 2) / width, (y - height / 2) / height) };
  }).sort((a, b) => a.away - b.away || a.gx - b.gx || a.gy - b.gy).slice(0, rooms);
  const solids = cells.flatMap(({ gx, gy }, i): Volume[] => {
    const [x, y, door] = [gx * T, gy * T, (side - 1) * T];
    return [
      box(`north ${i}`, x, y, x + door, y + 8, 0, 96), box(`west ${i}`, x, y + T, x + 8, y + T + door, 0, 96),
      box(`balcony ${i}`, x, y, x + side * T, y + T, 96, 104), box(`crate ${i}`, x + door + 16, y + door + 16, x + door + 48, y + door + 48, 0, 40),
    ];
  });
  // The ground stops light too. It takes the place of a crate, so that the number of boxes stays
  const far = 64 * T;
  const tile = (value: number) => Math.floor(value / T) * T;
  return [box("ground", tile(middle.x) - far, tile(middle.y) - far, tile(middle.x) + far, tile(middle.y) + far, -16, 0), ...solids.slice(0, -1)];
}

/** Pixels of a box in the picture. One unit is one pixel. */
function boundsOf({ area: { x0, y0, x1, y1 }, bottom, top }: Volume): { x: number; y: number; w: number; h: number } {
  return { x: spaceToPixels(x0, y1, 0, VIEW).x, y: spaceToPixels(x0, y0, top, VIEW).y, w: x1 - x0 + y1 - y0, h: (x1 - x0 + y1 - y0) / 2 + top - bottom };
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

  /** A picture for each shape of a part of a level, transparent around it. */
  const looks = new Map<string, { textureId: TextureId; materialId: MaterialId }>();
  const shapeOf = ({ area: { x0, y0, x1, y1 }, bottom, top }: Volume) => `${x1 - x0} ${y1 - y0} ${top - bottom}`;
  for (const part of [box("", 0, 0, T, T, -16, 0), box("", 0, 0, T, 8, 0, 96), box("", 0, 0, 8, T, 0, 96), box("", 0, 0, T, T, 96, 104), box("", 16, 16, 48, 48, 0, 40)]) {
    const { x, y, w, h } = boundsOf(part);
    const color = new Uint8Array(w * h * 4), relief = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const [px, py] = [i % w, Math.floor(i / w)];
      const joint = px % 32 === 0 || py % 16 === 0;
      if (pickSpots([part], x + px + 0.5, y + py + 0.5, VIEW).length) color.set(joint ? [120, 115, 110, 255] : [205, 200, 190, 255], i * 4);
      relief.set([px % 32 < 3 ? 80 : 128, py % 16 < 3 ? 176 : 128, 230, 255], i * 4);
    }
    const name = `benchmark ${shapeOf(part)}`;
    looks.set(shapeOf(part), {
      textureId: uploadRgbaTexture(name, w, h, color), materialId: createMaterial({ normal: { name: `${name} relief`, width: w, height: h, pixels: relief } }),
    });
  }

  const drawLevel = ({ lamps, boxes }: Light, view: View, copies: number): void => {
    const solids = levelOf(boxes, view);
    const parts = solids.flatMap(tileParts).filter((part) => {
      const { x, y, w, h } = boundsOf(part);
      return x < view.width && x + w > 0 && y < view.height && y + h > 0;
    });
    const depths = drawOrder(parts, VIEW);
    const inSpace = lamps > 0;
    for (let copy = 0; copy < copies; copy++) {
      parts.forEach((part, i) => {
        const { textureId, materialId } = looks.get(shapeOf(part))!;
        // Each copy in front of the last one, or the depth would hide it
        drawSprite({ textureId, ...boundsOf(part), layer: copy, depth: depths[i], ...(inSpace && { materialId, inSpace: part }) });
      });
    }
    if (!inSpace) return setAmbientLight(1, 1, 1);
    const report = lightSpace({
      solids, view: VIEW, ambient: { r: 0.1, g: 0.1, b: 0.15 }, shadows: "rays",
      // Every second one is above the balconies
      lights: spread(lamps, view).map((place, i) => ({ ...at(place, i % 2 ? 176 : 72), radius: 8 * T, g: 0.8, b: 0.6, intensity: 3 })),
    });
    if (report.leftOut.boxes || report.lights !== lamps) throw new Error(`The engine left out lights or boxes: ${JSON.stringify(report)}`);
  };

  return (light, view, copies = 1) => {
    const { kind, lamps, boxes } = light;
    const inSpace = kind === "floors" || kind === "rays";
    setBackgroundColor({ r: 0, g: 0, b: 0 });
    setCamera(0, 0);
    const places = spread(lamps, view);

    if (kind === "gi") enableGlobalIllumination();
    else disableGlobalIllumination();
    if (kind === "level") return drawLevel(light, view, copies);
    if (kind === "none") setAmbientLight(1, 1, 1);
    else setAmbientLight(0.1, 0.1, 0.15);
    if (inSpace) {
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
