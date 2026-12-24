import { createMemoryStorage } from "../persistence/storage.ts";
import { createSaveStore } from "../persistence/save.ts";
import type { SaveStoreConfig } from "../persistence/types.ts";
import { _hashWorld, _isObject } from "../sim/compare.ts";
import { _brokenState } from "../sim/invariants.ts";
import { _leaveStoppedRule, _physicsWorld } from "../sim/rule-scope.ts";
import type { AnyGame, World } from "../sim/types.ts";
import { _seal } from "../sim/values.ts";
import { BusyError } from "./adapter.ts";
import type { ReloadHandler } from "./adapter.ts";
import type { SimAgentConfig } from "./types.ts";

/** How a save store reads a state. `arcane dev` uses the same rules for a reload. */
export type SaveRules<S> = Pick<SaveStoreConfig<S>, "version" | "migrations" | "validate" | "missingContent">;

/** The fields of a state by name, `"list"` for a list, or the type of a value. */
type Shape = string | { readonly [field: string]: Shape };

/** The new game that some code starts with. */
type Start = Readonly<{ seed: number; shape: Shape }>;

/** What crosses from the old code to the new, as JSON. `game` is the ID without modules. `save` is the text that a save slot would hold. */
type Kept = Readonly<{
  game: string; tick: number; rng: World<unknown>["rng"]; version: number; save: string; start: Start | null;
}>;

const SLOT = "reload";

/** A module that joins or leaves changes the ID, but it is still that game. The shape shows the change. */
const nameOf = ({ id, base = id }: AnyGame): string => base;

/** By game, because a game may register again with a world that is further on. */
const starts = new WeakMap<AnyGame, Start>();

function shapeOf(value: unknown): Shape {
  if (Array.isArray(value)) return "list";
  if (!_isObject(value)) return value === null ? "undefined" : typeof value;
  return Object.fromEntries(Object.entries(value).map(([field, inner]) => [field, shapeOf(inner)]));
}

/** The first field that differs. An empty value may become anything later, so it fits every type. */
function shapeProblem(old: Shape | undefined, now: Shape | undefined, path: string): string | null {
  if (old === undefined) return `${path} is new`;
  if (now === undefined) return `${path} is gone`;
  if (old === "undefined" || now === "undefined" || old === now) return null;
  if (typeof old === "string" || typeof now === "string") {
    const name = (shape: Shape) => (typeof shape === "string" ? shape : "record");
    return `${path} was a ${name(old)} and is a ${name(now)}`;
  }
  for (const field of new Set([...Object.keys(old), ...Object.keys(now)])) {
    const problem = shapeProblem(old[field], now[field], `${path}.${field}`);
    if (problem) return problem;
  }
  return null;
}

// Keep the world of a game over a reload of its code. The state goes through a save store in memory, so the
// versions, migrations and checks of saves apply, and no save file is read or written.
export function _createReload(config: SimAgentConfig<any>): ReloadHandler {
  const { game, commit, saves = { version: 1 } } = config;
  const { version } = saves;
  const first = config.world();
  if (first.tick === 0 && !starts.has(game)) {
    starts.set(game, { seed: first.rng.seed, shape: shapeOf(first.state) });
  }
  const start = starts.get(game) ?? null;
  // Checked when the game registers, so that a mistake in the migrations does not wait for the next reload
  const storage = createMemoryStorage();
  const reader = createSaveStore<unknown>({ ...saves, storage, prefix: "" });

  return {
    keep() {
      _leaveStoppedRule();
      const branch = config.branches?.branch;
      if (branch) throw new BusyError(`The branch "${branch}" is live, and new code would lose the game that it left. Discard the branches first`);
      if (_physicsWorld.exists) throw new Error("native physics is running, and its bodies are not in the world");
      const { tick, rng, state } = config.world();
      // The new code decides whether the state is good. The fault that an edit repairs may have broken it.
      const writer = createSaveStore<unknown>({ version, storage: createMemoryStorage(), prefix: "" });
      const saved = writer.save(state, { slot: SLOT });
      if (!saved.ok) throw new Error(saved.message);
      const kept: Kept = { game: nameOf(game), tick, rng, version, save: writer.readRaw(SLOT)!, start };
      return JSON.stringify(kept);
    },

    restore(json) {
      const kept: Kept = JSON.parse(json);
      if (kept.game !== nameOf(game)) throw new Error(`The game was "${kept.game}" and is now "${nameOf(game)}"`);
      // Random starts can differ without any change of the code
      if (kept.version === version && kept.start && start && kept.start.seed === start.seed) {
        const problem = shapeProblem(kept.start.shape, start.shape, "state");
        if (problem) {
          throw new Error(`The state of a new game has changed: ${problem}. The kept world does not have that change. ` +
            `Raise saves.version in registerAgent to ${version + 1} and add a migration`);
        }
      }
      storage.write(SLOT, kept.save);
      const loaded = reader.load(SLOT);
      storage.remove(SLOT);
      if (!loaded.ok) throw new Error(`The kept world does not fit the new code (${loaded.reason}): ${loaded.message}`);
      const world: World<unknown> = Object.freeze({ tick: kept.tick, rng: _seal(kept.rng), state: _seal(loaded.state) });
      const broken = _brokenState(game, world.state);
      if (broken) throw new Error(`The kept world breaks an invariant of the new code: ${broken}`);

      if (config.restore) config.restore(world);
      else commit({ world, events: [], applied: [], rejected: [] });
      if (_hashWorld(config.world()) !== _hashWorld(world)) {
        throw new Error("The kept world did not become the live one. Give registerAgent a restore(world) that puts it in place");
      }
    },
  };
}
