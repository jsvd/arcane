import type { Vec2 } from "../state/types.ts";
import { _BESIDE, _DX, _DY, _FREE_SIDES } from "./astar.ts";
import { _heapPop, _heapPush } from "./search.ts";
import type { _Heap } from "./search.ts";
import type { PathGrid, PathOptions } from "./types.ts";

/** A tile to go to. With a `cost` it counts as that much further away than it is, so others may be preferred. */
export type FieldGoal = Readonly<{ x: number; y: number; cost?: number }>;

/** Options for {@link distanceField}. `diagonal` and `corners` are those of `findPath`. */
export type FieldOptions = Readonly<Pick<PathOptions, "diagonal" | "corners"> & {
  /** Leave out tiles from which the way costs more. Default: no limit. With a small limit, a large map costs little. */
  maxCost?: number;
}>;

/** What {@link distanceField} returns: the way to the nearest goal from every tile. */
export type DistanceField = Readonly<{
  /** What the way from a tile to the nearest goal costs, as `findPath` says it. Infinity if there is none. */
  at(x: number, y: number): number;
  /** The next tile on a cheapest way from here. Null at a goal, and where there is no way. */
  next(from: Vec2): Vec2 | null;
}>;

const UNKNOWN = 0;
const FREE = 1;
const BLOCKED = 2;

/** Tiles that wait for a look, the nearest first. `d` is the direction in which a tile was reached. */
type Queue = { push(tile: number, total: number, d: number): void; pop(): number };

/**
 * Without tile costs there are only two prices, for straight and for diagonal steps. Tiles that were reached for the
 * same price come with totals that only grow, so two lists keep them in order without any sorting. A tile cannot
 * be in a list twice, because the second time would not be cheaper.
 */
function twoLines(size: number): Queue {
  const line = () => ({ tiles: new Int32Array(size), totals: new Float64Array(size), first: 0, end: 0 });
  const [straight, diagonal] = [line(), line()];
  return {
    push(tile, total, d) {
      const into = d < 4 ? straight : diagonal;
      into.tiles[into.end] = tile;
      into.totals[into.end++] = total;
    },
    pop() {
      const isStraight = diagonal.first === diagonal.end
        || (straight.first < straight.end && straight.totals[straight.first] <= diagonal.totals[diagonal.first]);
      const from = isStraight ? straight : diagonal;
      return from.first < from.end ? from.tiles[from.first++] : -1;
    },
  };
}

function sorted(): Queue {
  const heap: _Heap = { places: [], totals: [] };
  return { push: (tile, total) => _heapPush(heap, tile, total), pop: () => _heapPop(heap) };
}

/**
 * Search once for everybody who wants to reach the same place. `findPath` finds the way of one figure, and this the
 * way from every tile, with the same steps, corners and prices.
 *
 * It is worked out from the level, so make it from there and do not put it into the state of a game. It does not
 * notice changes: when a tile is blocked or freed, make a new one.
 *
 * @param goals - Where to go. Tiles outside of the grid or blocked are left out.
 *
 * @example
 * const toExit = distanceField(grid, [exit], { diagonal: true });
 * const steps = enemies.map(({ tile }) => toExit.next(tile));   // One search for all of them
 * const closed = toExit.at(entrance.x, entrance.y) === Infinity; // Nobody can leave
 */
export function distanceField(grid: PathGrid, goals: readonly FieldGoal[], options: FieldOptions = {}): DistanceField {
  const { width, height, isWalkable, cost } = grid;
  const { diagonal = false, corners = "cut", maxCost = Infinity } = options;
  const directions = diagonal ? 8 : 4;
  const freeSides = _FREE_SIDES[corners];

  // A frame of blocked tiles, so that every tile of the grid has all its neighbors.
  const row = width + 2;
  const size = row * (height + 2);
  const steps = _DX.map((dx, d) => _DY[d] * row + dx);
  const isInside = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height;
  const tileOf = (x: number, y: number) => (y + 1) * row + x + 1;
  const ground = new Uint8Array(size).fill(BLOCKED, 0, row).fill(BLOCKED, size - row);
  for (let y = 0; y < height; y++) ground[tileOf(-1, y)] = ground[tileOf(width, y)] = BLOCKED;

  const distance = new Float64Array(size).fill(Infinity);
  /** What it costs to enter each tile that was looked at. */
  const prices = cost && new Float64Array(size);
  const done = new Uint8Array(size);
  const queue = cost || goals.some((goal) => goal.cost) ? sorted() : twoLines(size);

  /** Whether the tiles beside a diagonal step let it pass. They are the same for the way back. */
  const passes = (tile: number, d: number) =>
    Number(ground[tile + steps[_BESIDE[d][0]]] === FREE) + Number(ground[tile + steps[_BESIDE[d][1]]] === FREE) >= freeSides;

  const starts = goals.filter(({ x, y, cost = 0 }) => isInside(x, y) && cost <= maxCost && isWalkable(x, y));
  for (const { x, y, cost = 0 } of starts) {
    const tile = tileOf(x, y);
    ground[tile] = FREE;
    if (cost >= distance[tile]) continue;
    distance[tile] = cost;
    queue.push(tile, cost, 0);
  }

  for (let tile; (tile = queue.pop()) >= 0;) {
    if (done[tile]) continue;
    done[tile] = 1;
    const x = tile % row - 1;
    const y = ((tile / row) | 0) - 1;
    // The search runs away from the goal, and figures walk towards it. So whoever comes from a neighbor enters
    // this tile, and pays for this one.
    const price = cost ? cost(x, y) : 1;
    if (prices) prices[tile] = price;
    const straight = distance[tile] + price;
    const across = distance[tile] + Math.SQRT2 * price;
    for (let d = 0; d < directions; d++) {
      const from = tile + steps[d];
      const total = d < 4 ? straight : across;
      if (total >= distance[from]) continue;
      if (ground[from] === UNKNOWN) ground[from] = isWalkable(x + _DX[d], y + _DY[d]) ? FREE : BLOCKED;
      if (ground[from] === BLOCKED || total > maxCost || (d >= 4 && !passes(tile, d))) continue;
      distance[from] = total;
      queue.push(from, total, d);
    }
  }

  const ends = new Set(starts.filter(({ x, y, cost = 0 }) => distance[tileOf(x, y)] === cost).map(({ x, y }) => tileOf(x, y)));
  return {
    at: (x, y) => isInside(x, y) ? distance[tileOf(x, y)] : Infinity,
    next({ x, y }) {
      const tile = tileOf(x, y);
      if (!isInside(x, y) || distance[tile] === Infinity || ends.has(tile)) return null;
      let best = 0;
      let lowest = Infinity;
      for (let d = 0; d < directions; d++) {
        const to = tile + steps[d];
        if (distance[to] === Infinity || (d >= 4 && !passes(tile, d))) continue;
        const price = prices ? prices[to] : 1;
        const total = distance[to] + (d < 4 ? price : Math.SQRT2 * price);
        // Sums with √2 differ in their last digits, and that must not decide between equal ways.
        if (total < lowest - 1e-9) [best, lowest] = [d, total];
      }
      return { x: x + _DX[best], y: y + _DY[best] };
    },
  };
}
