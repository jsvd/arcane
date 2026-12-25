// Arcane Engine — Persistence Module Declarations
// Generated from runtime source. Do not edit manually.
// Regenerate with: ./scripts/generate-declarations.sh
//
// Import from: @arcane/runtime/persistence

declare module "@arcane/runtime/persistence" {
  import type { AnyGame } from "@arcane/runtime/sim";
  import type { StateOf } from "@arcane/runtime/sim";
  import type { World } from "@arcane/runtime/sim";
  /**
   * Save/load system type definitions.
   */
  /** Metadata stored with each save. */
  export type SaveMetadata = Readonly<{
      /** Slot the save was written to. */
      slot: string;
      /** Unix timestamp (ms) when the save was created. */
      timestamp: number;
      /** Save version of the stored data. Older than the store's version if a load migrated it. */
      version: number;
      /** Optional human-readable label. */
      label?: string;
      /** Optional cumulative play time in seconds. */
      playtime?: number;
  }>;
  /** One step of a save migration. See docs/save-migrations.md. */
  export type Migration = Readonly<{
      /** Version this migration produces. It receives data of the version before. */
      version: number;
      /** Human-readable description, quoted when the migration fails. */
      description: string;
      /** Return the new state. Receives a private copy, so it may edit it. Throw to reject the save. */
      up: (data: unknown) => unknown;
  }>;
  /** Configuration of a save store. */
  export type SaveStoreConfig<S> = Readonly<{
      /** Current save version, starting at 1. Raise it when the shape or meaning of the state changes. */
      version: number;
      /** Where saves are kept. Default: memory, which is lost on exit. */
      storage?: StorageBackend;
      /** Start of every storage key. Default: "arcane_save_". Give each store on one backend its own. */
      prefix?: string;
      /** Steps from older versions. Consecutive versions, ending at `version`. */
      migrations?: readonly Migration[];
      /** Throw if the state breaks a rule of the game. Runs before a save and after a load. */
      validate?: (state: S) => void;
      /** List content IDs used by the state that the game does not define. Runs after `validate`. */
      missingContent?: (state: S) => readonly string[];
  }>;
  /** Options for saving. */
  export type SaveOptions = {
      /** Save slot name. Default: "default". File storage allows letters, digits, "_" and "-". */
      slot?: string;
      /** Human-readable label. */
      label?: string;
      /** Cumulative play time in seconds. */
      playtime?: number;
  };
  /**
   * Why a save was not written. The slot keeps what it had.
   *
   * - `"invalid-state"` - `validate` threw.
   * - `"missing-content"` - The state uses content IDs that the game does not define.
   * - `"unsupported-state"` - The state holds a value that a save cannot keep. The message has its path.
   * - `"slot-unreadable"` - The slot holds data that this store cannot load. Use another slot, or remove it first.
   * - `"invalid-key"` - The storage backend does not accept the slot name or the store's prefix.
   * - `"storage-failed"` - The storage backend reported an error.
   */
  export type SaveFailure = "invalid-state" | "missing-content" | "unsupported-state" | "slot-unreadable" | "invalid-key" | "storage-failed";
  /** Result of a save operation. */
  export type SaveResult = Readonly<{
      ok: true;
  }> | Readonly<{
      ok: false;
      reason: SaveFailure;
      message: string;
  }>;
  /**
   * Why a save was not loaded. The stored data is unchanged.
   *
   * - `"not-found"` - The slot is empty.
   * - `"unknown-format"` - The data is JSON but not an Arcane save, or is from before the current format.
   * - `"corrupt"` - The data is damaged.
   * - `"future-version"` - A newer version of the game wrote the save.
   * - `"migration-failed"` - A migration threw, returned nothing, or does not exist.
   * - `"invalid-state"` - `validate` threw.
   * - `"missing-content"` - The state uses content IDs that the game does not define.
   * - `"invalid-key"` - The storage backend does not accept the slot name or the store's prefix.
   * - `"storage-failed"` - The storage backend reported an error.
   */
  export type LoadFailure = "not-found" | "unknown-format" | "corrupt" | "future-version" | "migration-failed" | "invalid-state" | "missing-content" | "invalid-key" | "storage-failed";
  /** Result of a load operation. */
  export type LoadResult<S = unknown> = Readonly<{
      ok: true;
      state: S;
      metadata: SaveMetadata;
  }> | Readonly<{
      ok: false;
      reason: LoadFailure;
      message: string;
      /** Present if the metadata could be read, for example for a save from a newer version. */
      metadata?: SaveMetadata;
  }>;
  /** Named save slots for one kind of state. */
  export type SaveStore<S> = Readonly<{
      /** Write the state to a slot. Never replaces data that `load` cannot read. */
      save: (state: S, options?: SaveOptions) => SaveResult;
      /** Read, migrate and check the state in a slot. Never writes to storage. */
      load: (slot?: string) => LoadResult<S>;
      /** Try to load every slot. Newest first, then slots without readable metadata. */
      list: () => {
          slot: string;
          result: LoadResult<S>;
      }[];
      /** Whether a slot holds any data, readable or not. */
      has: (slot?: string) => boolean;
      /** The stored text exactly as written, for a backup or a bug report. Null if the slot is empty. */
      readRaw: (slot?: string) => string | null;
      /** Delete a slot, readable or not. */
      remove: (slot?: string) => void;
  }>;
  /**
   * Backend for reading/writing save data. Each function may throw if storage fails.
   * For a key that it cannot hold, a backend throws an error named "InvalidKeyError".
   */
  export type StorageBackend = Readonly<{
      /** Write a value to storage. */
      write: (key: string, value: string) => void;
      /** Read a value from storage. Returns null if not found. */
      read: (key: string) => string | null;
      /** Remove a value from storage. */
      remove: (key: string) => void;
      /** List all keys in storage. */
      list: () => string[];
  }>;

