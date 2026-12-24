/**
 * Draws the hunt from the same space that its rules use, and finds what a pixel shows.
 *
 * Every solid is cut into tiles. Each piece, each actor and each fern is one sprite whose depth comes from
 * `drawOrder`. What hides an actor is taken out of the picture, and clicks go through it.
 */
import { drawSprite, uploadRgbaTexture } from "../../runtime/rendering/index.ts";
import type { TextureId } from "../../runtime/rendering/index.ts";
import {
  bodyAt, cutaway, drawOrder, pickSpots, pickSurfaces, spaceToPixels, supports, tileArea, tileParts, TILE_UNITS as T,
} from "../../runtime/spatial/index.ts";
import type { Box, Cutaway, DecorationLayer, Spot } from "../../runtime/spatial/index.ts";
import { rgb } from "../../runtime/ui/index.ts";
import { MOVERS } from "./hunt.ts";
import type { Actor, Hunt } from "./hunt.ts";
import { RUIN_VIEW } from "./ruin.ts";

/** What the player wants to see: what matters, or one floor. */
export type Floor = "auto" | "ground" | "upper";
/** Everything of the ruin is on this layer. Only the depth orders it. */
export const RUIN_LAYER = 0;

const STONE = rgb(150, 156, 164);
const ACTORS = { hero: rgb(102, 222, 209), ghoul: rgb(250, 147, 132), raven: rgb(170, 140, 240) };
const LEAF = rgb(96, 170, 84);
const FERN = ["#..#..#", ".#.#.#.", "..###..", "#..#..#", ".#.#.#.", "..###..", "...#..."];

type Color = ReturnType<typeof rgb>;
type Piece = Box & { draw: (depth: number) => void };

/** Three gray faces of a box, to be tinted. A pixel is a part of it exactly where a click would hit it. */
function boxTexture(columns: number, rows: number, height: number): TextureId {
  const box = { id: "box", area: { x0: 0, y0: 0, x1: columns, y1: rows }, bottom: 0, top: height };
  const { x, y, w, h } = boundsOf(box);
  const corner = spaceToPixels(columns, rows, 0, RUIN_VIEW).x;
  const pixels = new Uint8Array(w * h * 4);
  for (let row = 0; row < h; row++) {
    for (let column = 0; column < w; column++) {
      const [px, py] = [x + column + 0.5, y + row + 0.5];
      if (!pickSpots([box], px, py, RUIN_VIEW).length) continue;
      const light = pickSurfaces([box], px, py, RUIN_VIEW).length ? 255 : px < corner ? 150 : 110;
      pixels.set([light, light, light, 255], (row * w + column) * 4);
    }
  }
  return uploadRgbaTexture(`box ${columns} ${rows} ${height}`, w, h, pixels);
}

/** The pixels around a box, as a sprite. */
function boundsOf({ area: { x0, y0, x1, y1 }, bottom, top }: Box): { x: number; y: number; w: number; h: number } {
  const { x } = spaceToPixels(x0, y1, top, RUIN_VIEW);
  const { y } = spaceToPixels(x0, y0, top, RUIN_VIEW);
  return { x, y, w: spaceToPixels(x1, y0, top, RUIN_VIEW).x - x, h: spaceToPixels(x1, y1, bottom, RUIN_VIEW).y - y };
}

const boxes = new Map<string, TextureId>();
function drawBox(box: Box, tint: Color, opacity: number, depth: number): void {
  const { area: { x0, y0, x1, y1 }, bottom, top } = box;
  const size = [x1 - x0, y1 - y0, top - bottom] as const;
  const key = size.join();
  if (!boxes.has(key)) boxes.set(key, boxTexture(...size));
  drawSprite({ textureId: boxes.get(key)!, ...boundsOf(box), tint, opacity, layer: RUIN_LAYER, depth });
}

const fern = uploadRgbaTexture("fern", 7, 7,
  new Uint8Array(FERN.flatMap((row) => [...row].flatMap((dot) => [255, 255, 255, dot === "#" ? 255 : 0]))));

