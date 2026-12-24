import { combine } from "../../../runtime/sim/index.ts";
import { encounter } from "../encounter.ts";
import { armor } from "./armor.ts";
import { poison } from "./poison.ts";

/** The encounter with armor and poison. Neither knows of the other, so what comes first is said here. */
export const hardEncounter = combine(encounter, [armor, poison], { after: { frail: ["absorb"] } });
