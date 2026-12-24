import type { IsoConfig } from "../rendering/isometric.ts";

/** Units in one tile width, along x, y and z alike. */
export const TILE_UNITS = 64;

/** A rectangle on the ground: `x0 <= x < x1` and `y0 <= y < y1`. */
export type Area = Readonly<{ x0: number; y0: number; x1: number; y1: number }>;

/** A part of space: every point over `area` with `bottom <= z < top`. */
export type Box = Readonly<{ area: Area; bottom: number; top: number }>;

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
export type Point3 = Readonly<{ x: number; y: number; z: number }>;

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
