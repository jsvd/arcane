import { describe, it, assert } from "../testing/harness.ts";
import { createRng } from "../state/rng.ts";
import type { Vec2 } from "../state/types.ts";
import { findPath } from "./astar.ts";
import { distanceField } from "./field.ts";
import type { DistanceField } from "./field.ts";
import type { PathGrid } from "./types.ts";

const SQRT2 = 1.4142135623730951;

/** A grid from rows: # is a wall, a digit a tile that costs so much, anything else a tile that costs 1. */
function gridFrom(rows: readonly string[]): PathGrid {
  const hasCosts = rows.some((row) => /\d/.test(row));
  return {
    width: rows[0].length, height: rows.length,
    isWalkable: (x, y) => rows[y][x] !== "#",
    ...(hasCosts ? { cost: (x: number, y: number) => Number(/\d/.test(rows[y][x]) ? rows[y][x] : 1) } : {}),
  };
}

function randomGrid(seed: number, size: number, walls: number, weighted: boolean): PathGrid {
  const rng = createRng(seed);
  const row = () => Array.from({ length: size }, () => rng.float() < walls ? "#" : weighted ? String(rng.int(1, 4)) : ".").join("");
  return gridFrom(Array.from({ length: size }, row));
}

const tilesOf = ({ width, height }: PathGrid): Vec2[] => Array.from({ length: width * height }, (_, i) => ({ x: i % width, y: Math.floor(i / width) }));
const isNear = (a: number, b: number) => a === b || Math.abs(a - b) < 1e-9;

/** Walk to the end, one `next` after the other. Says where it ends and what the walk cost, with a price of its own. */
function walk(field: DistanceField, grid: PathGrid, from: Vec2): { end: Vec2; cost: number } {
  let at = from;
  let cost = 0;
  for (let steps = 0; steps < grid.width * grid.height; steps++) {
    const to = field.next(at);
    if (!to) return { end: at, cost };
    const [dx, dy] = [Math.abs(to.x - at.x), Math.abs(to.y - at.y)];
    assert.ok(dx <= 1 && dy <= 1 && dx + dy > 0 && grid.isWalkable(to.x, to.y), `from ${at.x}, ${at.y} to ${to.x}, ${to.y}`);
    cost += (grid.cost?.(to.x, to.y) ?? 1) * (dx + dy === 2 ? SQRT2 : 1);
    at = to;
  }
  throw new Error(`Walks in circles from ${from.x}, ${from.y}`);
}

