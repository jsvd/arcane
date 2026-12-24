import type { Vec2 } from "../state/types.ts";

/**
 * A grid abstraction for pathfinding.
 *
 * Provides dimensions and callbacks for walkability and movement cost.
 * Tiles are addressed by integer (x, y) coordinates where (0,0) is the top-left.
 */
export type PathGrid = {
  /** Grid width in tiles. Must be > 0. */
  width: number;
  /** Grid height in tiles. Must be > 0. */
  height: number;
  /**
   * Returns whether the tile at (x, y) can be traversed.
   * @param x - Tile X coordinate, 0..width-1.
   * @param y - Tile Y coordinate, 0..height-1.
   * @returns True if the tile is walkable.
   */
  isWalkable: (x: number, y: number) => boolean;
  /**
   * Optional movement cost for entering the tile at (x, y).
   * If omitted, cardinal moves cost 1 and diagonal moves cost sqrt(2).
   * @param x - Tile X coordinate.
   * @param y - Tile Y coordinate.
   * @returns Movement cost. Must be >= 1. Lower costs can make the returned path longer than the shortest one.
   */
  cost?: (x: number, y: number) => number;
};

/**
 * Options for {@link findPath}.
 */
export type PathOptions = {
  /** Allow diagonal movement (8-directional). Default: false (4-directional). */
  diagonal?: boolean;
  /** Tiles to explore before giving up. Default: the whole grid. Set it to cap the time spent per call. */
  maxIterations?: number;
  /**
   * Heuristic function for distance estimation.
   * - `"manhattan"` — sum of axis distances. Default for 4-directional movement. Overestimates
   *   diagonal moves, so with `diagonal` it can return a longer path in exchange for speed.
   * - `"euclidean"` — straight-line distance.
   * - `"chebyshev"` — max of axis distances. Default with `diagonal`.
   */
  heuristic?: "manhattan" | "euclidean" | "chebyshev";
};

/** What a path search found. */
export type SearchResult<Place> = {
  /** Whether there is a path. */
  found: boolean;
  /** True when `maxIterations` stopped the search. A path may still exist. */
  truncated: boolean;
  /** Every place from start to goal, both included. Empty if not found. */
  path: Place[];
  /** Total cost of the path. 0 if not found. */
  cost: number;
  /** Places looked at. Useful for profiling. */
  explored: number;
};

/** Result returned by {@link findPath}. The path has tile positions. */
export type PathResult = SearchResult<Vec2>;
