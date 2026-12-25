import type { Vec2 } from "../state/types.ts";
import { _notFound, _search } from "./search.ts";
import type { PathGrid, PathOptions, PathResult } from "./types.ts";

// Cardinal directions: right, down, left, up
const CARDINAL_DX = [1, 0, -1, 0];
const CARDINAL_DY = [0, 1, 0, -1];

// Diagonal directions (appended after cardinal)
const DIAGONAL_DX = [1, 1, -1, -1];
const DIAGONAL_DY = [1, -1, 1, -1];

const SQRT2 = Math.SQRT2;

// --- Heuristics ---

function manhattan(dx: number, dy: number): number {
  return Math.abs(dx) + Math.abs(dy);
}

function euclidean(dx: number, dy: number): number {
  return Math.sqrt(dx * dx + dy * dy);
}

function chebyshev(dx: number, dy: number): number {
  return Math.max(Math.abs(dx), Math.abs(dy));
}

function selectHeuristic(name: string): (dx: number, dy: number) => number {
  if (name === "euclidean") return euclidean;
  if (name === "chebyshev") return chebyshev;
  return manhattan;
}

// --- A* ---

/**
 * Find the shortest path between two tiles on a grid using A* search
 * with a binary min-heap for the open set.
 *
 * Returns immediately if start equals goal, or if either endpoint is
 * out of bounds / unwalkable. By default `found: false` means there is no path.
 * If `maxIterations` is set, check `truncated` first.
 *
 * @param grid - The pathfinding grid with dimensions, walkability, and optional cost function.
 * @param start - Starting tile position (integer coordinates).
 * @param goal - Goal tile position (integer coordinates).
 * @param options - Optional search parameters: diagonal movement, max iterations, heuristic.
 * @returns A {@link PathResult} with `found`, `truncated`, `path`, `cost`, and `explored` count.
 *
 * @example
 * ```ts
 * const grid: PathGrid = {
 *   width: 10, height: 10,
 *   isWalkable: (x, y) => map[y][x] !== "wall",
 * };
 * const result = findPath(grid, { x: 0, y: 0 }, { x: 9, y: 9 }, { diagonal: true });
 * if (result.found) {
 *   for (const step of result.path) {
 *     console.log(`Move to (${step.x}, ${step.y})`);
 *   }
 * }
 * ```
 */
export function findPath(
  grid: PathGrid,
  start: Vec2,
  goal: Vec2,
  options?: PathOptions,
): PathResult {
  const diagonal = options?.diagonal ?? false;
  const maxIterations = options?.maxIterations ?? Infinity;
  const heuristic = selectHeuristic(options?.heuristic ?? (diagonal ? "chebyshev" : "manhattan"));

  const { width, height, isWalkable } = grid;
  const getCost = grid.cost;

  const sx = start.x | 0;
  const sy = start.y | 0;
  const gx = goal.x | 0;
  const gy = goal.y | 0;

  // Trivial case
  if (sx === gx && sy === gy) {
    return { found: true, truncated: false, path: [{ x: sx, y: sy }], cost: 0, explored: 0 };
  }

  // Out of bounds or unwalkable endpoints
  if (
    sx < 0 || sx >= width || sy < 0 || sy >= height ||
    gx < 0 || gx >= width || gy < 0 || gy >= height ||
    !isWalkable(sx, sy) || !isWalkable(gx, gy)
  ) {
    return _notFound();
  }

  const numCardinal = 4;
  const numDirs = diagonal ? 8 : 4;

  return _search({
    start: sy * width + sx,
    isGoal: (tile) => tile === gy * width + gx,
    size: width * height,
    maxIterations,
    estimate: (tile) => heuristic(gx - tile % width, gy - ((tile / width) | 0)),
    expand(tile, reach) {
      const cx = tile % width;
      const cy = (tile / width) | 0;

      for (let d = 0; d < numDirs; d++) {
        const isDiag = d >= numCardinal;
        const nx = cx + (isDiag ? DIAGONAL_DX[d - numCardinal] : CARDINAL_DX[d]);
        const ny = cy + (isDiag ? DIAGONAL_DY[d - numCardinal] : CARDINAL_DY[d]);

        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        if (!isWalkable(nx, ny)) continue;
        reach(ny * width + nx, getCost ? getCost(nx, ny) : (isDiag ? SQRT2 : 1));
      }
    },
  }, (tile) => ({ x: tile % width, y: (tile / width) | 0 }));
}
