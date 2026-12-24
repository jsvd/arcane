import { describe, it, assert } from "../testing/harness.ts";
import { decodeSnapshot, encodeSnapshot } from "../state/snapshot-codec.ts";
import { createRng } from "../state/rng.ts";
import { createRecorder, createWorld, defineGame, replay, step } from "./index.ts";
import type { ActionOf, EventOf, ReactionRule, Recording, StateOf, StepResult, SystemRule } from "./index.ts";

type State = { hero: number; goblin: number; thorns: number; log: string[] };

const events = {
  damage: { target: ["hero", "goblin"], amount: "int" },
  defeated: { target: ["hero", "goblin"] },
  rested: {},
} as const;
type Reaction = ReactionRule<State, typeof events>;
type System = SystemRule<State, typeof events>;

/** A fight with one swing per tick. Tests add their own systems and reactions. */
function fight(rules: { systems?: System[]; reactions?: Reaction[]; turnBased?: boolean; maxEvents?: number } = {}) {
  return defineGame({
    id: "fight",
    revision: 1,
    events,
    setup: (): State => ({ hero: 10, goblin: 6, thorns: 1, log: [] }),
    actions: {
      hit: {
        description: "Hit the goblin for a given amount",
        args: { amount: "int" },
        available: (s) => s.goblin > 0 || "The goblin is already dead",
        run(s, { amount }, ctx) {
          ctx.emit("damage", { target: "goblin", amount });
          return { ...s, goblin: s.goblin - amount };
        },
      },
      swing: {
        description: "Hit the goblin for a random amount",
        available: (s) => s.goblin > 0 || "The goblin is already dead",
        run(s, _args, ctx) {
          const amount = ctx.rng.int(1, 3);
          ctx.emit("damage", { target: "goblin", amount });
          return { ...s, goblin: s.goblin - amount };
        },
      },
      rest: {
        description: "Do nothing",
        run(s, _args, ctx) {
          ctx.emit("rested");
          return s;
        },
      },
    },
    ...rules,
  });
}

const start = (game: ReturnType<typeof fight>, state?: Partial<State>) => {
  const world = createWorld(game, { seed: 7 });
  return { ...world, state: { ...world.state, ...state } };
};
/** The error of a step that must fail. */
function failure(run: () => unknown): Error {
  try {
    run();
  } catch (error) {
    return error as Error;
  }
  throw new Error("The step did not fail");
}
const note = (id: string, after?: string[]): System =>
  ({ id, after, run: (s) => ({ ...s, log: [...s.log, id] }) });

describe("defineGame", () => {
  const problems = (rules: Parameters<typeof fight>[0]) => {
    try {
      fight(rules);
      return "none";
    } catch (error) {
      return (error as Error).message;
    }
  };
  const react = (id: string, after?: string[]): Reaction => ({ id, on: "damage", after, run: (s) => s });

  it("rejects a repeated system or reaction ID", () => {
    assert.match(problems({ reactions: [react("thorns"), react("thorns")] }), /Reaction ID "thorns" is used twice. Rename one/);
    assert.match(problems({ systems: [note("poison"), note("poison")] }), /System ID "poison" is used twice/);
  });

  it("rejects an unknown `after` and lists the known IDs", () => {
    assert.match(problems({ reactions: [react("finisher", ["thorn"]), react("thorns")] }),
      /Reaction "finisher" is after "thorn", which does not exist. Known: finisher, thorns/);
  });

  it("names the rules of an order cycle, and only those", () => {
    const message = problems({ systems: [note("a", ["c"]), note("b", ["a"]), note("c", ["b"]), note("d", ["a"])] });
    assert.match(message, /System order has a cycle: "a" after "c" after "b" after "a". Remove one "after"/);
    assert.match(problems({ systems: [note("a", ["a"])] }), /cycle: "a" after "a"/);
  });

  it("rejects an order between reactions to different events", () => {
    assert.match(problems({ reactions: [react("thorns"), { id: "wake", on: "rested", after: ["thorns"], run: (s) => s }] }),
      /"wake" is after "thorns", but they react to different events \("rested" and "damage"\)/);
  });

  it("rejects a tick rate that cannot work", () => {
    const define = (rules: object) => () => fight(rules);
    assert.throws(define({ tickRate: 0 }), /tickRate is 0. Use a number of ticks per second, such as 60/);
    assert.throws(define({ tickRate: NaN }), /tickRate is NaN/);
    assert.throws(define({ tickRate: 60, turnBased: true }), /cannot have both turnBased and tickRate/);
  });

  it("rejects an unknown event, a reserved field and an unknown field kind", () => {
    const define = () => defineGame({
      id: "broken",
      revision: 1,
      events: { hurt: { cause: "string" } },
      setup: () => ({ hp: 1 }),
      actions: {
        heal: {
          description: "Heal",
          // @ts-expect-error integer is not a field kind
          args: { type: "string", amount: "integer" },
          run: (s: { hp: number }) => s,
        },
      },
      // @ts-expect-error damage is not an event
      reactions: [{ id: "thorns", on: "damage", run: (s) => s }],
    });
    assert.throws(define, new RegExp([
      'Game "broken" has problems:',
      '- Action "heal" cannot have a field named "type". Rename it',
      '- Action "heal" field "amount" is "integer". Use "int", "number", "string", "boolean" or a list of strings',
      '- Event "hurt" cannot have a field named "cause". Rename it',
      '- Reaction "thorns" is on "damage", which is not an event. Known: hurt',
    ].join("\n")));
  });
});

