/**
 * What a guard sees. The rules ask `sees`, the picture draws `litStretches`, and a test holds them against each other:
 * the cat is seen exactly when its middle is in the light that the player sees on the floor.
 */
import { cos } from "../../../runtime/sim/index.ts";
import { checkLine } from "../../../runtime/spatial/index.ts";
import type { Volume } from "../../../runtime/spatial/index.ts";
import { CAT, GUARD, LIGHT } from "./config.ts";
import { darkAt } from "./level.ts";
import type { Area, Direction, Level, Point } from "./level.ts";
import { distance } from "./state.ts";
import type { Guard } from "./state.ts";

export const radians = (degrees: number): number => (degrees * Math.PI) / 180;
const EDGE = cos(radians(GUARD.cone));

/** How far a guard sees a cat whose paws are at the height `z`: less far up there. */
export const sightOf = (z = 0): number => Math.max(0, GUARD.sight - GUARD.sightUp * z);
/** The same for a cat in the dark. It matters where the cat is, not where he is: from the dark he looks well into a bright room. */
export const sightInDark = (z = 0): number => Math.max(0, LIGHT.sight - GUARD.sightUp * z);

/** Whether the light of a guard falls on a point at some height, such as the middle of the cat. */
export function sees(level: Level, guard: Guard, target: Point & { readonly z: number }): boolean {
  const far = distance(guard, target);
  const z = target.z - CAT.middle;
  if (far > sightOf(z) || (far > sightInDark(z) && darkAt(level, target))) return false;
  if ((target.x - guard.x) * guard.dx + (target.y - guard.y) * guard.dy < EDGE * far) return false;
  const eye = { x: Math.round(guard.x), y: Math.round(guard.y), z: GUARD.eyes };
  const aim = { x: Math.round(target.x), y: Math.round(target.y), z: Math.round(target.z) };
  return checkLine(level.space.solids, eye, aim, "sight").blocker === null;
}

/** Where a ray from a point goes into an area on the floor and out of it again, as distances. Null if it misses. */
export function crossing({ area }: { readonly area: Area }, from: Point, { dx, dy }: Direction): [number, number] | null {
  // Asked some ten thousand times for each frame, so it makes no lists.
  let near = 0, far = Infinity;
  if (Math.abs(dx) < 1e-9) {
    if (from.x <= area.x0 || from.x >= area.x1) return null;
  } else {
    const a = (area.x0 - from.x) / dx, b = (area.x1 - from.x) / dx;
    near = Math.max(near, Math.min(a, b));
    far = Math.max(a, b);
    if (near >= far) return null;
  }
  if (Math.abs(dy) < 1e-9) {
    if (from.y <= area.y0 || from.y >= area.y1) return null;
  } else {
    const a = (area.y0 - from.y) / dy, b = (area.y1 - from.y) / dy;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  return near < far ? [near, far] : null;
}

/**
 * What a thing hides on a ray that enters it at `near` and leaves it at `far`, if the point to see is at the height `aim`.
 * What is as high as his eyes hides all behind it. He looks over lower things, and they hide the cat only close behind
 * them. When he looks up to a cat above his eyes, the edge of what it stands on hides it, unless he stands back.
 */
function shadowOf(top: number, near: number, far: number, aim: number): [number, number] | null {
  const { eyes } = GUARD;
  if (top >= eyes) {
    if (aim <= eyes) return [near, Infinity];
    return top > eyes ? [Math.max(near, (near * (aim - eyes)) / (top - eyes)), Infinity] : null;
  }
  return top > aim ? [near, (far * (eyes - aim)) / (eyes - top)] : null;
}

/** The stretches of one ray of the lamp where a cat with its paws at the height `z` would be seen, as distances from the guard. */
export function litStretches(level: Level, guard: Guard, way: Direction, z = 0): readonly (readonly [number, number])[] {
  const shadows: [number, number][] = [];
  for (const solid of level.boxes) {
    const hit = crossing(solid, guard, way);
    const shadow = hit && shadowOf(solid.top, hit[0], hit[1], z + CAT.middle);
    if (shadow) shadows.push(shadow);
  }
  const dim = sightInDark(z);
  for (const dark of level.dark) {
    const hit = crossing(dark, guard, way);
    if (hit && hit[1] > dim) shadows.push([Math.max(hit[0], dim), hit[1]]);
  }
  shadows.sort((a, b) => a[0] - b[0]);
  const lit: [number, number][] = [];
  const end = sightOf(z);
  let from = 0;
  for (const [start, stop] of shadows) {
    if (start > from) lit.push([from, Math.min(start, end)]);
    from = Math.max(from, stop);
    if (from >= end) return lit.filter(([a, b]) => b > a);
  }
  lit.push([from, end]);
  return lit.filter(([a, b]) => b > a);
}
