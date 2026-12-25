/**
 * Every way that the cat can go in a level, on the floor, over things and with jumps, and the shortest one of them.
 * For the scripted players of `players.ts`. It asks the same rules as the game: `canStand` and `landingOf`.
 */
import { findPlacePath } from "../../../runtime/pathfinding/index.ts";
import { CAT, JUMP, PACES, T, TICK_RATE } from "./config.ts";
import { canStand } from "./footing.ts";
import { landingOf } from "./jump.ts";
import { levelOf } from "./level.ts";
import type { Level } from "./level.ts";
import { distance } from "./state.ts";
import type { Spot, State } from "./state.ts";

/** Half a tile between two places on the floor, and less on top of things. */
const WIDE = T / 2, FINE = T / 4;
/** A deep jump is heard. It counts as this many ticks, so that nobody takes it to save a second. */
const LOUD = 240;

export type Step = Readonly<{ to: number; ticks: number; /** The direction to look in before the jump. Null for walking. */ jump: Readonly<{ dx: number; dy: number }> | null }>;
export type Routes = Readonly<{ places: readonly Spot[]; steps: readonly (readonly Step[])[] }>;

const EIGHT = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ dx: Math.cos((i * Math.PI) / 4), dy: Math.sin((i * Math.PI) / 4) }));

function build(level: Level, start: State): Routes {
  const places: Spot[] = [];
  const add = (x: number, y: number, z: number): void => { if (canStand(level, start.vases, x, y, z)) places.push({ x, y, z }); };
  const { map } = level.data;
  for (let y = WIDE / 2; y < map.length * T; y += WIDE) for (let x = WIDE / 2; x < map[0].length * T; x += WIDE) add(x, y, 0);
  for (const id of level.tops) {
    const { area: { x0, y0, x1, y1 }, top } = level.things[id].solid;
    for (let y = y0 + CAT.half; y <= y1 - CAT.half + 1; y += FINE) for (let x = x0 + CAT.half; x <= x1 - CAT.half + 1; x += FINE) add(x, y, top);
    add((x0 + x1) / 2, (y0 + y1) / 2, top);
  }
  const steps = places.map((from): Step[] => {
    const found: Step[] = [];
    places.forEach((to, i) => {
      const far = distance(from, to);
      // Further on top of things, to get from one shelf to the next.
      if (to === from || to.z !== from.z || far > (from.z === 0 ? WIDE * 1.5 : FINE * 2.6)) return;
      const parts = Math.ceil(far / 6);
      for (let k = 1; k < parts; k++) if (!canStand(level, start.vases, from.x + ((to.x - from.x) * k) / parts, from.y + ((to.y - from.y) * k) / parts, from.z)) return;
      found.push({ to: i, ticks: (far / PACES.walk.speed) * TICK_RATE, jump: null });
    });
    // On the floor, only near to something to jump on.
    if (from.z === 0 && ![...level.tops].some((id) => {
      const { area: { x0, y0, x1, y1 }, top } = level.things[id].solid;
      return top <= JUMP.climb && from.x > x0 - JUMP.reach && from.x < x1 + JUMP.reach && from.y > y0 - JUMP.reach && from.y < y1 + JUMP.reach;
    })) return found;
    for (const { dx, dy } of EIGHT) {
      const landing = landingOf({ ...start, phase: "playing", cat: { ...start.cat, ...from, dx, dy, asleep: false, jump: null } });
      if (!landing || landing.z === from.z) continue;
      let to = -1, least = FINE * 1.5;
      places.forEach((place, i) => { const far = distance(place, landing); if (place.z === landing.z && far < least) { to = i; least = far; } });
      if (to >= 0 && !found.some((step) => step.jump && step.to === to)) found.push({ to, ticks: landing.loud ? LOUD : 34, jump: { dx, dy } });
    }
    return found;
  });
  return { places, steps };
}

const known = new Map<string, Routes>();
export function routesOf(state: State, start: State): Routes {
  let routes = known.get(state.level);
  if (!routes) known.set(state.level, routes = build(levelOf(start), start));
  return routes;
}

export function nearestPlace({ places }: Routes, at: Spot): number {
  let best = -1, least = Infinity;
  places.forEach((place, i) => {
    const far = distance(place, at) + Math.abs(place.z - at.z) * 4;
    if (far < least) { best = i; least = far; }
  });
  return best;
}

/** The cheapest way to any place that is a goal. `price` is what a place costs beyond its time, Infinity for never. Null without a way. */
export function wayBetween({ steps }: Routes, from: number, isGoal: (place: number) => boolean, price: (place: number, ticks: number) => number = () => 0): readonly Step[] | null {
  type Place = Readonly<{ at: number; /** When the cat is there. */ ticks: number; by: Step | null }>;
  const { found, path } = findPlacePath<Place>({ at: from, ticks: 0, by: null }, {
    key: ({ at }) => at,
    isGoal: ({ at }) => isGoal(at),
    steps: ({ at, ticks }) => steps[at].map((by) => ({ to: { at: by.to, ticks: ticks + by.ticks, by }, cost: by.ticks + price(by.to, ticks + by.ticks) })),
  });
  return found ? path.flatMap(({ by }) => (by ? [by] : [])) : null;
}
