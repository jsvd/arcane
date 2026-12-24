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
   * A place for an actor: over a tile, with its feet as high as a surface. It is plain data.
   *
   * A walker needs the surface under the whole tile. A flier can also be beside it or over a hole, and is then in the air.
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

}
