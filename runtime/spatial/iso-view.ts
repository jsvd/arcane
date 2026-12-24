import { isoToWorld, worldToIso } from "../rendering/isometric.ts";
import { _byId, _covers } from "./query.ts";
import { TILE_UNITS } from "./types.ts";
import type { IsoView, Volume } from "./types.ts";

/**
 * Where a point in space is drawn, in the pixels that `drawSprite` uses. The camera plays no part.
 *
 * `isoToWorld(gx, gy)` is the middle of a tile. So is `spaceToPixels` of the middle of the same tile at height 0.
 */
export function spaceToPixels(x: number, y: number, z: number, view: IsoView): { x: number; y: number } {
  const ground = isoToWorld(x / TILE_UNITS - 0.5, y / TILE_UNITS - 0.5, view);
  return { x: ground.x, y: ground.y - z / TILE_UNITS * view.tileZ };
}

/**
 * The point at height `z` that is drawn at a pixel, rounded down to whole units.
 * Use `getMouseWorldPosition()` for the pixel under the mouse.
 */
export function pixelsToSpace(px: number, py: number, z: number, view: IsoView): { x: number; y: number } {
  const tile = worldToIso(px, py + z / TILE_UNITS * view.tileZ + view.tileH / 2, view);
  // Adding 0 turns -0 into 0. They would count as different in a recording.
  return { x: Math.floor(tile.x * TILE_UNITS) + 0, y: Math.floor(tile.y * TILE_UNITS) + 0 };
}

/**
 * The surfaces drawn at a pixel, nearest to the viewer first, each with the point that was hit.
 * A higher surface is nearer. Surfaces at the same height are sorted by ID.
 *
 * Only tops count. A pixel on the side of a wall gives the floors behind it.
 *
 * @example
 * const mouse = getMouseWorldPosition();
 * const [nearest] = pickSurfaces(space.solids, mouse.x, mouse.y, view);
 */
export function pickSurfaces<V extends Volume>(
  volumes: readonly V[], px: number, py: number, view: IsoView,
): { surface: V; x: number; y: number }[] {
  return volumes
    .map((surface) => ({ surface, ...pixelsToSpace(px, py, surface.top, view) }))
    .filter(({ surface, x, y }) => _covers(surface, x, y))
    .sort((a, b) => b.surface.top - a.surface.top || _byId(a.surface, b.surface));
}
