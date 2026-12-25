/**
 * Levels, ready to play: the plain data of `levels/` turned into solids, tiles and stops.
 *
 * A level never changes while it is played, so the state holds only its ID. What can change, such as vases, is state.
 */
import { compileLevel, tileParts } from "../../../runtime/spatial/index.ts";
import type { Space, Volume } from "../../../runtime/spatial/index.ts";
import { CAT, GUARD, JUMP, PAW, T } from "./config.ts";
import { NOT_FLAT } from "./levels/complete.ts";
import { LEVEL_DATA } from "./levels/index.ts";
import type { Compass, LevelData, Thing, Tile } from "./levels/types.ts";

/** A direction on the floor, of length 1. */
export type Direction = Readonly<{ dx: number; dy: number }>;
export type Point = Readonly<{ x: number; y: number }>;
export type Area = Volume["area"];
/** A part of the floor with a light of its own. `on` is how the museum wants it, `lamp` where it is switched. */
export type Lit = Readonly<{ id: string; area: Area; on: boolean; lamp: Volume | null }>;

export type Level = Readonly<{
  data: LevelData;
  /** The floor `hall`, the walls `hall.wall` and every thing under its own ID. For walking, sight and drawing order. */
  space: Space;
  /** The same without the floor, in boxes. A solid can have holes: all walls of a room are one, with a hole for the floor. */
  boxes: readonly Volume[];
  things: Readonly<Record<string, Thing & Readonly<{ solid: Volume }>>>;
  /** The solids of these things, without the floor and the walls. */
  blocks: readonly Volume[];
  /** The IDs of all things that the cat can get on top of, from the floor or over other things. */
  tops: ReadonlySet<string>;
  cushion: Point;
  door: Point;
  lights: readonly Lit[];
  /** Those that are off now. `levelOf` knows it from the state, and so everybody who asks a level about light. */
  dark: readonly Lit[];
  rounds: Readonly<Record<string, readonly Readonly<{ at: Tile; look: readonly Direction[] }>[]>>;
}>;

export const WALKER = { height: GUARD.height, width: GUARD.width } as const;
export const FLOOR = "hall";

const COMPASS: Readonly<Record<Compass, Direction>> = {
  north: { dx: 0, dy: -1 },
  east: { dx: 1, dy: 0 },
  south: { dx: 0, dy: 1 },
  west: { dx: -1, dy: 0 },
};

/** The middle of a tile. */
export const middleOf = ([column, row]: Tile): Point => ({ x: (column + 0.5) * T, y: (row + 0.5) * T });
export const tileOf = ({ x, y }: Point): Tile => [Math.floor(x / T), Math.floor(y / T)];

/** The free space between two things, seen from above. */
function gapBetween({ area: a }: Volume, { area: b }: Volume): number {
  const x = Math.max(0, a.x0 - b.x1, b.x0 - a.x1), y = Math.max(0, a.y0 - b.y1, b.y0 - a.y1);
  return Math.sqrt(x * x + y * y);
}

/** What the cat can climb: low things from the floor, and then from thing to thing. Nobody sits on a palm. */
function climbable(things: Level["things"]): ReadonlySet<string> {
  const furniture = Object.values(things).filter(({ look }) => !NOT_FLAT.includes(look));
  const tops = new Set<string>();
  for (let before = -1; before < tops.size;) {
    before = tops.size;
    for (const { id, height, solid } of furniture) {
      const from = [...tops].some((other) => height - things[other].height <= JUMP.climb && gapBetween(solid, things[other].solid) <= JUMP.reach - JUMP.edge - CAT.half);
      if (height <= JUMP.climb || from) tops.add(id);
    }
  }
  return tops;
}

