import { describe, it, assert } from "../testing/harness.ts";
import { createRng } from "../state/rng.ts";
import { findPath } from "./astar.ts";
import { findHexPath } from "./hex.ts";
import { hex } from "../rendering/hex.ts";
import { findPlacePath } from "./place.ts";
import { _kept } from "./search.ts";
import type { PathGrid, PathOptions, SearchResult } from "./types.ts";
import type { Vec2 } from "../state/types.ts";

type Corners = NonNullable<PathOptions["corners"]>;

/** Cheapest cost from the top-left to the bottom-right tile, by repeated relaxation. No corners means no diagonal steps. */
function cheapest(grid: PathGrid, corners?: Corners): number {
  const { width, height, isWalkable, cost } = grid;
  const isFree = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && isWalkable(x, y);
  const best = Array.from({ length: height }, () => Array<number>(width).fill(Infinity));
  best[0][0] = 0;
  for (let changed = true; changed;) {
    changed = false;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (!isWalkable(x, y)) continue;
      for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) {
        if (dx === 0 && dy === 0) continue;
        const from = best[y - dy]?.[x - dx] ?? Infinity;
        let price = cost ? cost(x, y) : 1;
        if (dx !== 0 && dy !== 0) {
          price *= 1.4142135623730951;
          const walls = [isFree(x - dx, y), isFree(x, y - dy)].filter((free) => !free).length;
          if (corners === undefined || (corners === "cut" && walls === 2) || (corners === "around" && walls > 0)) continue;
        }
        if (from + price < best[y][x] - 1e-9) {
          best[y][x] = from + price;
          changed = true;
        }
      }
    }
  }
  return best[height - 1][width - 1];
}

/** A map with walls at random. Both corners and the goal are free. */
function randomMap(seed: number, width: number, height: number, walls: number, goal: Vec2 = { x: width - 1, y: height - 1 }) {
  const rng = createRng(seed);
  const tiles = Array.from({ length: width * height }, () => ({ open: rng.float() >= walls, cost: rng.int(1, 4) }));
  tiles[0].open = tiles[goal.y * width + goal.x].open = true;
  const grid: PathGrid = { width, height, isWalkable: (x, y) => tiles[y * width + x].open };
  return { grid, weighted: { ...grid, cost: (x: number, y: number) => tiles[y * width + x].cost } satisfies PathGrid };
}

