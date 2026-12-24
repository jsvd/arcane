import { describe, it, assert } from "../testing/harness.ts";
import { createRng } from "../state/rng.ts";
import { createStore } from "../state/store.ts";
import type { GameStore } from "../state/store.ts";
import { removeKey, update } from "../state/transaction.ts";
import type { DiffEntry } from "../state/transaction.ts";
import { registerAgent } from "./protocol.ts";

type Unit = { hp: number; shield?: number; stunned?: boolean };
type Battle = { turn: number; units: Record<string, Unit> };

const makeBattle = (): Battle => ({
  turn: 1,
  units: { hero: { hp: 10 }, goblin: { hp: 6, shield: 1 } },
});

type Notice = { pattern: string; path: string; to: unknown; from: unknown; diff: readonly DiffEntry[] };

/** Record every notification in delivery order, across several overlapping patterns. */
function watch<S>(store: GameStore<S>, patterns: string[]): Notice[] {
  const notices: Notice[] = [];
  for (const pattern of patterns) {
    store.observe(pattern, (to, from, { path, diff }) => {
      notices.push({ pattern, path, to, from, diff: diff.entries });
    });
  }
  return notices;
}

function battleAgent(store: GameStore<Battle>) {
  return registerAgent<Battle>({
    name: "battle",
    store,
    actions: {
      hit: {
        description: "Break the goblin's shield, stun it and deal damage",
        handler: (s, args) => {
          const { shield: _, ...goblin } = s.units.goblin;
          const damage = (args.damage as number) ?? 1;
          return {
            ...s,
            turn: s.turn + 1,
            units: { ...s.units, goblin: { ...goblin, hp: goblin.hp - damage, stunned: true } },
          };
        },
      },
      wait: { description: "Change nothing", handler: (s) => s },
      editThenThrow: {
        description: "Edit the working state, then fail",
        handler: (s) => {
          s.units.hero.hp = 0;
          s.units.ghost = { hp: 1, stunned: true };
          throw new Error("illegal move");
        },
      },
      corrupt: {
        description: "Return a value that cannot be saved",
        handler: (s) => {
          s.units.hero.hp = NaN;
          return s;
        },
      },
    },
  });
}

