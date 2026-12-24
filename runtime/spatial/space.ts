import { supports } from "./query.ts";
import { TILE_UNITS } from "./types.ts";
import type { Area, Space } from "./types.ts";

/** Something wrong with a space. */
export type SpaceProblem = Readonly<{
  /** The solid or connection. */
  id: string;
  message: string;
}>;

/** The area of a tile, or of a block of tiles with its first tile at (gx, gy). */
export function tileArea(gx: number, gy: number, columns = 1, rows = 1): Area {
  return {
    x0: gx * TILE_UNITS, y0: gy * TILE_UNITS,
    x1: (gx + columns) * TILE_UNITS, y1: (gy + rows) * TILE_UNITS,
  };
}

/**
 * Everything wrong with a space, in the order of its data. Empty when the queries can use it.
 *
 * Coordinates must be whole units, IDs unique and sizes above zero. Every place of a connection must
 * lie fully on its surface. Solids may overlap, and a connection may be too steep or too low to use.
 */
export function spaceProblems({ solids, connections }: Space): SpaceProblem[] {
  const problems: SpaceProblem[] = [];
  const seen = new Set<string>();

  function checkId(id: string): void {
    if (id === "") problems.push({ id, message: "An ID is empty" });
    if (seen.has(id)) problems.push({ id, message: `"${id}" is used twice` });
    seen.add(id);
  }
  function checkArea(id: string, name: string, area: Area): void {
    const { x0, y0, x1, y1 } = area;
    if (![x0, y0, x1, y1].every(Number.isSafeInteger)) {
      problems.push({ id, message: `${name} of "${id}" is not in whole units: x ${x0} to ${x1}, y ${y0} to ${y1}` });
    } else if (x0 >= x1 || y0 >= y1) {
      problems.push({ id, message: `${name} of "${id}" is empty: x ${x0} to ${x1}, y ${y0} to ${y1}` });
    }
  }

  for (const { id, area, holes = [], bottom, top } of solids) {
    checkId(id);
    checkArea(id, "The area", area);
    holes.forEach((hole, i) => checkArea(id, `Hole ${i}`, hole));
    if (![bottom, top].every(Number.isSafeInteger)) {
      problems.push({ id, message: `The height of "${id}" is not in whole units: ${bottom} to ${top}` });
    } else if (bottom >= top) {
      problems.push({ id, message: `"${id}" has no height: ${bottom} to ${top}` });
    }
  }
  for (const { id, path } of connections) {
    checkId(id);
    if (path.length < 2) problems.push({ id, message: `"${id}" needs at least two places, not ${path.length}` });
    path.forEach(({ surface, area }, i) => {
      checkArea(id, `Place ${i}`, area);
      const solid = solids.find((candidate) => candidate.id === surface);
      if (!solid) problems.push({ id, message: `Place ${i} of "${id}" names an unknown surface "${surface}"` });
      else if (!supports(solid, area)) {
        problems.push({ id, message: `Place ${i} of "${id}" is not fully on "${surface}"` });
      }
    });
  }
  return problems;
}
