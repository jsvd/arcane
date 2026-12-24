import type { StorageBackend } from "./types.ts";
import { host } from "../host/index.ts";

/**
 * Get the save files of this game.
 * Keys allow letters, digits, "_" and "-". Other keys throw an error named "InvalidKeyError".
 * Tests and `describe` have no window and keep the files in memory, under the same rules.
 */
export function createFileStorage(): StorageBackend {
  return host.storage;
}
