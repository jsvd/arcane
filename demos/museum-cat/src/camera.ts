/** Where the camera looks: at the whole room if it fits, otherwise at the cat without showing much of the outside. */
import type { Size } from "./layout.ts";
import type { Point } from "./level.ts";
import type { Box } from "./pen.ts";

export type Bounds = Readonly<{ x0: number; y0: number; x1: number; y1: number }>;
export type Camera = Readonly<{ x: number; y: number; zoom: number }>;

/** Smaller than this the cat is hard to see, so a large room is shown in parts. A phone is nearer to the eye than a screen. */
const LEAST = { window: 1, phone: 0.72 } as const;
const MOST = 3;
/** On a phone that is held upright, the room is as high as its place, but no larger than this. */
const CLOSE = 1.1;
/** Free pixels around the room. */
const MARGIN = 14;

/**
 * The camera for a room that is shown in one part of the window, `area`. On a phone that is held upright, a whole room would
 * be small in the middle of a dark screen. There the camera goes near, and follows the cat. `all` asks for the whole room
 * however small it gets: while the cat is asleep, which is the time to look at the rounds of the guards, and after a win.
 * `nearer` makes everything so many times larger. What the focus is, attention.ts says.
 */
export function cameraOf(room: Bounds, focus: Point, area: Box, { phone = false, all = false, nearer = 1 } = {}): Camera {
  const wide = room.x1 - room.x0 + 2 * MARGIN, high = room.y1 - room.y0 + 2 * MARGIN;
  const whole = Math.min(area.w / wide, area.h / high);
  const upright = phone && area.h > area.w;
  const zoom = nearer * (all ? Math.min(MOST, whole)
    : upright ? Math.max(whole, Math.min(CLOSE, area.h / high)) : Math.min(MOST, Math.max(phone ? LEAST.phone : LEAST.window, whole)));
  const along = (low: number, size: number, at: number, seen: number): number =>
    seen >= size ? low - MARGIN + (size - seen) / 2 : Math.min(low - MARGIN + size - seen, Math.max(low - MARGIN, at - seen / 2));
  return { x: along(room.x0, wide, focus.x, area.w / zoom) - area.x / zoom, y: along(room.y0, high, focus.y, area.h / zoom) - area.y / zoom, zoom };
}

/** What a part of the window shows of the world. */
export const seenIn = ({ x, y, zoom }: Camera, area: Box): Bounds =>
  ({ x0: x + area.x / zoom, y0: y + area.y / zoom, x1: x + (area.x + area.w) / zoom, y1: y + (area.y + area.h) / zoom });

/** A camera on its way to another one: quick at first, then slower. Around the middle of the window, so that a zoom does not swing. */
export function glide(from: Camera, to: Camera, dt: number, { width, height }: Size): Camera {
  const t = 1 - Math.exp(-5 * dt);
  const zoom = from.zoom * (to.zoom / from.zoom) ** t;
  const middle = (camera: Camera): Point => ({ x: camera.x + width / 2 / camera.zoom, y: camera.y + height / 2 / camera.zoom });
  const a = middle(from), b = middle(to);
  return { x: a.x + (b.x - a.x) * t - width / 2 / zoom, y: a.y + (b.y - a.y) * t - height / 2 / zoom, zoom };
}
