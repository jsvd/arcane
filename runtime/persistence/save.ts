/**
 * Save slots with versioned state.
 */

import type {
  LoadFailure, LoadResult, SaveMetadata, SaveOptions, SaveResult, SaveStore, SaveStoreConfig,
} from "./types.ts";
import { createMemoryStorage } from "./storage.ts";
import { cloneSnapshot, _decodeSnapshotEnvelope, encodeSnapshot } from "../state/snapshot-codec.ts";
import { _refuseEffectInRule } from "../sim/rule-scope.ts";

const FORMAT = "arcane.save";

const text = (error: unknown) => error instanceof Error ? error.message : String(error);

const storageFailure = (error: unknown) =>
  error instanceof Error && error.name === "InvalidKeyError" ? "invalid-key" : "storage-failed";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isMetadata(value: unknown): value is SaveMetadata {
  if (!isRecord(value)) return false;
  const { slot, timestamp, version, label, playtime } = value;
  return typeof slot === "string" && Number.isFinite(timestamp) &&
    Number.isInteger(version) && (version as number) >= 1 &&
    (label === undefined || typeof label === "string") &&
    (playtime === undefined || Number.isFinite(playtime));
}

/**
 * Create a store that saves and loads one kind of state. Create it once and pass it to the code that needs it.
 *
 * The state is written with the snapshot codec, so RNG handles continue from their cursor.
 * Throws if the version or the migrations are inconsistent.
 *
 * @example
 * ```ts
 * const saves = createSaveStore<GameState>({ version: 1, storage: createFileStorage() });
 * const saved = saves.save(state, { slot: "slot1", label: "Level 3" });
 * if (!saved.ok) showMessage(saved.message);
 *
 * const loaded = saves.load("slot1");
 * if (loaded.ok) state = loaded.state;
 * else showMessage(loaded.message); // loaded.reason says what kind of failure it was
 * ```
 */
export function createSaveStore<S>(config: SaveStoreConfig<S>): SaveStore<S> {
  const { version, storage = createMemoryStorage(), prefix = "arcane_save_", validate, missingContent } = config;
  if (!Number.isInteger(version) || version < 1) {
    throw new Error(`Save version must be a whole number from 1, got ${version}`);
  }
  const migrations = [...config.migrations ?? []].sort((a, b) => a.version - b.version);
  const oldest = version - migrations.length;
  if (oldest < 1 || migrations.some((m, i) => m.version !== oldest + i + 1)) {
    throw new Error(`Migrations must produce consecutive versions from 2 or later up to the save version ${version}, ` +
      `got ${migrations.map((m) => m.version).join(", ")}`);
  }

  /** The game's own checks, shared so that a save which could not be loaded is never written. */
  function check(state: S): { reason: "invalid-state" | "missing-content"; message: string } | undefined {
    try {
      validate?.(state);
      const missing = missingContent?.(state) ?? [];
      if (missing.length === 0) return undefined;
      return { reason: "missing-content", message: `The game does not define this content: ${missing.join(", ")}` };
    } catch (error) {
      return { reason: "invalid-state", message: `Invalid state: ${text(error)}` };
    }
  }

  function migrate(state: unknown, from: number): unknown {
    if (from < oldest) throw new Error(`No migration from version ${from} to ${from + 1}`);
    for (const { version: to, description, up } of migrations) {
      if (to <= from) continue;
      try {
        const next = up(state);
        if (next === undefined) throw new Error("it returned nothing");
        // Detach the state from anything the migration put in it, and reject values that could not be saved again.
        state = cloneSnapshot(next);
      } catch (error) {
        throw new Error(`Migration to version ${to} (${description}) failed: ${text(error)}`);
      }
    }
    return state;
  }

  function read(json: string): LoadResult<S> {
    const fail = (reason: LoadFailure, message: string, metadata?: SaveMetadata): LoadResult<S> =>
      ({ ok: false, reason, message, ...(metadata && { metadata }) });

    let file: unknown;
    try {
      file = JSON.parse(json);
    } catch (error) {
      return fail("corrupt", `Not valid JSON: ${text(error)}`);
    }
    if (isRecord(file) && file.__arcane === "save") {
      return fail("unknown-format", "This save uses the format of Arcane 0.26 and earlier, which is no longer read");
    }
    if (!isRecord(file) || file.format !== FORMAT) return fail("unknown-format", "This is not an Arcane save");

    const { metadata } = file;
    if (!isMetadata(metadata)) return fail("corrupt", "The save metadata is missing or damaged");
    if (metadata.version > version) {
      return fail("future-version",
        `The save has version ${metadata.version}, and this game reads up to version ${version}`, metadata);
    }

    let state: unknown;
    try {
      state = _decodeSnapshotEnvelope(file.state);
    } catch (error) {
      return fail("corrupt", text(error), metadata);
    }
    try {
      state = migrate(state, metadata.version);
    } catch (error) {
      return fail("migration-failed", text(error), metadata);
    }
    const problem = check(state as S);
    if (problem) return fail(problem.reason, problem.message, metadata);
    return { ok: true, state: state as S, metadata };
  }

  function load(slot = "default"): LoadResult<S> {
    let json: string | null;
    try {
      json = storage.read(prefix + slot);
    } catch (error) {
      return { ok: false, reason: storageFailure(error), message: `Could not read slot "${slot}": ${text(error)}` };
    }
    return json === null ? { ok: false, reason: "not-found", message: `Slot "${slot}" is empty` } : read(json);
  }

  function save(state: S, options: SaveOptions = {}): SaveResult {
    _refuseEffectInRule("save");
    const { slot = "default", label, playtime } = options;
    const problem = check(state);
    if (problem) return { ok: false, ...problem };

    let json: string;
    try {
      const metadata: SaveMetadata = {
        slot, timestamp: Date.now(), version,
        ...(label !== undefined && { label }),
        ...(playtime !== undefined && { playtime }),
      };
      json = JSON.stringify({ format: FORMAT, metadata, state: JSON.parse(encodeSnapshot(state)) });
    } catch (error) {
      return { ok: false, reason: "unsupported-state", message: text(error) };
    }

    const current = load(slot);
    if (!current.ok && current.reason === "invalid-key") {
      return { ok: false, reason: current.reason, message: current.message };
    }
    if (!current.ok && current.reason !== "not-found") {
      return {
        ok: false, reason: "slot-unreadable",
        message: `Slot "${slot}" was kept because its data cannot be loaded (${current.reason}: ${current.message}). ` +
          "Save to another slot, or remove this one first",
      };
    }
    try {
      storage.write(prefix + slot, json);
    } catch (error) {
      return { ok: false, reason: storageFailure(error), message: `Could not write slot "${slot}": ${text(error)}` };
    }
    return { ok: true };
  }

  return {
    save,
    load,
    list: () => storage.list()
      .filter((key) => key.startsWith(prefix))
      .map((key) => key.slice(prefix.length))
      .map((slot) => ({ slot, result: load(slot) }))
      .sort((a, b) => (b.result.metadata?.timestamp ?? -Infinity) - (a.result.metadata?.timestamp ?? -Infinity) || 0),
    has: (slot = "default") => {
      try {
        return storage.read(prefix + slot) !== null;
      } catch (error) {
        if (storageFailure(error) === "invalid-key") throw error;
        return storage.list().includes(prefix + slot); // there, but unreadable
      }
    },
    readRaw: (slot = "default") => storage.read(prefix + slot),
    remove: (slot = "default") => {
      _refuseEffectInRule("remove");
      storage.remove(prefix + slot);
    },
  };
}
