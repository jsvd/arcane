import { describe, it, assert } from "../testing/harness.ts";
import { createRng } from "../state/rng.ts";
import type { Vec2 } from "../state/types.ts";
import { fieldOfView } from "./view.ts";
import type { ViewGrid } from "./view.ts";

const RADIUS = 8;

function gridFrom(rows: readonly string[]): ViewGrid {
  return { width: rows[0].length, height: rows.length, blocksSight: (x, y) => rows[y][x] === "#" };
}

function randomGrid(seed: number, size: number): ViewGrid {
  const rng = createRng(seed);
  const walls = [0.05, 0.1, 0.25, 0.4][seed % 4];
  return gridFrom(Array.from({ length: size }, () => Array.from({ length: size }, () => rng.float() < walls ? "#" : ".").join("")));
}

function freeTiles({ width, height, blocksSight }: ViewGrid): Vec2[] {
  return Array.from({ length: width * height }, (_, i) => ({ x: i % width, y: Math.floor(i / width) })).filter(({ x, y }) => !blocksSight(x, y));
}

/** The map as it is seen from @. Tiles that are not seen are blank. */
function picture(rows: readonly string[], radius = RADIUS): string[] {
  const y = rows.findIndex((row) => row.includes("@"));
  const seen = fieldOfView(gridFrom(rows), { x: rows[y].indexOf("@"), y }, radius);
  return rows.map((row, y) => [...row].map((tile, x) => seen.has(x, y) ? tile : " ").join(""));
}

/**
 * One tile, decided on its own with rays, and without anything that was found out about others.
 *
 * Up to depth 8 all edges of walls lie on slopes that are whole multiples of 1/1680. Between two neighboring edges every
 * ray hits the same walls, so one ray in the middle speaks for all of them, and no ray ever goes along an edge.
 * A wall is seen if some ray gets to it. A free tile is seen if rays get to its middle, on one side of it at least.
 */
function isSeen({ width, height, blocksSight }: ViewGrid, from: Vec2, to: Vec2): boolean {
  const UNIT = 3360;
  const isWall = (x: number, y: number) => x < 0 || y < 0 || x >= width || y >= height || blocksSight(x, y);
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  if (dx === 0 && dy === 0) return true;
  if (dx * dx + dy * dy > RADIUS * RADIUS) return false;

  const along = (depth: number, column: number, isUpright: boolean) => isUpright
    ? isWall(from.x + column, from.y + Math.sign(dy) * depth)
    : isWall(from.x + Math.sign(dx) * depth, from.y + column);
  return [true, false].some((isUpright) => {
    const [depth, column] = isUpright ? [Math.abs(dy), dx] : [Math.abs(dx), dy];
    if (Math.abs(column) > depth) return false;
    const middle = column * UNIT / depth;
    const [low, high] = [(2 * column - 1) * UNIT / (2 * depth), (2 * column + 1) * UNIT / (2 * depth)];
    const edges = new Set([-UNIT, UNIT, middle, low, high]);
    for (let d = 1; d < depth; d++) for (let c = -d; c < d; c++) edges.add((2 * c + 1) * UNIT / (2 * d));
    const sorted = [...edges].filter((edge) => Math.abs(edge) <= UNIT).sort((a, b) => a - b);
    return sorted.slice(1).some((end, i) => {
      const start = sorted[i];
      const reaches = isWall(to.x, to.y) ? start >= low && end <= high : start === middle || end === middle;
      const ray = (start + end) / 2;
      return reaches && Array.from({ length: depth - 1 }, (_, d) => d + 1).every((d) => !along(d, Math.round(ray * d / UNIT), isUpright));
    });
  });
}

