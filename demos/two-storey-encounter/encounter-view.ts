/** Draws the encounter from the space in its state, and finds what a pixel shows. Nothing here changes the game. */
import { drawSprite, lightSpace, uploadRgbaTexture } from "../../runtime/rendering/index.ts";
import type { SpaceLight, SpaceLightReport } from "../../runtime/rendering/index.ts";
import {
  bodyAt, cutaway, drawOrder, pickSpots, spaceToPixels, supports, tileArea, tileParts, TILE_UNITS as T,
} from "../../runtime/spatial/index.ts";
import type { Area, Box, Cutaway, Spot, Volume } from "../../runtime/spatial/index.ts";
import { rgb } from "../../runtime/ui/index.ts";
import { drawBox } from "../two-storey-ruin/box-sprites.ts";
import type { Color } from "../two-storey-ruin/box-sprites.ts";
import { RUIN_VIEW as VIEW } from "../two-storey-ruin/ruin.ts";
import { drawFigure } from "./art.ts";
import type { Figure } from "./art.ts";
import { MOVERS } from "./encounter.ts";
import type { Actor, Encounter } from "./encounter.ts";
import { drawGroundMist } from "./ground-mist.ts";
import { gatehouse } from "./level.ts";

export { VIEW };
/** What the player wants to see: what matters, or one floor. */
export type Floor = "auto" | "ground" | "upper";
/** How shadows are made, or `off` for a building that is equally bright everywhere. Rules never see it. */
export type Light = "rays" | "floors" | "off";
type Piece = Box & { draw: (depth: number) => void };

/** Everything of the building is on this layer. Only the depth orders it. */
const LAYER = 0;
const STONE = rgb(202, 205, 210);
const IRON = rgb(233, 212, 162);
const DARK = rgb(120, 115, 125);
const MARK = rgb(170, 240, 234);
const LEAF = rgb(165, 213, 155);
const FERN = ["#..#..#", ".#.#.#.", "..###..", "#..#..#", ".#.#.#.", "..###..", "...#..."];
const fern = uploadRgbaTexture("gatehouse fern", 7, 7,
  new Uint8Array(FERN.flatMap((row) => [...row].flatMap((dot) => [255, 255, 255, dot === "#" ? 255 : 0]))));

/**
 * One lamp hangs upstairs beside the guard's post, one downstairs beside the gate. That one is close under the ceiling:
 * right over the head of the hero it would put the whole floor into his shadow.
 */
const LAMPS: readonly SpaceLight[] = [
  { x: 40, y: 168, z: 300, radius: 640, r: 1, g: 0.75, b: 0.5, intensity: 2.6 },
  { x: 224, y: 300, z: 168, radius: 480, r: 0.6, g: 0.78, b: 1, intensity: 4.4 },
];
const AMBIENT = { r: 0.16, g: 0.17, b: 0.24 };

/** Steps can hide someone too. They stay half visible and can be clicked, because the player has to walk on them. */
const isStep = ({ id }: Volume): boolean => id.startsWith("stairs.");
export const topOf = (state: Encounter, surface: string): number => state.space.solids.find(({ id }) => id === surface)!.top;
const alive = (state: Encounter) => (Object.keys(MOVERS) as Actor[]).filter((who) => state[who].hp > 0);
/** The body of an actor as it is drawn: thinner than its tile, and flat on the floor when it is dazed. */
const drawnBody = (state: Encounter, who: Actor): Volume => {
  const height = who === "guard" && state.guard.dazed ? 32 : MOVERS[who].height;
  return { id: who, ...bodyAt(state.space, { ...MOVERS[who], height, width: 28 }, state[who].at) };
};

/** Something flat on a floor, `inset` units from the edges of its tile. */
function onFloor(state: Encounter, { surface, gx, gy }: Spot, inset: number): Box {
  const { x0, y0, x1, y1 } = tileArea(gx, gy);
  const z = topOf(state, surface);
  return { area: { x0: x0 + inset, y0: y0 + inset, x1: x1 - inset, y1: y1 - inset }, bottom: z, top: z };
}