/** Checks a level and makes it ready. Throws with the thing and the tile if something in it cannot work. */
export function buildLevel(data: LevelData): Level {
  const stops = data.guards.flatMap(({ id, round }) => round.map(({ at }, i) => ({ id: `${id}.${i}`, room: FLOOR, at })));
  let space: Space;
  try {
    // It refuses a level in which a guard cannot get from the door to the cushion and to every stop.
    ({ space } = compileLevel<string>({
      legend: { ".": "floor", "#": { name: "wall", height: 2 * T } },
      rooms: [{ id: FLOOR, map: data.map }],
      blocks: data.things.map(({ id, at, size, height }) => ({ id, room: FLOOR, at, size, height })),
      walker: WALKER,
      entrance: { id: "door", room: FLOOR, at: data.door },
      exits: [{ id: "cushion", room: FLOOR, at: data.cushion }, ...stops],
    }));
  } catch (error) {
    throw new Error(`The level "${data.id}" (src/levels/${data.id}.ts) cannot be played. A guard is ${GUARD.width / T} tiles wide and has to get from the door to the cushion and to every stop, where "otto.0" is the first stop of otto:\n${String(error)}`);
  }
  const things = Object.fromEntries(data.things.map((thing) =>
    [thing.id, { ...thing, solid: space.solids.find(({ id }) => id === thing.id)! }]));
  const tops = climbable(things);
  for (const { id, on } of data.vases) {
    if (things[on].height > PAW.height && !tops.has(on)) {
      throw new Error(`The level "${data.id}" cannot be won. The vase "${id}" stands on "${on}", which is ${things[on].height} high. From the floor the cat reaches ${PAW.height}, and it finds no way up: put a stool or a case beside it.`);
    }
  }
  return {
    data,
    space,
    boxes: space.solids.filter(({ id }) => id !== FLOOR).flatMap((solid) => (solid.holes?.length ? tileParts(solid) : [solid])),
    things,
    blocks: Object.values(things).map(({ solid }) => solid),
    tops,
    lights: data.lights.map(({ id, at: [x, y], size: [w, d], on, lamp }): Lit =>
      ({ id, on, area: { x0: x * T, y0: y * T, x1: (x + w) * T, y1: (y + d) * T }, lamp: lamp === undefined ? null : things[lamp].solid })),
    dark: [],
    cushion: middleOf(data.cushion),
    door: middleOf(data.door),
    rounds: Object.fromEntries(data.guards.map(({ id, round }) =>
      [id, round.map(({ at, look = [] }) => ({ at, look: look.map((name) => COMPASS[name]) }))])),
  };
}

const LEVELS: ReadonlyMap<string, Level> = new Map(LEVEL_DATA.map((data) => [data.id, buildLevel(data)]));

export const LEVEL_IDS: readonly string[] = LEVEL_DATA.map(({ id }) => id);

/** Each level once for each way that its lights can be. */
const variants = new Map<string, Level>();
/** The level as it is in this state. Without lights in the state: as it is when it starts. */
export function levelOf({ level, lights }: { readonly level: string; readonly lights?: readonly boolean[] }): Level {
  const found = LEVELS.get(level);
  if (!found) throw new Error(`There is no level "${level}". Levels: ${LEVEL_IDS.join(", ")}`);
  if (found.lights.length === 0) return found;
  const now = lights ?? found.lights.map(({ on }) => on);
  const key = `${level} ${now.join()}`;
  let variant = variants.get(key);
  if (!variant) variants.set(key, variant = { ...found, dark: found.lights.filter((_, i) => !now[i]) });
  return variant;
}

/** Where the lamp of a light stands. */
export const lampSpot = ({ lamp }: Lit): Point | null => lamp && { x: (lamp.area.x0 + lamp.area.x1) / 2, y: (lamp.area.y0 + lamp.area.y1) / 2 };

/** The light that is off at this point, or null. */
export const darkAt = ({ dark }: Level, { x, y }: Point): Lit | null =>
  dark.find(({ area }) => x >= area.x0 && x < area.x1 && y >= area.y0 && y < area.y1) ?? null;
