import { compileLevel, TILE_UNITS as T } from "../../runtime/spatial/index.ts";
import type { IsoView, LevelSource, Space } from "../../runtime/spatial/index.ts";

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
export const ruinSource = {
  legend: { ".": "floor", "o": "hole" },
  rooms: [
    { id: "ground", map: [".....", ".....", ".....", ".....", "....."] },
    // The stairwell and the broken part. Every step is open above, so an actor
    // that fits under the floor can also move between steps without hitting it.
    { id: "upper", z: 3 * T, map: [".....", "....o", "....o", "...oo", "....."] },
  ],
  blocks: [
    { id: "stairs.1", room: "ground", at: [4, 3], height: 3 * T / 4 },
    { id: "stairs.2", room: "ground", at: [4, 2], height: 6 * T / 4 },
    { id: "stairs.3", room: "ground", at: [4, 1], height: 9 * T / 4 },
    { id: "east-wall", room: "ground", at: [5, 0], size: [1 / 4, 5], base: -T / 4, height: 4 * T + T / 4 },
    { id: "low-wall", room: "ground", at: [2, 1], size: [1 / 4, 2], height: 3 * T / 4 },
  ],
  connections: [{
    id: "stairs", kind: "stairs",
    path: [{ room: "ground", at: [4, 4] }, "stairs.1", "stairs.2", "stairs.3", { room: "upper", at: [4, 0] }],
  }],
  walker: { height: 96, uses: ["stairs"] },
  entrance: { id: "hero", room: "ground", at: [0, 4] },
  exits: [{ id: "relic", room: "upper", at: [0, 0] }],
  places: [
    { id: "ghoul", room: "upper", at: [0, 1] },
    { id: "raven", room: "ground", at: [1, 4] },
  ],
  decoration: [
    { id: "ferns", room: "ground", density: 0.4 },
    { id: "ivy", room: "upper", density: 0.3 },
  ],
} as const satisfies LevelSource;

export const ruinLevel = compileLevel(ruinSource);
export const ruin: Space = ruinLevel.space;
