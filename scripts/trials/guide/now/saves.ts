import type { StateOf } from "@arcane/runtime/sim";
import type { Encounter } from "./encounter.ts";
import type { hardEncounter } from "./modules/game.ts";

/** A save from before there were modules gets full armor and one antidote. */
export const addModules = (old: Encounter): StateOf<typeof hardEncounter> =>
  ({ ...old, armor: { points: 4 }, poison: { turns: 0, antidotes: 1 } });
