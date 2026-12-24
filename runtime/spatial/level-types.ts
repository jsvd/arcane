import type { Mover, Spot } from "./movement.ts";
import type { Point3, Space } from "./types.ts";

/**
 * A position in the map of a room: column, then row, from its upper left corner. The room can be anywhere.
 * Blocks can use fractions of a tile, such as `[2.25, 1]`, if that gives whole units.
 */
export type MapTile = readonly [column: number, row: number];

/**
 * What a character in a map stands for. Every tile of one named kind in a room is part of one solid on its floor,
 * with the ID `room.name`. So a wall keeps its ID when the map changes.
 */
export type TileKind = "floor" | "hole" | Readonly<{
  name: string;
  /** In units above the floor of the room. */
  height: number;
  /** See {@link Volume}. */
  passes?: readonly string[];
}>;

/** One floor and what its map draws on it. The floor has the ID of the room. */
export type RoomSource = Readonly<{
  id: string;
  /** One string for each row and one character for each tile, all in the legend. */
  map: readonly string[];
  /** The tile of the level where the map begins. Default: `[0, 0]`. */
  at?: readonly [gx: number, gy: number];
  /** Height of the floor in units. Default: 0. */
  z?: number;
  /** Thickness of the floor below `z`, in units. Default: 16. */
  thickness?: number;
}>;

/** A single solid that the rules may refer to, such as a step, a door or a thin wall. */
export type BlockSource = Readonly<{
  id: string;
  room: string;
  at: MapTile;
  /** Columns and rows. Fractions are allowed, as for `at`. Default: one tile. */
  size?: readonly [columns: number, rows: number];
  /** Its underside in units above the floor of the room. Default: 0. */
  base?: number;
  /** From its underside to its top, in units. */
  height: number;
  /** See {@link Volume}. */
  passes?: readonly string[];
}>;

/** A named tile on the floor of a room, such as the place where an enemy starts. */
export type PlaceSource<Id extends string = string> = Readonly<{ id: Id; room: string; at: MapTile }>;

/** A way such as stairs. */
export type ConnectionSource = Readonly<{
  id: string;
  kind: string;
  /** In order: the ID of a block, for all of its top, or a part of the floor of a room. */
  path: readonly (string | Readonly<{ room: string; at: MapTile; size?: readonly [columns: number, rows: number] }>)[];
  oneWay?: boolean;
}>;

/** Small things without a name that only make a room look better. The rules never see them. */
export type DecorationSource = Readonly<{
  id: string;
  room: string;
  /** Pieces for each floor tile of the map. A tile holds at most one of them. */
  density: number;
  /** Another number gives another arrangement. Default: 0. */
  seed?: number;
}>;

/** A level as an author writes it: plain data without functions. All IDs in it are different. */
export type LevelSource<Id extends string = string> = Readonly<{
  /** What each character in the maps means. */
  legend: Readonly<Record<string, TileKind>>;
  rooms: readonly RoomSource[];
  blocks?: readonly BlockSource[];
  connections?: readonly ConnectionSource[];
  /** Who has to be able to get from the entrance to every exit. */
  walker: Mover;
  entrance: PlaceSource<Id>;
  /** Every place that the walker has to be able to reach from the entrance: ways out, and what it must fetch, such as a key. */
  exits: readonly PlaceSource<Id>[];
  /** Other places that the rules know by name. */
  places?: readonly PlaceSource<Id>[];
  decoration?: readonly DecorationSource[];
}>;

/** Where one piece of decoration is: its tile, and a point in it to draw it at. */
export type DecorationPiece = Spot & Point3;

/** The pieces of one {@link DecorationSource}. */
export type DecorationLayer = Readonly<{
  id: string;
  /** How many the density asked for. There are fewer pieces if the room had no space for them. */
  wanted: number;
  pieces: readonly DecorationPiece[];
}>;

/** A level that was checked and is ready to play. */
export type Level<Id extends string = string> = Readonly<{
  /** For rules, paths, lines and drawing alike. Keep it in the state if it can change. */
  space: Space;
  /** The entrance, the exits and the other places, by ID. */
  places: Readonly<Record<Id, Spot>>;
  /** Only for drawing. Leave it out of the state. */
  decoration: readonly DecorationLayer[];
}>;

/** Something wrong with a level source, and where to look for it. */
export type LevelProblem = Readonly<{
  code: "duplicate-id" | "unknown-id" | "bad-map" | "bad-number" | "overlap" | "bad-place" | "bad-connection" | "unreachable-exit";
  /** The room as the source names it, also if there is no such room. */
  room: string;
  /** The ID of what has to be changed. It is the ID of the room if the map or the floor is wrong. */
  object: string;
  /** Tile in the map of the room. */
  at: MapTile;
  message: string;
}>;