/**
 * The building with everything taken out that hides someone, the key or a step. Draw it and pick from it.
 * Upstairs the floor stays whole over the steps, because the player walks on it.
 */
export function openView(state: Encounter, floor: Floor): Cutaway {
  // The east wall stands in front of the last column, so it is always faded
  const isWall = ({ id }: Volume) => id === "east-wall";
  const solids = state.space.solids.filter((solid) => !isWall(solid));
  const wall = state.space.solids.filter(isWall).flatMap(tileParts);
  if (floor === "upper") return { solids, cut: wall };
  const show: Box[] = [
    ...alive(state).map((who) => drawnBody(state, who)),
    ...(state.hero.at.surface === "upper" ? [] : solids.filter(isStep).map((step) => ({ ...step, bottom: step.top }))),
    ...(typeof state.key === "object" ? [onFloor(state, state.key, 16)] : []),
  ];
  const open = cutaway(solids, show, VIEW, [drawnBody(state, "hero")]);
  if (floor === "auto") return { solids: open.solids, cut: [...open.cut, ...wall] };
  return {
    solids: open.solids.map((solid) => solid.id === "upper" ? { ...solid, holes: [solid.area] } : solid),
    cut: [...open.cut.filter(({ id }) => id !== "upper"), ...solids.filter(({ id }) => id === "upper").flatMap(tileParts), ...wall],
  };
}

/**
 * What is drawn at a pixel: an actor by name, or the spot. An actor behind a faded step comes before the step.
 * Clicks go through other faded parts. But if nothing is behind the upper floor, as at the head of the stairs, they hit it.
 */
export function pointedAt(state: Encounter, { solids, cut }: Cutaway, x: number, y: number): Actor | Spot | null {
  const bodies = alive(state).map((who) => drawnBody(state, who));
  const actor = pickSpots([...solids, ...bodies], x, y, VIEW)[0]?.surface;
  if (actor && actor in MOVERS) return actor as Actor;
  return pickSpots([...solids, ...cut.filter(isStep)], x, y, VIEW)[0] ?? pickSpots(cut.filter(({ id }) => id === "upper"), x, y, VIEW)[0] ?? null;
}

const stone = ({ area }: Box): Color => {
  const shade = (Math.floor(area.x0 / T) + Math.floor(area.y0 / T)) % 2 ? 0.967 : 1;
  return { r: STONE.r * shade, g: STONE.g * shade, b: STONE.b * shade, a: 1 };
};