describe("distanceField", () => {
  for (const options of [{}, { diagonal: true }, { diagonal: true, corners: "around" }, { diagonal: true, corners: "squeeze" }] as const) {
    for (const weighted of [false, true]) {
      it(`knows for every tile what findPath finds, ${JSON.stringify(options)}, weighted ${weighted}`, () => {
        const seen = { ways: 0, none: 0 };
        for (let map = 0; map < 200; map++) {
          const grid = randomGrid(map, 7, 0.3, weighted);
          const free = tilesOf(grid).filter(({ x, y }) => grid.isWalkable(x, y));
          const goal = free[map % free.length];
          const field = distanceField(grid, [goal], options);
          for (const from of tilesOf(grid)) {
            const path = findPath(grid, from, goal, options);
            const about = `map ${map} from ${from.x}, ${from.y}`;
            const distance = field.at(from.x, from.y);
            assert.ok(isNear(distance, path.found ? path.cost : Infinity), `${about}: ${distance}, and findPath ${path.found ? path.cost : "finds no way"}`);
            if (path.found) {
              const { end, cost } = walk(field, grid, from);
              assert.deepEqual(end, goal, about);
              assert.ok(isNear(cost, distance), `${about}: the walk costs ${cost}, and the field says ${distance}`);
              seen.ways++;
            } else {
              assert.equal(field.next(from), null, about);
              seen.none++;
            }
          }
        }
        assert.ok(seen.ways > 1000 && seen.none > 1000, JSON.stringify(seen));
      });
    }
  }

  it("charges for the tile that is entered, not for the one that is left", () => {
    // From the left into the swamp costs 9. Out of it to the right costs 1.
    const field = distanceField(gridFrom(["19."]), [{ x: 2, y: 0 }]);
    assert.deepEqual([0, 1, 2].map((x) => field.at(x, 0)), [10, 1, 0]);
  });

  it("leads to the nearest of several goals, and a goal with a cost counts as further away", () => {
    const grid = gridFrom(["......."]);
    const distances = (field: DistanceField) => Array.from({ length: 7 }, (_, x) => field.at(x, 0));
    const nexts = (field: DistanceField) => Array.from({ length: 7 }, (_, x) => field.next({ x, y: 0 })?.x ?? null);

    const equal = distanceField(grid, [{ x: 0, y: 0 }, { x: 6, y: 0 }]);
    assert.deepEqual(distances(equal), [0, 1, 2, 3, 2, 1, 0]);
    assert.deepEqual(nexts(equal), [null, 0, 1, 4, 5, 6, null]); // In the middle to the right, as the first direction

    const dear = distanceField(grid, [{ x: 0, y: 0, cost: 4 }, { x: 6, y: 0 }]);
    assert.deepEqual(distances(dear), [4, 5, 4, 3, 2, 1, 0]);
    assert.deepEqual(nexts(dear), [null, 2, 3, 4, 5, 6, null]);

    // So dear that whoever stands on it goes on to the other
    const useless = distanceField(grid, [{ x: 0, y: 0, cost: 40 }, { x: 6, y: 0 }]);
    assert.deepEqual(distances(useless), [6, 5, 4, 3, 2, 1, 0]);
    assert.equal(useless.next({ x: 0, y: 0 })?.x, 1);
  });

  it("leaves out goals that nobody can stand on, and has no way without a goal", () => {
    const grid = gridFrom([".#."]);
    for (const goals of [[], [{ x: 1, y: 0 }], [{ x: -1, y: 0 }], [{ x: 0, y: 1 }]]) {
      const field = distanceField(grid, goals);
      assert.deepEqual([field.at(0, 0), field.at(1, 0), field.at(2, 0), field.at(3, 0)], [Infinity, Infinity, Infinity, Infinity]);
      assert.equal(field.next({ x: 0, y: 0 }), null);
      assert.equal(field.next({ x: -5, y: 9 }), null);
    }
  });

  it("decides between equal ways in the order right, down, left, up, and then diagonal", () => {
    // Sums of 1 and √2 in another order differ in their last digits. On open ground that would be seen at once.
    const open: PathGrid = { width: 41, height: 41, isWalkable: () => true };
    const middle = { x: 20, y: 20 };
    const field = distanceField(open, [middle], { diagonal: true });
    for (const { x, y } of tilesOf(open)) {
      const [dx, dy] = [middle.x - x, middle.y - y];
      const [right, down] = [Math.sign(dx), Math.sign(dy)];
      const expected = dx === 0 && dy === 0 ? null
        : Math.abs(dx) > Math.abs(dy) ? { x: x + right, y }
        : Math.abs(dy) > Math.abs(dx) ? { x, y: y + down }
        : { x: x + right, y: y + down };
      assert.deepEqual(field.next({ x, y }), expected, `from ${x}, ${y}`);
    }
    const straight = distanceField(open, [middle]);
    assert.deepEqual([[0, 0], [40, 0], [0, 40], [40, 40]].map(([x, y]) => straight.next({ x, y })), [{ x: 1, y: 0 }, { x: 40, y: 1 }, { x: 1, y: 40 }, { x: 39, y: 40 }]);
  });

  it("stops at maxCost and looks no further", () => {
    let asked = 0;
    const open: PathGrid = { width: 1000, height: 1000, isWalkable: () => { asked++; return true; }, cost: () => 2 };
    const field = distanceField(open, [{ x: 500, y: 500 }], { maxCost: 6 });
    assert.deepEqual([500, 501, 502, 503, 504].map((x) => field.at(x, 500)), [0, 2, 4, 6, Infinity]);
    assert.equal(field.at(502, 502), Infinity);
    assert.deepEqual(field.next({ x: 503, y: 500 }), { x: 502, y: 500 });
    assert.equal(field.next({ x: 504, y: 500 }), null);
    assert.ok(asked < 60, `asked about ${asked} tiles`);
  });

  it("stays what it was when the map changes", () => {
    const rows = ["...", ".#.", "..."];
    const field = distanceField(gridFrom(rows), [{ x: 2, y: 0 }]);
    rows[0] = ".#.";
    assert.equal(field.at(0, 0), 2);
    assert.deepEqual(field.next({ x: 0, y: 0 }), { x: 1, y: 0 });
    assert.equal(distanceField(gridFrom(rows), [{ x: 2, y: 0 }]).at(0, 0), 6);
  });
});
