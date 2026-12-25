import { _numbered, _search } from "./search.ts";
import type { SearchResult } from "./types.ts";

/** One step of {@link findPlacePath}. */
export type PlaceStep<Place> = Readonly<{
  to: Place;
  /** 0 or more. A step that costs Infinity is never taken. */
  cost: number;
}>;

/** What {@link findPlacePath} has to know about the places. */
export type PlacePathOptions<Place> = Readonly<{
  /** The name of a place. Two places with the same name are one, whatever else they say. */
  key(place: Place): string | number;
  isGoal(place: Place): boolean;
  /** Every step that can be made from a place. Their order decides between equally cheap paths. */
  steps(place: Place): Iterable<PlaceStep<Place>>;
  /** Places to look at before giving up. Default: no limit, so set it if there is no end of places. */
  maxIterations?: number;
}>;

/**
 * Find a cheapest path over places of any kind: spots where a body that jumps can stand, rooms, states of a puzzle.
 * On a grid, `findPath` is faster: it knows which way the goal is.
 *
 * A place may say more than its name, such as how or when it was reached. The path has what the cheapest way says.
 *
 * @example
 * const { found, path } = findPlacePath<Perch>({ ...cat, jump: false }, {
 *   key: ({ x, y, z }) => `${x},${y},${z}`,
 *   isGoal: ({ z }) => z === SHELF,
 *   steps: (from) => [
 *     ...walksFrom(from).map((to) => ({ to: { ...to, jump: false }, cost: 1 })),
 *     ...landingsFrom(from).map((to) => ({ to: { ...to, jump: true }, cost: 3 })),
 *   ],
 * });
 */
export function findPlacePath<Place>(
  start: Place, { key, isGoal, steps, maxIterations = Infinity }: PlacePathOptions<Place>,
): SearchResult<Place> {
  const places = _numbered(key);
  return _search({
    start: places.numberOf(start),
    isGoal: (n) => isGoal(places.at(n)),
    maxIterations,
    estimate: () => 0,
    expand(n, reach) {
      for (const { to, cost } of steps(places.at(n))) {
        if (!(cost >= 0)) throw new Error(`The step to ${JSON.stringify(key(to))} costs ${cost}. A cost is 0 or more`);
        const next = places.numberOf(to);
        if (reach(next, cost)) places.replace(next, to);
      }
    },
  }, places.at);
}
