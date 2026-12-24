/** Rays against boxes in floating point, for light only. The rules use `traceSegment`, which is exact. */
import type { Area, Volume } from "../../runtime/spatial/index.ts";

/** Volumes without holes, six numbers each: x0, y0, z0, x1, y1, z1. */
export type Boxes = Readonly<{ count: number; data: Float64Array; ids: readonly string[] }>;

/** Directions that a face looks to, as indices: +x, -x, +y, -y, +z, -z. */
export const NORMALS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const;
export const UP = 4;

function without(area: Area, hole: Area): Area[] {
  const [x0, x1] = [Math.max(area.x0, hole.x0), Math.min(area.x1, hole.x1)];
  const [y0, y1] = [Math.max(area.y0, hole.y0), Math.min(area.y1, hole.y1)];
  if (x0 >= x1 || y0 >= y1) return [area];
  return [
    { ...area, y1: y0 }, { ...area, y0: y1 }, { x0: area.x0, x1: x0, y0, y1 }, { x0: x1, x1: area.x1, y0, y1 },
  ].filter((part) => part.x0 < part.x1 && part.y0 < part.y1);
}

export function packBoxes(volumes: readonly Volume[]): Boxes {
  const parts = volumes.flatMap(({ id, area, bottom, top, holes = [] }) =>
    holes.reduce<Area[]>((areas, hole) => areas.flatMap((part) => without(part, hole)), [area])
      .map((part) => ({ id, numbers: [part.x0, part.y0, bottom, part.x1, part.y1, top] })));
  return { count: parts.length, data: Float64Array.from(parts.flatMap(({ numbers }) => numbers)), ids: parts.map(({ id }) => id) };
}

/** What the last `nearest` found. One object for all calls, because a frame makes hundreds of thousands. */
export const hit = { box: -1, face: 0 };

/** The distance to the first box, in lengths of the direction, or Infinity. Fills `hit`. Ignores boxes that hold the origin. */
export function nearest({ count, data }: Boxes, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): number {
  const [ix, iy, iz] = [1 / dx, 1 / dy, 1 / dz];
  let best = Infinity;
  hit.box = -1;
  for (let i = 0, at = 0; i < count; i++, at += 6) {
    const xa = (data[at] - ox) * ix, xb = (data[at + 3] - ox) * ix;
    const ya = (data[at + 1] - oy) * iy, yb = (data[at + 4] - oy) * iy;
    const za = (data[at + 2] - oz) * iz, zb = (data[at + 5] - oz) * iz;
    const x = xa < xb ? xa : xb, y = ya < yb ? ya : yb, z = za < zb ? za : zb;
    const near = x > y ? (x > z ? x : z) : (y > z ? y : z);
    if (!(near > 0 && near < best)) continue;
    const fx = xa < xb ? xb : xa, fy = ya < yb ? yb : ya, fz = za < zb ? zb : za;
    if (near > fx || near > fy || near > fz) continue;
    best = near;
    hit.box = i;
    hit.face = near === x ? (dx < 0 ? 0 : 1) : near === y ? (dy < 0 ? 2 : 3) : (dz < 0 ? 4 : 5);
  }
  return best;
}

/** Whether a box lies between two points. */
export function blocked({ count, data }: Boxes, ox: number, oy: number, oz: number, tx: number, ty: number, tz: number): boolean {
  const [ix, iy, iz] = [1 / (tx - ox), 1 / (ty - oy), 1 / (tz - oz)];
  for (let at = 0; at < count * 6; at += 6) {
    const xa = (data[at] - ox) * ix, xb = (data[at + 3] - ox) * ix;
    const ya = (data[at + 1] - oy) * iy, yb = (data[at + 4] - oy) * iy;
    const za = (data[at + 2] - oz) * iz, zb = (data[at + 5] - oz) * iz;
    const near = Math.max(xa < xb ? xa : xb, ya < yb ? ya : yb, za < zb ? za : zb);
    const far = Math.min(xa < xb ? xb : xa, ya < yb ? yb : ya, za < zb ? zb : za);
    if (near <= far && near < 1 && far > 0) return true;
  }
  return false;
}
