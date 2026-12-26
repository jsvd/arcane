/**
 * Makes all sounds of the game: assets/sounds/*.wav, and museum-cat.ts beside them, which says how long and how loud each is.
 *
 *   node demos/museum-cat/tools/sounds.ts            some seconds, if a formula has changed
 *
 * The formulas are in recipes.ts. A new sound is an entry there, and a line in src/sounds.ts that plays it. A sound that has
 * no formula any more loses its file. `node demos/museum-cat/tools/listen.ts` plays a whole room into one file.
 */
import { sounds } from "../../../runtime/assets/sound.ts";
import { SOUNDS } from "./recipes.ts";

await sounds(import.meta.url, { id: "museum-cat", folder: "../assets/sounds", sounds: SOUNDS });
