/** Where the cat can be: on the floor or on top of a thing, beside its edge but not over it, and never in a vase. */
import type { Volume } from "../../../runtime/spatial/index.ts";
import { CAT, JUMP, T, VASE } from "./config.ts";
import type { Level } from "./level.ts";
import type { Vase } from "./state.ts";

// The preview of a jump asks these two some hundred times in a frame. `surfaceBelow` and `occupants` of the engine give the
// same answers, and a test holds them against each other. These only know boxes without holes, and stop at the first hit,
// so the preview takes a third of the time.

/** The highest thing under a point that is not above `z`, or null for the floor. */
export function thingBelow({ blocks }: Level, x: number, y: number, z: number): Volume | null {
  let best: Volume | null = null;
  for (const block of blocks) {
    const { x0, y0, x1, y1 } = block.area;
    if (block.top <= z && x >= x0 && x < x1 && y >= y0 && y < y1 && (!best || block.top > best.top)) best = block;
  }
  return best;
}
export const topAt = (level: Level, x: number, y: number, z: number): number => thingBelow(level, x, y, z)?.top ?? 0;

/** Whether something with this half width, less than half a tile, fits there between the things. Walls have no end above. */
export function isFree({ blocks, data: { map } }: Level, x: number, y: number, z: number, half: number, height: number): boolean {
  const x0 = x - half, y0 = y - half, x1 = x + half, y1 = y + half;
  const left = Math.floor(x0 / T), right = Math.ceil(x1 / T) - 1;
  const above = map[Math.floor(y0 / T)], below = map[Math.ceil(y1 / T) - 1];
  if (above?.[left] !== "." || above[right] !== "." || below?.[left] !== "." || below[right] !== ".") return false;
  for (const { area, bottom, top } of blocks) {
    if (x0 < area.x1 && x1 > area.x0 && y0 < area.y1 && y1 > area.y0 && z < top && z + height > bottom) return false;
  }
  return true;
}

/** Whether the cat can stand there. Its body may lean over the edge of a thing, its paws may not. */
export function canStand(level: Level, vases: readonly Vase[], x: number, y: number, z: number): boolean {
  if (!isFree(level, x, y, z, CAT.half, CAT.height)) return false;
  const near = CAT.half + VASE.half;
  if (vases.some((vase) => vase.phase === "stands" && z < vase.z + VASE.height && z + CAT.height > vase.z
    && Math.abs(vase.x - x) < near && Math.abs(vase.y - y) < near)) return false;
  const { edge } = JUMP;
  return z === 0 || [[-edge, -edge], [edge, -edge], [-edge, edge], [edge, edge]].every(([dx, dy]) => topAt(level, x + dx, y + dy, z) === z);
}
