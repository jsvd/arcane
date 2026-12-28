import { host } from "../host/index.ts";

/**
 * Read a text file of the game, such as a level or a list of places in a picture. It is there at once, in a rule too, because
 * the files of a game do not change while it runs.
 *
 * @param path - Relative to the folder of the entry file, as for {@link loadTexture}. A browser build takes files that end in
 *   .json, .txt, .csv, .fnt, .wgsl or .md. One that the game reads after its first two seconds needs `--include`.
 * @throws If there is no such file.
 *
 * @example
 * const rows = loadText("assets/level-1.txt").trim().split("\n");
 */
export function loadText(path: string): string {
  return host.readText(path);
}

/**
 * Read a JSON file of the game. See {@link loadText}. Nothing checks that the file has the type `T`.
 *
 * @throws If there is no such file, or if it is not JSON. The message names the file.
 *
 * @example
 * const { enemies } = loadJson<{ enemies: { x: number; y: number }[] }>("assets/level-1.json");
 */
export function loadJson<T = unknown>(path: string): T {
  const text = loadText(path);
  try {
    return JSON.parse(text) as T;
  } catch (error) {
    throw new Error(`${path} is not valid JSON. ${(error as Error).message}`);
  }
}
