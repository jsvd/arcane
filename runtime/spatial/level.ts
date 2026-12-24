import { _scatter } from "./decoration.ts";
import type {
  ConnectionSource, Level, LevelProblem, LevelSource, MapTile, PlaceSource, RoomSource, TileKind,
} from "./level-types.ts";
import { findSpacePath, spotProblem, stepProblem } from "./movement.ts";
import type { Mover, Spot } from "./movement.ts";
import { _overlap, occupants, supports } from "./query.ts";
import { tileArea } from "./space.ts";
import { TILE_UNITS } from "./types.ts";
import type { Area, Connection, Place, Space, Volume } from "./types.ts";

type Code = LevelProblem["code"];
/** Where the source puts something. */
type Origin = Readonly<{ room: string; at: MapTile }>;

const FLOOR_THICKNESS = 16;
const START: MapTile = [0, 0];

const isWall = (kind: TileKind | undefined) => typeof kind === "object";
const wallId = (room: string, name: string) => `${room}.${name}`;
const kindAt = ({ legend }: LevelSource, char: string): TileKind | undefined =>
  Object.hasOwn(legend, char) ? legend[char] : undefined;
const areaIn = ({ at: [gx, gy] = START }: RoomSource, [column, row]: MapTile, [columns, rows]: readonly [number, number] = [1, 1]) =>
  tileArea(gx + column, gy + row, columns, rows);

/** Each tile of a map, row by row. */
const cells = ({ map }: RoomSource) =>
  map.flatMap((line, row) => [...line].map((char, column) => ({ char, at: [column, row] as const })));

/** The tiles of a map that match, as few rectangles, in reading order. */
function rectangles(room: RoomSource, matches: (char: string) => boolean): Area[] {
  const open = room.map.map((line) => [...line].map(matches));
  const found: Area[] = [];
  open.forEach((line, row) => line.forEach((_, column) => {
    if (!line[column]) return;
    let columns = 1;
    while (line[column + columns]) columns++;
    let rows = 1;
    while (open[row + rows]?.slice(column, column + columns).every(Boolean)) rows++;
    for (let y = row; y < row + rows; y++) open[y].fill(false, column, column + columns);
    found.push(areaIn(room, [column, row], [columns, rows]));
  }));
  return found;
}

/** Every tile that lies fully in an area. */
function tilesIn({ x0, y0, x1, y1 }: Area): { gx: number; gy: number }[] {
  const tiles = [];
  for (let gy = Math.ceil(y0 / TILE_UNITS); (gy + 1) * TILE_UNITS <= y1; gy++) {
    for (let gx = Math.ceil(x0 / TILE_UNITS); (gx + 1) * TILE_UNITS <= x1; gx++) tiles.push({ gx, gy });
  }
  return tiles;
}

