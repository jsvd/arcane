/** What the playtest needs from the brief and the run. A browser build takes no JSON imports, so a test compares these with the files. */
import type { EnemyRules } from "../../roguelike.ts";

export const brief = {
  encounter: { startDistances: [3, 4, 5, 6, 7], minStairsDistance: 3 },
  preferences: { primary: { gapTiles: 4 } },
};
/** The choice of the run, `pause-4`. */
export const proposed: EnemyRules = { alertRadius: 6, restEvery: 4 };
/** Start seeds. Rooms 1 to 3 are the games that the page tells about. The others are the first held-out seeds. */
export const rooms: readonly number[] = [3001, 3013, 3052, 3002, 3003, 3004, 3005, 3006, 3008, 3009];
