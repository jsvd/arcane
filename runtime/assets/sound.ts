/**
 * Sounds made of formulas: say how something sounds, and get the files, their numbers and a module for the game. For
 * scripts in `tools/`, never for a running game. See docs/making-sounds.md of the game template.
 */
import type { SoundBook } from "./soundbook.ts";

export { body, burst, dull, hall, noise, notes, RATE, ring, sin, slide, strike, swell, thin, tone, voice } from "./wave.ts";
export type { Material, Mouth, Wave } from "./wave.ts";
export { creak, foot, grit } from "./things.ts";
export type { Ground } from "./things.ts";
export type { Recipe, SoundBook } from "./soundbook.ts";

/**
 * Make all sounds of a script: a WAV file for each, and `<id>.ts` for `loadSounds()`, in the folder. It prints how loud,
 * how late and how bright each one is, and what is wrong with it. Makes them only if the script or a file that it imports
 * has changed.
 *
 * @param script - `import.meta.url`
 * @example
 * await sounds(import.meta.url, {
 *   id: "forge",
 *   sounds: {
 *     hammer: { seconds: 0.7, versions: 3, make: (version) => body("metal", 700 + version * 30, 0.15) },
 *   },
 * });
 */
export async function sounds(script: string, book: SoundBook): Promise<void> {
  // Only Node can write files. The name is not for the type check, so that recipes can be tested without Node
  const { makeFiles } = await import("./booth.mjs" as string);
  await makeFiles(script, book);
}
