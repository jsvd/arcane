/**
 * The A* search behind every kind of path. A place is a whole number from 0 up, and callers say what it means.
 *
 * @internal
 */

import type { SearchResult } from "./types.ts";

/** Places that wait for a look, the one with the lowest total first. Two lists, so that no entry is an object. */
export type _Heap = { places: number[]; totals: number[] };

export function _heapPush({ places, totals }: _Heap, place: number, total: number): void {
  let i = places.length;
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (totals[parent] <= total) break;
    places[i] = places[parent];
    totals[i] = totals[parent];
    i = parent;
  }
  places[i] = place;
  totals[i] = total;
}

/** The place with the lowest total, or -1. */
export function _heapPop({ places, totals }: _Heap): number {
  if (places.length === 0) return -1;
  const top = places[0];
  const place = places.pop()!;
  const total = totals.pop()!;
  const length = places.length;
  if (length === 0) return top;
  let i = 0;
  while (true) {
    let child = 2 * i + 1;
    if (child >= length) break;
    if (child + 1 < length && totals[child + 1] < totals[child]) child++;
    if (totals[child] >= total) break;
    places[i] = places[child];
    totals[i] = totals[child];
    i = child;
  }
  places[i] = place;
  totals[i] = total;
  return top;
}

/**
 * What a search knows about each place. Making and clearing these for a large map took longer than a short
 * path, so they are kept, and every search has a number that says which entries are its own.
 */
type Arrays = {
  /** Cost of the cheapest way so far, and the place before it. */
  cost: Float64Array;
  parent: Int32Array;
  /** Twice the number of the search that saw the place last, and 1 more once its cheapest way is certain. */
  seen: Int32Array;
  search: number;
};

const LAST_SEARCH = 2 ** 30 - 1;
/** Larger ones are made for one search and thrown away: 16 bytes for each place, so up to 16 MB are kept twice. */
const MOST_PLACES_KEPT = 2 ** 20;

/** Arrays that no search uses now. A search that runs inside another, say in `isWalkable`, takes other ones. */
export const _kept: Arrays[] = [];

function takeArrays(size: number): Arrays {
  const kept = size <= MOST_PLACES_KEPT ? _kept.pop() : undefined;
  const arrays = kept && kept.seen.length >= size ? kept
    : { cost: new Float64Array(size), parent: new Int32Array(size), seen: new Int32Array(size), search: 0 };
  if (arrays.search >= LAST_SEARCH) {
    arrays.seen.fill(0);
    arrays.search = 0;
  }
  arrays.search++;
  return arrays;
}

function giveBack(arrays: Arrays): void {
  if (arrays.seen.length <= MOST_PLACES_KEPT && _kept.length < 2) _kept.push(arrays);
}

export const _notFound = (): SearchResult<never> => ({ found: false, truncated: false, path: [], cost: 0, explored: 0 });

// Find a cheapest path. `toPlace` turns the numbers of the path into what the caller returns.
export function _search<Place>({ start, isGoal, size = 256, maxIterations, estimate, expand }: {
  start: number;
  isGoal(place: number): boolean;
  /** One more than the highest number, if it is known. It saves growing. */
  size?: number;
  /** Places to look at before giving up. */
  maxIterations: number;
  /** Distance left to the goal. Too high a guess can give a longer path. */
  estimate(place: number): number;
  /**
   * Call `reach` for every place that can be entered from here. The order decides between equal paths.
   * It says whether this is the cheapest way there so far.
   */
  expand(place: number, reach: (next: number, cost: number) => boolean): void;
}, toPlace: (place: number) => Place): SearchResult<Place> {
  const arrays = takeArrays(size);
  let { cost, parent, seen } = arrays;
  const open = 2 * arrays.search;
  const closed = open + 1;
  const heap: _Heap = { places: [], totals: [] };
  let explored = 0;
  let from = -1;

  function reach(next: number, stepCost: number): boolean {
    if (next >= seen.length) grow(next + 1);
    const total = from < 0 ? 0 : cost[from] + stepCost;
    if (seen[next] === closed || total >= (seen[next] === open ? cost[next] : Infinity)) return false;
    seen[next] = open;
    cost[next] = total;
    parent[next] = from;
    _heapPush(heap, next, total + estimate(next));
    return true;
  }

  function grow(needed: number): void {
    const length = Math.max(needed, 2 * seen.length);
    const old = { cost, parent, seen };
    (arrays.cost = cost = new Float64Array(length)).set(old.cost);
    (arrays.parent = parent = new Int32Array(length)).set(old.parent);
    (arrays.seen = seen = new Int32Array(length)).set(old.seen);
  }

  try {
    reach(start, 0);
    while ((from = _heapPop(heap)) >= 0) {
      if (seen[from] === closed) continue;
      if (explored >= maxIterations) return { ..._notFound(), truncated: true, explored };
      seen[from] = closed;
      explored++;
      if (isGoal(from)) {
        const path: Place[] = [];
        for (let at = from; at >= 0; at = parent[at]) path.push(toPlace(at));
        return { found: true, truncated: false, path: path.reverse(), cost: cost[from], explored };
      }
      expand(from, reach);
    }
    return { ..._notFound(), explored };
  } finally {
    giveBack(arrays);
  }
}

// Give places numbers in the order they are first seen. Places with the same key are one place.
export function _numbered<Place>(key: (place: Place) => string | number) {
  const numbers = new Map<string | number, number>();
  const places: Place[] = [];
  return {
    at: (n: number): Place => places[n],
    /** Keep another place of the same key. */
    replace(n: number, place: Place): void {
      places[n] = place;
    },
    numberOf(place: Place): number {
      const name = key(place);
      const known = numbers.get(name);
      if (known !== undefined) return known;
      numbers.set(name, places.length);
      return places.push(place) - 1;
    },
  };
}