describe("fieldOfView", () => {
  it("never lets one of two free tiles see the other alone, on 200 random maps", () => {
    let pairs = 0;
    for (let map = 0; map < 200; map++) {
      const grid = randomGrid(map, 16);
      const free = freeTiles(grid);
      const views = new Map(free.map((tile) => [`${tile.x},${tile.y}`, fieldOfView(grid, tile, RADIUS)]));
      for (const from of free) for (const to of views.get(`${from.x},${from.y}`)!.tiles) {
        const back = views.get(`${to.x},${to.y}`);
        if (!back) continue; // a wall
        assert.ok(back.has(from.x, from.y), `map ${map}: ${from.x}, ${from.y} sees ${to.x}, ${to.y}, but not the other way around`);
        pairs++;
      }
    }
    assert.ok(pairs > 1_000_000, `${pairs} pairs`);
  });

  it("agrees with rays that decide every tile on its own", () => {
    const count = { seen: 0, hidden: 0, walls: 0 };
    for (let map = 0; map < 200; map++) {
      const grid = randomGrid(1000 + map, 17);
      const free = freeTiles(grid);
      const from = free[(map * 31) % free.length];
      const view = fieldOfView(grid, from, RADIUS);
      for (let y = 0; y < 17; y++) for (let x = 0; x < 17; x++) {
        const expected = isSeen(grid, from, { x, y });
        assert.equal(view.has(x, y), expected, `map ${map}: from ${from.x}, ${from.y} to ${x}, ${y}`);
        count[expected ? grid.blocksSight(x, y) ? "walls" : "seen" : "hidden"]++;
      }
    }
    assert.ok(count.seen > 5_000 && count.hidden > 5_000 && count.walls > 1_000, JSON.stringify(count));
  });

  it("sees around a pillar", () => {
    // The pillar hides what lies between the slopes -1/4 and 1/4. Tiles on the edge of its shadow, 1 to the side at depth 4, are seen
    assert.deepEqual(picture([
      ".........",
      ".........",
      ".........",
      "....#....",
      ".........",
      "....@....",
      ".........",
    ]), [
      "...   ...",
      ".... ....",
      ".... ....",
      "....#....",
      ".........",
      "....@....",
      ".........",
    ]);
  });

  it("sees a room through a door, and the walls beside it", () => {
    // Two tiles further, the door lets through what lies between -1/4 and 1/4
    assert.deepEqual(picture([
      "###########",
      "#.........#",
      "#.........#",
      "#.........#",
      "#####.#####",
      "#.........#",
      "#....@....#",
      "###########",
    ]), [
      "    ###    ",
      "    ...    ",
      "    ...    ",
      "     .     ",
      "#####.#####",
      "#.........#",
      "#....@....#",
      "###########",
    ]);
  });

  it("sees along a corridor, but not into its branches before it stands there", () => {
    // Every step on, the walls of the corridor hide more of the sides. The end is further away than 8 tiles
    assert.deepEqual(picture([
      "####.########",
      "####.########",
      "#@..........#",
      "#######.#####",
      "#######.#####",
    ]), [
      "             ",
      "#### ####    ",
      "#@........   ",
      "####### #    ",
      "             ",
    ]);
  });

  it("does not see around a corner", () => {
    // Three steps ahead the way turns right, and that is only seen from the turn
    assert.deepEqual(picture([
      "#########",
      "#.......#",
      "#.#######",
      "#.#.....#",
      "#@#.....#",
      "#########",
    ]), [
      "###      ",
      "#.       ",
      "#.#      ",
      "#.#      ",
      "#@#      ",
      "###      ",
    ]);
  });

  it("sees a circle on open ground, with its edge", () => {
    const open = Array.from({ length: 9 }, (_, y) => y === 4 ? "....@...." : ".........");
    assert.deepEqual(picture(open, 3), [
      "         ",
      "    .    ",
      "  .....  ",
      "  .....  ",
      " ...@... ",
      "  .....  ",
      "  .....  ",
      "    .    ",
      "         ",
    ]);
    assert.deepEqual(picture(open, 0).filter((row) => row.trim()), ["    @    "]);
    assert.deepEqual(picture(open, Infinity), open);
  });

  it("lists what it sees by rows, and sees nothing outside of the map", () => {
    const seen = fieldOfView(gridFrom(["..", "#."]), { x: 0, y: 0 }, 5);
    assert.deepEqual(seen.tiles, [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }]);
    for (const [x, y] of [[-1, 0], [2, 0], [0, -1], [0, 2]]) assert.equal(seen.has(x, y), false);
  });

  it("refuses to look out of a wall or from outside", () => {
    const grid = gridFrom([".#"]);
    assert.throws(() => fieldOfView(grid, { x: 1, y: 0 }, 5), /from 1, 0: this tile blocks sight/);
    assert.throws(() => fieldOfView(grid, { x: 2, y: 0 }, 5), /from 2, 0: this tile is outside of the map/);
  });
});
