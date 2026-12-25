/**
 * Rules of the jump. The cat jumps to a place that is known before it leaves the ground: `landingOf` finds it, the
 * picture shows it, and the jump goes there. So nobody has to guess, and nobody falls short.
 */
import type { Volume } from "../../../runtime/spatial/index.ts";
import { cos, sin } from "../../../runtime/sim/index.ts";
import { CAT, JUMP } from "./config.ts";
import { canStand, isFree, thingBelow } from "./footing.ts";
import type { Context } from "./game.ts";
import { levelOf } from "./level.ts";
import type { Direction, Level } from "./level.ts";
import { radians } from "./sight.ts";
import { distance } from "./state.ts";
import type { Cat, Jump, Spot, State } from "./state.ts";

export type Landing = Spot & Readonly<{ lift: number; /** Whether guards can hear it. */ loud: boolean }>;

/** Where on its way a jump is, `t` from 0 to 1. */
export const onArc = ({ from, to, lift }: Pick<Jump, "from" | "to" | "lift">, t: number): Spot => ({
  x: from.x + (to.x - from.x) * t,
  y: from.y + (to.y - from.y) * t,
  z: from.z + (to.z - from.z) * t + 4 * lift * t * (1 - t),
});

/** The lowest arc that touches nothing on its way. Null if there is none. */
function liftOver(level: Level, from: Spot, to: Spot): number | null {
  for (let lift = JUMP.lift; lift <= 100; lift += 6) {
    let clear = true;
    for (let i = 1; clear && i < 12; i++) {
      const { x, y, z } = onArc({ from, to, lift }, i / 12);
      clear = isFree(level, x, y, z, 4, CAT.height);
    }
    if (clear) return lift;
  }
  return null;
}

/** On a thing it lands with its whole body, near to the edge that it comes from. */
function settle({ area: { x0, y0, x1, y1 } }: Volume, x: number, y: number): { x: number; y: number } {
  const within = (at: number, low: number, high: number): number =>
    high - low < 2 * CAT.half ? (low + high) / 2 : Math.min(high - CAT.half, Math.max(low + CAT.half, at));
  return { x: within(x, x0, x1), y: within(y, y0, y1) };
}

/** The best place in one direction: the highest that it can reach, and the nearest of these. */
function landingAlong(state: State, { dx, dy }: Direction): Landing | null {
  const level = levelOf(state);
  const { cat, vases } = state;
  const high = cat.z + JUMP.climb;
  let best: Landing | null = null;
  let gap = false;
  for (let far = 8; far <= JUMP.reach; far += 4) {
    const px = cat.x + dx * far, py = cat.y + dy * far;
    // Something higher than it can jump ends the way.
    if (!isFree(level, px, py, high, 1, 1)) break;
    const thing = thingBelow(level, px, py, high);
    const top = thing?.top ?? 0;
    if (top < cat.z) gap = true;
    // The same ground can be walked on, unless there is a gap between.
    if (top === cat.z && !gap) continue;
    if ((best && top <= best.z) || (thing && !level.tops.has(thing.id))) continue;
    const to = { ...(thing ? settle(thing, px, py) : { x: px, y: py }), z: top };
    if (distance(cat, to) > JUMP.reach || !canStand(level, vases, to.x, to.y, to.z)) continue;
    const lift = liftOver(level, cat, to);
    if (lift !== null) best = { ...to, lift, loud: cat.z - to.z > JUMP.loud };
  }
  return best;
}

/**
 * It need not look exactly at the place: a little to the side is good enough, and more for a way up. Down it only jumps
 * nearly ahead, or a walk along the edge of a shelf would show one place after the other below.
 */
const ASIDE = [0, 14, -14, 28, -28, 42, -42].map((angle) => ({ c: cos(radians(angle)), s: sin(radians(angle)), wide: Math.abs(angle) > 14 }));

let known: { state: State; landing: Landing | null } | null = null;
/** Where a jump would land now. Null if there is nothing to jump to: then it only hops. */
export function landingOf(state: State): Landing | null {
  // The picture asks several times in a frame. A state never changes, so the answer stays good.
  if (known?.state !== state) known = { state, landing: findLanding(state) };
  return known.landing;
}

function findLanding(state: State): Landing | null {
  const { cat, phase } = state;
  if (phase !== "playing" || cat.jump || cat.asleep) return null;
  for (const { c, s, wide } of ASIDE) {
    const landing = landingAlong(state, { dx: cat.dx * c - cat.dy * s, dy: cat.dx * s + cat.dy * c });
    if (landing && (!wide || landing.z >= cat.z)) return landing;
  }
  return null;
}

export function startJump(state: State, ctx: Context): State {
  const { cat } = state;
  const from: Spot = { x: cat.x, y: cat.y, z: cat.z };
  const landing = landingOf(state);
  const to: Spot = landing ? { x: landing.x, y: landing.y, z: landing.z } : from;
  const flat = distance(from, to);
  const way = Math.sqrt(flat * flat + (to.z - from.z) ** 2);
  const jump: Jump = { from, to, lift: landing?.lift ?? JUMP.lift, ticks: Math.round(JUMP.ticks + way * JUMP.slower), tick: 0 };
  ctx.emit("jumped", to);
  const looks = flat > 1 ? { dx: (to.x - from.x) / flat, dy: (to.y - from.y) / flat } : { dx: cat.dx, dy: cat.dy };
  return { ...state, cat: { ...cat, ...looks, jump, idle: 0, stride: 0, asleep: false } };
}

/** One tick in the air. */
export function flyOn(cat: Cat, jump: Jump, ctx: Context): Cat {
  const tick = jump.tick + 1;
  if (tick < jump.ticks) return { ...cat, ...onArc(jump, tick / jump.ticks), jump: { ...jump, tick } };
  const { from, to } = jump;
  ctx.emit("landed", to);
  if (from.z - to.z > JUMP.loud) ctx.emit("noise", { what: "steps", x: to.x, y: to.y, reach: JUMP.heard });
  return { ...cat, ...to, jump: null };
}