describe("createWorld", () => {
  it("draws from the seed and stores the cursor", () => {
    const deck = defineGame({
      id: "deck", revision: 1, setup: (rng) => ({ cards: [...rng.shuffle([1, 2, 3, 4, 5])] }), actions: {},
    });
    const world = createWorld(deck, { seed: 3 });
    const rng = createRng(3);
    assert.deepEqual(world.state.cards, rng.shuffle([1, 2, 3, 4, 5]));
    assert.deepEqual(world.rng, rng.snapshot());
    assert.equal(world.tick, 0);
  });

  it("refuses state that a save could not keep, with its path", () => {
    const create = (value: unknown) => () =>
      createWorld(defineGame({ id: "bad", revision: 1, setup: () => ({ hero: { value } }), actions: {} }), { seed: 1 });
    assert.throws(create(NaN), /state.hero.value is NaN/);
    assert.throws(create(new Map()), /state.hero.value is a Map, not plain data/);
    assert.throws(create(createRng(1)), /state.hero.value.int is a function/);
  });
});

describe("step", () => {
  it("applies an action and reports its event and cause", () => {
    const game = fight();
    const world = start(game);
    const result = step(game, world, [{ type: "hit", amount: 2 }]);
    assert.deepEqual(result, {
      world: { tick: 1, rng: world.rng, state: { hero: 10, goblin: 4, thorns: 1, log: [] } },
      events: [{ type: "damage", target: "goblin", amount: 2, cause: { action: "hit", index: 0 } }],
      applied: [{ type: "hit", amount: 2 }],
      rejected: [],
    });
    assert.equal(world.state.goblin, 6);
  });

  it("gives the same result for the same world, also after a save", () => {
    const game = fight();
    const world = step(game, start(game), [{ type: "swing" }]).world;
    const saved = encodeSnapshot(world);
    const next = step(game, world, [{ type: "swing" }]);
    assert.deepEqual(step(game, world, [{ type: "swing" }]), next);
    assert.deepEqual(step(game, decodeSnapshot<typeof world>(saved), [{ type: "swing" }]), next);
    assert.equal(encodeSnapshot(world), saved);
  });

  it("continues one random stream from step to step", () => {
    const game = fight();
    let world = start(game, { goblin: 100 });
    const amounts: number[] = [];
    for (let i = 0; i < 20; i++) {
      const result = step(game, world, [{ type: "swing" }]);
      world = result.world;
      amounts.push(...result.events.map((event) => event.type === "damage" ? event.amount : 0));
    }
    const rng = createRng(7);
    assert.deepEqual(amounts, Array.from({ length: 20 }, () => rng.int(1, 3)));
  });

  it("rejects an illegal action without a draw and runs the others", () => {
    const game = fight();
    const world = start(game, { goblin: 1 });
    const [dead, swing, rest] = [{ type: "hit", amount: 1 }, { type: "swing" }, { type: "rest" }] as const;
    const result = step(game, world, [dead, swing, rest]);
    assert.deepEqual(result.rejected, [{ index: 1, action: swing, reason: "The goblin is already dead" }]);
    assert.deepEqual(result.applied, [dead, rest]);
    assert.deepEqual(result.events.map(({ type, cause }) => [type, cause]), [
      ["damage", { action: "hit", index: 0 }], ["rested", { action: "rest", index: 2 }],
    ]);
    assert.deepEqual(result.world.rng, world.rng);
    assert.equal(result.world.state.goblin, 0);
  });

  it("rejects unknown actions and bad arguments with a reason that says what to send", () => {
    const game = fight();
    const world = start(game);
    const reason = (action: unknown) => {
      const { rejected, world: next } = step(game, world, [action as ActionOf<typeof game>]);
      assert.equal(next.state, world.state);
      return rejected[0].reason;
    };
    assert.equal(reason({ type: "hti" }), 'Unknown action "hti". Use hit, swing, rest');
    assert.equal(reason({ type: "constructor" }), 'Unknown action "constructor". Use hit, swing, rest');
    assert.equal(reason({ type: "hit" }), 'hit: "amount" is missing. It must be a whole number');
    assert.equal(reason({ type: "hit", amount: "2" }), 'hit: "amount" must be a whole number, not "2"');
    assert.equal(reason({ type: "hit", amount: NaN }), 'hit: "amount" must be a whole number, not NaN');
    assert.equal(reason({ type: "hit", amount: 1, target: "hero" }), 'hit: "target" is not expected. Use amount');
    assert.equal(reason({ type: "rest", long: true }), 'rest: "long" is not expected. There are no fields');
  });

  it("checks each kind of argument", () => {
    const game = defineGame({
      id: "kinds", revision: 1, setup: () => ({}),
      actions: {
        set: {
          description: "Take one of each",
          args: { ratio: "number", name: "string", on: "boolean", side: ["left", "right"] },
          run: (s) => s,
        },
      },
    });
    const good = { type: "set", ratio: 0.5, name: "a", on: false, side: "left" } as const;
    const reasons = [{}, { ratio: "1" }, { name: 1 }, { on: 0 }, { side: "up" }].map((bad) =>
      step(game, createWorld(game, { seed: 1 }), [{ ...good, ...bad } as typeof good]).rejected[0]?.reason);
    assert.deepEqual(reasons, [
      undefined,
      'set: "ratio" must be a number, not "1"',
      'set: "name" must be a string, not 1',
      'set: "on" must be true or false, not 0',
      'set: "side" must be one of left, right, not "up"',
    ]);
  });

  it("runs systems after the actions, in declared order for any registration order", () => {
    const systems = [note("walk"), note("poison", ["walk"]), note("burn"), note("alarm", ["poison"])];
    for (const list of [systems, [...systems].reverse()]) {
      const game = fight({ systems: list });
      assert.deepEqual(step(game, start(game), []).world.state.log, ["burn", "walk", "poison", "alarm"]);
    }
  });

  describe("reactions", () => {
    const thorns: Reaction = {
      id: "thorns", on: "damage",
      run(s, { target }, ctx) {
        if (target !== "goblin" || s.thorns === 0) return s;
        ctx.emit("damage", { target: "hero", amount: 1 });
        return { ...s, hero: s.hero - 1, thorns: s.thorns - 1 };
      },
    };
    const finisher: Reaction = {
      id: "finisher", on: "damage", after: ["thorns"],
      run(s, { target }, ctx) {
        if (target !== "goblin" || s.goblin !== 1 || s.thorns !== 0) return s;
        ctx.emit("defeated", { target: "goblin" });
        return { ...s, goblin: 0 };
      },
    };

    it("run in declared order for any registration order, and name what they answer", () => {
      for (const reactions of [[thorns, finisher], [finisher, thorns]]) {
        const game = fight({ reactions });
        const result = step(game, start(game), [{ type: "hit", amount: 5 }]);
        assert.deepEqual(result.world.state, { hero: 9, goblin: 0, thorns: 0, log: [] });
        assert.deepEqual(result.events, [
          { type: "damage", target: "goblin", amount: 5, cause: { action: "hit", index: 0 } },
          { type: "damage", target: "hero", amount: 1, cause: { reaction: "thorns", event: 0 } },
          { type: "defeated", target: "goblin", cause: { reaction: "finisher", event: 0 } },
        ]);
      }
    });

    it("finish before the next action and before the systems", () => {
      const log = (id: string): Reaction =>
        ({ id, on: "damage", run: (s, { amount }) => ({ ...s, log: [...s.log, `${id} ${amount}`] }) });
      const game = fight({ reactions: [log("saw")], systems: [note("tick")] });
      const { state } = step(game, start(game), [{ type: "hit", amount: 1 }, { type: "hit", amount: 2 }]).world;
      assert.deepEqual(state.log, ["saw 1", "saw 2", "tick"]);
    });

    it("stop at the event limit and name the loop", () => {
      const spite: Reaction = {
        id: "spite", on: "damage",
        run(s, { target }, ctx) {
          ctx.emit("damage", { target: target === "hero" ? "goblin" : "hero", amount: 1 });
          return s;
        },
      };
      const game = fight({ reactions: [spite], maxEvents: 8 });
      assert.match(failure(() => step(game, start(game), [{ type: "hit", amount: 1 }])).message, /Reaction "spite" to "damage" failed: more than 8 events in one step.*damage by spite, damage by spite/);
    });
  });

  it("throws when a rule throws, names the rule and leaves the world alone", () => {
    const bug = new Error("no such spell");
    const systems: System[] = [{ id: "magic", run: () => { throw bug; } }];
    const game = fight({ systems });
    const world = start(game);
    const saved = encodeSnapshot(world);
    const error = failure(() => step(game, world, [{ type: "swing" }]));
    assert.equal(error.message, 'System "magic" failed: no such spell');
    assert.equal(error.cause, bug);
    assert.equal(encodeSnapshot(world), saved);
  });

  it("names the rule for any thrown value", () => {
    const thrown: [unknown, string][] =
      [["blocked", "blocked"], [null, "null"], [Object.create(null), "unknown error"]];
    for (const [value, reason] of thrown) {
      const game = fight({ systems: [{ id: "magic", run: () => { throw value; } }] });
      assert.equal(failure(() => step(game, start(game), [])).message, `System "magic" failed: ${reason}`);
    }
  });

  it("refuses a cycle and accepts a repeated object", () => {
    const cyclic: { self?: object } = {};
    cyclic.self = cyclic;
    const item = { charges: 2 };
    const extend = (value: unknown) => {
      const game = fight({ systems: [{ id: "extra", run: (s) => ({ ...s, extra: value }) as State }] });
      return () => step(game, start(game), []);
    };
    const message = 'System "extra" failed: state has a cycle, or is nested too deeply';
    assert.equal(failure(extend({ deep: cyclic })).message, message);
    // Refused again: nothing on the cycle was taken as checked.
    assert.equal(failure(extend({ deep: cyclic })).message, message);
    assert.equal((extend([item, item])().world.state as State & { extra: unknown[] }).extra.length, 2);
  });

  it("gives rules a copy of the arguments", () => {
    const game = defineGame({
      id: "args", revision: 1, setup: () => ({ total: 0 }),
      actions: {
        add: {
          description: "Add an amount",
          args: { amount: "int" },
          run(s, args) {
            (args as { amount: number }).amount += 1;
            return { total: s.total + args.amount };
          },
        },
      },
    });
    const action = { type: "add", amount: 2 } as const;
    const world = createWorld(game, { seed: 1 });
    assert.equal(step(game, world, [action]).world.state.total, 3);
    assert.equal(step(game, world, [action]).world.state.total, 3);
    assert.equal(action.amount, 2);
  });

  it("explains a rule that edits its input, returns nothing or returns bad state", () => {
    const message = (run: System["run"]) => {
      const game = fight({ systems: [{ id: "bad", run }] });
      return failure(() => step(game, start(game), [])).message;
    };
    const hint = /System "bad" failed: it edited its input \(.*\). Return a new object/;
    assert.match(message((s) => { s.hero = 1; return s; }), hint);
    assert.match(message((s) => { s.log.push("a"); return s; }), hint);
    assert.match(message((s) => { delete (s as Partial<State>).thorns; return s; }), hint);
    assert.match(message((() => {}) as unknown as System["run"]), /it returned nothing. Return the next state/);
    assert.match(message((s) => ({ ...s, hero: s.hero / 0 })), /state.hero is Infinity/);
    assert.match(message((s, ctx) => { ctx.emit("damage", { target: "hero", amount: 0.5 }); return s; }),
      /event "damage": "amount" must be a whole number, not 0.5/);
  });

  it("refuses a bad world every time", () => {
    const game = fight();
    const world = start(game, { hero: NaN });
    for (let i = 0; i < 2; i++) {
      assert.equal(failure(() => step(game, world, [])).message, "The given world failed: state.hero is NaN");
    }
  });

  it("freezes the result, so code outside the rules cannot edit it either", () => {
    const game = fight();
    const { world, events: [event] } = step(game, start(game), [{ type: "hit", amount: 1 }]);
    assert.throws(() => { world.state.hero = 0; }, /read only/);
    assert.throws(() => { (event as { amount: number }).amount = 9; }, /read only/);
  });

  it("passes time on every step, but only for an applied action when the game is turn based", () => {
    const ticks = (turnBased: boolean, actions: ActionOf<ReturnType<typeof fight>>[]) => {
      const game = fight({ turnBased, systems: [note("enemies")] });
      const world = start(game, { goblin: 0 });
      const next = step(game, world, actions).world;
      return [next.tick, next.state.log.length, next === world];
    };
    const [illegal, legal] = [{ type: "swing" }, { type: "rest" }] as const;
    assert.deepEqual(ticks(false, []), [1, 1, false]);
    assert.deepEqual(ticks(false, [illegal]), [1, 1, false]);
    assert.deepEqual(ticks(true, []), [0, 0, true]);
    assert.deepEqual(ticks(true, [illegal]), [0, 0, true]);
    assert.deepEqual(ticks(true, [illegal, legal]), [1, 1, false]);
  });
});

