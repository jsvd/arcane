/**
 * One attempt of Wave Function Collapse: fill a grid cell by cell and go back when no tile is left.
 *
 * Going back needs the state of before. Instead of a copy of the grid for every choice, the run keeps one
 * list of the tiles that it ruled out, in order, and every choice remembers how long the list was.
 * To go back, the tiles after that point are allowed again. A tile of a cell can be in the list only once,
 * so the list never holds more than cells × tiles entries, however many choices were made.
 *
 * @internal `generate` in `wfc.ts` runs it, and the tests look into it.
 */

import { seed as prngSeed, randomFloat, randomInt } from "../state/prng.ts";
import type { PRNGState } from "../state/prng.ts";
import type { TileSet } from "./types.ts";
import { DIRECTIONS, DIR_OFFSET } from "./types.ts";

/** A tile that was put into a cell, and what is needed to take it out again. */
type Choice = {
  cell: number;
  tile: number;
  /** Length of `ruledOut` before the choice. */
  ruledOut: number;
  /** The dice after the cell was picked and before the tile was. */
  rng: PRNGState;
};

/** The state of one attempt. Tiles are named by their place in `tileIds`. */
export type Run = {
  readonly width: number;
  readonly height: number;
  readonly tileIds: readonly number[];
  readonly weights: readonly number[];
  /** `allowed[direction][tile][other]` is 1 if `other` may be next to `tile` in that direction. */
  readonly allowed: readonly (readonly Uint8Array[])[];
  /** `possible[cell * tiles + tile]` is 1 while the cell may still get that tile. */
  readonly possible: Uint8Array;
  /** How many tiles each cell may still get. */
  readonly count: Int32Array;
  /** The tile of each cell, or -1 while it has none. */
  readonly collapsed: Int32Array;
  /**
   * The cells without a tile, sorted by how many tiles they may still get: one bit for each cell, first all
   * cells for 0 tiles, then for 1, and so on. This finds the next cell without a look at the whole grid.
   */
  readonly waiting: Uint32Array;
  /** How many cells are in each of these groups. */
  readonly waitingCount: Int32Array;
  /** Places in `possible` that were ruled out, in order. */
  readonly ruledOut: number[];
  readonly choices: Choice[];
  /** Cells to look at while neighbors are checked, and which cells are in there. Empty in between. */
  readonly open: number[];
  readonly isOpen: Uint8Array;
  rng: PRNGState;
  /** How many times the run may still go back. */
  backtracksLeft: number;
};

/** Start with every tile possible in every cell. */
export function startRun(tileset: TileSet, width: number, height: number, seed: number, maxBacktracks: number): Run {
  const tileIds = Object.keys(tileset.tiles).map(Number);
  const cells = width * height;
  const run: Run = {
    width,
    height,
    tileIds,
    weights: tileIds.map((id) => tileset.weights?.[id] ?? 1),
    allowed: DIRECTIONS.map((direction) =>
      tileIds.map((id) => {
        const next = new Set(tileset.tiles[id][direction]);
        return Uint8Array.from(tileIds, (other) => (next.has(other) ? 1 : 0));
      })
    ),
    possible: new Uint8Array(cells * tileIds.length).fill(1),
    count: new Int32Array(cells).fill(tileIds.length),
    collapsed: new Int32Array(cells).fill(-1),
    waiting: new Uint32Array((tileIds.length + 1) * wordsFor(cells)),
    waitingCount: new Int32Array(tileIds.length + 1),
    ruledOut: [],
    choices: [],
    open: [],
    isOpen: new Uint8Array(cells),
    rng: prngSeed(seed),
    backtracksLeft: maxBacktracks,
  };
  for (let cell = 0; cell < cells; cell++) wait(run, cell, 1);
  return run;
}

/**
 * Put a tile into the next cell, or go back if that leaves another cell without any tile.
 *
 * @returns "going" while there is more to do, "done" when every cell has a tile, and "stuck" when there is
 * nothing left to go back to or the run went back too often.
 */
export function advance(run: Run): "going" | "done" | "stuck" {
  const cell = pickCell(run);
  if (cell === -1) return "done";

  const tile = pickTile(run, cell);
  if (tile !== -1) {
    run.choices.push({ cell, tile, ruledOut: run.ruledOut.length, rng: run.rng });
    [, run.rng] = randomFloat(run.rng);

    const first = cell * run.tileIds.length;
    for (let other = 0; other < run.tileIds.length; other++) {
      if (other !== tile && run.possible[first + other]) ruleOut(run, cell, first + other);
    }
    run.collapsed[cell] = tile;
    wait(run, cell, -1);
    if (propagate(run, cell)) return "going";
  }
  return goBack(run) ? "going" : "stuck";
}

/** The finished grid as rows of tile IDs. */
export function tilesOf(run: Run): number[][] {
  return Array.from({ length: run.height }, (_, y) =>
    Array.from({ length: run.width }, (_, x) => run.tileIds[run.collapsed[y * run.width + x]])
  );
}