/** Problems that have to be fixed before anything can be built: IDs, maps and numbers. */
function sourceProblems(source: LevelSource): LevelProblem[] {
  const { legend, rooms, blocks = [], connections = [], entrance, exits, places = [], decoration = [] } = source;
  const problems: LevelProblem[] = [];
  const report = (code: Code, object: string, { room, at }: Origin, message: string) =>
    problems.push({ code, room, object, at, message });

  const ids = new Set<string>();
  function checkId(id: string, origin: Origin): void {
    if (id === "") report("duplicate-id", id, origin, "An ID is empty");
    else if (ids.has(id)) report("duplicate-id", id, origin, `"${id}" is used twice`);
    ids.add(id);
  }
  function checkRoom(id: string, origin: Origin): void {
    if (!rooms.some((room) => room.id === origin.room)) report("unknown-id", id, origin, `There is no room "${origin.room}"`);
  }
  /** Numbers in tiles have to be a whole number of steps, such as 64 for whole units and 1 for whole tiles. */
  function checkNumbers(id: string, origin: Origin, name: string, values: readonly number[], steps = 1, min = -Infinity): void {
    if (values.every((value) => Number.isSafeInteger(value * steps) && value >= min)) return;
    const unit = steps === 1 ? "whole" : `multiples of 1/${steps}`;
    report("bad-number", id, origin, `${name} must be ${unit}${min > 0 ? " and above 0" : ""}, not ${values.join(", ")}`);
  }

  for (const room of rooms) {
    const { id, map, at = START, z = 0, thickness = FLOOR_THICKNESS } = room;
    const origin = { room: id, at: START };
    checkId(id, origin);
    checkNumbers(id, origin, "The tile of the room", at);
    checkNumbers(id, origin, "The height of the floor", [z]);
    checkNumbers(id, origin, "The thickness of the floor", [thickness], 1, 1);
    const columns = [...map[0] ?? ""].length;
    if (columns === 0) report("bad-map", id, origin, "The map is empty");
    map.forEach((line, row) => {
      const { length } = [...line];
      if (length !== columns) {
        report("bad-map", id, { room: id, at: [Math.min(length, columns), row] }, `Row ${row} has ${length} tiles, and row 0 has ${columns}`);
      }
    });
    const seen = new Set<string>();
    for (const { char, at } of cells(room)) {
      if (seen.has(char)) continue;
      seen.add(char);
      const kind = kindAt(source, char);
      if (kind === undefined) report("bad-map", id, { room: id, at }, `"${char}" is not in the legend`);
      else if (isWall(kind)) {
        checkId(wallId(id, kind.name), { room: id, at });
        checkNumbers(wallId(id, kind.name), { room: id, at }, `The height of "${char}"`, [kind.height], 1, 1);
      }
    }
  }
  for (const { id, room, at, size = [1, 1], base = 0, height } of blocks) {
    const origin = { room, at };
    checkId(id, origin);
    checkRoom(id, origin);
    checkNumbers(id, origin, "The position", at, TILE_UNITS);
    checkNumbers(id, origin, "The size", size, TILE_UNITS, 1 / TILE_UNITS);
    checkNumbers(id, origin, "The base", [base]);
    checkNumbers(id, origin, "The height", [height], 1, 1);
  }
  for (const { id, path } of connections) {
    // The name of a missing block says nothing about where to look. The place next to it in the path does.
    const origins = path.map((place): Origin | undefined =>
      typeof place === "string" ? blocks.find((block) => block.id === place) : place);
    const near = (i: number) => origins.slice(0, i).filter(Boolean).at(-1) ?? origins.slice(i).find(Boolean) ?? { room: "", at: START };
    checkId(id, near(0));
    if (path.length < 2) report("bad-connection", id, near(0), `It needs at least two places, not ${path.length}`);
    path.forEach((place, i) => {
      if (typeof place === "string") {
        if (!origins[i]) report("unknown-id", id, near(i), `There is no block "${place}" for place ${i} of the path`);
        return;
      }
      checkRoom(id, place);
      checkNumbers(id, place, `Place ${i} of the path`, place.at);
      checkNumbers(id, place, `The size of place ${i}`, place.size ?? [1, 1], 1, 1);
    });
  }
  for (const { id, room, at } of [entrance, ...exits, ...places]) {
    checkId(id, { room, at });
    checkRoom(id, { room, at });
    checkNumbers(id, { room, at }, "The position", at);
  }
  for (const { id, room, density, seed = 0 } of decoration) {
    const origin = { room, at: START };
    checkId(id, origin);
    checkRoom(id, origin);
    checkNumbers(id, origin, "The seed", [seed]);
    if (!(density >= 0 && density < Infinity)) report("bad-number", id, origin, `The density must be 0 or more, not ${density}`);
  }
  return problems;
}

type Built = { space: Space; origins: ReadonlyMap<string, Origin>; roomOf: (id: string) => RoomSource };

/**
 * The solids and connections. Floors come first, then what the maps draw on them, then the blocks.
 * No object is in it twice or belongs to the source, because a step freezes the state, and a save writes shared objects differently.
 */
