import type { StorageBackend } from "./types.ts";

/**
 * Create an in-memory storage backend. It takes any key and is empty at every start.
 * Good for tests.
 */
export function createMemoryStorage(): StorageBackend {
  const store = new Map<string, string>();
  return {
    write: (key, value) => { store.set(key, value); },
    read: (key) => store.get(key) ?? null,
    remove: (key) => { store.delete(key); },
    list: () => Array.from(store.keys()),
  };
}
