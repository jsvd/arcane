import { describe, it, assert } from "../testing/harness.ts";
import { createSaveStore } from "./save.ts";
import { createMemoryStorage } from "./storage.ts";
import type { LoadResult, SaveStoreConfig, StorageBackend } from "./types.ts";
import { createRng } from "../state/index.ts";
import type { Rng } from "../state/index.ts";

/** Unwrap a successful load, or fail with the reason. */
function loaded<S>(result: LoadResult<S>) {
  if (!result.ok) throw new Error(`load failed: ${result.reason}: ${result.message}`);
  return result;
}

const roundTrip = <S>(state: S): S => {
  const saves = createSaveStore<S>({ version: 1 });
  assert.deepEqual(saves.save(state), { ok: true });
  return loaded(saves.load()).state;
};

describe("save and load", () => {
  it("restores nested records, arrays, special characters, null and an empty state", () => {
    const states = [
      { player: { stats: { hp: 100, mp: 50 }, pos: { x: 10, y: -0.5 } }, nested: [[1, 2], [3, 4]] },
      { msg: 'Hello "world"\nnewline\ttab\\backslash' },
      { items: Array.from({ length: 1000 }, (_, id) => ({ id, name: `item_${id}` })) },
      {},
      null,
    ];
    for (const state of states) assert.deepEqual(roundTrip<unknown>(state), state);
  });

  it("returns a copy that later play cannot change", () => {
    const saves = createSaveStore<{ hp: number }>({ version: 1 });
    const live = { hp: 5 };
    saves.save(live);
    live.hp = 0;
    loaded(saves.load()).state.hp = 1;
    assert.equal(loaded(saves.load()).state.hp, 5);
  });

  it("continues an RNG handle from its cursor", () => {
    const rng = createRng(7);
    rng.int(1, 6);
    // Rolls for seed 7 are 2, 4, 3, ... See DICE in contracts.test.ts, computed outside the engine.
    assert.equal(roundTrip<{ rng: Rng }>({ rng }).rng.int(1, 6), 4);
  });

  it("keeps slots apart and uses the default slot when none is named", () => {
    const saves = createSaveStore<{ v: number }>({ version: 1 });
    saves.save({ v: 1 });
    saves.save({ v: 2 }, { slot: "other" });
    assert.equal(loaded(saves.load("default")).state.v, 1);
    assert.equal(loaded(saves.load("other")).state.v, 2);
  });

  it("replaces a readable save in the same slot", () => {
    const saves = createSaveStore<{ v: number }>({ version: 1 });
    saves.save({ v: 1 });
    saves.save({ v: 2 });
    assert.equal(loaded(saves.load()).state.v, 2);
  });

  it("reports an empty slot, and tells has() and remove() apart from other slots", () => {
    const saves = createSaveStore<{ v: number }>({ version: 1 });
    assert.equal(saves.has(), false);
    assert.equal(saves.readRaw(), null);
    saves.save({ v: 1 });
    assert.equal(saves.has(), true);
    assert.equal(saves.has("other"), false);
    saves.remove();
    assert.equal(saves.has(), false);
    assert.deepEqual(saves.load(), { ok: false, reason: "not-found", message: 'Slot "default" is empty' });
  });

  it("keeps stores with different prefixes or backends apart", () => {
    const storage = createMemoryStorage();
    const a = createSaveStore<number>({ version: 1, storage, prefix: "a_" });
    const b = createSaveStore<number>({ version: 1, storage, prefix: "b_" });
    a.save(1);
    assert.deepEqual(storage.list(), ["a_default"]);
    assert.equal(b.has(), false);
    assert.deepEqual(b.list(), []);
    assert.equal(createSaveStore<number>({ version: 1 }).has(), false);
  });
});

describe("a save that cannot be written", () => {
  type State = { hp: number; items?: unknown[] };
  const strict: SaveStoreConfig<State> = {
    version: 1,
    validate: (s) => { if (s.hp < 0) throw new Error("hp is negative"); },
    missingContent: (s) => (s.items ?? []).filter((id): id is string => id === "moon_blade"),
  };

  it("names the path of an unsupported value and keeps the previous save", () => {
    const saves = createSaveStore<State>({ version: 1 });
    saves.save({ hp: 9 });
    const before = saves.readRaw();
    for (const [value, reason] of [[NaN, /finite number/], [() => 1, /type function/], [new Map(), /prototype/]] as const) {
      const result = saves.save({ hp: 1, items: [value] });
      assert.equal(!result.ok && result.reason, "unsupported-state");
      assert.match(result.ok ? "" : result.message, /\$\.items\[0\]/);
      assert.match(result.ok ? "" : result.message, reason);
      assert.equal(saves.readRaw(), before);
    }
  });

  it("refuses a state that load would refuse", () => {
    const saves = createSaveStore(strict);
    assert.deepEqual(saves.save({ hp: -1 }), {
      ok: false, reason: "invalid-state", message: "Invalid state: hp is negative",
    });
    assert.deepEqual(saves.save({ hp: 1, items: ["moon_blade"] }), {
      ok: false, reason: "missing-content", message: "The game does not define this content: moon_blade",
    });
    assert.equal(saves.has(), false);
  });

  it("reports a content check that throws", () => {
    const saves = createSaveStore<State>({ version: 1, missingContent: () => { throw new Error("no table"); } });
    assert.deepEqual(saves.save({ hp: 1 }), { ok: false, reason: "invalid-state", message: "Invalid state: no table" });
  });

  it("reports storage errors on both paths", () => {
    const broken: StorageBackend = {
      ...createMemoryStorage(),
      write: () => { throw new Error("disk full"); },
    };
    const result = createSaveStore<State>({ version: 1, storage: broken }).save({ hp: 1 });
    assert.deepEqual(result, { ok: false, reason: "storage-failed", message: 'Could not write slot "default": disk full' });

    const unreadable = { ...createMemoryStorage(), read: () => { throw new Error("no access"); } };
    const load = createSaveStore<State>({ version: 1, storage: unreadable }).load("a");
    assert.deepEqual(load, { ok: false, reason: "storage-failed", message: 'Could not read slot "a": no access' });
  });
});

