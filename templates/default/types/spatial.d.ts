// Arcane Engine — Spatial Module Declarations
// Generated from runtime source. Do not edit manually.
// Regenerate with: ./scripts/generate-declarations.sh
//
// Import from: @arcane/runtime/spatial

declare module "@arcane/runtime/spatial" {
  import type { IsoConfig } from "@arcane/runtime/rendering";
  import type { SearchResult } from "@arcane/runtime/pathfinding";
  /** Units in one tile width, along x, y and z alike. */
  export declare const TILE_UNITS = 64;
  /** A rectangle on the ground: `x0 <= x < x1` and `y0 <= y < y1`. */
  export type Area = Readonly<{
      x0: number;
      y0: number;
      x1: number;
      y1: number;
  }>;
  /** A part of space: every point over `area` with `bottom <= z < top`. */
  export type Box = Readonly<{
      area: Area;
      bottom: number;
      top: number;
  }>;
  /**
   * Something that takes up space, such as a floor, a wall or an actor. Add fields as you need them.
   *
   * Its top is a surface with the same ID. A bridge has floor on top and is a ceiling from below.
   */
  export type Volume = Box & Readonly<{
      /** Stable and unique. It names the surface in saves and decides ties, so do not derive it from a position in a list. */
      id: string;
      /** Openings from top to bottom. They may overlap each other. */
      holes?: readonly Area[];
      /** What goes through it, such as `["sight"]` for glass. It stops everything else. Only `checkLine` reads this. */
      passes?: readonly string[];
  }>;
  /** A point in space, or a direction. */
  export type Point3 = Readonly<{
      x: number;
      y: number;
      z: number;
  }>;
  /** A part of a surface. */
  export type Place = Readonly<{
      /** ID of the solid that has this surface. */
      surface: string;
      area: Area;
  }>;
  /** A way between surfaces that touching or overlapping does not give, such as stairs. */
  export type Connection = Readonly<{
      id: string;
      /** For example `"stairs"` or `"ladder"`. Rules decide who can use it. */
      kind: string;
      /** The places it passes, in order. Each one is joined to the next, where their tiles are side by side. */
      path: readonly Place[];
      /** Whether it can only be used in the order of its path. */
      oneWay?: boolean;
  }>;
  /** The fixed parts of a level, as plain data. Check it with `spaceProblems`. */
  export type Space = Readonly<{
      solids: readonly Volume[];
      connections: readonly Connection[];
  }>;
  /** How space is drawn. */
  export type IsoView = IsoConfig & Readonly<{
      /** Pixels by which one tile width of height moves a sprite up. More than 0. */
      tileZ: number;
  }>;

  /**
   * Put pieces on free tiles, at most one on each, so it ends when the space runs out.
   *
   * @param tiles - Every tile of the room, also those that are not free.
   */

