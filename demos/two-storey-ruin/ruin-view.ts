import { bodyAt, spaceToPixels, supports, tileArea, TILE_UNITS as T } from "../../runtime/spatial/index.ts";
import type { Area, Box, DecorationLayer } from "../../runtime/spatial/index.ts";
import { drawCircle, drawPolygon, rgb } from "../../runtime/ui/index.ts";
import { MOVERS } from "./hunt.ts";
import type { Actor, Hunt } from "./hunt.ts";
import { RUIN_VIEW } from "./ruin.ts";

const STONE = rgb(126, 132, 140);
const ACTORS = { hero: rgb(102, 222, 209), ghoul: rgb(250, 147, 132), raven: rgb(170, 140, 240) };
const LEAF = rgb(96, 170, 84);

type Color = ReturnType<typeof rgb>;
type Piece = { area: Area; z: number; draw: (layer: number) => void };

function drawBox({ area: { x0, y0, x1, y1 }, bottom, top }: Box, { r, g, b }: Color, a: number, layer: number): void {
  const face = (light: number, ...points: [x: number, y: number, z: number][]) => drawPolygon(
    points.map(([x, y, z]): [number, number] => {
      const pixel = spaceToPixels(x, y, z, RUIN_VIEW);
      return [pixel.x, pixel.y];
    }),
    { color: { r: r * light, g: g * light, b: b * light, a }, layer },
  );
  face(0.6, [x0, y1, top], [x1, y1, top], [x1, y1, bottom], [x0, y1, bottom]);
  face(0.45, [x1, y0, top], [x1, y1, top], [x1, y1, bottom], [x1, y0, bottom]);
  face(1, [x0, y0, top], [x1, y0, top], [x1, y1, top], [x0, y1, top]);
}

/**
 * Draw the hunt from the same space that its rules use. What reaches far above the hero's head is see-through.
 *
 * Everything is cut into tiles and drawn from the back row to the front, lowest first. That is enough
 * for this level. Sorting in general is https://github.com/jsvd/arcane/issues/32.
 */
export function drawHunt(state: Hunt, decoration: readonly DecorationLayer[]): void {
  const { space } = state;
  const head = bodyAt(space, MOVERS.hero, state.hero).top;
  const pieces: Piece[] = [];

  for (const solid of space.solids) {
    const { area, bottom, top } = solid;
    for (let y0 = area.y0; y0 < area.y1; y0 += T) {
      for (let x0 = area.x0; x0 < area.x1; x0 += T) {
        const part = { x0, y0, x1: Math.min(x0 + T, area.x1), y1: Math.min(y0 + T, area.y1) };
        if (!supports(solid, part)) continue;
        const shade = (x0 + y0) / T % 2 ? 0.94 : 1;
        const color = { r: STONE.r * shade, g: STONE.g * shade, b: STONE.b * shade, a: 1 };
        pieces.push({
          area: part, z: bottom,
          draw: (layer) => drawBox({ area: part, bottom, top }, color, top > head + T ? 0.25 : 1, layer),
        });
      }
    }
  }
  for (const { surface, gx, gy, x, y, z } of decoration.flatMap((layer) => layer.pieces)) {
    const area = tileArea(gx, gy);
    // Its floor may have been broken since the level was compiled.
    if (z >= head || !supports(space.solids.find(({ id }) => id === surface)!, area)) continue;
    const pixel = spaceToPixels(x, y, z, RUIN_VIEW);
    pieces.push({ area, z, draw: (layer) => drawCircle(pixel.x, pixel.y - 2, 3, { color: LEAF, layer }) });
  }
  for (const who of Object.keys(ACTORS) as Actor[]) {
    const body = bodyAt(space, { ...MOVERS[who], width: 28 }, state[who]);
    pieces.push({ area: body.area, z: body.bottom, draw: (layer) => drawBox(body, ACTORS[who], body.bottom >= head ? 0.5 : 1, layer) });
  }

  const row = ({ area }: Piece) => Math.floor(area.x0 / T) + Math.floor(area.y0 / T);
  pieces.sort((a, b) => row(a) - row(b) || a.z - b.z).forEach((piece, layer) => piece.draw(layer));
}
