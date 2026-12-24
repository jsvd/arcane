/** What docs/audits/lighting-elevation.md measures. Light is in the unit of methods.ts, brightness in steps of a screen from 0 to 255. */
import type { Reference } from "./reference.ts";
import type { Surfaces } from "./view.ts";

/** Brightness of a white surface, as the window encodes it. */
export const shown = (light: number) => 255 * Math.min(1, light) ** (1 / 2.2);

export type Region = readonly number[];
export type Regions = Readonly<{
  all: Region;
  /** No straight light in the reference. */
  shade: Region;
  /** The part of it under the balcony. */
  shielded: Region;
  /** The part of the shade inside the room: without the outer sides and tops of the walls, where the scene is cut open. */
  inRoom: Region;
}>;

/** Regions as pixels, without the one who walks. */
export function regionsOf(surfaces: Surfaces, { direct }: Reference): Regions {
  const { pixels, points, storeys, owners, boxes } = surfaces;
  const all: number[] = [], shade: number[] = [], shielded: number[] = [], inRoom: number[] = [];
  pixels.forEach((pixel, i) => {
    if (boxes.ids[owners[i]] === "hero") return;
    all.push(pixel);
    if (direct[pixel] > 0) return;
    shade.push(pixel);
    const [x, y, z] = [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]];
    if (!storeys[i] && y < 136) shielded.push(pixel);
    if (x > 0 && x < 320 && y > 0 && y < 320 && z > 0 && z < 288) inRoom.push(pixel);
  });
  return { all, shade, shielded, inRoom };
}

/** Pixels of the ground that the opening lets the torch reach. Of the level, and of the same frame with a closed floor. */
export function poolOf({ all }: Regions, views: readonly Surfaces[], [right, closed]: readonly Reference[]): Region {
  const [now, before] = views.map(({ pixels, storeys }) => new Set(pixels.filter((_, k) => !storeys[k])));
  return all.filter((p) => now.has(p) && before.has(p) && right.direct[p] > 0 && closed.direct[p] === 0);
}

/** Pixels of the ground that the thin wall keeps the torch from. */
export function behindWall({ pixels, points }: Surfaces, [right, closed]: readonly Reference[]): Region {
  return pixels.reduce<number[]>((found, pixel, k) => {
    const [x, y, z] = points.subarray(k * 3, k * 3 + 3);
    if (y > 250 && z < 1 && x > 72 && x < 248 && right.direct[pixel] === 0 && closed.direct[pixel] > 0) found.push(pixel);
    return found;
  }, []);
}

const mean = (region: Region, value: (pixel: number) => number) =>
  region.length ? region.reduce((sum, pixel) => sum + value(pixel), 0) / region.length : NaN;

/** How much brighter a region is than it should be. Too dark counts as 0. */
export const stray = (region: Region, light: Float32Array, right: Float32Array) =>
  mean(region, (pixel) => Math.max(0, light[pixel] - right[pixel]));

/** Mean difference in steps of brightness. */
export const wrong = (region: Region, light: Float32Array, right: Float32Array) =>
  mean(region, (pixel) => Math.abs(shown(light[pixel]) - shown(right[pixel])));

export type Change = Readonly<{ mean: number; p99: number }>;

/** Change from one frame to the next that the reference does not have. */
export function flicker(region: Region, [a, b]: readonly Float32Array[], [rightA, rightB]: readonly Float32Array[]): Change {
  const changes = region.map((pixel) =>
    Math.abs(shown(b[pixel]) - shown(a[pixel]) - (shown(rightB[pixel]) - shown(rightA[pixel])))).sort((x, y) => x - y);
  return { mean: changes.reduce((x, y) => x + y, 0) / changes.length, p99: changes[Math.floor(changes.length * 0.99)] };
}
