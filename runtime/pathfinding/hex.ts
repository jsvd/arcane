/**
 * Hex pathfinding — A* and flood-fill reachability on hex grids.
 *
 * Uses cube coordinates (q, r, s) throughout.
 * The search is the one of findPath.
 */

import { hex, hexDistance, hexNeighbors, hexEqual } from "../rendering/hex.ts";
import type { HexCoord } from "../rendering/hex.ts";
import { _notFound, _numbered, _search } from "./search.ts";
import type { SearchResult } from "./types.ts";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Grid abstraction for hex pathfinding. */
export type HexPathGrid = {
  /**
   * Returns whether a hex cell is walkable.
   * @param q - Cube q coordinate.
   * @param r - Cube r coordinate.
   */
  isWalkable: (q: number, r: number) => boolean;
  /**
   * Optional movement cost for entering a hex cell.
   * If omitted, all moves cost 1.
   * @param q - Cube q coordinate.
   * @param r - Cube r coordinate.
   * @returns Movement cost. Must be >= 1. Lower costs can make the returned path longer than the shortest one.
   */
  cost?: (q: number, r: number) => number;
};

/** Options for hex pathfinding. */
export type HexPathOptions = {
  /** Cells to explore before giving up. Default: 10000, because a hex grid has no declared size. */
  maxIterations?: number;
};

/** Result of a hex pathfinding search. The path has hex coordinates. */
export type HexPathResult = SearchResult<HexCoord>;

function hexKey(q: number, r: number): string {
  return `${q},${r}`;
}

// ---------------------------------------------------------------------------
// A* on hex grid
// ---------------------------------------------------------------------------

/**
 * Find the shortest path between two hex cells using A* with hex distance heuristic.
 *
 * Uses the standard hex cube-coordinate distance as an admissible heuristic.
 *
 * @param grid - Hex pathfinding grid (walkability + optional cost).
 * @param start - Starting hex coordinate.
 * @param goal - Goal hex coordinate.
 * @param options - Optional max iterations.
 * @returns HexPathResult with found, truncated, path, cost, and explored count.
 *
 * @example
 * ```ts
 * const grid: HexPathGrid = {
 *   isWalkable: (q, r) => terrain.get(`${q},${r}`) !== "water",
 *   cost: (q, r) => terrain.get(`${q},${r}`) === "forest" ? 2 : 1,
 * };
 * const result = findHexPath(grid, hex(0, 0), hex(5, -3));
 * ```
 */
export function findHexPath(
  grid: HexPathGrid,
  start: HexCoord,
  goal: HexCoord,
  options?: HexPathOptions,
): HexPathResult {
  const maxIterations = options?.maxIterations ?? 10000;
  const getCost = grid.cost;

  // Trivial case
  if (hexEqual(start, goal)) {
    return { found: true, truncated: false, path: [start], cost: 0, explored: 0 };
  }

  // Check endpoints
  if (!grid.isWalkable(start.q, start.r) || !grid.isWalkable(goal.q, goal.r)) {
    return _notFound();
  }

  const cells = _numbered((cell: HexCoord) => hexKey(cell.q, cell.r));
  const [first, last] = [cells.numberOf(start), cells.numberOf(goal)];
  return _search({
    start: first,
    isGoal: (n) => n === last,
    maxIterations,
    estimate: (n) => hexDistance(cells.at(n), goal),
    expand(n, reach) {
      const { q, r } = cells.at(n);
      for (const next of hexNeighbors(q, r)) {
        if (grid.isWalkable(next.q, next.r)) reach(cells.numberOf(next), getCost ? getCost(next.q, next.r) : 1);
      }
    },
  }, cells.at);
}

// ---------------------------------------------------------------------------
// Movement range (BFS flood-fill)
// ---------------------------------------------------------------------------

/**
 * Find all hex cells reachable from a starting position within a movement budget.
 * Uses breadth-first flood-fill, respecting movement costs.
 *
 * @param grid - Hex pathfinding grid.
 * @param start - Starting hex coordinate.
 * @param movement - Maximum movement budget.
 * @returns Map from hex key ("q,r") to remaining movement at that cell.
 *          Includes the start cell (with full movement budget).
 *
 * @example
 * ```ts
 * const reachable = hexReachable(grid, hex(0, 0), 3);
 * for (const [key, remaining] of reachable) {
 *   const [q, r] = key.split(",").map(Number);
 *   highlightHex(q, r, remaining / 3); // opacity = remaining/max
 * }
 * ```
 */
export function hexReachable(
  grid: HexPathGrid,
  start: HexCoord,
  movement: number,
): Map<string, number> {
  const visited = new Map<string, number>();
  const startKey = hexKey(start.q, start.r);
  visited.set(startKey, movement);

  // BFS with cost tracking
  const queue: Array<{ q: number; r: number; remaining: number }> = [
    { q: start.q, r: start.r, remaining: movement },
  ];

  while (queue.length > 0) {
    const current = queue.shift()!;
    const neighbors = hexNeighbors(current.q, current.r);

    for (const n of neighbors) {
      if (!grid.isWalkable(n.q, n.r)) continue;

      const cost = grid.cost ? grid.cost(n.q, n.r) : 1;
      const remaining = current.remaining - cost;
      if (remaining < 0) continue;

      const nKey = hexKey(n.q, n.r);
      const existing = visited.get(nKey);
      if (existing !== undefined && existing >= remaining) continue;

      visited.set(nKey, remaining);
      queue.push({ q: n.q, r: n.r, remaining });
    }
  }

  return visited;
}

/**
 * Convert a reachable map (from hexReachable) to an array of HexCoord.
 *
 * @param reachable - Map from hexReachable().
 * @returns Array of reachable hex coordinates.
 */
export function reachableToArray(reachable: Map<string, number>): HexCoord[] {
  const result: HexCoord[] = [];
  for (const key of reachable.keys()) {
    const [q, r] = key.split(",").map(Number);
    result.push(hex(q, r));
  }
  return result;
}
