// What the hero of the generated dungeon sees. If the hero sees an enemy, the enemy could see the hero as well.
import { fieldOfView } from "../../runtime/pathfinding/index.ts";
import { blocksVision } from "./dungeon.ts";
import { createVisibilityMap } from "./fov.ts";
import type { Look } from "./fov.ts";

/** Tiles explored in `existing` stay explored. It is not changed. */
export const lookAround: Look = ({ width, height, tiles }, x, y, radius, existing) => {
  const view = createVisibilityMap(width, height);
  if (existing) view.explored = existing.explored.map((row) => row.slice());
  const seen = fieldOfView({ width, height, blocksSight: (tx, ty) => blocksVision(tiles[ty][tx]) }, { x, y }, radius);
  for (const tile of seen.tiles) view.visible[tile.y][tile.x] = view.explored[tile.y][tile.x] = true;
  return view;
};