/** Draw the encounter. The answer says what the light uses, or is null without any. */
export function drawEncounter(
  state: Encounter, { floor = "auto", path = [], light = "off", mist = false }: { floor?: Floor; path?: readonly Spot[]; light?: Light; mist?: boolean } = {},
): SpaceLightReport | null {
  const { places, decoration } = gatehouse;
  const open = openView(state, floor);
  const pieces: Piece[] = [];
  const add = (box: Box, tint: Color, look: { opacity?: number; gaps?: boolean } = {}) =>
    pieces.push({ ...box, draw: (depth) => drawBox(box, { tint, layer: LAYER, depth, ...look }) });
  /** A figure that stands in a box, and things that it holds. */
  const stand = (box: Box, figures: [name: Figure, dx: number, dy: number][]) => {
    const { x0, y0, x1, y1 } = box.area;
    const { x, y } = spaceToPixels((x0 + x1) / 2, (y0 + y1) / 2, box.bottom, VIEW);
    pieces.push({ ...box, draw: (depth) => figures.forEach(([name, dx, dy]) => drawFigure(name, x + dx, y + 3 + dy, { layer: LAYER, depth, inSpace: { ...box, upright: true } })) });
  };

  for (const part of open.solids.flatMap(tileParts)) add(part, stone(part));
  for (const part of open.cut) add(part, stone(part), { opacity: isStep(part) ? 0.5 : 0.2 });

  // The gate in the south wall. It goes up when the hero leaves.
  const { x0, x1, y1 } = tileArea(places.gate.gx, places.gate.gy);
  const lifted = state.phase === "escaped" ? 80 : 0;
  const post = (x: number): Area => ({ x0: x, y0: y1, x1: x + 8, y1: y1 + 8 });
  add({ area: post(x0 - 8), bottom: -16, top: 144 }, stone({ area: post(x0), bottom: 0, top: 0 }));
  add({ area: post(x1), bottom: -16, top: 144 }, stone({ area: post(x1), bottom: 0, top: 0 }));
  add({ area: { x0, y0: y1, x1, y1: y1 + 8 }, bottom: lifted, top: 128 }, IRON, { gaps: true });

  if (supports(open.solids.find(({ id }) => id === "upper")!, tileArea(places.crack.gx, places.crack.gy))) {
    const { area: { x0, y0 }, top } = onFloor(state, places.crack, 0);
    for (const [x, y, w, h] of [[8, 28, 20, 4], [28, 12, 4, 20], [28, 28, 4, 24], [32, 40, 20, 4], [32, 16, 16, 4], [16, 32, 4, 16]]) {
      add({ area: { x0: x0 + x, y0: y0 + y, x1: x0 + x + w, y1: y0 + y + h }, bottom: top, top }, DARK);
    }
  }

  const { hero, guard, bat, key } = state;
  if (bat.hp > 0) stand(drawnBody(state, "bat"), [["bat", 0, bat.rest ? -4 : -10]]);
  if (hero.hp > 0) {
    stand(drawnBody(state, "hero"), [
      ["hero", 0, 0],
      ...(hero.equipment.hand ? [["sword", 13, -14]] as [Figure, number, number][] : []),
      ...(hero.equipment.arm ? [["shield", -8, -10]] as [Figure, number, number][] : []),
      ...(key === "hero" ? [["key", 0, -46]] as [Figure, number, number][] : []),
    ]);
  }
  if (guard.hp > 0) {
    stand(drawnBody(state, "guard"), [
      [guard.dazed ? "fallen" : "guard", 0, 0],
      ...(guard.dazed ? [["stars", 0, -14]] as [Figure, number, number][] : []),
      ...(key === "guard" ? [["key", 0, guard.dazed ? -26 : -50]] as [Figure, number, number][] : []),
    ]);
  } else stand({ ...onFloor(state, guard.at, 16), top: topOf(state, guard.at.surface) + 8 }, [["fallen", 0, 0]]);
  if (typeof key === "object") stand({ ...onFloor(state, key, 24), top: topOf(state, key.surface) + 16 }, [["key", 0, -2]]);

  path.forEach((spot, i) => add(onFloor(state, spot, i === path.length - 1 ? 4 : 24), MARK, { opacity: 0.6 }));
  for (const { surface, gx, gy, x, y, z } of decoration.flatMap((layer) => layer.pieces)) {
    // Its floor may be broken, or taken out of the picture.
    if (!supports(open.solids.find(({ id }) => id === surface)!, tileArea(gx, gy))) continue;
    const pixel = spaceToPixels(x, y, z, VIEW);
    const box: Box = { area: { x0: x - 4, y0: y - 4, x1: x + 4, y1: y + 4 }, bottom: z, top: z + 14 };
    const inSpace = { ...box, upright: true };
    pieces.push({
      ...box, draw: (depth) => drawSprite({ textureId: fern, x: pixel.x - 3.5, y: pixel.y - 6, w: 7, h: 7, tint: LEAF, layer: LAYER, depth, inSpace }),
    });
  }
  drawOrder(pieces, VIEW).forEach((depth, i) => pieces[i].draw(depth));

  const bodies = alive(state).map((who) => drawnBody(state, who));
  if (mist) drawGroundMist(state, bodies, LAYER);
  // The whole building, not what is left of it in the picture. A roof that was taken out still keeps the light off.
  return light === "off" ? null : lightSpace({
    solids: [...state.space.solids, ...bodies], view: VIEW, lights: LAMPS, ambient: AMBIENT, shadows: light,
  });
}
