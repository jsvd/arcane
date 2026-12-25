import { describe, it, assert } from "../testing/harness.ts";
import { advance, startRun, tilesOf } from "./collapse.ts";
import type { Run } from "./collapse.ts";
import type { TileSet } from "./types.ts";
import { DIRECTIONS, DIR_OFFSET } from "./types.ts";
import { generate } from "./wfc.ts";

/** Tiles whose sides have a letter: north, east, south, west. Two tiles fit if the sides that touch have the same letter. */
function sides(list: string, weights = [1, 2, 3]): TileSet {
  const tiles = list.split(" ");
  const fits = (mine: string, side: number) => tiles.flatMap((other, id) => (other[(side + 2) % 4] === mine[side] ? [id] : []));
  return {
    tiles: Object.fromEntries(tiles.map((tile, id) => [id, { north: fits(tile, 0), east: fits(tile, 1), south: fits(tile, 2), west: fits(tile, 3) }])),
    weights: Object.fromEntries(tiles.map((_, id) => [id, weights[id % weights.length]])),
  };
}

/** The pipes of #205: 16 tiles, open or closed on each side. There is always one that fits. */
const PIPES = sides(Array.from({ length: 16 }, (_, tile) => [0, 1, 2, 3].map((side) => "ab"[(tile >> side) & 1]).join("")).join(" "));
/** Often has to go back, but only by one choice. */
const BACK = sides("acba abab cacc ccbc acbc cbca cbbb ccab");
/** Often has to go back by more than one choice. */
const FURTHER = sides("bdbb acac bbcc cbdd bbcc cddb accd caaa ccdc bbbd ddad dbdd adcb bcdc");
const like = (...ids: number[]) => ({ north: ids, east: ids, south: ids, west: ids });
const COAST: TileSet = { tiles: { 0: like(0, 1), 1: like(0, 1, 2), 2: like(1, 2, 3), 3: like(2, 3) }, weights: { 0: 3, 1: 1, 2: 1, 3: 4 } };

/** One number for 200 levels, their order and the retries that they took. */
function checksum(tileset: TileSet): number {
  let sum = 2166136261;
  for (let seed = 1; seed <= 200; seed++) {
    const { retries, grid } = generate({ tileset, width: 10, height: 9, seed: seed * 7919, maxRetries: 10 });
    for (const value of [retries, ...(grid?.tiles.flat() ?? [])]) sum = Math.imul(sum ^ value, 16777619);
  }
  return sum >>> 0;
}

/** How many numbers, texts and flags can be reached from a value. */
function entries(value: unknown): number {
  if (ArrayBuffer.isView(value)) return (value as Uint8Array).length;
  if (typeof value !== "object" || value === null) return 1;
  return Object.values(value).reduce((sum: number, part) => sum + entries(part), 0);
}

function finish(run: Run): Run {
  let state = advance(run);
  while (state === "going") state = advance(run);
  assert.equal(state, "done");
  return run;
}

describe("the same seed", () => {
  // The numbers come from commit 56e5e16, which copied the whole grid before every choice.
  it("gives the same 200 levels as the code that copied the grid", () => {
    assert.equal(checksum(PIPES), 3105799364);
    assert.equal(checksum(BACK), 3128560297);
    assert.equal(checksum(COAST), 3864237335);
  });

  // 56e5e16 gave up every run that went back by more than one choice, and gave 1892151946 here. This number is from
  // the same code with one line changed: its loop runs until every cell has a tile, not for a number of steps.
  it("gives the same levels where it goes back by more than one choice", () => {
    assert.equal(checksum(FURTHER), 3418439691);
  });
});

