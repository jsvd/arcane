import { describe, it, assert } from "../testing/harness.ts";
import { createStore } from "./store.ts";
import { removeWhere, transaction, update } from "./transaction.ts";
import type { Mutation } from "./transaction.ts";

describe("transaction isolation", () => {
  it("keeps gold, history, and observers unchanged when a dispatch is rejected", () => {
    const store = createStore({ inventory: { gold: 10 } });
    const snapshot = store.getState();
    let notifications = 0;
    store.observe("inventory.gold", () => notifications++);

    const result = store.dispatch([
      update("inventory", (value) => {
        const inventory = value as { gold: number };
        inventory.gold -= 5;
        return inventory;
      }),
      update("inventory", () => { throw new Error("rejected"); }),
    ]);

    assert.equal(result.valid, false);
    assert.equal(result.state, snapshot);
    assert.equal(store.getState().inventory.gold, 10);
    assert.equal(snapshot.inventory.gold, 10);
    assert.deepEqual(result.diff.entries, []);
    assert.deepEqual(store.getHistory(), []);
    assert.equal(notifications, 0);
  });

  it("preserves repeated references inside an update and isolates aliases outside its path", () => {
    const item = { charges: [2] };
    const store = createStore({ inventory: { slots: [[item], [item]] }, stash: item });
    const snapshot = store.getState();

    const result = store.dispatch([
      update("inventory", (value) => {
        const inventory = value as { slots: { charges: number[] }[][] };
        inventory.slots[0][0].charges.push(3);
        return inventory;
      }),
    ]);

    assert.equal(result.valid, true);
    const { inventory, stash } = store.getState();
    assert.deepEqual(inventory.slots[0][0].charges, [2, 3]);
    assert.equal(inventory.slots[0][0], inventory.slots[1][0]);
    assert.deepEqual(stash.charges, [2]);
    assert.deepEqual(snapshot.inventory.slots[0][0].charges, [2]);
  });

  it("reports one change from the original value after two successful updates", () => {
    const store = createStore({ inventory: { gold: 10 } });
    const snapshot = store.getState();
    const changes: { from: number; to: number }[] = [];
    store.observe<number>("inventory.gold", (to, from) => changes.push({ from, to }));

    const result = store.dispatch([
      update("inventory", (value) => {
        const inventory = value as { gold: number };
        inventory.gold -= 4;
        return inventory;
      }),
      update("inventory", (value) => {
        const inventory = value as { gold: number };
        inventory.gold *= 2;
        return inventory;
      }),
    ]);

    assert.equal(result.valid, true);
    assert.equal(store.getState().inventory.gold, 12);
    assert.equal(snapshot.inventory.gold, 10);
    assert.deepEqual(result.diff.entries, [{ path: "inventory.gold", from: 10, to: 12 }]);
    assert.deepEqual(changes, [{ from: 10, to: 12 }]);
    assert.equal(store.getHistory().length, 1);
    assert.deepEqual(store.getHistory()[0].diff, result.diff);
  });

  it("updates the component index only after a component change commits", () => {
    type Components = { hp?: number; shield?: number };
    const store = createStore({ entities: { hero: { hp: 10 } as Components } });
    store.enableComponentIndex("entities");
    const changeComponents = update<{ entities: { hero: Components } }>("entities.hero", (value) => {
      const hero = value as Components;
      delete hero.hp;
      hero.shield = 4;
      return hero;
    });

    const rejected = store.dispatch([
      changeComponents,
      update("entities.hero", () => { throw new Error("rejected"); }),
    ]);

    assert.equal(rejected.valid, false);
    assert.deepEqual(store.getState().entities.hero, { hp: 10 });
    assert.deepEqual([...store.getEntitiesWithComponent("hp")], ["hero"]);
    assert.equal(store.getEntitiesWithComponent("shield").size, 0);

    const accepted = store.dispatch([changeComponents]);

    assert.equal(accepted.valid, true);
    assert.deepEqual(store.getState().entities.hero, { shield: 4 });
    assert.equal(store.getEntitiesWithComponent("hp").size, 0);
    assert.deepEqual([...store.getEntitiesWithComponent("shield")], ["hero"]);
  });

  it("discards writes made by a successful removeWhere predicate", () => {
    const initial = { inventory: [{ name: "sword", charges: [2] }, { name: "potion", charges: [1] }] };
    const result = transaction(initial, [
      removeWhere("inventory", (value) => {
        const item = value as { name: string; charges: number[] };
        item.charges.push(0);
        return item.name === "potion";
      }),
    ]);

    assert.equal(result.valid, true);
    assert.deepEqual(result.state.inventory, [{ name: "sword", charges: [2] }]);
    assert.deepEqual(initial.inventory, [{ name: "sword", charges: [2] }, { name: "potion", charges: [1] }]);
  });

  it("isolates a rejected custom mutation even when its type matches a built-in", () => {
    const initial = { inventory: { gold: 10 }, party: [{ hp: 8 }] };
    const custom: Mutation<typeof initial> = {
      type: "set",
      path: "inventory.gold",
      description: "Damage the party",
      apply: (state) => {
        state.party[0].hp -= 2;
        throw new Error("rejected");
      },
    };

    const result = transaction(initial, [custom]);

    assert.equal(result.valid, false);
    assert.match(result.error?.message ?? "", /rejected/);
    assert.equal(result.state, initial);
    assert.deepEqual(result.diff.entries, []);
    assert.equal(initial.party[0].hp, 8);
  });

  it("only drafts the targeted subtree and rejects unsupported inputs before calling user code", () => {
    const initial = { hp: 10, cache: new Map([["turn", 1]]) };
    const accepted = transaction(initial, [update("hp", hp => Number(hp) - 1)]);
    assert.equal(accepted.valid, true);
    assert.equal(accepted.state.hp, 9);
    assert.equal(accepted.state.cache, initial.cache);

    let called = false;
    const rejected = transaction(initial, [
      update("cache", value => { called = true; return value; }),
    ]);
    assert.equal(rejected.valid, false);
    assert.equal(called, false);
    assert.equal(rejected.state, initial);
    assert.match(rejected.error?.message ?? "", /plain objects/);
  });

  it("distinguishes cycles from repeated references and avoids invoking accessors", () => {
    let reads = 0;
    const cyclic: { self?: object } = {};
    cyclic.self = cyclic;
    const initial = { cyclic, item: { get hp() { reads++; return 5; } } };
    const cycle = transaction(initial, [update("cyclic", value => value)]);
    assert.equal(cycle.valid, false);
    assert.match(cycle.error?.message ?? "", /cyclic/);
    const accessor = transaction(initial, [update("item", value => value)]);
    assert.equal(accessor.valid, false);
    assert.match(accessor.error?.message ?? "", /accessor/);
    assert.equal(reads, 0);
  });
});
