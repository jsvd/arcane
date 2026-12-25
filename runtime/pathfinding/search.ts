import type { SearchResult } from "./types.ts";

// The A* search behind every kind of path. A place is a whole number from 0 up, and callers say what it means.

type HeapEntry = { place: number; f: number };

function heapPush(heap: HeapEntry[], entry: HeapEntry): void {
  heap.push(entry);
  let i = heap.length - 1;
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (heap[parent].f <= heap[i].f) break;
    const tmp = heap[parent];
    heap[parent] = heap[i];
    heap[i] = tmp;
    i = parent;
  }
}

function heapPop(heap: HeapEntry[]): HeapEntry | undefined {
  const len = heap.length;
  if (len === 0) return undefined;
  const top = heap[0];
  const last = heap[len - 1];
  heap.length = len - 1;
  if (len > 1) {
    heap[0] = last;
    let i = 0;
    const half = heap.length >> 1;
    while (i < half) {
      let child = (i << 1) + 1;
      const right = child + 1;
      if (right < heap.length && heap[right].f < heap[child].f) {
        child = right;
      }
      if (heap[child].f >= heap[i].f) break;
      const tmp = heap[child];
      heap[child] = heap[i];
      heap[i] = tmp;
      i = child;
    }
  }
  return top;
}

export const _notFound = (): SearchResult<never> => ({ found: false, truncated: false, path: [], cost: 0, explored: 0 });

// Find a cheapest path. `toPlace` turns the numbers of the path into what the caller returns.
export function _search<Place>({ start, isGoal, size = 256, maxIterations, estimate, expand }: {
  start: number;
  isGoal(place: number): boolean;
  /** One more than the highest number, if it is known. It saves time. */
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
  let cost = new Float64Array(size).fill(Infinity);
  let parent = new Int32Array(size);
  let closed = new Uint8Array(size);
  const heap: HeapEntry[] = [];
  let explored = 0;
  let from = -1;

  function reach(next: number, stepCost: number): boolean {
    if (next >= cost.length) grow(next + 1);
    const total = from < 0 ? 0 : cost[from] + stepCost;
    if (closed[next] || total >= cost[next]) return false;
    cost[next] = total;
    parent[next] = from;
    heapPush(heap, { place: next, f: total + estimate(next) });
    return true;
  }

  function grow(needed: number): void {
    const length = Math.max(needed, 2 * cost.length);
    const old = { cost, parent, closed };
    (cost = new Float64Array(length).fill(Infinity)).set(old.cost);
    (parent = new Int32Array(length)).set(old.parent);
    (closed = new Uint8Array(length)).set(old.closed);
  }

  reach(start, 0);
  for (let entry; (entry = heapPop(heap));) {
    from = entry.place;
    if (closed[from]) continue;
    if (explored >= maxIterations) return { ..._notFound(), truncated: true, explored };
    closed[from] = 1;
    explored++;
    if (isGoal(from)) {
      const path: Place[] = [];
      for (let at = from; at >= 0; at = parent[at]) path.push(toPlace(at));
      return { found: true, truncated: false, path: path.reverse(), cost: cost[from], explored };
    }
    expand(from, reach);
  }
  return { ..._notFound(), explored };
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
