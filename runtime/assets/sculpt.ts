/**
 * Figures and things made of solids, painted into sheets: say what something is made of, and get every direction and
 * frame of it, with normal and glow maps if you like. For scripts in `tools/`, never for a running game.
 *
 * Sizes are units of space: 64 are a tile, as in `spatial`. See docs/sculpting.md of the game template.
 */
import type { Sculpture } from "./sculpture.ts";

export { cos, sin } from "../sim/trig.ts";
export { atan2, ball, both, box, clay, lathe, limb, moved, part, placed, without } from "./solids.ts";
export type { Color, Paint, Part, Solid, Vec, Where } from "./solids.ts";
export type { Outline, View } from "./painter.ts";
export type { Pose, Sculpture } from "./sculpture.ts";

/**
 * Paint a sheet, and build it like every other: `<id>.assets.json`, `generated/` and `built/` in the folder. The game
 * imports `built/<id>.ts`. Paints only if the script or a file that it imports has changed.
 *
 * Every processor runs the script once more to paint a part of the frames. So a script does nothing but call this.
 *
 * @param script - `import.meta.url`
 * @example
 * await sculpt(import.meta.url, {
 *   id: "imp", view: { from: "side", tile: 32 }, edges: "hard",
 *   sprites: {
 *     stand: { make: () => imp(0) },
 *     walk: { frames: 6, fps: 10, loop: true, make: (t) => imp(sin(t * 2 * Math.PI)) },
 *   },
 * });
 */
export async function sculpt(script: string, sculpture: Sculpture): Promise<void> {
  // Only Node can write files. The name is not for the type check, so that poses can be tested without Node
  const { makeSheet } = await import("./workshop.mjs" as string);
  await makeSheet(script, sculpture);
}
