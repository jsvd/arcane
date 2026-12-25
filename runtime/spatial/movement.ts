import { _notFound, _numbered, _search } from "../pathfinding/search.ts";
import type { SearchResult } from "../pathfinding/types.ts";
import { _byId, _within, occupants, supports } from "./query.ts";
import { tileArea } from "./space.ts";
import { TILE_UNITS } from "./types.ts";
import type { Area, Box, Space, Volume } from "./types.ts";

/**
 * A place for an actor: over a tile, with its feet as high as a surface. It is plain data.
 *
 * A walker needs this very surface under the whole tile. A flier can also be beside it or over a hole, and is then in the air.
 */
export type Spot = Readonly<{
  /** ID of the solid whose top gives the height. */
  surface: string;
  gx: number;
  gy: number;
}>;

/** What an actor can do. It can do nothing that is not listed here. */
export type Mover = Readonly<{
  /** Free height it needs. */
  height: number;
  /** Width of its body, which is in the middle of the tile. At most a whole tile, which is the default. */
  width?: number;
  /** Highest step that it takes up or down without a connection. Default: 0. */
  step?: number;
  /** Deepest fall that it accepts when it leaves an edge. Default: 0. */
  drop?: number;
  /** Kinds of connections that it can use, such as `"stairs"`. */
  uses?: readonly string[];
  /** Moves through the air, so it needs no floor, step, drop or connection. */
  flies?: boolean;
}>;

/** A spot with its height. `floor` says whether the surface carries the whole tile. */
type Node = Spot & { readonly z: number; readonly floor: boolean };

// The first one wins where several paths are equally short.
const SIDES = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;

/** Different heights, lowest first. Of two surfaces at one height, the smaller ID counts. */
const heights = (solids: readonly Volume[]): Volume[] => [...solids]
  .sort((a, b) => a.top - b.top || _byId(a, b))
  .filter((solid, i, all) => i === 0 || solid.top !== all[i - 1].top);

const at = ({ gx, gy }: Spot) => `(${gx}, ${gy})`;

function bodyArea({ width = TILE_UNITS }: Mover, gx: number, gy: number): Area {
  if (!(width > 0 && width <= TILE_UNITS)) throw new Error(`The width of an actor must be 1 to ${TILE_UNITS}, not ${width}`);
  const { x0, y0, x1, y1 } = tileArea(gx, gy);
  const inset = (TILE_UNITS - width) / 2;
  return { x0: x0 + inset, y0: y0 + inset, x1: x1 - inset, y1: y1 - inset };
}

