import type { Vec2 } from "../state/types.ts";
import { _notFound, _search } from "./search.ts";
import type { PathGrid, PathOptions, PathResult } from "./types.ts";

// Right, down, left, up, and then the diagonals. The order decides between equal paths.
export const _DX = [1, 0, -1, 0, 1, 1, -1, -1];
export const _DY = [0, 1, 0, -1, 1, -1, 1, -1];
// The two steps on either side of each diagonal one
export const _BESIDE = [[], [], [], [], [0, 1], [0, 3], [2, 1], [2, 3]];

// How many of the two tiles beside a diagonal step have to be free
export const _FREE_SIDES = { squeeze: 0, cut: 1, around: 2 };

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

/** The exact distance on open ground: √2 for each step that can be diagonal, and 1 for the rest. */
function octile(dx: number, dy: number): number {
  return Math.max(Math.abs(dx), Math.abs(dy)) + (SQRT2 - 1) * Math.min(Math.abs(dx), Math.abs(dy));
}

function selectHeuristic(name: string): (dx: number, dy: number) => number {
  if (name === "euclidean") return euclidean;
  if (name === "chebyshev") return chebyshev;
  if (name === "octile") return octile;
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
 * @param options - Optional search parameters: diagonal movement, corners, max iterations, heuristic.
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
  const corners = options?.corners ?? "cut";
  const freeSides = _FREE_SIDES[corners];
  const maxIterations = options?.maxIterations ?? Infinity;
  const heuristic = selectHeuristic(options?.heuristic ?? (diagonal ? "octile" : "manhattan"));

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

  const free = [false, false, false, false];

  return _search({
    start: sy * width + sx,
    isGoal: (tile) => tile === gy * width + gx,
    size: width * height,
    maxIterations,
    estimate: (tile) => heuristic(gx - tile % width, gy - ((tile / width) | 0)),
    expand(tile, reach) {
      const cx = tile % width;
      const cy = (tile / width) | 0;

      for (let d = 0; d < 4; d++) {
        const nx = cx + _DX[d];
        const ny = cy + _DY[d];
        free[d] = nx >= 0 && nx < width && ny >= 0 && ny < height && isWalkable(nx, ny);
        if (free[d]) reach(ny * width + nx, getCost ? getCost(nx, ny) : 1);
      }
      if (!diagonal) return;
      for (let d = 4; d < 8; d++) {
        const nx = cx + _DX[d];
        const ny = cy + _DY[d];
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const [one, other] = _BESIDE[d];
        if (Number(free[one]) + Number(free[other]) < freeSides || !isWalkable(nx, ny)) continue;
        reach(ny * width + nx, getCost ? SQRT2 * getCost(nx, ny) : SQRT2);
      }
    },
  }, (tile) => ({ x: tile % width, y: (tile / width) | 0 }));
}
