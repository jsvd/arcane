/** What the camera looks at while a room is played: the cat, and a little of what the player has to know next. */
import { spaceToPixels } from "../../../runtime/spatial/index.ts";
import { GUARD, NOTICE, VIEW } from "./config.ts";
import type { Point } from "./level.ts";
import type { State } from "./state.ts";

/** In pixels at zoom 1. */
const AHEAD = 46;
/** Of the way to a guard who has noticed something, the camera goes this part, and never further than so many pixels to each side. */
const LEAN = 0.4;
const FAR = { x: 92, y: 60 };
/** Ticks after a catch in which it is near: he holds the cat up, and one sees who it was. */
export const CLOSE_UP = GUARD.show + 45;

const lookAt = (at: Point, z: number): Point => spaceToPixels(at.x, at.y, z, VIEW);
/** The middle of the cat, in pixels at zoom 1. */
export const catOnScreen = (cat: State["cat"]): Point => lookAt(cat, cat.z + 24);
const within = (value: number, most: number): number => Math.max(-most, Math.min(most, value));

/**
 * How far the camera looks past the cat, in pixels at zoom 1. If the room fits into the window, it changes nothing.
 *
 * - A cat that walks sees more of what is ahead of it.
 * - When a guard has heard or seen something, the camera leans to him, so that the player sees him before he comes.
 *   `sees` is how much of the world the window shows: the cat always stays well inside of it.
 */
export function leanOf({ cat, guards, phase }: State, sees: Readonly<{ w: number; h: number }>): Point {
  const middle = catOnScreen(cat);
  if (phase !== "playing" || cat.asleep) return { x: 0, y: 0 };
  let x = 0, y = 0;
  if (cat.pace !== "still") {
    const to = lookAt({ x: cat.x + cat.dx * 100, y: cat.y + cat.dy * 100 }, cat.z + 24), long = Math.hypot(to.x - middle.x, to.y - middle.y);
    x = ((to.x - middle.x) / long) * AHEAD;
    y = ((to.y - middle.y) / long) * AHEAD;
  }
  const alert = guards.filter(({ doing, notice }) => notice > 0 || doing === "listen" || doing === "search" || doing === "stare")
    .sort((a, b) => b.notice - a.notice || Math.hypot(a.x - cat.x, a.y - cat.y) - Math.hypot(b.x - cat.x, b.y - cat.y))[0];
  if (alert) {
    const at = lookAt(alert, GUARD.height / 2), part = LEAN * (0.7 + 0.3 * Math.min(1, alert.notice / NOTICE.sure));
    x += within((at.x - middle.x) * part, FAR.x);
    y += within((at.y - middle.y) * part, FAR.y);
  }
  return { x: within(x, sees.w * 0.26), y: within(y, sees.h * 0.2) };
}

/** Slowly there: whoever walks only a step does not want the whole museum to swing. */
export function easeLean(from: Point, to: Point, dt: number): Point {
  const t = 1 - Math.exp(-2.2 * dt);
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
}

/** How much nearer the camera goes: when the cat is held up. Slowly in, and back before the next try. */
export function nearerFor({ phase, guards }: State): number {
  if (phase !== "caught") return 1;
  const held = guards.find(({ doing }) => doing === "carry");
  return held && held.wait > GUARD.carry - CLOSE_UP ? 1.3 : 1;
}