// The rules of movement for one actor. Every function below and the path search ask this one.
function movementRules({ solids, connections }: Space, mover: Mover, obstacles: readonly Volume[]) {
  const { height, step = 0, drop = 0, uses = [], flies = false } = mover;
  const rows = new Map<number, { solids: Volume[]; obstacles: Volume[]; tiles: Map<number, Tile> }>();
  let levels: Volume[] | undefined;
  let bounds: Area | undefined;
  let links: { from: End; to: End; oneWay: boolean }[] | undefined;

  // What touches a tile. Each query then looks at a few volumes and not at all of them.
  // Going through the row first keeps a search in a level with 1,000 volumes fast.
  function tile(gx: number, gy: number): Tile {
    let row = rows.get(gy);
    if (!row) {
      const { y0, y1 } = tileArea(gx, gy);
      const touches = ({ area }: Volume) => area.y0 < y1 && area.y1 > y0;
      rows.set(gy, row = { solids: solids.filter(touches), obstacles: obstacles.filter(touches), tiles: new Map() });
    }
    let found = row.tiles.get(gx);
    if (!found) {
      const whole = tileArea(gx, gy);
      const touches = ({ area }: Volume) => area.x0 < whole.x1 && area.x1 > whole.x0;
      const here = row.solids.filter(touches);
      row.tiles.set(gx, found = {
        volumes: [...here, ...row.obstacles.filter(touches)],
        floors: heights(here.filter((solid) => supports(solid, whole))),
      });
    }
    return found;
  }

  // Where two surfaces at one height carry the tile, both names give the same node.
  // Any other name is no floor for a walker, also when another surface there is as high.
  function node({ surface, gx, gy }: Spot): Node | null {
    const solid = solids.find(({ id }) => id === surface);
    if (!solid) return null;
    if (!flies && !supports(solid, tileArea(gx, gy))) return { surface, gx, gy, z: solid.top, floor: false };
    return nodeAt(solid.top, gx, gy, surface);
  }
  function nodeAt(z: number, gx: number, gy: number, surface: string): Node {
    const floor = tile(gx, gy).floors.find(({ top }) => top === z);
    return { surface: floor?.id ?? surface, gx, gy, z, floor: floor !== undefined };
  }

  /** What keeps an actor from being at both nodes and on the way. The two are the same or side by side. */
  function blocker(a: Node, b: Node): Volume | undefined {
    // It goes up or down over the lower tile and across at the greater height.
    const [low, high] = a.z <= b.z ? [a, b] : [b, a];
    const [from, to] = [bodyArea(mover, low.gx, low.gy), bodyArea(mover, high.gx, high.gy)];
    const across = {
      x0: Math.min(from.x0, to.x0), y0: Math.min(from.y0, to.y0),
      x1: Math.max(from.x1, to.x1), y1: Math.max(from.y1, to.y1),
    };
    const top = high.z + height;
    const near = tile(low.gx, low.gy).volumes;
    const over = { area: across, bottom: high.z, top };
    return [
      ...occupants(near, over),
      ...occupants(tile(high.gx, high.gy).volumes, over),
      ...(low.z < high.z ? occupants(near, { area: from, bottom: low.z, top }) : []),
    ].sort(_byId)[0];
  }

  function connected(a: Node, b: Node): boolean {
    const heightOf = (surface: string) => solids.find(({ id }) => id === surface)?.top;
    links ??= connections.filter(({ kind }) => uses.includes(kind)).flatMap(({ path, oneWay = false }) => {
      const ends = path.map(({ surface, area }) => ({ z: heightOf(surface), area }));
      return ends.slice(1).map((to, i) => ({ from: ends[i], to, oneWay }));
    });
    const on = (end: End, { z, gx, gy }: Node) => end.z === z && _within(tileArea(gx, gy), end.area);
    return links.some(({ from, to, oneWay }) => (on(from, a) && on(to, b)) || (!oneWay && on(from, b) && on(to, a)));
  }

  function inBounds({ gx, gy }: Node): boolean {
    bounds ??= {
      x0: solids.reduce((min, { area }) => Math.min(min, area.x0), Infinity),
      y0: solids.reduce((min, { area }) => Math.min(min, area.y0), Infinity),
      x1: solids.reduce((max, { area }) => Math.max(max, area.x1), -Infinity),
      y1: solids.reduce((max, { area }) => Math.max(max, area.y1), -Infinity),
    };
    return _within(tileArea(gx, gy), bounds);
  }

  function placeProblem(spot: Node): string | null {
    if (flies) return inBounds(spot) ? null : `${at(spot)} is outside the level`;
    return spot.floor ? null : `"${spot.surface}" does not carry the whole tile ${at(spot)}`;
  }

  function heightProblem(from: Node, to: Node): string | null {
    const rise = to.z - from.z;
    if (Math.abs(rise) <= step || (rise < 0 && -rise <= drop) || connected(from, to)) return null;
    return `"${to.surface}" at ${at(to)} is ${Math.abs(rise)} units ${rise > 0 ? "higher" : "lower"}, and no usable connection leads there`;
  }

  function problem(from: Node, to: Node): string | null {
    const tilesApart = Math.abs(to.gx - from.gx) + Math.abs(to.gy - from.gy);
    if (tilesApart > 1) return `${at(to)} is not beside ${at(from)}`;
    if (tilesApart === 0 && from.z === to.z) return "That is the same place";
    if (tilesApart === 0 && !flies) return `"${to.surface}" is straight above or below`;
    if (tilesApart === 1 && flies && from.z !== to.z) return "A flier changes its height before or after it moves on";
    const reason = placeProblem(from) ?? placeProblem(to) ?? (flies ? null : heightProblem(from, to));
    if (reason) return reason;
    const blocked = blocker(from, to);
    return blocked ? `"${blocked.id}" is in the way` : null;
  }

  return {
    node,
    problem,
    spotProblem(spot: Node): string | null {
      const reason = placeProblem(spot);
      if (reason) return reason;
      const blocked = blocker(spot, spot);
      return blocked ? `"${blocked.id}" is in the way` : null;
    },
    /** Every legal step, in an order that does not depend on the order of the data. */
    steps(from: Node): Node[] {
      const { gx, gy, z, surface } = from;
      const beside = SIDES.flatMap(([dx, dy]) => {
        const [x, y] = [gx + dx, gy + dy];
        if (flies) return [nodeAt(z, x, y, surface)];
        return tile(x, y).floors.map((floor) => ({ surface: floor.id, gx: x, gy: y, z: floor.top, floor: true }));
      });
      const above = flies ? (levels ??= heights(solids)).map(({ top, id }) => nodeAt(top, gx, gy, id)) : [];
      return [...beside, ...above].filter((to) => problem(from, to) === null);
    },
  };
}
type Tile = { volumes: Volume[]; floors: Volume[] };
type End = { z: number | undefined; area: Area };

const spotOf = ({ surface, gx, gy }: Spot): Spot => ({ surface, gx, gy });
const unknown = ({ surface }: Spot) => `There is no surface "${surface}"`;

/** The room an actor takes up at a spot. Add an ID to make it an obstacle for others. */
export function bodyAt(space: Space, mover: Mover, spot: Spot): Box {
  const solid = space.solids.find(({ id }) => id === spot.surface);
  if (!solid) throw new Error(unknown(spot));
  return { area: bodyArea(mover, spot.gx, spot.gy), bottom: solid.top, top: solid.top + mover.height };
}

