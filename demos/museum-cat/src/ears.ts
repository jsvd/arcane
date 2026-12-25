/**
 * How a sound comes to the player: louder the nearer it is to the cat, and from the side of the screen on which it happens.
 *
 * The ears are on the cat, because steps that get louder should mean that somebody comes for it. Left and right are on the
 * screen, because that is where the player looks. The volume says nothing about what a guard can hear: that is the ring.
 */
import { spaceToPixels } from "../../../runtime/spatial/index.ts";
import { T, VIEW } from "./config.ts";
import type { Point } from "./level.ts";
import { distance } from "./state.ts";

/** Where the player listens: the cat, and the part of the world that the window shows, in pixels at zoom 1. */
export type Ears = Readonly<{ cat: Point; x0: number; x1: number }>;
export type Heard = Readonly<{ volume: number; pan: number }>;

/** Nearer than this, a sound has all its volume. At twice the way it has half of it. */
const NEAR = 2.2 * T;
/** Never less than this, however far away it is: the museum is one hall, and what matters has to be heard. */
const LEAST = 0.22;
/** How far to one side a sound at the edge of the window is. All the way feels as if one ear was deaf. */
const WIDE = 0.65;

export function hearAt(ears: Ears, at: Point): Heard {
  const far = distance(ears.cat, at);
  const { x } = spaceToPixels(at.x, at.y, 0, VIEW);
  const half = Math.max(1, (ears.x1 - ears.x0) / 2);
  return { volume: Math.max(LEAST, Math.min(1, NEAR / Math.max(far, 1))), pan: Math.max(-1, Math.min(1, (x - ears.x0 - half) / half)) * WIDE };
}