function build(source: LevelSource): Built {
  const { rooms, blocks = [], connections = [] } = source;
  const roomOf = (id: string) => rooms.find((room) => room.id === id)!;
  const origins = new Map<string, Origin>();

  const whole = (room: RoomSource) => areaIn(room, START, [[...room.map[0]].length, room.map.length]);
  const floors = rooms.map((room): Volume => {
    const { id, z = 0, thickness = FLOOR_THICKNESS } = room;
    origins.set(id, { room: id, at: START });
    const holes = rectangles(room, (char) => kindAt(source, char) === "hole");
    return { id, area: whole(room), bottom: z - thickness, top: z, ...(holes.length ? { holes } : {}) };
  });
  const walls = rooms.flatMap((room) => {
    const chars = [...new Set(cells(room).map(({ char }) => char))];
    return chars.flatMap((char): Volume[] => {
      const kind = kindAt(source, char)!;
      if (typeof kind === "string") return [];
      const id = wallId(room.id, kind.name);
      origins.set(id, { room: room.id, at: cells(room).find((cell) => cell.char === char)!.at });
      // One solid for all of them, cut out of a block as large as the room.
      const holes = rectangles(room, (other) => other !== char);
      const { z = 0 } = room;
      return [{
        id, area: whole(room), bottom: z, top: z + kind.height,
        ...(holes.length ? { holes } : {}), ...(kind.passes ? { passes: [...kind.passes] } : {}),
      }];
    });
  });
  const boxes = blocks.map(({ id, room, at, size, base = 0, height, passes }): Volume => {
    origins.set(id, { room, at });
    const bottom = (roomOf(room).z ?? 0) + base;
    return { id, area: areaIn(roomOf(room), at, size), bottom, top: bottom + height, ...(passes ? { passes: [...passes] } : {}) };
  });

  const solids = [...floors, ...walls, ...boxes];
  const ways = connections.map(({ id, kind, path, oneWay }): Connection => ({
    id, kind,
    path: path.map((place): Place => typeof place === "string"
      ? { surface: place, area: { ...boxes.find((box) => box.id === place)!.area } }
      : { surface: place.room, area: areaIn(roomOf(place.room), place.at, place.size) }),
    ...(oneWay === undefined ? {} : { oneWay }),
  }));
  return { space: { solids, connections: ways }, origins, roomOf };
}

const spotIn = ({ at: [gx, gy] = START }: RoomSource, { room, at: [column, row] }: Origin): Spot =>
  ({ surface: room, gx: gx + column, gy: gy + row });

/** Where two solids share space, as a tile of the level, or null. */
function sharedTile(a: Volume, b: Volume): { gx: number; gy: number } | null {
  const area = _overlap(a.area, b.area);
  // The holes of both count.
  const solid = { ...a, holes: [...a.holes ?? [], ...b.holes ?? []] };
  const sharedOver = (part: Area) => occupants([solid], { ...b, area: part }).length > 0;
  if (!area || !sharedOver(area)) return null;
  for (let gy = Math.floor(area.y0 / TILE_UNITS); gy * TILE_UNITS < area.y1; gy++) {
    for (let gx = Math.floor(area.x0 / TILE_UNITS); gx * TILE_UNITS < area.x1; gx++) {
      const part = _overlap(area, tileArea(gx, gy));
      if (part && sharedOver(part)) return { gx, gy };
    }
  }
  return null;
}

/** Why nobody can follow a connection from one place to the next, or null. One lane that works is enough. */
function linkProblem(space: Space, user: Mover, from: Place, to: Place): string | null {
  const targets = tilesIn(to.area);
  const reasons = tilesIn(from.area).flatMap((a) => targets
    .filter((b) => Math.abs(a.gx - b.gx) + Math.abs(a.gy - b.gy) === 1)
    .map((b) => stepProblem(space, user, { surface: from.surface, ...a }, { surface: to.surface, ...b })));
  if (reasons.length === 0) return "they have no tiles side by side";
  return reasons.includes(null) ? null : reasons[0];
}

/** Problems of a level that could be built: what is in the wrong place. */
function layoutProblems(source: LevelSource, { space, origins, roomOf }: Built): LevelProblem[] {
  const { connections = [], walker, entrance, exits, places = [] } = source;
  const { solids } = space;
  const problems: LevelProblem[] = [];
  const report = (code: Code, object: string, { room, at }: Origin, message: string) =>
    problems.push({ code, room, object, at, message });

  solids.forEach((later, i) => {
    for (const earlier of solids.slice(0, i)) {
      const tile = sharedTile(earlier, later);
      if (!tile) continue;
      const { room } = origins.get(later.id)!;
      const [gx, gy] = roomOf(room).at ?? START;
      report("overlap", later.id, { room, at: [tile.gx - gx, tile.gy - gy] }, `It shares space with "${earlier.id}"`);
    }
  });

  connections.forEach((connection: ConnectionSource, n) => {
    const { id, kind } = connection;
    const { path } = space.connections[n];
    const originOf = (i: number): Origin => {
      const place = connection.path[i];
      return typeof place === "string" ? origins.get(place)! : place;
    };
    const offFloor = path.flatMap(({ surface, area }, i) =>
      supports(solids.find((solid) => solid.id === surface)!, area) ? [] : [i]);
    for (const i of offFloor) report("bad-connection", id, originOf(i), `Place ${i} is not fully on "${path[i].surface}"`);
    if (offFloor.length > 0) return;
    // Whether the walker fits matters only where it may go. Everywhere else, something has to.
    const user: Mover = walker.uses?.includes(kind) ? { ...walker, flies: false } : { height: 1, uses: [kind] };
    for (let i = 1; i < path.length; i++) {
      const problem = linkProblem({ solids, connections: [space.connections[n]] }, user, path[i - 1], path[i]);
      if (problem) report("bad-connection", id, originOf(i), `No way from place ${i - 1} to place ${i}: ${problem}`);
    }
  });

  /** Whether a place is good. The body stands in the middle of its tile. */
  function checkPlace(place: PlaceSource, body: Mover): boolean {
    const problem = spotProblem(space, body, spotIn(roomOf(place.room), place));
    if (problem) report("bad-place", place.id, place, problem);
    return problem === null;
  }
  for (const place of places) checkPlace(place, { height: 1, width: 2 });
  const start = spotIn(roomOf(entrance.room), entrance);
  const entered = checkPlace(entrance, walker);
  for (const exit of exits) {
    if (!checkPlace(exit, walker) || !entered) continue;
    if (!findSpacePath(space, walker, start, spotIn(roomOf(exit.room), exit)).found) {
      report("unreachable-exit", exit.id, exit, `The walker cannot get there from "${entrance.id}"`);
    }
  }
  return problems;
}