  /**
   * A volume in pieces that have no holes and are each within one tile. They keep its ID and other fields.
   *
   * A sprite has one depth for all its pixels, so a floor or a long wall has to be drawn in pieces.
   */
  export declare function tileParts<V extends Volume>(volume: V): V[];
  /**
   * A number for each box, from 0 up. What is nearer to the viewer has a greater one. Use them as the `depth` of
   * sprites, or as layers of shapes. The camera plays no part, so the order stays when it moves or zooms.
   *
   * Give it everything that can hide something else: the {@link tileParts} of solids, actors and props. The box of an
   * actor stands on its feet and is as high as its sprite. For boxes that share space, their middles decide.
   *
   * @example
   * const things = [...space.solids.flatMap(tileParts), hero, tree];
   * const depths = drawOrder(things, view);
   * things.forEach((thing, i) => drawThing(thing, { layer: 1, depth: depths[i] }));
   */
  export declare function drawOrder(boxes: readonly Box[], view: IsoView): number[];
  /** A level that was opened to show something. See {@link cutaway}. */
  export type Cutaway<V extends Volume = Volume> = Readonly<{
      /** The solids with a hole for each part that was taken out. Draw them, and pick from them. */
      solids: V[];
      /** The parts that were taken out. Draw them faded, or not at all. */
      cut: V[];
  }>;
  /**
   * Take out every part of the solids that hides some of the given boxes, such as the roof above the hero and the wall
   * in front. A part is what {@link tileParts} makes. Where nothing is hidden, the solids stay as they are.
   *
   * This is only for the view. Rules keep using the whole space.
   *
   * @param keepUnder - Who has to stand on something, such as the hero. The parts under their feet stay, whatever they hide.
   *
   * @example
   * const { solids, cut } = cutaway(space.solids, [heroBody], view);
   * const [clicked] = pickSpots(solids, mouse.x, mouse.y, view); // What is cut away is clicked through.
   */
  export declare function cutaway<V extends Volume>(solids: readonly V[], show: readonly Box[], view: IsoView, keepUnder?: readonly Box[]): Cutaway<V>;
  /**
   * What is drawn at a pixel, nearest to the viewer first, as spots for `stepProblem` and `findSpacePath`.
   * Sides count too: a click on the edge of a floor gives that floor, and the tile that the edge belongs to.
   *
   * Take the first for what the player sees. For a floor that the player chose, look for its ID in the list.
   * Whether an actor can stand there is for `spotProblem` to say.
   *
   * @example
   * const spots = pickSpots(space.solids, mouse.x, mouse.y, view);
   * const target = floor ? spots.find(({ surface }) => surface === floor) : spots[0];
   */
  export declare function pickSpots(volumes: readonly Volume[], px: number, py: number, view: IsoView): Spot[];