  /**
   * Auto-save functionality.
   */
  /** Saves at a fixed interval. */
  export type AutoSave = {
      /** Advance the timer. Returns the result of a save, or undefined if none was due. */
      update: (dt: number) => SaveResult | undefined;
  };
  /**
   * Create a timer that saves at a fixed interval. Call `update(dt)` each frame, and drop it to stop.
   * For a save at a given moment, call `store.save()`.
   *
   * A failed save returns its result and is tried again after the next interval.
   */
  export declare function createAutoSave<S>(config: {
      store: SaveStore<S>;
      getState: () => S;
      /** Seconds between saves. Default: 60. */
      interval?: number;
      options?: SaveOptions;
  }): AutoSave;

  /**
   * Get the save files of this game.
   * Keys allow letters, digits, "_" and "-". Other keys throw an error named "InvalidKeyError".
   * Tests and `describe` have no window and keep the files in memory, under the same rules.
   * While a branch of a comparison is the live game, files can be read but not written or removed.
   */
  export declare function createFileStorage(): StorageBackend;

  /**
   * Save slots with versioned state.
   */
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
  export declare function createSaveStore<S>(config: SaveStoreConfig<S>): SaveStore<S>;

  /**
   * Create an in-memory storage backend. It takes any key and is empty at every start.
   * Good for tests.
   */
  export declare function createMemoryStorage(): StorageBackend;

  /** Saves of a game made with `defineGame`, with one list of migrations for its save slots, texts and hot reloads. */
  /** How a game is saved. Every function gets the state alone, without the tick and the random cursor. */
  export type WorldSaveRules<S> = Pick<SaveStoreConfig<S>, "version" | "migrations" | "validate" | "missingContent">;
  /** What {@link createWorldSaves} returns. Give it to `registerAgent` as `saves`, and a hot reload follows the same rules. */
  export type WorldSaves<S> = Required<Pick<WorldSaveRules<S>, "version" | "migrations" | "validate">> & Pick<WorldSaveRules<S>, "missingContent"> & Readonly<{
      /** Save slots on a storage, such as `createFileStorage()`. Two games on one storage need different prefixes. */
      open: (storage?: StorageBackend, prefix?: string) => SaveStore<World<S>>;
      /**
       * The world as text, the same that a slot would hold. For a test, a link, or a program that plays the game.
       * @throws Error if the state breaks an invariant or holds what a save cannot keep.
       */
      encode: (world: World<S>) => string;
      /** Read such a text, of this version or an older one. */
      decode: (text: string) => LoadResult<World<S>>;
  }>;
  /**
   * Say once how a game is saved. Raise `version` and add a migration when the state changes. The invariants of the game
   * are checked before a save and after a load.
   *
   * @example
   * ```ts
   * export const saves = createWorldSaves(game, {
   *   version: 2,
   *   migrations: [{ version: 2, description: "add poison", up: (state) => ({ ...(state as StateV1), poison: 0 }) }],
   * });
   *
   * const slots = saves.open(createFileStorage()); // slots.save(world), slots.load()
   * registerAgent({ game, world, commit, saves }); // the running game goes on after an edit
   * saves.decode(OLD_TEXT);                        // in a test
   * ```
   */
  export declare function createWorldSaves<G extends AnyGame>(game: G, rules: WorldSaveRules<StateOf<G>>): WorldSaves<StateOf<G>>;

}