describe("going back", () => {
  it("allows again exactly what was ruled out since the choice", () => {
    let went = 0;
    let further = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const run = startRun(FURTHER, 9, 9, seed, 1000);
      const before: Uint8Array[] = []; // what was possible before each choice that still stands
      for (let state = "going"; state === "going"; ) {
        const now = run.possible.slice();
        const choices = run.choices.length;
        state = advance(run);
        if (state !== "going" || run.choices.length > choices) {
          before.push(now);
          continue;
        }
        // The choice that just failed was never added to `before`, so it is `now` that comes back.
        const taken = choices - run.choices.length;
        const old = taken === 0 ? now : before[run.choices.length];
        before.length = run.choices.length;
        const missing = [...old].flatMap((possible, place) => (possible && !run.possible[place] ? [place] : []));
        const extra = [...old].filter((possible, place) => !possible && run.possible[place]);
        assert.equal(extra.length, 0);
        assert.equal(missing.length, 1, `the tile that failed and nothing else, but ${missing.length} are missing`);
        went++;
        if (taken > 0) further++;
      }
    }
    assert.ok(went > 100 && further > 5, `went back ${went} times, ${further} times by more than one choice`);
  });

  it("does not lose the run when it goes back by more than one choice", () => {
    const { success, retries, grid } = generate({ tileset: FURTHER, width: 6, height: 4, seed: 22, maxRetries: 0 });
    assert.equal(success, true);
    assert.equal(retries, 0);
    assert.deepEqual(grid?.tiles, [
      [9, 5, 10, 10, 10, 9],
      [0, 11, 12, 6, 1, 2],
      [0, 10, 3, 5, 6, 8],
      [2, 12, 10, 11, 5, 11],
    ]);
  });

  it("gives up after maxBacktracks", () => {
    // Nothing fits next to anything, so each of the two tiles fails in the first cell.
    const alone = sides("abcd abcd");
    const attempt = (maxBacktracks: number) => {
      const run = startRun(alone, 2, 1, 1, maxBacktracks);
      const states = [advance(run)];
      while (states.at(-1) === "going") states.push(advance(run));
      return states;
    };
    assert.deepEqual(attempt(0), ["stuck"]);
    assert.deepEqual(attempt(1), ["going", "stuck"]);
    assert.deepEqual(attempt(1000), ["going", "stuck"]);
  });
});

describe("the state of a run", () => {
  it("grows with the cells and not with cells times choices", () => {
    // Per cell: its 16 tiles, at most 15 that were ruled out, its choice, its groups and a few numbers.
    // A copy of the grid for every choice would add 16 × 256 per cell on the small map and 16 × 1024 on the large one.
    for (const size of [16, 32]) {
      const cells = size * size;
      const perCell = entries(finish(startRun(PIPES, size, size, 7, 1000))) / cells;
      assert.ok(perCell < 50, `${perCell} entries for each cell of ${size}×${size}`);
    }
  });

  it("knows the cells that wait by how many tiles they may still get", () => {
    const run = startRun(FURTHER, 7, 5, 3, 1000);
    for (let state = "going"; state === "going"; state = advance(run)) {
      const words = run.waiting.length / 15;
      for (let cell = 0; cell < 35; cell++) {
        const left = run.possible.subarray(cell * 14, cell * 14 + 14).reduce((sum, possible) => sum + possible, 0);
        assert.equal(run.count[cell], left);
        const groups = Array.from({ length: 15 }, (_, count) => count).filter((count) => (run.waiting[count * words + (cell >> 5)] >>> (cell & 31)) & 1);
        assert.deepEqual(groups, run.collapsed[cell] === -1 ? [left] : []);
      }
      assert.equal(run.waitingCount.reduce((sum, count) => sum + count, 0), 35 - run.choices.length);
    }
    assert.equal(run.choices.length, 35);
  });

  it("ends with a grid in which all neighbors fit", () => {
    const tiles = tilesOf(finish(startRun(FURTHER, 40, 30, 5, 1000)));
    for (let y = 0; y < 30; y++) for (let x = 0; x < 40; x++) for (const direction of DIRECTIONS) {
      const next = tiles[y + DIR_OFFSET[direction].dy]?.[x + DIR_OFFSET[direction].dx];
      if (next !== undefined) assert.ok(FURTHER.tiles[tiles[y][x]][direction].includes(next), `${tiles[y][x]} next to ${next}`);
    }
  });
});
