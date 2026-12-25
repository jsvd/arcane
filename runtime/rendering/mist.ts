import { checkLayer, frameInput, layMist } from "../host/frame.ts";
import type { Mist, Rgb } from "../host/types.ts";
import { _refuseEffectInRule } from "../sim/rule-scope.ts";
import { spaceToPixels } from "../spatial/iso-view.ts";
import { _cutOut } from "../spatial/query.ts";
import type { Area, IsoView, Volume } from "../spatial/types.ts";

/** Somebody who walks through mist. */
export type MistMover = Readonly<{
  /** The same in every frame. The mist finds out from it how fast someone goes. */
  id: string;
  /** Where they are drawn, in units of space. */
  x: number;
  y: number;
  /** Units around them in which the mist opens. Default: 21, for a figure on one tile. */
  radius?: number;
  /** How much of the air goes along, from 0 to 1. Less for what is small, or flies. Default: 1. */
  push?: number;
}>;

/** Air that comes out of the floor and blows the mist away, for as long as it is in the list. */
export type MistGust = Readonly<{ x: number; y: number; /** Default: 34 units. */ radius?: number; /** Default: 16. */ power?: number }>;

/** Settings of {@link drawMist}. */
export type MistOptions = Readonly<{
  /** How the space is drawn. */
  view: IsoView;
  /** Where the mist lies, in units of space. It gets thinner towards the edges. */
  area: Area;
  /** The height that it lies on. Default: 0. */
  floor?: number;
  /** How high the highest billows are, in units. Default: 52, about half of a figure. */
  height?: number;
  /** What air flows around: the solids of a space. Only those that stand on the floor of the mist count. Default: none. */
  solids?: readonly Volume[];
  movers?: readonly MistMover[];
  gusts?: readonly MistGust[];
  /** It goes over what is drawn on this layer and those below. Default: 0. */
  layer?: number;
  /** How much it hides. 0 is nothing. Default: 1. */
  thickness?: number;
  /** Light that it gives back, not a color of a picture. Default: a cool white. */
  color?: Rgb;
}>;

/** Seconds of a step. The air moves in steps of one length, whatever the display does. */
const STEP = 1 / 60;
/** Steps in one frame at most, so that a slow device gets slow mist and not a slower one still. */
const MOST_STEPS = 3;
/** Steps after which a way back starts again. The other one covers for it. */
const MEMORY = 300;
/** Units of a cell, unless the area is too large for that many. */
const CELL = 8 / 3;
const MOST_CELLS = 256;
/** As in core/src/renderer/shaders/mist_air.wgsl. */
const MAX_MOVERS = 32;
const MAX_GUSTS = 4;
/** Units a second. Whoever is faster was put somewhere else. */
const FASTEST = 1000;
/** Logical pixels of the screen for a dot of the mist, about. */
const DOT = 3;
/** Dots along each side at most. */
const MOST_DOTS = 1024;
const COOL_WHITE: Rgb = { r: 0.86, g: 0.9, b: 1 };

/** What the air did until now. The host has the air itself. */
type Air = {
  key: string; cells: readonly [number, number]; cell: number; steps: number;
  /** Time that was not enough for a step. */
  waiting: number;
  /** Where movers were in the last step. */
  places: ReadonlyMap<string, { x: number; y: number }>;
  walls: Uint8Array; wallsKey: string;
};
let air: Air | null = null;
let warned = false;

/**
 * Lay mist over a part of the floor in this frame. It opens before whoever walks through it, closes behind them within a
 * few seconds and flows around walls. Without this call nothing is paid.
 *
 * Sprites that say where they are with `inSpace` hide the mist behind them, wall or figure, by their pixels. Other
 * sprites do not, and neither do those in `withMask()`. Mist in front of an upright figure is half as thick, so that
 * it stays visible. It takes the light of `lightSpace()` with its shadows, or else the ambient light.
 *
 * This is only a picture, and not the same in every run, because it follows the time that frames take. Whether a guard
 * sees the hero through it is for a rule to say.
 *
 * A frame has one mist, in the window. It takes 32 movers and 4 gusts, and more are left out, which the console says once.
 * The air is worked out for the whole area, seen or not, so give it a room and not a world. Up to 10 tiles along a side it
 * is as fine as it gets.
 *
 * @example
 * drawMist({ view, area: tileArea(1, 1, 8, 6), solids: space.solids, movers: [{ id: "hero", x: hero.x, y: hero.y }] });
 */