describe("path guarantees", () => {
  for (const corners of [undefined, "cut", "around", "squeeze"] as const) {
    for (const weighted of [false, true]) {
      it(`returns a cheapest path, diagonal ${corners ?? false}, weighted ${weighted}`, () => {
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
          const expected = cheapest(grid, corners);
          // "cut" is what a game gets that does not say
          const options = corners === "cut" ? { diagonal: true } : { diagonal: corners !== undefined, corners };
          const result = findPath(grid, { x: 0, y: 0 }, { x: 8, y: 8 }, options);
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

  it("charges the same for a diagonal step, whether tiles have costs or not", () => {
    const open: PathGrid = { width: 9, height: 9, isWalkable: () => true };
    for (const grid of [open, { ...open, cost: () => 1 }]) {
      const { cost, path } = findPath(grid, { x: 0, y: 0 }, { x: 8, y: 8 }, { diagonal: true });
      assert.equal(path.length, 9);
      assert.equal(cost.toFixed(4), "11.3137"); // 8 × √2
    }
    assert.equal(findPath({ ...open, cost: () => 3 }, { x: 0, y: 0 }, { x: 8, y: 8 }, { diagonal: true }).cost.toFixed(4), "33.9411");
  });

  it("looks at no more than half of the tiles that chebyshev needs, for paths of the same cost", () => {
    const explored = (size: number, walls: number, seeds: number[]) => {
      const sum = { octile: 0, chebyshev: 0 };
      for (const seed of seeds) {
        const goal = { x: size - 1, y: Math.round((size - 1) * 0.75) };
        const { grid } = randomMap(seed, size, size, walls, goal);
        const octile = findPath(grid, { x: 0, y: 0 }, goal, { diagonal: true });
        const chebyshev = findPath(grid, { x: 0, y: 0 }, goal, { diagonal: true, heuristic: "chebyshev" });
        assert.equal(octile.found, chebyshev.found);
        assert.ok(Math.abs(octile.cost - chebyshev.cost) < 1e-9, `${octile.cost} is not ${chebyshev.cost}`);
        if (!octile.found) continue; // To be sure that there is no path, both look at everything
        sum.octile += octile.explored;
        sum.chebyshev += chebyshev.explored;
      }
      assert.ok(sum.octile > 0 && sum.octile * 2 <= sum.chebyshev, `${size}, ${walls}: ${sum.octile} of ${sum.chebyshev}`);
    };
    explored(128, 0.2, [1]);
    explored(256, 0, [1]);
    explored(256, 0.2, [1]);
    explored(128, 0.25, Array.from({ length: 60 }, (_, i) => i + 1));
  });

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

  // The numbers come from commit 56e5e16, before #206 changed the search that all of them share.
  it("keeps every step of the paths that have no diagonals", () => {
    /** One number for 300 results: every step, the cost and how many places were looked at. */
    const checksum = (search: (map: number) => SearchResult<unknown>) => {
      let sum = 2166136261;
      for (let map = 0; map < 300; map++) for (const letter of JSON.stringify(search(map))) sum = Math.imul(sum ^ letter.charCodeAt(0), 16777619);
      return sum >>> 0;
    };
    const mapOf = (map: number) => {
      const [width, height] = [5 + map % 20, 5 + (map * 7) % 17];
      const { grid, weighted } = randomMap(map, width, height, 0.05 * (map % 7));
      return { grid: map % 2 === 0 ? grid : weighted, end: { x: width - 1, y: height - 1 }, limit: map % 5 === 0 ? { maxIterations: 30 } : {} };
    };
    const inside = ({ width, height, isWalkable }: PathGrid, x: number, y: number) =>
      x >= 0 && y >= 0 && x < width && y < height && isWalkable(x, y);

    assert.equal(checksum((map) => {
      const { grid, end, limit } = mapOf(map);
      return findPath(grid, { x: 0, y: 0 }, end, limit);
    }), 246838346);
    assert.equal(checksum((map) => {
      const { grid, end, limit } = mapOf(map);
      return findHexPath({ isWalkable: (q, r) => inside(grid, q, r), cost: grid.cost }, hex(0, 0), hex(end.x, end.y), limit);
    }), 544330184);
    assert.equal(checksum((map) => {
      const { grid, end, limit } = mapOf(map);
      return findPlacePath<Vec2>({ x: 0, y: 0 }, {
        ...limit,
        key: ({ x, y }) => `${x},${y}`,
        isGoal: ({ x, y }) => x === end.x && y === end.y,
        steps: ({ x, y }) => [{ x: x + 2, y }, { x: x - 1, y }, { x, y: y + 1 }, { x, y: y - 3 }]
          .filter((to) => inside(grid, to.x, to.y)).map((to) => ({ to, cost: grid.cost?.(to.x, to.y) ?? 1 })),
      });
    }), 1074079022);
  });
});

describe("what a search keeps for the next one", () => {
  const way = ({ path }: SearchResult<Vec2>) => path.map(({ x, y }) => `${x},${y}`).join(" ");
  // A wall at x = 1 with a gap at the bottom
  const walled: PathGrid = { width: 3, height: 3, isWalkable: (x, y) => x !== 1 || y === 2 };
  const around = "0,0 0,1 0,2 1,2 2,2 2,1 2,0";

  it("does not disturb a search that runs inside another", () => {
    // A tile is open while somebody else can still walk to a lever, so every look at a tile is a search.
    const inner: string[] = [];
    const search = (isOpen: (x: number, y: number) => boolean) => findPath({
      width: 3, height: 3,
      isWalkable(x, y) {
        inner.push(way(findPath(walled, { x: 0, y: 0 }, { x: 2, y: 0 })));
        return isOpen(x, y);
      },
    }, { x: 0, y: 0 }, { x: 0, y: 2 }, { maxIterations: 9 });

    const closed = search((_, y) => y !== 1);
    assert.deepEqual(closed, { found: false, truncated: false, path: [], cost: 0, explored: 3 });
    assert.equal(way(search((x, y) => y !== 1 || x === 2)), "0,0 1,0 2,0 2,1 2,2 1,2 0,2");
    assert.ok(inner.length > 20);
    assert.deepEqual([...new Set(inner)], [around]);
  });

  it("works on after a map that throws", () => {
    const broken: PathGrid = { width: 3, height: 3, isWalkable: (x, y) => { if (x === 1 && y === 1) throw new Error("no such tile"); return true; } };
    assert.throws(() => findPath(broken, { x: 0, y: 0 }, { x: 2, y: 2 }), /no such tile/);
    assert.equal(way(findPath(walled, { x: 0, y: 0 }, { x: 2, y: 0 })), around);
  });

  it("does not take what an earlier search saw for its own, also when the numbers of the searches start again", () => {
    findPath(walled, { x: 0, y: 0 }, { x: 2, y: 0 });
    // As if search 1 had seen every place, and a billion others none of them
    for (const arrays of _kept) {
      arrays.seen.fill(3);
      arrays.search = 2 ** 30 - 1;
    }
    for (let i = 0; i < 5; i++) assert.equal(way(findPath(walled, { x: 0, y: 0 }, { x: 2, y: 0 })), around);
    assert.ok(_kept.some(({ search }) => search === 5), "the numbers started again");
  });

  it("is at most two sets of arrays, for at most 1,048,576 places each", () => {
    const row = (width: number): PathGrid => ({ width, height: 1, isWalkable: () => true });
    /** Four searches inside each other. None finds a way past the wall at x = 2. */
    const nested = (depth: number): boolean => findPath({
      ...row(4),
      isWalkable: (x) => (depth === 0 || !nested(depth - 1)) && x !== 2,
    }, { x: 0, y: 0 }, { x: 3, y: 0 }, { maxIterations: 9 }).found;
    assert.equal(nested(3), false);
    assert.equal(findPath(row(2 ** 20 + 1), { x: 0, y: 0 }, { x: 5, y: 0 }).path.length, 6);
    assert.equal(findPath(row(2 ** 20), { x: 0, y: 0 }, { x: 5, y: 0 }).path.length, 6);
    assert.equal(_kept.length, 2);
    assert.equal(Math.max(..._kept.map(({ seen }) => seen.length)), 2 ** 20);
  });
});
