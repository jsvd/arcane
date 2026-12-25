import { registerAgent } from "../agent/index.ts";
import type { SimAgentConfig } from "../agent/index.ts";
import { _createReload } from "../agent/reload.ts";
import { createWorld, defineGame, step } from "../sim/index.ts";
import type { World } from "../sim/index.ts";
import type { AnyGame } from "../sim/types.ts";
import { assert, describe, it } from "../testing/harness.ts";
import { createMemoryStorage, createSaveStore, createWorldSaves } from "./index.ts";

type V1 = { hp: number };
type Now = { hp: number; poison: number };
const hit = <S extends V1>(state: S): S => ({ ...state, hp: state.hp - 1 });
const first = defineGame({ id: "cellar", revision: 1, turnBased: true, setup: (): V1 => ({ hp: 9 }), actions: { hit: { description: "Lose 1 HP", run: hit } } });
const game = defineGame({
  id: "cellar", revision: 2, turnBased: true, setup: (): Now => ({ hp: 9, poison: 0 }), actions: { hit: { description: "Lose 1 HP", run: hit } },
  invariants: [{ id: "alive", revision: 1, description: "HP is not negative", state: ({ hp }) => hp >= 0 || `${hp} HP` }],
});
const addPoison = { version: 2, description: "add the poison", up: (state: unknown) => ({ ...(state as V1), poison: 0 }) };
const old = createWorldSaves(first, { version: 1 });
const saves = createWorldSaves(game, { version: 2, migrations: [addPoison] });

const oldWorld = step(first, createWorld(first, { seed: 7 }), [{ type: "hit" }]).world;
const now = step(game, createWorld(game, { seed: 7 }), [{ type: "hit" }]).world;

/** What `registerAgent` does, with its types. */
const reload = <G extends AnyGame>(config: SimAgentConfig<G>) => _createReload(config);

describe("createWorldSaves", () => {
  it("takes an old world through one list of migrations, in a slot, a text and a reload", () => {
    const storage = createMemoryStorage();
    old.open(storage).save(oldWorld);
    const slot = saves.open(storage).load();
    assert.deepEqual(slot.ok && slot.state, now);

    const text = saves.decode(old.encode(oldWorld));
    assert.deepEqual(text.ok && text.state, now);

    let live: World<Now> = createWorld(game, { seed: 7 });
    const kept = reload({ game: first, world: () => oldWorld, commit() {}, saves: old }).keep();
    reload({ game, world: () => live, commit: ({ world }) => { live = world; }, saves }).restore(kept);
    assert.deepEqual(live, now);
  });

  it("goes on from a text as from the world, with the same tick and random numbers", () => {
    const loaded = saves.decode(saves.encode(now));
    if (!loaded.ok) throw new Error(loaded.message);
    assert.deepEqual(step(game, loaded.state, [{ type: "hit" }]), step(game, now, [{ type: "hit" }]));
  });

  it("writes the text that a slot would hold, and reads the slots of createSaveStore", () => {
    const storage = createMemoryStorage();
    storage.write("arcane_save_default", saves.encode(now));
    assert.ok(saves.open(storage).load().ok);
    createSaveStore<World<V1>>({ version: 1, storage, prefix: "gate_" }).save(oldWorld);
    const loaded = saves.open(storage, "gate_").load();
    assert.deepEqual(loaded.ok && loaded.state, now);
  });

  it("refuses a state that breaks an invariant, before a save and after a load", () => {
    const dead = { ...now, state: { hp: -1, poison: 0 } };
    assert.throws(() => saves.encode(dead), /"alive": -1 HP/);
    const text = old.encode({ ...oldWorld, state: { hp: -1 } });
    const loaded = saves.decode(text);
    assert.deepEqual(!loaded.ok && [loaded.reason, /"alive": -1 HP/.test(loaded.message)], ["invalid-state", true]);
  });

  it("says what is wrong with a text and with a list of migrations", () => {
    const reasonOf = (text: string) => {
      const loaded = saves.decode(text);
      return loaded.ok ? "loaded" : loaded.reason;
    };
    const stateAlone = (version: number) => {
      const storage = createMemoryStorage();
      const store = createSaveStore<unknown>({ version, storage, migrations: version === 2 ? [addPoison] : [] });
      store.save({ hp: 9 });
      return store.readRaw()!;
    };
    assert.equal(reasonOf("{"), "corrupt");
    assert.equal(reasonOf("{}"), "unknown-format");
    assert.equal(reasonOf(stateAlone(1)), "migration-failed");
    assert.equal(reasonOf(stateAlone(2)), "invalid-state");
    assert.equal(reasonOf(saves.encode(now).replace('"version":2}', '"version":3}')), "future-version");

    const forgetful = createWorldSaves(game, { version: 2, migrations: [{ ...addPoison, up: () => undefined }] });
    const loaded = forgetful.decode(old.encode(oldWorld));
    assert.match(loaded.ok ? "" : loaded.message, /version 2 \(add the poison\) failed: it returned nothing/);
    assert.throws(() => createWorldSaves(game, { version: 3, migrations: [addPoison] }), /up to the save version 3/);
  });

  it("is what registerAgent takes", () => {
    let world = createWorld(game, { seed: 1 });
    registerAgent({ game, world: () => world, commit: (result) => { world = result.world; }, saves });
  });
});