/** The body of an actor as it is drawn. The rules give walkers the whole tile. */
const drawnBody = (state: Hunt, who: Actor): Box => bodyAt(state.space, { ...MOVERS[who], width: 28 }, state[who]);

const actorsOf = (state: Hunt) => (Object.keys(ACTORS) as Actor[]).map((who) => drawnBody(state, who));

/**
 * The ruin with everything taken out that hides an actor or a step of the stairs. Draw it and pick from it.
 * On the ground floor the whole upper floor is out of the way, and upstairs nothing is.
 */
export function openRuin(state: Hunt, floor: Floor): Cutaway {
  const { solids } = state.space;
  if (floor === "upper") return { solids: [...solids], cut: [] };
  const steps = solids.filter(({ id }) => id.startsWith("stairs.")).map((step) => ({ ...step, bottom: step.top }));
  const open = cutaway(solids, [...actorsOf(state), ...steps], RUIN_VIEW);
  if (floor === "auto") return open;
  return {
    solids: open.solids.map((solid) => solid.id === "upper" ? { ...solid, holes: [solid.area] } : solid),
    cut: [...open.cut.filter(({ id }) => id !== "upper"), ...solids.filter(({ id }) => id === "upper").flatMap(tileParts)],
  };
}

/** The spot that is drawn at a pixel, or null beside the ruin. */
export const spotAt = (open: Cutaway, x: number, y: number): Spot | null => pickSpots(open.solids, x, y, RUIN_VIEW)[0] ?? null;

/** Something flat on a floor. */
const onFloor = (state: Hunt, { surface, gx, gy }: Spot, inset: number): Box => {
  const { x0, y0, x1, y1 } = tileArea(gx, gy);
  const z = state.space.solids.find(({ id }) => id === surface)!.top;
  return { area: { x0: x0 + inset, y0: y0 + inset, x1: x1 - inset, y1: y1 - inset }, bottom: z, top: z };
};

/** How the player looks at the hunt. */
export type Look = {
  /** From `openRuin`. Default: with everything out of the way that hides something. */
  open?: Cutaway;
  /** How much is left to see of what was taken out, from 0 to 1. Default: 0.2. */
  fade?: number;
  /** Spots to mark. The last one is where the mouse is. */
  path?: readonly Spot[];
};

export function drawHunt(
  state: Hunt, decoration: readonly DecorationLayer[], { open = openRuin(state, "auto"), fade = 0.2, path = [] }: Look = {},
): void {
  const pieces: Piece[] = [];
  const add = (box: Box, color: Color, opacity = 1) =>
    pieces.push({ ...box, draw: (depth) => drawBox(box, color, opacity, depth) });
  const stone = ({ area }: Box): Color => {
    const light = (Math.floor(area.x0 / T) + Math.floor(area.y0 / T)) % 2 ? 0.93 : 1;
    return { r: STONE.r * light, g: STONE.g * light, b: STONE.b * light, a: 1 };
  };

  for (const part of open.solids.flatMap(tileParts)) add(part, stone(part));
  if (fade > 0) for (const part of open.cut) add(part, stone(part), fade);
  for (const who of Object.keys(ACTORS) as Actor[]) add(drawnBody(state, who), ACTORS[who]);
  path.forEach((spot, i) => add(onFloor(state, spot, i === path.length - 1 ? 4 : 24), ACTORS.hero, 0.6));

  for (const { surface, gx, gy, x, y, z } of decoration.flatMap((layer) => layer.pieces)) {
    // Its floor may be broken, or taken out of the picture.
    if (!supports(open.solids.find(({ id }) => id === surface)!, tileArea(gx, gy))) continue;
    const pixel = spaceToPixels(x, y, z, RUIN_VIEW);
    pieces.push({
      area: { x0: x - 4, y0: y - 4, x1: x + 4, y1: y + 4 }, bottom: z, top: z + 14,
      draw: (depth) => drawSprite({ textureId: fern, x: pixel.x - 3.5, y: pixel.y - 6, w: 7, h: 7, tint: LEAF, layer: RUIN_LAYER, depth }),
    });
  }
  drawOrder(pieces, RUIN_VIEW).forEach((depth, i) => pieces[i].draw(depth));
}
