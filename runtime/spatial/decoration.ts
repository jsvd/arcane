import { createRng } from "../state/rng.ts";
import type { DecorationLayer, DecorationSource } from "./level-types.ts";
import type { Spot } from "./movement.ts";
import { tileArea } from "./space.ts";
import { TILE_UNITS } from "./types.ts";

/** A random stream of its own for each layer (FNV-1a), so that layers and rules do not disturb each other. */
const streamOf = ({ id, seed = 0 }: DecorationSource) =>
  createRng([...id].reduce((hash, char) => Math.imul(hash ^ char.codePointAt(0)!, 0x01000193), 0x811c9dc5 ^ seed));

/**
 * Put pieces on free tiles, at most one on each, so it ends when the space runs out.
 *
 * @param tiles - Every tile of the room, also those that are not free.
 */
export function _scatter(
  source: DecorationSource, tiles: readonly Spot[], z: number, floorTiles: number, isFree: (tile: Spot) => boolean,
): DecorationLayer {
  const rng = streamOf(source);
  // Every tile draws its turn and its point, needed or not. So a density changes only how many pieces there
  // are, and a new object takes away only the pieces under it.
  const all = rng.shuffle(tiles).map((tile) => {
    const { x0, y0 } = tileArea(tile.gx, tile.gy);
    return { ...tile, x: x0 + rng.int(0, TILE_UNITS - 1), y: y0 + rng.int(0, TILE_UNITS - 1), z };
  });
  const wanted = Math.round(source.density * floorTiles);
  return { id: source.id, wanted, pieces: all.filter(isFree).slice(0, wanted) };
}