/**
 * Everything wrong with a level source, each with its room, object and tile. Empty when it can be compiled.
 *
 * Wrong IDs, maps and numbers come first. Only without them can it look for solids that share space,
 * connections that nobody can follow, places without a floor and exits that the walker cannot reach.
 */
export function levelProblems(source: LevelSource): LevelProblem[] {
  const problems = sourceProblems(source);
  return problems.length > 0 ? problems : layoutProblems(source, build(source));
}

/**
 * Turn a level source into a level that rules, drawing and agents can share. The same source gives the same level.
 * Throws an error that lists everything that {@link levelProblems} finds.
 *
 * @example
 * const { space, places, decoration } = compileLevel({
 *   legend: { ".": "floor", "#": { name: "wall", height: 128 } },
 *   rooms: [{ id: "cellar", map: ["#####", "#...#", "#####"] }],
 *   walker: { height: 96 },
 *   entrance: { id: "hatch", room: "cellar", at: [1, 1] },
 *   exits: [{ id: "tunnel", room: "cellar", at: [3, 1] }],
 *   decoration: [{ id: "moss", room: "cellar", density: 0.5 }],
 * });
 * space.solids.map(({ id }) => id); // ["cellar", "cellar.wall"]
 * places.tunnel;                    // { surface: "cellar", gx: 3, gy: 1 }
 */
export function compileLevel<const Id extends string>(source: LevelSource<Id>): Level<Id> {
  let problems = sourceProblems(source);
  const built = problems.length > 0 ? null : build(source);
  if (built) problems = layoutProblems(source, built);
  if (!built || problems.length > 0) {
    const lines = problems.map(({ room, object, at, message }) => `\n  ${room} (${at.join(", ")}), "${object}": ${message}`);
    throw new Error(`The level has ${problems.length} problem${problems.length === 1 ? "" : "s"}:${lines.join("")}`);
  }

  const { space, roomOf } = built;
  const { entrance, exits, places = [], decoration = [] } = source;
  const spots = [entrance, ...exits, ...places].map((place) => [place.id, spotIn(roomOf(place.room), place)] as const);
  return {
    space,
    places: Object.fromEntries(spots) as Record<Id, Spot>,
    decoration: decoration.map((layer) => {
      const room = roomOf(layer.room);
      const { z = 0 } = room;
      const all = cells(room);
      const tiles = all.map(({ at }) => spotIn(room, { room: room.id, at }));
      const floorTiles = all.filter(({ char }) => kindAt(source, char) === "floor").length;
      const floor = space.solids.find(({ id }) => id === room.id)!;
      // Decoration keeps away from everything that has a name.
      const taken = [
        ...spots.map(([, spot]) => ({ surface: spot.surface, area: tileArea(spot.gx, spot.gy) })),
        ...space.connections.flatMap(({ path }) => path),
      ].filter(({ surface }) => surface === room.id);
      return _scatter(layer, tiles, z, floorTiles, ({ gx, gy }) => {
        const area = tileArea(gx, gy);
        return supports(floor, area) && !taken.some((place) => _overlap(place.area, area)) &&
          occupants(space.solids, { area, bottom: z, top: z + 1 }).length === 0;
      });
    }),
  };
}