export function drawMist(options: MistOptions): void {
  _refuseEffectInRule("drawMist");
  const { view, area, floor = 0, height = 52, solids = [], movers = [], gusts = [], layer = 0, thickness = 1, color = COOL_WHITE } = options;
  const size = { x: area.x1 - area.x0, y: area.y1 - area.y0 };
  if (!(size.x > 0 && size.y > 0 && height > 0)) throw new Error(`Mist needs an area and a height, not ${size.x} by ${size.y} by ${height}`);
  checkLayer(layer);
  const ids = new Set(movers.map(({ id }) => id));
  if (ids.size < movers.length) throw new Error("Two movers in mist have the same id");
  if ((movers.length > MAX_MOVERS || gusts.length > MAX_GUSTS) && !warned) {
    warned = true;
    console.warn(`[arcane] drawMist() takes ${MAX_MOVERS} movers and ${MAX_GUSTS} gusts. The others are left out`);
  }
  const { dt, viewport } = frameInput();
  // Worked out when the frame is shown, because the camera can still move. A frame that nobody sees moves no air
  layMist((camera, ambient) => {
    const used = airOf(area, size, floor);
    const walls = wallsOf(solids, floor, height);
    const wallsKey = walls.map(({ x0, y0, x1, y1 }) => `${x0} ${y0} ${x1} ${y1}`).join();
    const fresh = used !== air;
    if (used.wallsKey !== wallsKey) Object.assign(used, { wallsKey, walls: wallCells(walls, area, used) });
    air = used;
    const steps = stepsOf(used, dt, area, size, movers.slice(0, MAX_MOVERS), gusts.slice(0, MAX_GUSTS));
    const picture = pictureOf(view, area, floor, height, camera, viewport);
    return {
      layer, fresh, cells: used.cells, walls: used.walls, steps, dots: picture.dots,
      look: pictureNumbers(picture, { area, floor, height, thickness, color }, used),
      view: { tileW: view.tileW, tileH: view.tileH, tileZ: view.tileZ }, ambient,
    };
  });
}

type Size = { x: number; y: number };

/** The air of the frame before, or new air for another area. */
function airOf({ x0, y0 }: Area, size: Size, floor: number): Air {
  const key = [x0, y0, size.x, size.y, floor].join();
  if (air?.key === key) return air;
  const cell = Math.max(CELL, size.x / MOST_CELLS, size.y / MOST_CELLS);
  const cells = [Math.ceil(size.x / cell - 1e-6), Math.ceil(size.y / cell - 1e-6)] as const;
  return { key, cells, cell, steps: 0, waiting: 0, places: new Map(), walls: new Uint8Array(cells[0] * cells[1]), wallsKey: "" };
}

/** Let time go on, and give the numbers of each step that fits into it. */
function stepsOf(own: Air, dt: number, { x0, y0 }: Area, size: Size, movers: readonly MistMover[], gusts: readonly MistGust[]): Float32Array[] {
  // The first picture needs a step. Rounding must not make a display of 60 frames wait for one that is due
  const time = Math.min(own.steps ? own.waiting + dt : STEP, MOST_STEPS * STEP) + STEP / 1000;
  const count = Math.floor(time / STEP);
  own.waiting = Math.max(time - count * STEP - STEP / 1000, 0);
  if (!count) return [];
  const blowing = gusts.map(({ x, y, radius = 34, power = 16 }) => ({ x: x - x0, y: y - y0, radius, power }));
  const ways = movers.map(({ id, x, y, radius = 21, push = 1 }) => {
    const before = own.places.get(id) ?? { x, y };
    const jumped = Math.hypot(x - before.x, y - before.y) > FASTEST * count * STEP;
    return { x, y, from: jumped ? { x, y } : before, radius, push };
  });
  own.places = new Map(movers.map(({ id, x, y }) => [id, { x, y }]));
  return Array.from({ length: count }, (_, i) => {
    own.steps++;
    const part = (i + 1) / count;
    return stepNumbers(own, size, ways.map(({ x, y, from, radius, push }) => ({
      x: from.x + (x - from.x) * part - x0, y: from.y + (y - from.y) * part - y0,
      vx: (x - from.x) / (count * STEP), vy: (y - from.y) / (count * STEP), radius, push,
    })), blowing);
  });
}

