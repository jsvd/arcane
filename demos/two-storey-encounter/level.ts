import { compileLevel, TILE_UNITS as T } from "../../runtime/spatial/index.ts";
import type { LevelSource } from "../../runtime/spatial/index.ts";

/**
 * The gatehouse: 5 by 5 tiles, two floors. It began as a copy of the shared ruin in ../two-storey-ruin/ruin.ts,
 * which stays as it is, because other tests count on it.
 *
 * ```
 *  upper, z = 192   ground, z = 0        x runs right (east), y runs down (south)
 *  . o o o .        . 1 2 3 .            G  guard          c  cracked tile, which can be broken
 *  G . . c .        . . w . .            o  hole: the stairwell, and the broken terrace at (3, 3) and (4, 3)
 *  . . . . .        . . w . .            w  low wall on the west edge of the tile, 48 high
 *  . . . o o        . . . . .            H  hero           E  gate, the exit       1 2 3  steps
 *  . . . . B        H . E . .            B  bat
 * ```
 *
 * Until revision 2 the stairs went north along the east wall, from (4, 4) to (4, 0), as in the ruin.
 */
export const gatehouseSource = {
  legend: { ".": "floor", "o": "hole" },
  rooms: [
    { id: "ground", map: [".....", ".....", ".....", ".....", "....."] },
    { id: "upper", z: 3 * T, map: [".ooo.", ".....", ".....", "...oo", "....."] },
  ],
  blocks: [
    { id: "stairs.1", room: "ground", at: [1, 0], height: 3 * T / 4 },
    { id: "stairs.2", room: "ground", at: [2, 0], height: 6 * T / 4 },
    { id: "stairs.3", room: "ground", at: [3, 0], height: 9 * T / 4 },
    { id: "east-wall", room: "ground", at: [5, 0], size: [1 / 4, 5], base: -T / 4, height: 4 * T + T / 4 },
    { id: "low-wall", room: "ground", at: [2, 1], size: [1 / 4, 2], height: 3 * T / 4 },
  ],
  connections: [{
    id: "stairs", kind: "stairs",
    path: [{ room: "ground", at: [0, 0] }, "stairs.1", "stairs.2", "stairs.3", { room: "upper", at: [4, 0] }],
  }],
  walker: { height: 96, uses: ["stairs"] },
  entrance: { id: "hero", room: "ground", at: [0, 4] },
  // The guard has the key, so the hero has to be able to get there too
  exits: [{ id: "gate", room: "ground", at: [2, 4] }, { id: "guard", room: "upper", at: [0, 1] }],
  places: [
    { id: "bat", room: "upper", at: [4, 4] },
    { id: "crack", room: "upper", at: [3, 1] },
  ],
  decoration: [
    { id: "ferns", room: "ground", density: 0.4 },
    { id: "ivy", room: "upper", density: 0.3 },
  ],
} as const satisfies LevelSource;

export const gatehouse = compileLevel(gatehouseSource);
