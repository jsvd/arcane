import type { StorageBackend } from "./types.ts";
import { host } from "../host/index.ts";
import { _branchScope } from "../sim/rule-scope.ts";

function refuseInBranch(): void {
  if (_branchScope.live === null) return;
  throw new Error(`the branch "${_branchScope.live}" is live, and the save files belong to the game that it left. Discard the branches first`);
}

/**
 * Get the save files of this game.
 * Keys allow letters, digits, "_" and "-". Other keys throw an error named "InvalidKeyError".
 * Tests and `describe` have no window and keep the files in memory, under the same rules.
 * While a branch of a comparison is the live game, files can be read but not written or removed.
 */
export function createFileStorage(): StorageBackend {
  const { storage } = host;
  return {
    ...storage,
    write(key, value) {
      refuseInBranch();
      storage.write(key, value);
    },
    remove(key) {
      refuseInBranch();
      storage.remove(key);
    },
  };
}
