// Arcane Engine — Spatial Module Declarations
// Generated from runtime source. Do not edit manually.
// Regenerate with: ./scripts/generate-declarations.sh
//
// Import from: @arcane/runtime/spatial

declare module "@arcane/runtime/spatial" {
  import type { IsoConfig } from "@arcane/runtime/rendering";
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
      /** The places it passes, in order. Each one is joined to the next. */
      path: readonly Place[];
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