/** Checked by the compiler. The calls below never run. */
export function _types(): void {
  const game = defineGame({
    id: "types",
    revision: 1,
    events: { moved: { to: ["left", "right"] } },
    setup: (rng) => ({ x: rng.int(0, 9) }),
    actions: {
      move: {
        description: "Move",
        args: { to: ["left", "right"], steps: "int" },
        run(s, { to, steps }, ctx) {
          const side: "left" | "right" = to;
          ctx.emit("moved", { to: side });
          // @ts-expect-error up is not a side
          ctx.emit("moved", { to: "up" });
          // @ts-expect-error the event needs its field
          ctx.emit("moved");
          return { x: s.x + steps };
        },
      },
    },
    reactions: [{ id: "step", on: "moved", run: (s, event) => ({ x: event.to === "left" ? s.x - 1 : s.x }) }],
  });
  const world = createWorld(game, { seed: 1 });
  const state: StateOf<typeof game> = world.state;
  const result: StepResult<typeof game> = step(game, world, [{ type: "move", to: "left", steps: state.x }]);
  const moved: EventOf<typeof game> | undefined = result.events.find((event) => event.type === "moved");
  const to: "left" | "right" | undefined = moved?.to;
  // @ts-expect-error unknown action
  step(game, world, [{ type: "fly" }]);
  // @ts-expect-error missing argument
  step(game, world, [{ type: "move", to }]);

  const maze = defineGame({ id: "maze", revision: 1, setup: (_rng, { size }: { size: number }) => ({ size }), actions: {} });
  createWorld(maze, { seed: 1, options: { size: 3 } });
  // @ts-expect-error the maze needs a size
  createWorld(maze, { seed: 1 });
  // @ts-expect-error the size is a number
  createWorld(maze, { seed: 1, options: { size: "3" } });
  // @ts-expect-error this game takes no options
  createWorld(game, { seed: 1, options: { size: 3 } });
  const recorder = createRecorder(game, { seed: 1 });
  const recording: Recording<typeof game> = recorder.recording();
  replay(game, { ...recording, ticks: [[{ type: "move", to: "left", steps: 1 }]] });
  // @ts-expect-error up is not a side
  replay(game, { ...recording, ticks: [[{ type: "move", to: "up", steps: 1 }]] });

  defineGame({
    id: "mistakes",
    revision: 1,
    setup: () => ({ x: 0 }),
    actions: {
      // @ts-expect-error a condition needs a reason
      wait: { description: "Wait", available: (s) => s.x > 0, run: (s) => s },
      // @ts-expect-error the next state is missing
      stop: { description: "Stop", run() {} },
      go: { description: "Go left", run: (s) => ({ x: s.x - 1 }) },
      // @ts-expect-error an action name can only be used once
      go: { description: "Go right", run: (s) => ({ x: s.x + 1 }) },
    },
  });
}
