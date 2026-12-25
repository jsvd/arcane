/**
 * Long shadows of figures, each with the shape of who throws it: a guard with his cap, a cat with its ears. They fall away from
 * the lamps of the museum, so they turn as somebody walks, and often a guard is there as a shadow before he comes himself.
 * Where the lamp of a guard shines there is none of these, only the shadow of whoever stands in his light.
 */
import { spaceToPixels } from "../../../runtime/spatial/index.ts";
import { drawPolygon, rgb, withAlpha } from "../../../runtime/ui/index.ts";
import type { Color } from "../../../runtime/ui/index.ts";
import { GUARD, T, VIEW } from "./config.ts";
import { darkAt, lampSpot } from "./level.ts";
import type { Area, Level, Point } from "./level.ts";
import { lampsOf } from "./levels/lamps.ts";
import { distance, towards } from "./state.ts";

/** Half the width at some heights, from the feet up. `ears` stand on top of that. */
type Shape = Readonly<{ outline: readonly (readonly [height: number, half: number])[]; ears?: Readonly<{ to: number; aside: number }> }>;
export const MAN: Shape = { outline: [[0, 13], [26, 13], [34, 21], [48, 24], [62, 19], [69, 10], [78, 14], [87, 15], [88, 20], [93, 20], [95, 17], [101, 13], [104, 5]] };
export const CAT_SHAPE: Shape = { outline: [[0, 9], [12, 11], [20, 8], [25, 11], [33, 12]], ears: { to: 47, aside: 10 } };
const topOf = ({ outline, ears }: Shape): number => Math.max(outline.at(-1)![0], ears?.to ?? 0);

/** A shadow on the floor: which way, how long, and how dark from 0 to 1. */
export type Cast = Readonly<{ dx: number; dy: number; long: number; dark: number }>;

/** Height of the little lamps over vases and bed, as in tools/room.ts, and of the lamp of a room as if it hung higher than it stands. */
const HIGH = { spot: 230, room: 200 };
const LONGEST = 3.6 * T;
/** Moonlight comes over the wall to the upper left, from TO_MOON in tools/room.ts. */
const MOON: Cast = { dx: 0.969, dy: 0.245, long: 2.1 * T, dark: 0.22 };
/** Of the nearest lamp. The eye sees half the light as three quarters of it, and this floor is dark already: with less, nobody sees a shadow. */
const DARKEST = 0.82;

/** The shadows of somebody who stands there. The darkest belongs to the lamp that shines on them most, and they change places smoothly as somebody walks. */
export function castsAt(level: Level, at: Point, height: number): readonly Cast[] {
  if (darkAt(level, at)) return [];
  const casts: Cast[] = [MOON];
  const add = (lamp: Point, high: number, dark: number): void => {
    const far = distance(lamp, at);
    // Right under a lamp there is only the blot at his feet.
    casts.push({ ...towards(lamp, at, MOON), long: Math.min(LONGEST, (far * height) / (high - height)), dark: dark * Math.min(1, far / (0.7 * T)) });
  };
  for (const lamp of lampsOf(level.data)) add(lamp, HIGH.spot, 0.9 / (1 + (distance(lamp, at) / (1.5 * T)) ** 2));
  for (const light of level.lights) {
    const lamp = lampSpot(light), { area } = light;
    if (lamp && at.x >= area.x0 && at.x <= area.x1 && at.y >= area.y0 && at.y <= area.y1) add(lamp, HIGH.room, 1.1 / (1 + (distance(lamp, at) / (4 * T)) ** 2));
  }
  const most = casts.reduce((high, { dark }) => Math.max(high, dark), 0);
  return casts.map((cast) => ({ ...cast, dark: (cast.dark / most) ** 2 * DARKEST })).filter(({ dark }) => dark > 0.1);
}

/** The shadow in the light of a guard: away from him, and longer the further away he is. It ends where his light does. */
export function castBy(guard: Point, at: Point, height: number, lampHigh: number): Cast {
  const far = distance(guard, at);
  return { ...towards(guard, at, MOON), long: Math.max(8, Math.min(GUARD.sight - far, (far * height) / (lampHigh - height))), dark: 0.9 };
}

const NIGHT = rgb(8, 6, 22);
/** How much of its darkness is left at its far end. */
const THIN = 0.6;

type Corner = readonly [x: number, y: number];
/** What is left of an outline without dents inside of an area. */
export function cutTo(corners: readonly Corner[], { x0, y0, x1, y1 }: Area): readonly Corner[] {
  let left = corners;
  const inside = ([x, y]: Corner): boolean => x >= x0 && x <= x1 && y >= y0 && y <= y1;
  if (left.every(inside)) return left;
  for (const [axis, edge, side] of [[0, x0, 1], [0, x1, -1], [1, y0, 1], [1, y1, -1]] as const) {
    const out: Corner[] = [];
    left.forEach((corner, i) => {
      const next = left[(i + 1) % left.length], a = (corner[axis] - edge) * side, b = (next[axis] - edge) * side;
      if (a >= 0) out.push(corner);
      if (a >= 0 !== b >= 0) out.push([corner[0] + ((next[0] - corner[0]) * a) / (a - b), corner[1] + ((next[1] - corner[1]) * a) / (a - b)]);
    });
    left = out;
  }
  return left;
}

/** Draws one shadow on the floor, in strips from the feet to the top, each a little lighter than the one before. It ends where the floor does. */
export function drawCast(floor: Area, { x, y }: Point, { outline, ears }: Shape, { dx, dy, long, dark }: Cast, strength: number, layer: number): void {
  if (dark * strength < 0.03) return;
  const top = ears?.to ?? outline.at(-1)![0], wider = (long / T) * 0.09;
  const at = (height: number, aside: number): Corner => {
    const part = height / top, way = part * long, w = aside * (1 + wider * part);
    return [x + dx * way - dy * w, y + dy * way + dx * w];
  };
  const draw = (corners: readonly Corner[], paint: { color: Color; layer: number }): void => {
    const left = cutTo(corners, floor);
    if (left.length > 2) drawPolygon(left.map(([px, py]) => { const p = spaceToPixels(px, py, 0, VIEW); return [p.x, p.y]; }), paint);
  };
  const paint = (height: number) => ({ color: withAlpha(NIGHT, dark * strength * (1 - (1 - THIN) * (height / top))), layer });
  for (let i = 1; i < outline.length; i++) {
    const [[a, wa], [b, wb]] = [outline[i - 1], outline[i]];
    draw([at(a, -wa), at(b, -wb), at(b, wb), at(a, wa)], paint((a + b) / 2));
  }
  if (!ears) return;
  const [base, half] = outline.at(-1)!;
  for (const side of [-1, 1]) draw([at(base, side * 2), at(ears.to, side * ears.aside), at(base, side * half)], paint(base));
}
