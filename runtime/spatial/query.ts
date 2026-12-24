import type { Area, Box, Volume } from "./types.ts";

// Every query compares the given numbers and rounds nothing, so no tolerance is needed.
// Intervals hold their lower end and not their upper one. Things that only touch do not overlap.

export function _overlap(a: Area, b: Area): Area | null {
  const x0 = Math.max(a.x0, b.x0);
  const y0 = Math.max(a.y0, b.y0);
  const x1 = Math.min(a.x1, b.x1);
  const y1 = Math.min(a.y1, b.y1);
  return x0 < x1 && y0 < y1 ? { x0, y0, x1, y1 } : null;
}

export const _within = (part: Area, area: Area) =>
  part.x0 >= area.x0 && part.y0 >= area.y0 && part.x1 <= area.x1 && part.y1 <= area.y1;

/** What is left of an area without a hole: the area itself, or up to four rectangles. */
export function _cutOut(area: Area, hole: Area): Area[] {
  const cut = _overlap(area, hole);
  if (!cut) return [area];
  // The strips above and below the hole, then what is left and right of it.
  return [
    { ...area, y1: cut.y0 }, { ...area, y0: cut.y1 },
    { ...cut, x0: area.x0, x1: cut.x0 }, { ...cut, x0: cut.x1, x1: area.x1 },
  ].filter((part) => part.x0 < part.x1 && part.y0 < part.y1);
}

/** Whether something of an area is left after cutting out the holes from index `i` on. */
const remains = (area: Area, holes: readonly Area[], i = 0): boolean =>
  i === holes.length || _cutOut(area, holes[i]).some((part) => remains(part, holes, i + 1));

function overlapsArea({ area, holes = [] }: Volume, other: Area): boolean {
  const shared = _overlap(area, other);
  return shared !== null && remains(shared, holes);
}

export const _inside = (area: Area, x: number, y: number) => x >= area.x0 && x < area.x1 && y >= area.y0 && y < area.y1;

export function _covers({ area, holes = [] }: Volume, x: number, y: number): boolean {
  return _inside(area, x, y) && !holes.some((hole) => _inside(hole, x, y));
}

// By character code, which is the same on every machine.
export function _byId(a: Volume, b: Volume): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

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
export function surfaceBelow<V extends Volume>(volumes: readonly V[], x: number, y: number, z: number): V | null {
  let found: V | null = null;
  for (const volume of volumes) {
    if (volume.top > z || !_covers(volume, x, y)) continue;
    if (!found || (found.top - volume.top || _byId(volume, found)) < 0) found = volume;
  }
  return found;
}

/** Everything that shares space with a box, sorted by ID. Touching is not sharing, and an empty box shares nothing. */
export function occupants<V extends Volume>(volumes: readonly V[], box: Box): V[] {
  return volumes
    .filter((volume) => Math.max(volume.bottom, box.bottom) < Math.min(volume.top, box.top) &&
      overlapsArea(volume, box.area))
    .sort(_byId);
}

/**
 * The free height above `z` over an area, and what limits it. Null when nothing is above.
 * Something as tall as `height` fits. The height is 0 when `z` is inside a volume.
 * Of two volumes at the same height, the one with the smaller ID is named.
 */
export function clearance<V extends Volume>(
  volumes: readonly V[], area: Area, z: number,
): { height: number; blocker: V } | null {
  let found: { height: number; blocker: V } | null = null;
  for (const volume of volumes) {
    if (volume.top <= z || !overlapsArea(volume, area)) continue;
    const height = Math.max(0, volume.bottom - z);
    if (!found || (height - found.height || _byId(volume, found.blocker)) < 0) found = { height, blocker: volume };
  }
  return found;
}

/** Whether an area lies fully on top of a volume, with no part over a hole or past the edge. */
export function supports({ area, holes = [] }: Volume, part: Area): boolean {
  return _within(part, area) && !holes.some((hole) => _overlap(hole, part));
}