/** What stands in the mist, at a quarter of its height. A step or a carpet does not stop air. */
const wallsOf = (solids: readonly Volume[], floor: number, height: number): Area[] =>
  solids.filter(({ bottom, top }) => bottom < floor + height / 4 && top > floor + height / 4)
    .flatMap(({ area, holes = [] }) => holes.reduce<Area[]>((areas, hole) => areas.flatMap((part) => _cutOut(part, hole)), [area]));

/** 255 for each cell whose middle lies in a wall. */
function wallCells(walls: readonly Area[], { x0, y0 }: Area, { cells: [w, h], cell }: Air): Uint8Array {
  const found = new Uint8Array(w * h);
  const first = (at: number, most: number) => Math.min(Math.max(Math.ceil(at / cell - 0.5), 0), most);
  for (const wall of walls) {
    for (let y = first(wall.y0 - y0, h); y < first(wall.y1 - y0, h); y++) {
      found.fill(255, y * w + first(wall.x0 - x0, w), y * w + first(wall.x1 - x0, w));
    }
  }
  return found;
}

type Moving = { x: number; y: number; vx: number; vy: number; radius: number; push: number };

/** `AirStep` of mist_air.wgsl. */
function stepNumbers({ cell, steps }: Air, size: Size, movers: readonly Moving[], gusts: readonly Required<MistGust>[]): Float32Array {
  const numbers = new Float32Array(12 + MAX_MOVERS * 8 + MAX_GUSTS * 4);
  const restarts = (shift: number) => (steps + shift) % MEMORY === 0 ? 1 : 0;
  numbers.set([cell, STEP, steps * STEP, 0, restarts(0), restarts(MEMORY / 2), size.x, size.y]);
  new Uint32Array(numbers.buffer).set([movers.length, gusts.length], 8);
  movers.forEach(({ x, y, vx, vy, radius, push }, i) => numbers.set([x, y, vx, vy, radius, push], 12 + i * 8));
  gusts.forEach(({ x, y, radius, power }, i) => numbers.set([x, y, radius, power], 12 + MAX_MOVERS * 8 + i * 4));
  return numbers;
}

type Picture = { x: number; y: number; dot: number; dots: [number, number] };

/** The part of the view that the mist can cover, in dots that stay where they are when the camera moves. */
function pictureOf(
  view: IsoView, { x0, y0, x1, y1 }: Area, floor: number, height: number,
  camera: { x: number; y: number; zoom: number }, viewport: { width: number; height: number },
): Picture {
  const [left, right] = [spaceToPixels(x0, y1, 0, view).x, spaceToPixels(x1, y0, 0, view).x];
  const [top, bottom] = [spaceToPixels(x0, y0, floor + height, view).y, spaceToPixels(x1, y1, floor, view).y];
  const low = { x: Math.max(left, camera.x), y: Math.max(top, camera.y) };
  const high = { x: Math.min(right, camera.x + viewport.width / camera.zoom), y: Math.min(bottom, camera.y + viewport.height / camera.zoom) };
  if (high.x <= low.x || high.y <= low.y) return { x: 0, y: 0, dot: 1, dots: [0, 0] };
  // A power of two, so that zooming seldom changes the dots
  const least = Math.max(high.x - low.x, high.y - low.y) / (MOST_DOTS - 3);
  let dot = 2 ** Math.round(Math.log2(DOT / camera.zoom));
  while (dot < least) dot *= 2;
  // One more on each side, for the smooth way between two
  const from = (at: number) => Math.floor(at / dot) - 1;
  const count = (a: number, b: number) => Math.ceil(b / dot) + 1 - from(a);
  return { x: from(low.x) * dot, y: from(low.y) * dot, dot, dots: [count(low.x, high.x), count(low.y, high.y)] };
}

/** `MistLook` of mist.wgsl. */
function pictureNumbers(
  { x, y, dot, dots }: Picture,
  { area, floor, height, thickness, color }: { area: Area; floor: number; height: number; thickness: number; color: Rgb },
  { cells, cell, steps }: Air,
): Mist["look"] {
  /** A way back counts nothing when it has just started and when it is about to. */
  const part = (shift: number) => 1 - Math.abs((steps + shift) % MEMORY / MEMORY * 2 - 1);
  return new Float32Array([
    x, y, dot, floor, ...dots, height, thickness,
    area.x0, area.y0, area.x1 - area.x0, area.y1 - area.y0, cells[0] * cell, cells[1] * cell, part(0), part(MEMORY / 2),
    color.r, color.g, color.b, 0,
  ]);
}

/** @internal Forget the air, and warn again (for tests). */
export function _resetMist(): void {
  air = null;
  warned = false;
}
