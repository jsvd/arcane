import { pixelsToSpace } from "./iso-view.ts";
import type { Spot } from "./movement.ts";
import { _byId, _covers, _cutOut, _inside, _overlap } from "./query.ts";
import { tileArea } from "./space.ts";
import { TILE_UNITS } from "./types.ts";
import type { Box, IsoView, Volume } from "./types.ts";

/**
 * A volume in pieces that have no holes and are each within one tile. They keep its ID and other fields.
 *
 * A sprite has one depth for all its pixels, so a floor or a long wall has to be drawn in pieces.
 */
export function tileParts<V extends Volume>(volume: V): V[] {
  const { area, holes = [] } = volume;
  const parts: V[] = [];
  for (let gy = Math.floor(area.y0 / TILE_UNITS); gy * TILE_UNITS < area.y1; gy++) {
    for (let gx = Math.floor(area.x0 / TILE_UNITS); gx * TILE_UNITS < area.x1; gx++) {
      const inTile = _overlap(area, tileArea(gx, gy))!;
      const left = holes.reduce((areas, hole) => areas.flatMap((part) => _cutOut(part, hole)), [inTile]);
      parts.push(...left.map((part) => ({ ...volume, area: part, holes: undefined })));
    }
  }
  return parts;
}

/**
 * Above 0 if `a` can hide a part of `b`, below 0 if `b` can hide a part of `a`, and 0 if no pixel shows both.
 *
 * The viewer looks along the direction (-1, -1, -tileH / tileZ). A pixel shows both boxes if a point of `b`
 * plus `s` times the opposite direction is in `a`. Each axis allows a range of `s`. Boxes that share no space
 * have only positive or only negative ones in common.
 */
function facing(a: Box, b: Box, { tileH, tileZ }: IsoView): number {
  const low = Math.max(
    (a.area.x0 - b.area.x1) * tileH, (a.area.y0 - b.area.y1) * tileH, (a.bottom - b.top) * tileZ);
  const high = Math.min(
    (a.area.x1 - b.area.x0) * tileH, (a.area.y1 - b.area.y0) * tileH, (a.top - b.bottom) * tileZ);
  return low < high ? low + high : 0;
}

/**
 * A number for each box, from 0 up. What is nearer to the viewer has a greater one. Use them as the `depth` of
 * sprites, or as layers of shapes. The camera plays no part, so the order stays when it moves or zooms.
 *
 * Give it everything that can hide something else: the {@link tileParts} of solids, actors and props. The box of an
 * actor stands on its feet and is as high as its sprite. For boxes that share space, their middles decide.
 *
 * @example
 * const things = [...space.solids.flatMap(tileParts), hero, tree];
 * const depths = drawOrder(things, view);
 * things.forEach((thing, i) => drawThing(thing, { layer: 1, depth: depths[i] }));
 */
export function drawOrder(boxes: readonly Box[], view: IsoView): number[] {
  // Only boxes whose columns of pixels overlap are compared, so go from left to right.
  const columns = boxes
    .map(({ area }, i) => ({ i, left: area.x0 - area.y1, right: area.x1 - area.y0 }))
    .sort((a, b) => a.left - b.left);
  const behind: number[][] = boxes.map(() => []);
  const open: typeof columns = [];
  for (const column of columns) {
    let kept = 0;
    for (const other of open) {
      if (other.right <= column.left) continue;
      open[kept++] = other;
      const side = facing(boxes[column.i], boxes[other.i], view);
      if (side > 0) behind[column.i].push(other.i);
      if (side < 0) behind[other.i].push(column.i);
    }
    open.length = kept;
    open.push(column);
  }

  const order: number[] = boxes.map(() => -1);
  const started = new Set<number>();
  let next = 0;
  function place(i: number): void {
    // Also ends where boxes hide each other in a circle.
    if (started.has(i)) return;
    started.add(i);
    behind[i].forEach(place);
    order[i] = next++;
  }
  boxes.forEach((_, i) => place(i));
  return order;
}

/** A level that was opened to show something. See {@link cutaway}. */
export type Cutaway<V extends Volume = Volume> = Readonly<{
  /** The solids with a hole for each part that was taken out. Draw them, and pick from them. */
  solids: V[];
  /** The parts that were taken out. Draw them faded, or not at all. */
  cut: V[];
}>;

/**
 * Take out every part of the solids that hides some of the given boxes, such as the roof above the hero and the wall
 * in front. A part is what {@link tileParts} makes. Where nothing is hidden, the solids stay as they are.
 *
 * This is only for the view. Rules keep using the whole space.
 *
 * @param keepUnder - Who has to stand on something, such as the hero. The parts under their feet stay, whatever they hide.
 *
 * @example
 * const { solids, cut } = cutaway(space.solids, [heroBody], view);
 * const [clicked] = pickSpots(solids, mouse.x, mouse.y, view); // What is cut away is clicked through.
 */
export function cutaway<V extends Volume>(
  solids: readonly V[], show: readonly Box[], view: IsoView, keepUnder: readonly Box[] = [],
): Cutaway<V> {
  const cut: V[] = [];
  return {
    cut,
    solids: solids.map((solid) => {
      const parts = tileParts(solid).filter((part) => show.some((box) => facing(part, box, view) > 0) &&
        !keepUnder.some(({ area, bottom }) => part.top === bottom && _overlap(part.area, area)));
      cut.push(...parts);
      return parts.length ? { ...solid, holes: [...solid.holes ?? [], ...parts.map(({ area }) => area)] } : solid;
    }),
  };
}

/**
 * What is drawn at a pixel, nearest to the viewer first, as spots for `stepProblem` and `findSpacePath`.
 * Sides count too: a click on the edge of a floor gives that floor, and the tile that the edge belongs to.
 *
 * Take the first for what the player sees. For a floor that the player chose, look for its ID in the list.
 * Whether an actor can stand there is for `spotProblem` to say.
 *
 * @example
 * const spots = pickSpots(space.solids, mouse.x, mouse.y, view);
 * const target = floor ? spots.find(({ surface }) => surface === floor) : spots[0];
 */
export function pickSpots(volumes: readonly Volume[], px: number, py: number, view: IsoView): Spot[] {
  return volumes
    .flatMap((volume) => {
      const found = lookInto(volume, px, py, view);
      return found ? [{ ...found, volume }] : [];
    })
    .sort((a, b) => b.z - a.z || _byId(a.volume, b.volume))
    .map(({ volume, x, y }) => ({ surface: volume.id, gx: Math.floor(x / TILE_UNITS), gy: Math.floor(y / TILE_UNITS) }));
}

/** The first point of a volume behind a pixel. It goes down and back from the height of the top, one unit at a time. */
function lookInto(volume: Volume, px: number, py: number, view: IsoView): { x: number; y: number; z: number } | null {
  const { area, holes = [], bottom, top } = volume;
  const start = pixelsToSpace(px, py, top, view);
  let back = Math.max(0, start.x - area.x1 + 1, start.y - area.y1 + 1);
  for (;;) {
    const [x, y] = [start.x - back, start.y - back];
    const z = top - back * view.tileH / view.tileZ;
    if (z < bottom || x < area.x0 || y < area.y0) return null;
    if (_covers(volume, x, y)) return { x, y, z };
    // In a hole. Its sides facing the viewer are where it ends.
    const hole = holes.find((each) => _inside(each, x, y))!;
    back += Math.min(x - hole.x0, y - hole.y0) + 1;
  }
}