function ruleOut(run: Run, cell: number, place: number): void {
  wait(run, cell, -1);
  run.possible[place] = 0;
  run.count[cell]--;
  run.ruledOut.push(place);
  wait(run, cell, 1);
}

const wordsFor = (cells: number) => (cells + 31) >> 5;

/** Put a cell into the group for its number of tiles (1), or take it out (-1). */
function wait(run: Run, cell: number, change: 1 | -1): void {
  const count = run.count[cell];
  run.waiting[count * wordsFor(run.count.length) + (cell >> 5)] ^= 1 << (cell & 31);
  run.waitingCount[count] += change;
}

/** Take back the last choice, and the ones before it while their cells have no other tile left. */
function goBack(run: Run): boolean {
  const tiles = run.tileIds.length;
  while (run.choices.length > 0) {
    if (run.backtracksLeft-- <= 0) return false;

    const choice = run.choices.pop()!;
    run.collapsed[choice.cell] = -1;
    wait(run, choice.cell, 1);
    while (run.ruledOut.length > choice.ruledOut) {
      const place = run.ruledOut.pop()!;
      const cell = (place / tiles) | 0;
      wait(run, cell, -1);
      run.possible[place] = 1;
      run.count[cell]++;
      wait(run, cell, 1);
    }
    run.rng = choice.rng;

    // The tile that failed. This belongs to the choice before, so going back further allows it again.
    // Neighbors are not checked here, because the same seed must keep giving the same level.
    ruleOut(run, choice.cell, choice.cell * tiles + choice.tile);
    if (run.count[choice.cell] > 0) return true;
  }
  return false;
}

/** A random one of the cells without a tile that have the fewest tiles left, or -1 if all have a tile. */
function pickCell(run: Run): number {
  const { waiting, waitingCount } = run;
  const fewest = waitingCount.findIndex((cells) => cells > 0);
  if (fewest === -1) return -1;

  // The dice are thrown only if there is something to decide. They say how many cells to skip, in the order of the grid.
  let skip = 0;
  if (waitingCount[fewest] > 1) [skip, run.rng] = randomInt(run.rng, 0, waitingCount[fewest] - 1);
  const words = wordsFor(run.count.length);
  let word = 0;
  let bits = waiting[fewest * words];
  for (let here = bitCount(bits); skip >= here; here = bitCount(bits)) {
    skip -= here;
    bits = waiting[fewest * words + ++word];
  }
  while (skip-- > 0) bits &= bits - 1; // drops the lowest bit
  return word * 32 + 31 - Math.clz32(bits & -bits);
}

/** How many of the 32 bits are set. */
function bitCount(bits: number): number {
  bits -= (bits >>> 1) & 0x55555555;
  bits = (bits & 0x33333333) + ((bits >>> 2) & 0x33333333);
  return Math.imul((bits + (bits >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

/** A random tile of those that the cell may still get, or -1 if all of them have weight 0. */
function pickTile(run: Run, cell: number): number {
  const { possible, weights } = run;
  const first = cell * weights.length;
  let total = 0;
  for (let tile = 0; tile < weights.length; tile++) if (possible[first + tile]) total += weights[tile];
  if (total <= 0) return -1;

  let target = randomFloat(run.rng)[0] * total;
  let last = -1;
  for (let tile = 0; tile < weights.length; tile++) {
    if (!possible[first + tile]) continue;
    target -= weights[tile];
    if (target <= 0) return tile;
    last = tile;
  }
  return last; // rounding left a little over
}

/** Rule out what no longer fits next to a changed cell, and so on. False if a cell has no tile left. */
function propagate(run: Run, start: number): boolean {
  const { width, height, allowed, possible, count, collapsed, open, isOpen } = run;
  const tiles = run.tileIds.length;
  open.push(start);
  isOpen[start] = 1;

  while (open.length > 0) {
    const cell = open.pop()!;
    isOpen[cell] = 0;
    const x = cell % width;
    const y = (cell / width) | 0;

    for (let d = 0; d < 4; d++) {
      const { dx, dy } = DIR_OFFSET[DIRECTIONS[d]];
      if (x + dx < 0 || x + dx >= width || y + dy < 0 || y + dy >= height) continue;
      const next = cell + dy * width + dx;
      if (collapsed[next] !== -1) continue;

      let changed = false;
      for (let other = 0; other < tiles; other++) {
        if (!possible[next * tiles + other]) continue;
        let fits = false;
        for (let tile = 0; tile < tiles && !fits; tile++) {
          fits = possible[cell * tiles + tile] === 1 && allowed[d][tile][other] === 1;
        }
        if (fits) continue;
        ruleOut(run, next, next * tiles + other);
        changed = true;
        if (count[next] === 0) {
          for (const left of open) isOpen[left] = 0;
          open.length = 0;
          return false;
        }
      }
      if (changed && !isOpen[next]) {
        open.push(next);
        isOpen[next] = 1;
      }
    }
  }
  return true;
}
