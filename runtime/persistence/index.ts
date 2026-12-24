/**
 * Persistence system
 *
 * Save slots with versioned state, schema migrations and auto-save.
 */

export type {
  SaveMetadata,
  Migration,
  SaveStoreConfig,
  SaveOptions,
  SaveFailure,
  SaveResult,
  LoadFailure,
  LoadResult,
  SaveStore,
  StorageBackend,
} from "./types.ts";

export {
  createMemoryStorage,
  createFileStorage,
} from "./storage.ts";

export { createSaveStore } from "./save.ts";

export type { AutoSave } from "./autosave.ts";
export { createAutoSave } from "./autosave.ts";