describe("list", () => {
  it("is empty without saves", () => {
    assert.deepEqual(createSaveStore({ version: 1 }).list(), []);
  });

  it("puts the newest save first and includes slots that cannot be loaded", () => {
    const storage = createMemoryStorage();
    const saves = createSaveStore<{ x: number }>({ version: 1, storage });
    storage.write("arcane_save_broken", "{");
    const clock = Date.now;
    try {
      for (const [slot, time] of [["old", 1000], ["new", 3000], ["mid", 2000]] as const) {
        Date.now = () => time;
        saves.save({ x: time }, { slot, label: `At ${time}`, playtime: 120 });
      }
    } finally {
      Date.now = clock;
    }
    const entries = saves.list();
    assert.deepEqual(entries.map(({ slot }) => slot), ["new", "mid", "old", "broken"]);
    assert.deepEqual(entries[0].result, {
      ok: true, state: { x: 3000 },
      metadata: { slot: "new", timestamp: 3000, version: 1, label: "At 3000", playtime: 120 },
    });
    const broken = entries[3].result;
    assert.equal(!broken.ok && broken.reason, "corrupt");
  });
});

describe("migrations", () => {
  const add = (version: number, key: string) =>
    ({ version, description: `add ${key}`, up: (d: unknown) => ({ ...(d as object), [key]: version }) });

  /** Save at one version, then load with another configuration of the same storage. */
  function reopen(state: unknown, from: number, config: SaveStoreConfig<unknown>) {
    const storage = createMemoryStorage();
    createSaveStore({ version: from, storage }).save(state);
    return createSaveStore({ ...config, storage }).load();
  }

  it("runs every step above the save version in order, whatever order they are listed in", () => {
    const migrations = [add(4, "d"), add(2, "b"), add(3, "c")];
    const from1 = loaded(reopen({ a: 1 }, 1, { version: 4, migrations }));
    assert.deepEqual(from1.state, { a: 1, b: 2, c: 3, d: 4 });
    assert.equal(from1.metadata.version, 1);
    assert.deepEqual(loaded(reopen({ a: 1 }, 3, { version: 4, migrations })).state, { a: 1, d: 4 });
    assert.deepEqual(loaded(reopen({ a: 1 }, 4, { version: 4, migrations })).state, { a: 1 });
  });

  it("reports a version that no migration covers", () => {
    const result = reopen({ a: 1 }, 1, { version: 3, migrations: [add(3, "c")] });
    assert.equal(!result.ok && result.reason, "migration-failed");
    assert.match(result.ok ? "" : result.message, /No migration from version 1 to 2/);
  });

  it("names the step that threw, returned nothing or returned an unsupported value", () => {
    const failures: [(data: unknown) => unknown, RegExp][] = [
      [() => { throw new Error("no hero"); }, /^Migration to version 2 \(broken\) failed: no hero$/],
      [() => {}, /^Migration to version 2 \(broken\) failed: it returned nothing$/],
      [() => ({ seen: new Set() }), /^Migration to version 2 \(broken\) failed: .*\$\.seen/],
    ];
    for (const [up, message] of failures) {
      const result = reopen({ a: 1 }, 1, { version: 2, migrations: [{ version: 2, description: "broken", up }] });
      assert.equal(!result.ok && result.reason, "migration-failed");
      assert.match(result.ok ? "" : result.message, message);
    }
  });

  it("detaches the state from tables that a migration refers to", () => {
    const table = { sword: { attack: 3 } };
    const up = () => ({ weapon: table.sword });
    const result = loaded(reopen({}, 1, { version: 2, migrations: [{ version: 2, description: "weapon", up }] }));
    (result.state as typeof table["sword"] & { weapon: { attack: number } }).weapon.attack = 99;
    assert.equal(table.sword.attack, 3);
  });

  it("rejects an inconsistent configuration when the store is created", () => {
    const cases: [number, number[]][] = [[3, [2, 2]], [3, [2]], [4, [2, 4]], [2, [3]], [2, [1, 2]]];
    for (const [version, steps] of cases) {
      assert.throws(() => createSaveStore({ version, migrations: steps.map((v) => add(v, "x")) }), /consecutive versions/);
    }
    for (const version of [0, 1.5, NaN]) assert.throws(() => createSaveStore({ version }), /whole number from 1/);
  });
});
