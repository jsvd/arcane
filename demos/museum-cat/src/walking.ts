/** How everybody walks who is not the cat: from tile to tile, turning first. For guards and dogs. */
import { cos, sin } from "../../../runtime/sim/index.ts";
import { findSpacePath } from "../../../runtime/spatial/index.ts";
import { TICK_RATE } from "./config.ts";
import { FLOOR, middleOf, tileOf } from "./level.ts";
import type { Direction, Level, Point } from "./level.ts";
import type { Tile } from "./levels/types.ts";
import { radians } from "./sight.ts";
import { distance, towards } from "./state.ts";

export type Mover = Point & Direction & Readonly<{ path: readonly Tile[] }>;
/** How much one turns in a tick at so many degrees a second. */
export type Turn = Readonly<{ c: number; s: number }>;
export const turnOf = (degrees: number): Turn => ({ c: cos(radians(degrees / TICK_RATE)), s: sin(radians(degrees / TICK_RATE)) });

export const turned = ({ dx, dy }: Direction, c: number, s: number): Direction => ({ dx: dx * c - dy * s, dy: dx * s + dy * c });
export const facing = (a: Direction, b: Direction): number => a.dx * b.dx + a.dy * b.dy;

/** Turns towards a direction, no faster than one can. So the light of a guard sweeps, and never jumps onto the cat. */
export function turn<M extends Mover>(mover: M, wanted: Direction, { c, s }: Turn): M {
  if (facing(mover, wanted) >= c) return { ...mover, dx: wanted.dx, dy: wanted.dy };
  const side = mover.dx * wanted.dy - mover.dy * wanted.dx >= 0 ? s : -s;
  const { dx, dy } = turned(mover, c, side);
  const length = Math.sqrt(dx * dx + dy * dy);
  return { ...mover, dx: dx / length, dy: dy / length };
}

/** Tiles to a point, or to the nearest place beside it where one can stand, but never onto the cat's bed. Without the tile that one is on. */
export function wayTo(level: Level, body: Readonly<{ height: number; width: number }>, from: Point, to: Point): readonly Tile[] {
  const spot = ([gx, gy]: Tile) => ({ surface: FLOOR, gx, gy });
  const [column, row] = tileOf(to);
  const goals: Tile[] = [];
  for (let y = row - 2; y <= row + 2; y++) for (let x = column - 2; x <= column + 2; x++) goals.push([x, y]);
  goals.sort((a, b) => distance(middleOf(a), to) - distance(middleOf(b), to));
  const [bedColumn, bedRow] = level.data.cushion;
  // Nobody steps over a dog if there is a way around it.
  const around = level.data.dogs.length === 0 ? {} : { cost: ({ gx, gy }: { gx: number; gy: number }) => (level.data.dogs.some(({ at: [x, y] }) => x === gx && y === gy) ? 4 : 1) };
  for (const goal of goals) {
    if (goal[0] === bedColumn && goal[1] === bedRow) continue;
    const { found, path } = findSpacePath(level.space, body, spot(tileOf(from)), spot(goal), around);
    if (found) return path.length > 1 ? path.slice(1).map(({ gx, gy }): Tile => [gx, gy]) : [goal];
  }
  return [];
}

/** One tick along the path, `speed` in units a second. */
export function walk<M extends Mover>(mover: M, speed: number, quick: Turn): M {
  if (mover.path.length === 0) return mover;
  const next = middleOf(mover.path[0]);
  const way = towards(mover, next, mover);
  const looking = turn(mover, way, quick);
  if (facing(looking, way) < 0.75) return looking;
  const far = distance(mover, next);
  const step = speed / TICK_RATE;
  if (step >= far) return { ...looking, ...next, path: mover.path.slice(1) };
  return { ...looking, x: mover.x + way.dx * step, y: mover.y + way.dy * step };
}