  /**
   * Where a point in space is drawn, in the pixels that `drawSprite` uses. The camera plays no part.
   *
   * `isoToWorld(gx, gy)` is the middle of a tile. So is `spaceToPixels` of the middle of the same tile at height 0.
   */
  export declare function spaceToPixels(x: number, y: number, z: number, view: IsoView): {
      x: number;
      y: number;
  };
  /**
   * The point at height `z` that is drawn at a pixel, rounded down to whole units.
   * Use `getMouseWorldPosition()` for the pixel under the mouse.
   */
  export declare function pixelsToSpace(px: number, py: number, z: number, view: IsoView): {
      x: number;
      y: number;
  };
  /**
   * The surfaces drawn at a pixel, nearest to the viewer first, each with the point that was hit.
   * A higher surface is nearer. Surfaces at the same height are sorted by ID.
   *
   * Only tops count. A pixel on the side of a wall gives the floors behind it.
   *
   * @example
   * const mouse = getMouseWorldPosition();
   * const [nearest] = pickSurfaces(space.solids, mouse.x, mouse.y, view);
   */
  export declare function pickSurfaces<V extends Volume>(volumes: readonly V[], px: number, py: number, view: IsoView): {
      surface: V;
      x: number;
      y: number;
  }[];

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
  export type PlaceSource<Id extends string = string> = Readonly<{
      id: Id;
      room: string;
      at: MapTile;
  }>;
  /** A way such as stairs. */
  export type ConnectionSource = Readonly<{
      id: string;
      kind: string;
      /** In order: the ID of a block, for all of its top, or a part of the floor of a room. */
      path: readonly (string | Readonly<{
          room: string;
          at: MapTile;
          size?: readonly [columns: number, rows: number];
      }>)[];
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

  /**
   * Everything wrong with a level source, each with its room, object and tile. Empty when it can be compiled.
   *
   * Wrong IDs, maps and numbers come first. Only without them can it look for solids that share space,
   * connections that nobody can follow, places without a floor and exits that the walker cannot reach.
   */
  export declare function levelProblems(source: LevelSource): LevelProblem[];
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
  export declare function compileLevel<const Id extends string>(source: LevelSource<Id>): Level<Id>;

  /** Where a line meets a volume. Like {@link SegmentHit}, but with the ID only, so it is small enough to keep. */
  export type LineHit = Readonly<{
      id: string;
      t: number;
      at: Point3;
      normal: Point3 | null;
  }>;
  /** What `checkLine` found, as plain data. Keep it in the state, and the inspector and agents can read it. */
  export type LineCheck = Readonly<{
      /** What wanted to get through, such as `"sight"`. */
      kind: string;
      from: Point3;
      to: Point3;
      /** The first volume that stops it, or null if it gets through. */
      blocker: LineHit | null;
      /** What it went through before that, nearest first. */
      passed: readonly LineHit[];
      /** The same in words. */
      reason: string;
  }>;
  /**
   * Whether something gets from one point to another in a straight line, and if not, what stops it and where.
   * A volume lets a kind through if its `passes` lists it. Kinds are names that you choose.
   *
   * Leave out the one who looks or shoots, as it starts inside. If the target is in the list, it is the blocker.
   *
   * @example
   * const window: Volume = { id: "window", area, bottom: 0, top: 96, passes: ["sight"] };
   * const shot = checkLine([...space.solids, window, bat], eye, aim, "projectile");
   * if (shot.blocker?.id === "bat") { } // It hits. Otherwise shot.reason says what was in the way.
   */
  export declare function checkLine(volumes: readonly Volume[], from: Point3, to: Point3, kind: string): LineCheck;
  /** What to draw to see a line check, in the pixels that `drawLine` uses. */
  export type LineOverlay = Readonly<{
      /** The free part of the line, the part behind the blocker, and the edges of every volume that was met. */
      segments: readonly Readonly<{
          role: "clear" | "blocked" | "edge";
          from: {
              x: number;
              y: number;
          };
          to: {
              x: number;
              y: number;
          };
      }>[];
      /** Where the line met something. */
      points: readonly Readonly<{
          role: "blocker" | "passed";
          id: string;
          x: number;
          y: number;
      }>[];
  }>;
  /**
   * Turn a line check into segments and points to draw. It draws nothing itself and traces nothing again,
   * so the picture shows what the rules decided. Pass the volumes that were checked.
   *
   * @example
   * for (const { role, from, to } of lineOverlay(state.shot, space.solids, view).segments) {
   *   drawLine(from.x, from.y, to.x, to.y, { color: COLORS[role], layer: 9000 });
   * }
   */
  export declare function lineOverlay(line: LineCheck, volumes: readonly Volume[], view: IsoView): LineOverlay;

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
  /** The room an actor takes up at a spot. Add an ID to make it an obstacle for others. */
  export declare function bodyAt(space: Space, mover: Mover, spot: Spot): Box;
  /**
   * Why an actor cannot be at a spot, or null if it can. Use it to place one, for example at the start.
   *
   * @param obstacles - Other actors. They block the way and nobody can stand on them. Leave out the mover itself.
   */
  export declare function spotProblem(space: Space, mover: Mover, spot: Spot, obstacles?: readonly Volume[]): string | null;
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
  export declare function stepProblem(space: Space, mover: Mover, from: Spot, to: Spot, obstacles?: readonly Volume[]): string | null;
  /**
   * Every spot that an actor can go to in one step: those for which `stepProblem` says null.
   *
   * @param obstacles - Other actors. They block the way and nobody can stand on them. Leave out the mover itself.
   */
  export declare function legalSteps(space: Space, mover: Mover, from: Spot, obstacles?: readonly Volume[]): Spot[];
  /**
   * Whether a body is in the way of a step that the mover could make without it. So nobody reaches through a wall or a floor.
   *
   * `stepProblem` to the spot of someone is not enough. A head can be level with the floor above, and then a flier there
   * is stopped by it, although no step ends at the feet.
   *
   * @example
   * if (inReach(space, BAT, bat, bodyAt(space, HERO, hero))) { } // The bat bites. Otherwise it flies on.
   */
  export declare function inReach(space: Space, mover: Mover, from: Spot, body: Box): boolean;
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
  export declare function findSpacePath(space: Space, mover: Mover, from: Spot, to: Spot, options?: SpacePathOptions): SpacePathResult;

  /** What is left of an area without a hole: the area itself, or up to four rectangles. */
  /**
   * The highest surface at or below `z` at a point, or null where there is no floor.
   * Of two surfaces at the same height, the one with the smaller ID counts.
   *
   * It does not say whether there is room to stand. Ask {@link clearance} for that.
   *
   * @example
   * const floor = surfaceBelow(space.solids, hero.x, hero.y, hero.z);
   * if (floor && floor.top < hero.z) { } // The hero falls to floor.top.
   */
  export declare function surfaceBelow<V extends Volume>(volumes: readonly V[], x: number, y: number, z: number): V | null;
  /** Everything that shares space with a box, sorted by ID. Touching is not sharing, and an empty box shares nothing. */
  export declare function occupants<V extends Volume>(volumes: readonly V[], box: Box): V[];
  /**
   * The free height above `z` over an area, and what limits it. Null when nothing is above.
   * Something as tall as `height` fits. The height is 0 when `z` is inside a volume.
   * Of two volumes at the same height, the one with the smaller ID is named.
   */
  export declare function clearance<V extends Volume>(volumes: readonly V[], area: Area, z: number): {
      height: number;
      blocker: V;
  } | null;
  /** Whether an area lies fully on top of a volume, with no part over a hole or past the edge. */
  export declare function supports({ area, holes }: Volume, part: Area): boolean;

  /** Something wrong with a space. */
  export type SpaceProblem = Readonly<{
      /** The solid or connection. */
      id: string;
      message: string;
  }>;
  /** The area of a tile, or of a block of tiles with its first tile at (gx, gy). */
  export declare function tileArea(gx: number, gy: number, columns?: number, rows?: number): Area;
  /**
   * Everything wrong with a space, in the order of its data. Empty when the queries can use it.
   *
   * Coordinates must be whole units, IDs unique and sizes above zero. Every place of a connection must
   * lie fully on its surface. Solids may overlap, and a connection may be too steep or too low to use.
   */
  export declare function spaceProblems({ solids, connections }: Space): SpaceProblem[];

  /** The largest coordinate, positive or negative, that the ends of a segment may have. It is half a million tiles. */
  export declare const TRACE_LIMIT: number;
  /** A stretch of a segment inside a volume. */
  export type SegmentHit<V extends Volume = Volume> = Readonly<{
      volume: V;
      /** How far along the segment it starts, from 0 to 1. Rounded, but in the same order as the exact values. */
      t: number;
      /** Where it starts, rounded once. */
      at: Point3;
      /** Where it leaves the volume, or where the segment ends inside. */
      exit: Point3;
      /**
       * The direction that the face it went in through looks to, such as `{ x: 0, y: 0, z: 1 }` for a top.
       * Null if the segment starts inside, or goes in at an edge or a corner.
       */
      normal: Point3 | null;
  }>;
  /**
   * Everything that a straight line from one point to another goes through, nearest first.
   * Volumes at the same distance are sorted by ID.
   *
   * A volume is hit if a point of the segment is in it, both ends included. So a line along the top of a
   * floor misses the floor. A volume with holes can be hit more than once. Coordinates must be whole.
   *
   * It ignores `passes`. Ask {@link checkLine} for the first thing that stops sight or a projectile.
   *
   * @example
   * const [first] = traceSegment(space.solids, { x: 32, y: 32, z: 60 }, { x: 300, y: 32, z: 60 });
   */
  export declare function traceSegment<V extends Volume>(volumes: readonly V[], from: Point3, to: Point3): SegmentHit<V>[];

}
