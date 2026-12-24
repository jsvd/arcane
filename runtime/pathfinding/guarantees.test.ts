import { describe, it, assert } from "../testing/harness.ts";
import { createRng } from "../state/rng.ts";
import { findPath } from "./astar.ts";
import { findHexPath } from "./hex.ts";
import { hex } from "../rendering/hex.ts";
import type { PathGrid } from "./types.ts";

/** Cheapest cost from the top-left to the bottom-right tile, by repeated relaxation. */
function cheapest(grid: PathGrid, diagonal: boolean): number {
  const { width, height, isWalkable, cost } = grid;
  const best = Array.from({ length: height }, () => Array<number>(width).fill(Infinity));
  best[0][0] = 0;
  for (let changed = true; changed;) {
    changed = false;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (!isWalkable(x, y)) continue;
      for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) {
        if ((dx === 0 && dy === 0) || (!diagonal && dx !== 0 && dy !== 0)) continue;
        const from = best[y - dy]?.[x - dx] ?? Infinity;
        const total = from + (cost ? cost(x, y) : Math.hypot(dx, dy));
        if (total < best[y][x] - 1e-9) {
          best[y][x] = total;
          changed = true;
        }
      }
    }
  }
  return best[height - 1][width - 1];
}

describe("path guarantees", () => {
  for (const diagonal of [false, true]) {
    for (const weighted of [false, true]) {
      it(`returns a cheapest path, diagonal ${diagonal}, weighted ${weighted}`, () => {
        const rng = createRng(1);
        let found = 0;
        for (let map = 0; map < 200; map++) {
          const tiles = Array.from({ length: 9 }, () =>
            Array.from({ length: 9 }, () => ({ open: rng.float() > 0.25, cost: rng.int(1, 4) })));
          tiles[0][0].open = tiles[8][8].open = true;
          const grid: PathGrid = {
            width: 9, height: 9, isWalkable: (x, y) => tiles[y][x].open,
            ...(weighted ? { cost: (x: number, y: number) => tiles[y][x].cost } : {}),
          };
          const expected = cheapest(grid, diagonal);
          const result = findPath(grid, { x: 0, y: 0 }, { x: 8, y: 8 }, { diagonal });
          assert.equal(result.found, expected < Infinity, `map ${map}`);
          assert.equal(result.truncated, false);
          if (result.found) {
            found++;
            assert.ok(Math.abs(result.cost - expected) < 1e-9, `map ${map}: ${result.cost}, cheapest ${expected}`);
          }
        }
        assert.ok(found > 100 && found < 200, `${found} of 200 maps have a path`);
      });
    }
  }

  it("finds the only route through a maze larger than 10,000 tiles", () => {
    // Every second row is a wall with one gap, on alternating sides.
    const width = 150, height = 151;
    const maze: PathGrid = {
      width, height, isWalkable: (x, y) => y % 2 === 0 || x === (y % 4 === 1 ? width - 1 : 0),
    };
    const goal = { x: 0, y: 150 };
    const result = findPath(maze, { x: 0, y: 0 }, goal);
    assert.equal(result.found, true);
    // 76 open rows crossed in full, and 150 steps down.
    assert.equal(result.cost, 76 * 149 + 150);

    const capped = findPath(maze, { x: 0, y: 0 }, goal, { maxIterations: 10_000 });
    assert.deepEqual(capped, { found: false, truncated: true, path: [], cost: 0, explored: 10_000 });
  });

  it("separates a blocked route from a stopped search", () => {
    const walled: PathGrid = { width: 5, height: 1, isWalkable: (x) => x !== 3 };
    const search = (maxIterations?: number) => findPath(walled, { x: 0, y: 0 }, { x: 4, y: 0 }, { maxIterations });
    assert.deepEqual(search(), { found: false, truncated: false, path: [], cost: 0, explored: 3 });
    assert.equal(search(3).truncated, false);
    assert.equal(search(2).truncated, true);
  });

  it("does the same on a hex grid", () => {
    const line = { isWalkable: (q: number, r: number) => r === 0 && q >= 0 && q <= 4 && q !== 3 };
    const search = (maxIterations?: number) => findHexPath(line, hex(0, 0), hex(4, 0), { maxIterations });
    assert.deepEqual(search(), { found: false, truncated: false, path: [], cost: 0, explored: 3 });
    assert.equal(search(2).truncated, true);
  });
});
