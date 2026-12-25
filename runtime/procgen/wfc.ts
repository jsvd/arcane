/**
 * Wave Function Collapse (WFC) — tile-based procedural generation.
 *
 * Generates a grid by iteratively collapsing cells with the fewest possibilities,
 * then propagating adjacency constraints. Supports backtracking on contradictions
 * and post-generation constraint validation with retries.
 *
 * Uses the existing seeded PRNG from `runtime/state/prng.ts` for reproducibility.
 */

import { advance, startRun, tilesOf } from "./collapse.ts";
import type { WFCConfig, WFCGrid, WFCResult, Constraint } from "./types.ts";

/**
 * Generate a grid using Wave Function Collapse.
 *
 * The algorithm:
 * 1. Initialize all cells with all tile possibilities.
 * 2. Select the cell with minimum entropy (fewest possibilities).
 * 3. Collapse it to a single tile (weighted random).
 * 4. Propagate constraints to neighbors (remove impossible tiles).
 * 5. If a contradiction is found, backtrack.
 * 6. Repeat until all cells are collapsed.
 * 7. Validate post-generation constraints; retry if needed.
 *
 * @param config - WFC generation configuration.
 * @returns A WFCResult with the generated grid or failure info.
 *
 * @example
 * ```ts
 * const result = generate({
 *   tileset: {
 *     tiles: {
 *       0: { north: [0,1], east: [0,1], south: [0,1], west: [0,1] },
 *       1: { north: [0,1], east: [0,1], south: [0,1], west: [0,1] },
 *     },
 *   },
 *   width: 10,
 *   height: 10,
 *   seed: 42,
 * });
 * if (result.success && result.grid) {
 *   // result.grid.tiles[y][x] contains tile IDs
 * }
 * ```
 */
export function generate(config: WFCConfig): WFCResult {
  const startTime = Date.now();
  const maxRetries = config.maxRetries ?? 100;
  const constraints = config.constraints ?? [];

  for (let retry = 0; retry <= maxRetries; retry++) {
    // Each retry uses a different seed derived from the base seed + retry count
    const rngSeed = config.seed + retry;
    const result = runWFC(config, rngSeed);

    if (result === null) {
      // Contradiction — retry
      continue;
    }

    // Check post-generation constraints
    if (checkConstraints(result, constraints)) {
      return {
        success: true,
        grid: result,
        retries: retry,
        elapsed: Date.now() - startTime,
      };
    }
    // Constraints failed — retry
  }

  return {
    success: false,
    grid: null,
    retries: maxRetries + 1,
    elapsed: Date.now() - startTime,
  };
}

/** One attempt: null if the grid cannot be filled from here. */
function runWFC(config: WFCConfig, seed: number): WFCGrid | null {
  const { tileset, width, height } = config;
  const run = startRun(tileset, width, height, seed, config.maxBacktracks ?? 1000);
  if (run.tileIds.length === 0) return null;

  let state = advance(run);
  while (state === "going") state = advance(run);
  return state === "done" ? { width, height, tiles: tilesOf(run) } : null;
}

/**
 * Check all post-generation constraints.
 */
function checkConstraints(grid: WFCGrid, constraints: readonly Constraint[]): boolean {
  for (const constraint of constraints) {
    if (!constraint(grid)) return false;
  }
  return true;
}