/**
 * Why an actor cannot be at a spot, or null if it can. Use it to place one, for example at the start.
 *
 * @param obstacles - Other actors. They block the way and nobody can stand on them. Leave out the mover itself.
 */
export function spotProblem(space: Space, mover: Mover, spot: Spot, obstacles: readonly Volume[] = []): string | null {
  const rules = movementRules(space, mover, obstacles);
  const node = rules.node(spot);
  return node ? rules.spotProblem(node) : unknown(spot);
}

/**
 * Why an actor cannot go from one spot to the next, or null if it can.
 *
 * A walker goes to a tile beside its own. A flier does that at one height, or goes straight up or down.
 * `findSpacePath` uses the same rules, so a path stays good for as long as this says null for each of its steps.
 *
 * @param obstacles - Other actors. They block the way and nobody can stand on them. Leave out the mover itself.
 *
 * @example
 * walk: {
 *   description: "Walk to a tile beside yours",
 *   args: { surface: "string", gx: "int", gy: "int" },
 *   available: ({ space, hero }, to) => stepProblem(space, HERO, hero, to) ?? true,
 *   run: (state, { surface, gx, gy }): State => ({ ...state, hero: { surface, gx, gy } }),
 * }
 */
export function stepProblem(
  space: Space, mover: Mover, from: Spot, to: Spot, obstacles: readonly Volume[] = [],
): string | null {
  const rules = movementRules(space, mover, obstacles);
  const [start, end] = [rules.node(from), rules.node(to)];
  if (!start || !end) return unknown(start ? to : from);
  return rules.problem(start, end);
}

/**
 * Every spot that an actor can go to in one step: those for which `stepProblem` says null.
 *
 * @param obstacles - Other actors. They block the way and nobody can stand on them. Leave out the mover itself.
 */
export function legalSteps(space: Space, mover: Mover, from: Spot, obstacles: readonly Volume[] = []): Spot[] {
  const rules = movementRules(space, mover, obstacles);
  const start = rules.node(from);
  return start ? rules.steps(start).map(spotOf) : [];
}

/**
 * Whether a body is in the way of a step that the mover could make without it. So nobody reaches through a wall or a floor.
 *
 * `stepProblem` to the spot of someone is not enough. A head can be level with the floor above, and then a flier there
 * is stopped by it, although no step ends at the feet.
 *
 * @example
 * if (inReach(space, BAT, bat, bodyAt(space, HERO, hero))) { } // The bat bites. Otherwise it flies on.
 */
export function inReach(space: Space, mover: Mover, from: Spot, body: Box): boolean {
  return legalSteps(space, mover, from, [{ id: "", ...body }]).length < legalSteps(space, mover, from).length;
}

/** Options for {@link findSpacePath}. */
export type SpacePathOptions = Readonly<{
  /** Other actors. They block the way and nobody can stand on them. Leave out the mover, and the target if it has a body. */
  obstacles?: readonly Volume[];
  /** Cost of entering a spot. At least 1, or a dearer path may be returned. Default: 1. */
  cost?: (spot: Spot) => number;
  /** Spots to look at before giving up. Default: no limit. */
  maxIterations?: number;
}>;

/** Result of {@link findSpacePath}. The path has spots. */
export type SpacePathResult = SearchResult<Spot>;

/**
 * Find a cheapest path through a level with several floors. Each step is one that `stepProblem` allows.
 *
 * Equally cheap paths are always decided in the same way. The order of the solids and connections has no effect.
 *
 * @example
 * const ghoul: Mover = { height: 96, uses: ["stairs"] };
 * const { found, path } = findSpacePath(space, ghoul, from, { surface: "upper", gx: 0, gy: 0 });
 */
export function findSpacePath(
  space: Space, mover: Mover, from: Spot, to: Spot, options: SpacePathOptions = {},
): SpacePathResult {
  const { obstacles = [], cost = () => 1, maxIterations = Infinity } = options;
  const rules = movementRules(space, mover, obstacles);
  const [start, goal] = [rules.node(from), rules.node(to)];
  if (!start || !goal || rules.spotProblem(start) || rules.spotProblem(goal)) return _notFound();

  const nodes = _numbered(({ z, gx, gy }: Node) => `${z},${gx},${gy}`);
  const [first, last] = [nodes.numberOf(start), nodes.numberOf(goal)];
  return _search({
    start: first,
    isGoal: (n) => n === last,
    maxIterations,
    estimate(n) {
      const { gx, gy, z } = nodes.at(n);
      return Math.abs(goal.gx - gx) + Math.abs(goal.gy - gy) + (mover.flies && goal.z !== z ? 1 : 0);
    },
    expand(n, reach) {
      for (const next of rules.steps(nodes.at(n))) reach(nodes.numberOf(next), cost(spotOf(next)));
    },
  }, (n) => spotOf(nodes.at(n)));
}
