import { TILE_UNITS as T, tileArea } from "../../runtime/spatial/index.ts";
import type { IsoView, Space } from "../../runtime/spatial/index.ts";

/** How the ruin is drawn. A tile width of height is 32 pixels. */
export const RUIN_VIEW: IsoView = { tileW: 64, tileH: 32, tileZ: 32 };

/**
 * A 5 by 5 ruin with two floors, for tests of everything that uses height.
 *
 * ```
 *  upper, z = 192   ground, z = 0        x runs right (east), y runs down (south)
 *  . . . . .        . . . . .
 *  . . . . o        . . w . 3            o  hole
 *  . . . . o        . . w . 2            w  low wall on the west edge of the tile, 48 high
 *  . . . o o        . . . . 1            1  step, 48 high. 2 and 3 are 96 and 144 high
 *  . . . . .        . . . . .
 * ```
 *
 * The stairs lead north along the east wall, from ground tile (4, 4) to upper tile (4, 0).
 */
export const ruin: Space = {
  solids: [
    { id: "ground", area: tileArea(0, 0, 5, 5), bottom: -T / 4, top: 0 },
    {
      id: "upper", area: tileArea(0, 0, 5, 5), bottom: 3 * T - T / 4, top: 3 * T,
      // The stairwell and the broken part. Every step is open above, so an actor
      // that fits under the floor can also move between steps without hitting it.
      holes: [tileArea(4, 1, 1, 3), tileArea(3, 3)],
    },
    { id: "stairs.1", area: tileArea(4, 3), bottom: 0, top: 3 * T / 4 },
    { id: "stairs.2", area: tileArea(4, 2), bottom: 0, top: 6 * T / 4 },
    { id: "stairs.3", area: tileArea(4, 1), bottom: 0, top: 9 * T / 4 },
    { id: "east-wall", area: { x0: 5 * T, y0: 0, x1: 5 * T + T / 4, y1: 5 * T }, bottom: -T / 4, top: 4 * T },
    { id: "low-wall", area: { x0: 2 * T, y0: T, x1: 2 * T + T / 4, y1: 3 * T }, bottom: 0, top: 3 * T / 4 },
  ],
  connections: [
    {
      id: "stairs",
      kind: "stairs",
      path: [
        { surface: "ground", area: tileArea(4, 4) },
        { surface: "stairs.1", area: tileArea(4, 3) },
        { surface: "stairs.2", area: tileArea(4, 2) },
        { surface: "stairs.3", area: tileArea(4, 1) },
        { surface: "upper", area: tileArea(4, 0) },
      ],
    },
  ],
};
