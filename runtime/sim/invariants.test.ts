import { describe, it, assert } from "../testing/harness.ts";
import { registerAgent } from "../agent/protocol.ts";
import { createRng } from "../state/rng.ts";
import { createMemoryStorage, createSaveStore } from "../persistence/index.ts";
import { assertState, checked, createWorld, defineGame, step } from "./index.ts";
import type { Invariant, StepResult } from "./index.ts";

type State = { hp: number; potions: number };

const events = { drank: { healed: "int" } } as const;
const actions = {
  drink: { description: "Drink a potion", available: (s: State) => s.potions > 0 || "There is no potion left" },
};

/** A hero with 10 HP and two potions. A potion heals 4, with no upper limit: the bug to find. */
function tavern(invariants: Invariant<State, typeof actions, typeof events>[], turnBased = true) {
  return defineGame({
    id: "tavern",
    revision: 1,
    turnBased,
    events,
    setup: (): State => ({ hp: 5, potions: 2 }),
    actions: {
      drink: {
        ...actions.drink,
        run(s, _args, ctx): State {
          ctx.emit("drank", { healed: 4 });
          return { hp: s.hp + 4, potions: s.potions - 1 };
        },
      },
      rest: { description: "Do nothing", run: (s) => s },
    },
    invariants,
  });
}

const hpLimit: Invariant<State, any, any> = {
  id: "hp-limit", revision: 3, description: "HP stays at 10 or below",
  state: ({ hp }) => hp <= 10 || `HP is ${hp}`,
};
const potionsRunOut: Invariant<State, any, typeof events> = {
  id: "potions-run-out", revision: 1, description: "Every drink uses up one potion",
  when: ({ events }) => events.length > 0,
  step: ({ before, after, events }) =>
    after.potions === before.potions - events.length || `${before.potions} became ${after.potions}`,
};

function messageOf(run: () => unknown): string {
  try {
    run();
    return "none";
  } catch (error) {
    return (error as Error).message;
  }
}

const drink = { type: "drink" } as const;

describe("checked", () => {
  it("throws on the step that breaks an invariant and names it with its revision", () => {
    const game = checked(tavern([hpLimit, potionsRunOut]));
    const { world } = step(game, createWorld(game, { seed: 1 }), [drink]);
    assert.deepEqual(world.state, { hp: 9, potions: 1 });
    assert.equal(messageOf(() => step(game, world, [drink])),
      'The step from tick 1 of "tavern" with [{"type":"drink"}] broke an invariant:\n- "hp-limit" (revision 3): HP is 13');
    assert.deepEqual(world.state, { hp: 9, potions: 1 });
  });

  it("leaves the results alone, and leaves the plain game unchecked", () => {
    const plain = tavern([hpLimit]);
    const game = checked(plain);
    const world = createWorld(plain, { seed: 1 });
    assert.deepEqual(step(game, world, [drink]), step(plain, world, [drink]));
    assert.equal(step(plain, step(plain, world, [drink]).world, [drink]).world.state.hp, 13);
  });

  it("checks the invariants of the game it is extended into, not the old ones", () => {
    const game = defineGame({ ...checked(tavern([hpLimit])), invariants: [potionsRunOut] });
    const world = step(game, createWorld(game, { seed: 1 }), [drink]).world;
    assert.equal(step(game, world, [drink]).world.state.hp, 13);
  });

  it("reaches agents, who are told, and whose broken step is not committed", () => {
    const game = checked(tavern([hpLimit]));
    let world = createWorld(game, { seed: 1 });
    const agent = registerAgent({ game, world: () => world, commit: (result) => { world = result.world; } });
    assert.equal(agent.executeAction("drink").ok, true);
    const { ok, error = "" } = agent.executeAction("drink");
    assert.equal(ok, false);
    assert.match(error, /"hp-limit" \(revision 3\): HP is 13/);
    assert.equal(world.state.hp, 9);
  });

  it("does not take a check that cannot answer for a pass", () => {
    const broken = (state: unknown) => messageOf(() => {
      const game = checked(tavern([{ ...hpLimit, state: state as (s: State) => true }]));
      step(game, createWorld(game, { seed: 1 }), [drink]);
    });
    assert.match(broken(() => { throw new Error("no such field"); }), /"hp-limit" \(revision 3\) could not be checked: no such field/);
    assert.match(broken(() => {}), /could not be checked: it returned undefined. Return true, or the reason/);
    assert.match(broken(() => false), /could not be checked: it returned false/);
    assert.match(broken(() => ""), /could not be checked: it returned ""/);
  });
});

describe("assertState", () => {
  it("throws for a state that breaks an invariant, and leaves out promises about steps", () => {
    const game = tavern([hpLimit, potionsRunOut]);
    assert.equal(assertState(game, { hp: 10, potions: 2 }), undefined);
    assert.throws(() => assertState(game, { hp: 13, potions: 2 }), /"hp-limit": HP is 13$/);
  });

  it("names an invariant that cannot read the state", () => {
    const game = tavern([{ ...hpLimit, state: (s) => s.hp.toFixed(0) === "5" || "HP is not 5" }]);
    assert.throws(() => assertState(game, { potions: 2 } as State), /"hp-limit" could not be checked: .*toFixed/);
  });

  it("keeps a save that breaks an invariant from loading, and from being written", () => {
    const game = tavern([hpLimit]);
    const storage = createMemoryStorage();
    createSaveStore<State>({ version: 1, storage }).save({ hp: 13, potions: 2 });
    const store = createSaveStore<State>({ version: 1, storage, validate: (state) => assertState(game, state) });
    const loaded = store.load();
    assert.equal(loaded.ok, false);
    assert.match(loaded.ok ? "" : `${loaded.reason}: ${loaded.message}`, /^invalid-state: .*"hp-limit": HP is 13/);
    assert.equal(store.save({ hp: 11, potions: 2 }, { slot: "other" }).ok, false);
    assert.equal(store.save({ hp: 9, potions: 2 }, { slot: "other" }).ok, true);
  });
});

