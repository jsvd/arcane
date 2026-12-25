/** Mist on the ground floor of the gatehouse. Only a picture: no rule knows of it. */
import { drawMist, getDeltaTime } from "../../runtime/rendering/index.ts";
import type { MistMover } from "../../runtime/rendering/index.ts";
import { TILE_UNITS as T } from "../../runtime/spatial/index.ts";
import type { Volume } from "../../runtime/spatial/index.ts";
import type { Encounter } from "./encounter.ts";
import { VIEW } from "./encounter-view.ts";

/** The whole floor. The gate in the south and the open sides let it thin out. */
const AREA = { x0: 0, y0: 0, x1: 5 * T, y1: 5 * T };
/** Units that somebody covers in a second here. The rules move them a tile at once, and that would leave no trail. */
const PACE = 420;
/** Where the mist believes that everybody is. */
let places: ReadonlyMap<string, { x: number; y: number }> = new Map();

/** Draw it around these bodies, over what is on `layer`. */
export function drawGroundMist({ space }: Encounter, bodies: readonly Volume[], layer: number): void {
  const step = PACE * getDeltaTime();
  const movers = bodies.filter(({ bottom }) => bottom < T / 2).map(({ id, area: { x0, y0, x1, y1 } }): MistMover => {
    const to = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, from = places.get(id) ?? to;
    const left = Math.hypot(to.x - from.x, to.y - from.y);
    // Whoever is further than a step away did not walk: another game began, or they fell
    const part = left > step && left < 1.5 * T ? step / left : 1;
    // The bat flies above the floor and is small
    return { id, x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part, ...(id === "bat" && { radius: 13, push: 0.55 }) };
  });
  places = new Map(movers.map(({ id, x, y }) => [id, { x, y }]));
  drawMist({ view: VIEW, area: AREA, solids: space.solids, movers, layer });
}
