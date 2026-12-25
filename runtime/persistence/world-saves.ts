/** Saves of a game made with `defineGame`, with one list of migrations for its save slots, texts and hot reloads. */

import { assertState } from "../sim/invariants.ts";
import { _isWorld } from "../sim/recording.ts";
import type { AnyGame, StateOf, World } from "../sim/types.ts";
import { createSaveStore } from "./save.ts";
import { createMemoryStorage } from "./storage.ts";
import type { LoadResult, SaveStore, SaveStoreConfig, StorageBackend } from "./types.ts";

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
export function createWorldSaves<G extends AnyGame>(game: G, rules: WorldSaveRules<StateOf<G>>): WorldSaves<StateOf<G>> {
  type S = StateOf<G>;
  const { version, migrations = [], missingContent } = rules;
  const validate = (state: S): void => {
    rules.validate?.(state);
    assertState(game, state);
  };
  const worldOf = (data: unknown): World<S> => {
    if (!_isWorld(data)) throw new Error("this is not a world with tick, rng and state");
    return data as World<S>;
  };
  const open = (storage?: StorageBackend, prefix?: string): SaveStore<World<S>> => createSaveStore<World<S>>({
    version, storage, prefix,
    migrations: migrations.map((step) => ({ ...step, up: (data) => ({ ...worldOf(data), state: wasReturned(step.up(worldOf(data).state)) }) })),
    validate: (world) => validate(worldOf(world).state),
    missingContent: missingContent && (({ state }) => missingContent(state)),
  });
  open(); // A mistake in the versions shows at once
  return Object.freeze({
    version, migrations, validate, ...(missingContent && { missingContent }), open,
    encode(world: World<S>) {
      const slots = open(createMemoryStorage());
      const saved = slots.save(world);
      if (!saved.ok) throw new Error(saved.message);
      return slots.readRaw()!;
    },
    decode(text: string) {
      const storage = createMemoryStorage();
      storage.write("text", text);
      return open(storage, "").load("text");
    },
  });
}

/** A store notices a migration without a `return` only for the whole world. */
function wasReturned(state: unknown): unknown {
  if (state === undefined) throw new Error("it returned nothing");
  return state;
}
