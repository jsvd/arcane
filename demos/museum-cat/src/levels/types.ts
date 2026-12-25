/** What a level is made of. Plain data without imports of the engine, because the tools that make the pictures read it too. */

/** Column and row in the map, from its upper left corner. The first is 0. Fractions are allowed for things. */
export type Tile = readonly [column: number, row: number];

/** Directions along the grid. North is up and to the right on the screen, east down and to the right. */
export type Compass = "north" | "east" | "south" | "west";

/** What a thing looks like. `tools/models.ts` has a model for each, and `complete.ts` its usual size. */
export type Look = "stand" | "stone" | "bench" | "plant" | "stool" | "case" | "shelf" | "lamp";

export type Thing = Readonly<{
  id: string;
  look: Look;
  /** Its corner that is nearest to the upper left corner of the map. */
  at: Tile;
  size: readonly [columns: number, rows: number];
  /**
   * In units. Above 92 it hides the cat from every guard, below that only close behind it.
   * The cat gets up 52 in one jump: a stool is 24, a case 72, a shelf 120. It gets on everything but plants and lamps.
   */
  height: number;
}>;

/** A place where a guard stops on his round, and where he looks from there, one after the other. A round of one stop is a post. */
export type Stop = Readonly<{ at: Tile; look?: readonly Compass[] }>;

/**
 * A part of the floor with a light of its own. Without it, a guard sees there only what his lantern shows: two tiles.
 * The cat can pat the lamp. A guard who hears the click, or walks into the dark, goes to switch it on again.
 */
export type RoomLight = Readonly<{
  id: string;
  at: Tile;
  size: readonly [columns: number, rows: number];
  /** At the start. */
  on: boolean;
  /** The ID of the thing that switches it, with the look `lamp`. Leave it out, and it stays as it is. */
  lamp?: string;
}>;

export type LevelData = Readonly<{
  id: string;
  /** What the player reads: on its card in the list of rooms, and at the start. At most 16 letters. */
  name: string;
  /** One or two sentences for the start, at most 90 letters. Say what is new here, not how it is done. */
  tip: string;
  /** `#` is wall, `.` is floor. */
  map: readonly string[];
  things: readonly Thing[];
  /** Each stands on a thing. */
  vases: readonly Readonly<{ id: string; on: string }>[];
  cushion: Tile;
  /** Where cats are put out. */
  door: Tile;
  guards: readonly Readonly<{ id: string; round: readonly Stop[] }>[];
  lights: readonly RoomLight[];
  /** Each sleeps on its blanket, until somebody makes noise beside it. */
  dogs: readonly Readonly<{ id: string; at: Tile }>[];
  /** What hangs on the walls: on the wall behind this floor tile, `north` along the upper right or `west` along the upper left. */
  pictures: readonly Readonly<{ at: Tile; wall: "north" | "west"; what: "cat" | "dog" | "fish" | "mouse" | "window" | "door" }>[];
}>;

/** A thing as it is written in a file: on a `tile`, in the middle of it, or with its corner `at` a place. Size and height only if they are unusual. */
export type ThingSource = Readonly<{ id: string; look: Look } & Partial<Pick<Thing, "at" | "size" | "height">> & { tile?: Tile }>;

/** A level as it is written in a file of this folder. README.md beside it says how. */
export type LevelSource = Omit<LevelData, "name" | "tip" | "things" | "lights" | "dogs"> & Readonly<{
  /** Without a name it is called like its ID: `long-hall` becomes "Long Hall". */
  name?: string;
  tip?: string;
  things: readonly ThingSource[];
  lights?: LevelData["lights"];
  dogs?: LevelData["dogs"];
}>;
