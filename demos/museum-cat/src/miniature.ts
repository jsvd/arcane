/** A whole room as a small picture on the glass, with everything where it stands when the level starts. For the list of rooms. */
import { drawOrder, spaceToPixels } from "../../../runtime/spatial/index.ts";
import type { Color } from "../../../runtime/ui/index.ts";
import { T, VIEW } from "./config.ts";
import { levelOf } from "./level.ts";
import type { Box } from "./pen.ts";
import { drawFrame, sideOf } from "./pictures.ts";
import { roomBounds } from "./render.ts";
import { startOf } from "./state.ts";

type Piece = Readonly<{ name: string; x: number; y: number }>;
const known = new Map<string, readonly Piece[]>();

/** All pieces from back to front. Nothing in it changes, so it is made once. */
function piecesOf(id: string): readonly Piece[] {
  const found = known.get(id);
  if (found) return found;
  const state = startOf(id), level = levelOf(state);
  const piece = (name: string, x: number, y: number, z: number, half: number, height: number) => ({
    name, ...spaceToPixels(x, y, z, VIEW), box: { area: { x0: x - half, y0: y - half, x1: x + half, y1: y + half }, bottom: z, top: z + height },
  });
  const all = [
    ...level.data.things.map(({ id: thing, look, size: [w, d], height }) => {
      const { solid } = level.things[thing];
      const on = look !== "lamp" || level.lights.some(({ lamp }, i) => lamp === solid && state.lights[i]);
      const { x, y } = spaceToPixels((solid.area.x0 + solid.area.x1) / 2, (solid.area.y0 + solid.area.y1) / 2, 0, VIEW);
      return { name: `${on ? look : "lamp-off"}.${w * T}x${d * T}x${height}`, x, y, box: solid };
    }),
    ...state.vases.map(({ x, y, z }) => piece("vase", x, y, z, 12, 34)),
    ...state.guards.map((guard) => piece(`guard.stand.0.${sideOf(guard)}`, guard.x, guard.y, 0, 20, 104)),
    ...state.dogs.map(({ x, y }) => piece("dog.sleep.0", x, y, 3, 17, 34)),
    piece("cat.sleep.0", state.cat.x, state.cat.y, 8, 12, 30),
  ];
  const depths = drawOrder(all.map(({ box }) => box), VIEW);
  const { x, y } = spaceToPixels(0, 0, 0, VIEW);
  const pieces = [{ name: `room.${id}`, x, y }, ...all.map(({ name, x, y }, i) => ({ name, x, y, depth: depths[i] })).sort((a, b) => a.depth - b.depth)];
  known.set(id, pieces);
  return pieces;
}

/** Draws the room as large as it fits into the box, in its middle. */
export function drawMiniature(id: string, { x, y, w, h }: Box, layer: number, tint?: Color): void {
  const { x0, y0, x1, y1 } = roomBounds(levelOf({ level: id }));
  const scale = Math.min(w / (x1 - x0), h / (y1 - y0));
  const left = x + (w - (x1 - x0) * scale) / 2 - x0 * scale, top = y + (h - (y1 - y0) * scale) / 2 - y0 * scale;
  piecesOf(id).forEach((piece) => drawFrame(piece.name, left + piece.x * scale, top + piece.y * scale, { layer, scale, screenSpace: true, ...(tint ? { tint } : {}) }));
}
