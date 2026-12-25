/** Fingers on the glass: a stick that comes to the thumb, and buttons with pictures. */
import type { TouchPoint } from "../../../runtime/rendering/index.ts";
import type { Disc, Size, TouchLayout } from "./layout.ts";
import type { Point } from "./level.ts";
import { distance } from "./state.ts";

/** `on` is what the finger came down on, and it stays with that until it is lifted. */
export type Finger = TouchPoint & Readonly<{ from: Point; on: string | null }>;

/** The fingers of this frame, with what is known about them from the frame before. */
export const follow = (before: readonly Finger[], touches: readonly TouchPoint[], onWhat: (at: Point) => string | null): readonly Finger[] =>
  touches.map((touch) => {
    const known = touch.phase === "start" ? undefined : before.find(({ id }) => id === touch.id);
    const { from, on } = known ?? { from: { x: touch.x, y: touch.y }, on: onWhat(touch) };
    return { ...touch, from, on };
  });

const within = ({ x, y, r }: Disc, at: Point, more: number): boolean => distance({ x, y }, at) <= r + more;

/** What a finger comes down on while playing. The whole lower left is the stick, because nobody looks at their thumb. */
export function touched(layout: TouchLayout, { width, height }: Size, at: Point): string | null {
  const near = (Object.entries(layout.buttons) as [string, Disc][])
    .filter(([, disc]) => within(disc, at, 14)).sort(([, a], [, b]) => distance(a, at) / a.r - distance(b, at) / b.r)[0];
  if (near) return near[0];
  if (within(layout.pause, at, 12)) return "pause";
  return at.x < width * 0.5 && at.y > Math.min(height * 0.35, layout.stick.y - layout.stick.r * 1.6) ? "stick" : null;
}

export type Stick = Readonly<{ x: number; y: number; right: number; down: number }>;
/** Where the stick stands, and how far it is pushed, from -1 to 1. It stands under the finger, and follows one that slides away. */
export function stickOf({ stick: { x, y, r } }: TouchLayout, fingers: readonly Finger[]): Stick {
  const finger = fingers.find(({ on, phase }) => on === "stick" && phase !== "end");
  if (!finger) return { x, y, right: 0, down: 0 };
  const far = distance(finger.from, finger);
  // Only so far, or the way back would be longer than the way there.
  const pull = far > r * 1.3 ? (far - r * 1.3) / far : 0;
  const base = { x: finger.from.x + (finger.x - finger.from.x) * pull, y: finger.from.y + (finger.y - finger.from.y) * pull };
  const push = Math.max(1, distance(base, finger) / r);
  return { ...base, right: (finger.x - base.x) / r / push, down: (finger.y - base.y) / r / push };
}