describe("agent action commits", () => {
  it("records one transaction and one notification for a hit", () => {
    const store = createStore({ hp: 10 });
    const notices = watch(store, ["hp"]);
    const agent = registerAgent({
      name: "hit",
      store,
      actions: { hit: { description: "Lose 1 HP", handler: (s) => ({ ...s, hp: s.hp - 1 }) } },
    });

    const result = agent.executeAction("hit");

    assert.ok(result.ok, result.error);
    assert.equal(result.state.hp, 9);
    assert.equal(store.getState().hp, 9);
    const entries = [{ path: "hp", from: 10, to: 9 }];
    assert.deepEqual(notices, [{ pattern: "hp", path: "hp", to: 9, from: 10, diff: entries }]);
    assert.equal(store.getHistory().length, 1);
    assert.deepEqual(store.getHistory()[0].diff.entries, entries);
  });

  it("matches a player dispatch in state, notifications, diff, history and component index", () => {
    const patterns = ["units.*.hp", "units.goblin.shield", "turn", "units.*.*"];
    const player = createStore(makeBattle());
    const viaAgent = createStore(makeBattle());
    player.enableComponentIndex("units");
    viaAgent.enableComponentIndex("units");
    const playerNotices = watch(player, patterns);
    const agentNotices = watch(viaAgent, patterns);
    const agent = battleAgent(viaAgent);

    for (const damage of [2, 3]) {
      const dispatched = player.dispatch([
        update("turn", (turn) => (turn as number) + 1),
        ...(damage === 2 ? [removeKey<Battle>("units.goblin.shield")] : []),
        update("units.goblin", (goblin) => {
          const { hp, ...rest } = goblin as Unit;
          return { ...rest, hp: hp - damage, stunned: true };
        }),
      ]);
      assert.equal(dispatched.valid, true);
      const executed = agent.executeAction("hit", JSON.stringify({ damage }));
      assert.ok(executed.ok, executed.error);
    }

    assert.deepEqual(viaAgent.getState(), {
      turn: 3,
      units: { hero: { hp: 10 }, goblin: { hp: 1, stunned: true } },
    });
    assert.deepEqual(viaAgent.getState(), player.getState());

    // Hand-written expectation, so a defect shared by both paths cannot hide.
    assert.deepEqual(agentNotices.slice(0, 7).map(({ pattern, path, from, to }) => [pattern, path, from, to]), [
      ["turn", "turn", 1, 2],
      ["units.*.hp", "units.goblin.hp", 6, 4],
      ["units.*.*", "units.goblin.hp", 6, 4],
      ["units.goblin.shield", "units.goblin.shield", 1, undefined],
      ["units.*.*", "units.goblin.shield", 1, undefined],
      ["units.*.*", "units.goblin.stunned", undefined, true],
      ["turn", "turn", 2, 3],
    ]);
    assert.deepEqual(agentNotices, playerNotices);

    assert.equal(viaAgent.getHistory().length, 2);
    assert.deepEqual(
      viaAgent.getHistory().map((record) => record.diff),
      player.getHistory().map((record) => record.diff),
    );

    for (const store of [player, viaAgent]) {
      assert.deepEqual([...store.getEntitiesWithComponent("stunned")], ["goblin"]);
      assert.deepEqual([...store.getEntitiesWithComponent("shield")], []);
      assert.deepEqual([...store.getEntitiesWithComponent("hp")], ["hero", "goblin"]);
    }
  });

  it("records an action that changes nothing without notifying, like a player dispatch", () => {
    const store = createStore(makeBattle());
    const notices = watch(store, ["*", "units.*.*"]);
    assert.ok(battleAgent(store).executeAction("wait").ok);
    assert.equal(store.getHistory().length, 1);
    assert.deepEqual(store.getHistory()[0].diff.entries, []);
    assert.deepEqual(notices, []);
  });

  it("keeps previews, rejections, exceptions and rewinds out of the event stream", () => {
    const store = createStore(makeBattle());
    store.enableComponentIndex("units");
    const notices = watch(store, ["*", "units.*", "units.*.*"]);
    const agent = battleAgent(store);
    const start = store.getState();

    const preview = agent.simulateAction("hit");
    assert.ok(preview.ok, preview.error);
    assert.equal(preview.state.units.goblin.hp, 5);
    preview.state.units.hero.hp = 0;

    for (const run of [agent.simulateAction, agent.executeAction]) {
      assert.match(run("dance").error!, /Unknown action: dance/);
      assert.match(run("hit", "{bad").error!, /Invalid JSON args/);
      assert.match(run("editThenThrow").error!, /illegal move/);
      assert.match(run("corrupt").error!, /\$\.units\.hero\.hp/);
      for (const [name, args] of [["dance"], ["hit", "{bad"], ["editThenThrow"], ["corrupt"]]) {
        assert.equal(run(name, args).ok, false);
      }
    }

    assert.equal(store.getState(), start);
    assert.deepEqual(store.getState(), makeBattle());
    assert.deepEqual(store.getHistory(), []);
    assert.deepEqual(notices, []);
    assert.equal(store.getEntitiesWithComponent("stunned").size, 0);

    agent.executeAction("hit");
    const committed = notices.length;
    agent.rewind();
    assert.deepEqual(store.getState(), makeBattle());
    assert.equal(notices.length, committed);
    assert.equal(store.getHistory().length, 1);
    assert.equal(store.getEntitiesWithComponent("stunned").size, 0);
  });

  it("reports the action name and arguments, and can reapply the recorded mutation", () => {
    const store = createStore({ log: [] as number[][] });
    const agent = registerAgent({
      name: "log",
      store,
      actions: {
        append: {
          description: "Append values",
          // Editing args must not change what the history entry does later.
          handler: (s, args) => {
            const values = args.values as number[];
            values.push(values.length);
            return { log: [...s.log, values] };
          },
        },
      },
    });

    agent.executeAction("append", '{"values":[7]}');
    assert.equal(store.getHistory()[0].mutations.length, 1);
    const [mutation] = store.getHistory()[0].mutations;
    assert.equal(mutation.type, "action");
    assert.equal(mutation.description, 'Agent action append {"values":[7]}');
    assert.deepEqual(mutation.apply({ log: [] }), { log: [[7, 1]] });
    assert.deepEqual(mutation.apply({ log: [[1]] }), { log: [[1], [7, 1]] });
    assert.deepEqual(store.getState(), { log: [[7, 1]] });
  });

  it("notifies once with the RNG cursor before and after a roll", () => {
    const store = createStore({ rng: createRng(7), roll: 0 });
    const cursors: unknown[] = [];
    store.observe<ReturnType<typeof createRng>>("rng", (to, from) => {
      cursors.push([from.snapshot(), to.snapshot()]);
    });
    const agent = registerAgent({
      name: "dice",
      store,
      actions: { roll: { description: "Roll", handler: (s) => ({ ...s, roll: s.rng.int(1, 100) }) } },
    });

    const control = createRng(7);
    const before = control.snapshot();
    const expected = control.int(1, 100);
    assert.equal(agent.executeAction("roll").state.roll, expected);
    assert.deepEqual(cursors, [[before, control.snapshot()]]);
    assert.deepEqual(store.getHistory()[0].diff.entries.map((entry) => entry.path), ["rng", "roll"]);
  });

  it("includes observer follow-ups in the returned state, in commit order", () => {
    const store = createStore({ hp: 1, phase: "playing" });
    store.observe<number>("hp", (hp) => {
      if (hp <= 0) store.dispatch([update("phase", () => "dead")]);
    });
    const agent = registerAgent({
      name: "death",
      store,
      actions: { hit: { description: "Lose 1 HP", handler: (s) => ({ ...s, hp: s.hp - 1 }) } },
    });

    assert.deepEqual(agent.executeAction("hit").state, { hp: 0, phase: "dead" });
    assert.deepEqual(store.getHistory().map((r) => r.diff.entries[0].path), ["hp", "phase"]);
  });

  it("does not report a committed action as failed when an observer throws", () => {
    const store = createStore({ hp: 10 });
    store.observe("hp", () => { throw new Error("no audio device"); });
    const agent = registerAgent({
      name: "observer failure",
      store,
      actions: { hit: { description: "Lose 1 HP", handler: (s) => ({ ...s, hp: s.hp - 1 }) } },
    });

    assert.deepEqual(agent.executeAction("hit"), {
      ok: true,
      state: { hp: 9 },
      error: "Action committed, but an observer failed: no audio device",
    });
    assert.equal(store.getState().hp, 9);
    assert.equal(store.getHistory().length, 1);
  });

  it("reports the same reason from preview and execution for any thrown value", () => {
    const store = createStore({ hp: 10 });
    const thrown: Record<string, unknown> = {
      error: new Error("blocked"), string: "blocked", null: null, opaque: Object.create(null),
    };
    const actions = Object.fromEntries(Object.entries(thrown).map(([name, value]) =>
      [name, { description: name, handler: () => { throw value; } }]));
    const agent = registerAgent({ name: "throws", store, actions });

    for (const [name, reason] of [
      ["error", "blocked"], ["string", "blocked"], ["null", "null"], ["opaque", "unknown error"],
    ]) {
      const state = { hp: 10 };
      assert.deepEqual(agent.simulateAction(name), { ok: false, state, error: `Simulation failed: ${reason}` });
      assert.deepEqual(agent.executeAction(name), { ok: false, state, error: `Action failed: ${reason}` });
    }
    assert.deepEqual(store.getHistory(), []);
  });

  it("refreshes the component index when an action loads or unloads a level", () => {
    type World = { level: { entities: Record<string, Unit> } | null };
    const store = createStore<World>({ level: null });
    store.enableComponentIndex("level.entities");
    const agent = registerAgent<World>({
      name: "levels",
      store,
      actions: {
        load: { description: "Load", handler: () => ({ level: { entities: { hero: { hp: 10 } } } }) },
        unload: { description: "Unload", handler: () => ({ level: null }) },
      },
    });

    agent.executeAction("load");
    assert.deepEqual([...store.getEntitiesWithComponent("hp")], ["hero"]);
    agent.executeAction("unload");
    assert.deepEqual([...store.getEntitiesWithComponent("hp")], []);
  });

  it("restores the original snapshot on every rewind, even after the live state is edited", () => {
    const store = createStore({ hp: 10 });
    const agent = registerAgent({ name: "rewind", store });
    for (let i = 0; i < 2; i++) {
      agent.rewind();
      assert.equal(store.getState().hp, 10);
      (store.getState() as { hp: number }).hp = 0;
    }
  });

  it("calls a plain setter once per committed action and never for a preview or failure", () => {
    let state = { hp: 10 };
    const writes: number[] = [];
    const agent = registerAgent({
      name: "plain",
      getState: () => state,
      setState: (next) => { state = next; writes.push(next.hp); },
      actions: {
        hit: { description: "Lose 1 HP", handler: (s) => ({ hp: s.hp - 1 }) },
        fail: { description: "Fail", handler: (s) => { s.hp = 0; throw new Error("nope"); } },
        corrupt: { description: "Return an unsaveable state", handler: () => ({ hp: NaN }) },
      },
    });

    agent.simulateAction("hit");
    agent.simulateAction("fail");
    assert.equal(agent.executeAction("fail").ok, false);
    assert.equal(agent.executeAction("corrupt").ok, false);
    assert.deepEqual(writes, []);
    assert.deepEqual(agent.executeAction("hit"), { ok: true, state: { hp: 9 } });
    assert.deepEqual(writes, [9]);
    agent.rewind();
    assert.deepEqual(writes, [9, 10]);
  });
  it("reports a plain setter that throws as a failure", () => {
    const agent = registerAgent({
      name: "read-only",
      getState: () => ({ hp: 10 }),
      setState: () => { throw new Error("read-only"); },
      actions: { hit: { description: "Lose 1 HP", handler: (s) => ({ hp: s.hp - 1 }) } },
    });
    assert.deepEqual(agent.executeAction("hit"), {
      ok: false, state: { hp: 10 }, error: "Action failed: read-only",
    });
  });
});
