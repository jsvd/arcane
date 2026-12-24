import type { StorageBackend } from "../persistence/types.ts";

/** The parts of localStorage that are used. */
export type WebStorage = {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

/**
 * Saves in localStorage. All pages of a site share one, so every key starts with `prefix`.
 * A full or forbidden storage throws, which a save store reports as a failed save.
 */
export function createWebStorage(storage: () => WebStorage, prefix: string): StorageBackend {
  return {
    write: (key, value) => storage().setItem(prefix + key, value),
    read: (key) => storage().getItem(prefix + key),
    remove: (key) => storage().removeItem(prefix + key),
    list() {
      const store = storage();
      return Array.from({ length: store.length }, (_, i) => store.key(i)!)
        .filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length)).sort();
    },
  };
}
