import { draft } from "../host/frame.ts";
import { MAX_SPACE_BOXES, MAX_SPACE_LIGHTS } from "../host/layout.ts";
import { _refuseEffectInRule } from "../sim/rule-scope.ts";
import { _cutOut } from "../spatial/query.ts";
import type { Area, Box, IsoView, Point3, Volume } from "../spatial/types.ts";

/** A point light in space, in the units of a `Space`: 64 to a tile, along x, y and z alike. */
export type SpaceLight = Point3 & Readonly<{
  /** Where its light ends. */
  radius: number;
  /** Red, green and blue light from 0 to 1. Amounts and not a color, as in `setAmbientLight()`. Default: 1. */
  r?: number;
  g?: number;
  b?: number;
  /**
   * How bright a surface is that faces the light from one tile away: 1 is as bright as its texture. It falls with the
   * square of the distance, so a light two tiles over a floor needs 4 for the same. Default: 1.
   */
  intensity?: number;
}>;

/** Settings of {@link lightSpace}. */
export type SpaceLightOptions = Readonly<{
  /** What stops light: the solids of a space, and actors if they should cast shadows. Holes let light through. */
  solids: readonly Volume[];
  /** How the space is drawn. */
  view: IsoView;
  lights: readonly SpaceLight[];
  /** Light where no lamp reaches, for these sprites instead of `setAmbientLight()`. Others keep theirs. */
  ambient: Readonly<{ r: number; g: number; b: number }>;
  /**
   * How a pixel finds out whether a light reaches it.
   * - `"rays"`: a line to each light, against every box. Right for floors, walls and actors
   * - `"floors"`: only whether the line crosses a floor on its way. Light goes through walls and actors. It saves the
   *   boxes that it leaves out, and little else. A solid counts as a floor if it is lower than it is wide and long
   */
  shadows: "rays" | "floors";
}>;

/** What a frame uses of the lights and solids that it was given. */
export type SpaceLightReport = Readonly<{
  shadows: "rays" | "floors";
  /** Lights and boxes in use. A solid with holes is several boxes, and one that no light can reach is none. */
  lights: number;
  boxes: number;
  /** How many did not fit. Such a light is off, and light goes through such a box. */
  leftOut: Readonly<{ lights: number; boxes: number }>;
}>;

let warned = false;

/**
 * Light this frame in three dimensions, for levels with several floors. Without this call nothing changes and nothing
 * is paid. It lights the sprites that say where they are with `inSpace`, and no others. `setAmbientLight()`,
 * `addPointLight()` and the like do not reach those. Normal maps, emission and global illumination work as before.
 *
 * This is only a picture. Whether a guard sees the hero is for `checkLine()` in a rule to say. Dark is not hidden.
 *
 * A frame takes 8 lights and 256 boxes, lights first come first served and boxes in the order of `solids`. More are
 * left out. The result says how many, and the console says so once.
 *
 * **Slow on phones**, so let the player switch it off. The time goes with the pixels, the lights that reach a sprite and
 * the boxes that can stand between the two. Draw floors and walls tile by tile, and most boxes are skipped. For ground that
 * is one large sprite, one iPhone could take 1 light and 16 boxes on its whole screen. See the guide on lights.
 *
 * @example
 * const ambient = { r: 0.1, g: 0.1, b: 0.2 };
 * lightSpace({ solids: space.solids, view, ambient, shadows: "rays", lights: [{ ...torch, radius: 500, g: 0.7, b: 0.4 }] });
 * for (const part of space.solids.flatMap(tileParts)) drawSprite({ ...spriteOf(part), inSpace: part });
 */
export function lightSpace({ solids, view, lights, ambient, shadows }: SpaceLightOptions): SpaceLightReport {
  _refuseEffectInRule("lightSpace");
  const used = lights.slice(0, MAX_SPACE_LIGHTS);
  const casters = shadows === "rays" ? solids : solids.filter(isFloor);
  const found = casters.flatMap(boxesOf).filter((box) => used.some((light) => reaches(light, box)));
  const boxes = found.slice(0, MAX_SPACE_BOXES);
  const leftOut = { lights: lights.length - used.length, boxes: found.length - boxes.length };
  if (leftOut.lights + leftOut.boxes > 0 && !warned) {
    warned = true;
    console.warn(`[arcane] lightSpace(): ${leftOut.lights} of ${lights.length} lights and ${leftOut.boxes} of ${found.length} boxes ` +
      `are left out. A frame takes ${MAX_SPACE_LIGHTS} lights and ${MAX_SPACE_BOXES} boxes`);
  }
  draft.lighting.space = {
    shadows,
    ambient: { r: ambient.r, g: ambient.g, b: ambient.b },
    view: { tileW: view.tileW, tileH: view.tileH, tileZ: view.tileZ },
    lights: used.map(({ x, y, z, radius, r = 1, g = 1, b = 1, intensity = 1 }) => ({ x, y, z, radius, r, g, b, intensity })),
    boxes: Float32Array.from(boxes.flatMap(({ area, bottom, top }) => [area.x0, area.y0, bottom, area.x1, area.y1, top])),
  };
  return { shadows, lights: used.length, boxes: boxes.length, leftOut };
}

const isFloor = ({ area, bottom, top }: Volume) => top - bottom < Math.min(area.x1 - area.x0, area.y1 - area.y0);

const boxesOf = ({ area, holes = [], bottom, top }: Volume): Box[] =>
  holes.reduce<Area[]>((areas, hole) => areas.flatMap((part) => _cutOut(part, hole)), [area])
    .map((part) => ({ area: part, bottom, top }));

/** What is further away than the radius cannot stand between the light and something that it lights. */
function reaches({ x, y, z, radius }: SpaceLight, { area, bottom, top }: Box): boolean {
  const outside = (at: number, low: number, high: number) => Math.max(low - at, 0, at - high);
  return Math.hypot(outside(x, area.x0, area.x1), outside(y, area.y0, area.y1), outside(z, bottom, top)) < radius;
}

/** @internal Warn again (for tests). */
export function _resetSpaceLightWarning(): void {
  warned = false;
}
