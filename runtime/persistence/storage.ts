/**
 * Storage backend implementations.
 */

import type { StorageBackend } from "./types.ts";

/**
 * Create an in-memory storage backend.
 * Works everywhere (Node, V8, headless). Good for tests.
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

/**
 * Create a file-based storage backend using Rust ops.
 * Keys allow letters, digits, "_" and "-". Other keys throw an error named "InvalidKeyError".
 * Falls back to memory storage, which takes any key, in headless mode.
 */
export function createFileStorage(): StorageBackend {
  const hasOps = typeof (globalThis as any).Deno?.core?.ops?.op_save_file === "function";
  if (!hasOps) return createMemoryStorage();

  const ops = (globalThis as any).Deno.core.ops;
  return {
    write: (key, value) => { call(() => ops.op_save_file(key, value)); },
    read: (key) => call(() => ops.op_load_file(key)),
    remove: (key) => { call(() => ops.op_delete_file(key)); },
    list: () => call(() => ops.op_list_save_files()),
  };
}

/** The host rejects a key with a TypeError. Name it, so that a save store can tell it from a failed disk. */
function call<T>(op: () => T): T {
  try {
    return op();
  } catch (error) {
    if (error instanceof TypeError) error.name = "InvalidKeyError";
    throw error;
  }
}