describe("rejection is atomic", () => {
  // The step itself keeps this promise, so hand the check results in which it did not.
  function judge(tamper: (result: StepResult) => Partial<StepResult>, turnBased: boolean, refusedOnly = false): string {
    const game = checked(tavern([], turnBased));
    const world = { ...createWorld(game, { seed: 1 }), state: { hp: 1, potions: 1 } };
    const list = refusedOnly ? [drink] : [drink, drink, { type: "rest" } as const];
    const before = refusedOnly ? { ...world, state: { hp: 1, potions: 0 } } : world;
    const result: StepResult = step(tavern([], turnBased), before, list);
    assert.equal(result.rejected.length, 1);
    return messageOf(() => game.check!(game, before, list, { ...result, ...tamper(result) }));
  }
  const rng = createRng(1);
  rng.float();

  for (const turnBased of [true, false]) {
    for (const refusedOnly of [true, false]) {
      it(`holds for a real step and notices any change (turnBased ${turnBased}, refused only ${refusedOnly})`, () => {
        const check = (tamper: Parameters<typeof judge>[0]) => judge(tamper, turnBased, refusedOnly);
        assert.equal(check(() => ({})), "none");
        assert.match(check(({ world }) => ({ world: { ...world, state: { hp: 0, potions: 0 } } })),
          /"engine.rejection-is-atomic" \(revision 1\): the state is not the same as without the refused "drink"/);
        assert.match(check(({ world }) => ({ world: { ...world, rng: rng.snapshot() } })), /the random cursor is not the same/);
        assert.match(check(({ world }) => ({ world: { ...world, tick: world.tick + 1 } })), /the tick is not the same/);
        assert.match(check(({ events }) => ({ events: [...events, { type: "drank", healed: 0, cause: { action: "drink", index: 1 } }] })),
          /the list of events is not the same/);
      });
    }
  }
});

describe("rejection is atomic for an action with two events", () => {
  // The events of one action share their `cause`. The check makes one for each, which is no difference.
  const shelf = defineGame({
    id: "shelf",
    revision: 1,
    events: { noise: { loud: "int" }, fell: { what: "string" } },
    setup: () => ({ vases: 1 }),
    actions: {
      paw: {
        description: "Push a vase off the shelf",
        available: ({ vases }) => vases > 0 || "There is no vase left",
        run({ vases }, _args, ctx) {
          ctx.emit("fell", { what: "vase" });
          ctx.emit("noise", { loud: 3 });
          return { vases: vases - 1 };
        },
      },
    },
  });
  const paw = { type: "paw" } as const;
  const world = createWorld(shelf, { seed: 1 });

  it("holds when another action of the same step is refused", () => {
    const { rejected, events } = step(checked(shelf), world, [paw, paw]);
    assert.equal(rejected.length, 1);
    assert.deepEqual(events.map(({ type }) => type), ["fell", "noise"]);
  });

  it("still notices an event that changed, is missing or has another cause", () => {
    const result: StepResult = step(shelf, world, [paw, paw]);
    const [fell, noise] = result.events as readonly any[];
    for (const events of [[fell, { ...noise, loud: 4 }], [fell], [fell, { ...noise, cause: { action: "paw", index: 1 } }]]) {
      assert.match(messageOf(() => checked(shelf).check!(shelf, world, [paw, paw], { ...result, events } as StepResult)),
        /the list of events is not the same as without the refused "paw"/);
    }
  });
});

describe("defineGame", () => {
  it("rejects a repeated invariant ID and the engine's prefix", () => {
    const problems = messageOf(() => tavern([hpLimit, hpLimit, { ...hpLimit, id: "engine.hp" }]));
    assert.match(problems, /Invariant ID "hp-limit" is used twice. Rename one/);
    assert.match(problems, /Invariant "engine.hp" uses the engine's prefix. Rename it/);
  });
});

/** Checked by the compiler. */
export function _types(): void {
  defineGame({
    id: "types",
    revision: 1,
    events: { moved: { to: ["left", "right"] } },
    setup: () => ({ x: 0 }),
    actions: {
      move: {
        description: "Move", args: { steps: "int" },
        choices: ({ x }) => [{ steps: x + 1 }],
        run: (s, { steps }) => ({ x: s.x + steps }),
      },
      jump: {
        description: "Jump", args: { height: "int" },
        // @ts-expect-error the argument is called height
        choices: () => [{ steps: 1 }],
        run: (s) => s,
      },
    },
    invariants: [
      { id: "a", revision: 1, description: "x is positive", when: (s) => s.x > 1, state: (s) => s.x >= 0 || `x is ${s.x}` },
      {
        id: "b", revision: 1, description: "x follows the moves",
        when: ({ actions }) => actions.some((action) => action.type === "move" && action.steps > 0),
        step({ before, after, events }) {
          const to: "left" | "right" | undefined = events[0]?.to;
          return after.x > before.x || `moved ${to}`;
        },
      },
      // @ts-expect-error a failure needs a reason
      { id: "c", revision: 1, description: "x is positive", state: (s) => s.x >= 0 },
      // @ts-expect-error y is not in the state
      { id: "d", revision: 1, description: "y is positive", state: (s) => s.y >= 0 || "no" },
      // @ts-expect-error it needs `state` or `step`
      { id: "e", revision: 1, description: "Nothing" },
    ],
  });
}
