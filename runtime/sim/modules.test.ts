import { describe, it, assert } from "../testing/harness.ts";
import { checkRandomPlay } from "../testing/random-play.ts";
import {
  checked, combine, createRecorder, createTracer, createWorld, defineGame, defineModule, describeGame, explainChange, legalActions,
  parseManifest, replay, staleRules, step,
} from "./index.ts";
import type { ActionOf, World } from "./index.ts";
import type { AnyGame } from "./types.ts";

/** Hits cost HP. `heal` is the event with which a module can ask for HP. */
const duel = defineGame({
  id: "duel",
  revision: 1,
  events: { hurt: { who: ["hero", "ogre"], amount: "int" }, heal: { amount: "int" } },
  modifiable: { damage: { value: "int", about: { who: ["hero", "ogre"] } }, luck: { value: "number" } },
  setup: () => ({ hero: 20, ogre: 20 }),
  actions: {
    hit: {
      description: "Hit somebody", args: { who: ["hero", "ogre"], amount: "int" },
      choices: () => [{ who: "hero", amount: 2 } as const],
      run(s, { who, amount }, ctx) {
        const lost = ctx.modify("damage", amount, { who });
        ctx.emit("hurt", { who, amount: lost });
        return { ...s, [who]: s[who] - lost };
      },
    },
    guess: { description: "Try your luck", run: (s, _args, ctx) => ({ ...s, ogre: s.ogre - Math.round(ctx.modify("luck", 0.4)) }) },
  },
  reactions: [{ id: "heal", on: "heal", run: (s, { amount }) => ({ ...s, hero: s.hero + amount }) }],
});

/** Takes `points` off a hit on the hero, and loses one with each. */
const armor = defineModule(duel, {
  id: "armor",
  revision: 1,
  setup: () => ({ points: 3 }),
}, {
  modifiers: [{ id: "absorb", of: "damage", run: ({ armor }, amount, { who }) => who === "hero" ? Math.max(0, amount - armor.points) : amount }],
  reactions: [{ id: "wear", on: "hurt", run: ({ armor }, { who }) => who === "hero" && armor.points > 0 ? { points: armor.points - 1 } : armor }],
});

/** Doubles hits on a hero who is cursed. */
const curse = defineModule(duel, {
  id: "curse",
  revision: 2,
  reads: { heroIsWeak: ({ hero }) => hero < 10 },
  setup: () => ({ on: false, healed: 0 }),
  events: { cursed: {} },
}, {
  actions: {
    curse: {
      description: "Curse the hero",
      available: ({ curse }) => !curse.on || "Already cursed",
      run({ curse }, _args, ctx) {
        ctx.emit("cursed");
        return { ...curse, on: true };
      },
    },
  },
  modifiers: [{ id: "double", of: "damage", run: ({ curse }, amount, { who }) => curse.on && who === "hero" ? amount * 2 : amount }],
  systems: [{
    id: "mercy",
    run({ curse, heroIsWeak }, ctx) {
      if (!heroIsWeak) return curse;
      ctx.emit("heal", { amount: 1 });
      return { ...curse, healed: curse.healed + 1 };
    },
  }],
  invariants: [
    { id: "curse-stays", revision: 1, description: "A curse does not end", step: ({ before, after }) => !before.curse.on || after.curse.on || "it ended" },
    { id: "mercy-has-an-end", revision: 1, description: "No more than 3 HP are given", state: ({ curse }) => curse.healed <= 3 || `${curse.healed} HP` },
  ],
});

const both = combine(duel, [armor, curse], { after: { double: ["absorb"] } });
const start = <G extends AnyGame>(game: G) => createWorld(game as any, { seed: 1 }) as World<any>;
const play = (game: AnyGame, ...actions: any[]) =>
  actions.reduce((world, action) => step(game, world, [action]).world, start(game));
const hit = { type: "hit", who: "hero", amount: 10 } as const;

describe("modifiers", () => {
  it("do nothing to a game without any", () => {
    assert.deepEqual(play(duel, hit, { type: "guess" }).state, { hero: 10, ogre: 20 });
  });

  it("run in the declared order, or by ID, but never in the order of the lists", () => {
    // Armor of 3 first: (10 - 3) * 2 = 14. The curse first: 10 * 2 - 3 = 17. Undeclared, "absorb" comes before "double".
    const cursed = (after: Record<string, string[]>, modules: readonly (typeof armor | typeof curse)[] = [armor, curse]) =>
      play(combine(duel, modules, { after }), { type: "curse" }, hit).state.hero;
    // The hero is weak then, so the module heals 1
    assert.equal(cursed({ double: ["absorb"] }), 20 - 14 + 1);
    assert.equal(cursed({ absorb: ["double"] }), 20 - 17 + 1);
    assert.equal(cursed({}), 7);
    assert.equal(cursed({}, [curse, armor]), 7);
    assert.equal(cursed({ absorb: ["double"] }, [curse, armor]), 4);
  });

  it("see the state from before the rule that asks", () => {
    const twice = defineGame({
      ...duel,
      invariants: [],
      actions: {
        spend: {
          description: "Pay, then ask", run(s, _args, ctx) {
            const paid = { ...s, ogre: 0 };
            return { ...paid, hero: ctx.modify("damage", 0, { who: "ogre" }) };
          },
        },
      },
      modifiers: [{ id: "see", of: "damage", run: ({ ogre }) => ogre }],
    });
    assert.deepEqual(play(twice, { type: "spend" }).state, { hero: 20, ogre: 0 });
  });

  it("cannot return another type, and the message names the modifier", () => {
    const broken = defineGame({ ...duel, modifiers: [{ id: "half", of: "damage", run: (_, amount) => amount / 4 }] });
    const world = start(broken);
    assert.throws(() => step(broken, world, [hit]),
      /Action "hit" failed: modifier "half" of "damage": its "value" must be a whole number, not 2\.5/);
    assert.deepEqual(world.state, { hero: 20, ogre: 20 });
  });

  it("are asked with checked names and values", () => {
    const asking = (ask: (ctx: any) => unknown) =>
      () => play(defineGame({ ...duel, systems: [{ id: "ask", run: (s, ctx) => (ask(ctx), s) }] }), { type: "guess" });
    assert.throws(asking((ctx) => ctx.modify("speed", 1)), /"speed" is not one of the game's modifiable values/);
    assert.throws(asking((ctx) => ctx.modify("damage", "3", { who: "hero" })), /modifiable "damage": "value" must be a whole number/);
    assert.throws(asking((ctx) => ctx.modify("damage", 3)), /modifiable "damage": "who" is missing/);
  });

  it("are checked when the game is defined", () => {
    const run = (_: unknown, amount: number) => amount;
    assert.throws(() => defineGame({ ...duel, modifiers: [{ id: "a", of: "speed" as "damage", run }] }),
      /Modifier "a" is of "speed", which is not a modifiable value\. Known: damage, luck/);
    assert.throws(() => defineGame({ ...duel, modifiers: [{ id: "a", of: "luck", run }, { id: "b", of: "damage", after: ["a"], run }] }),
      /Modifier "b" is after "a", but they change different values \("damage" and "luck"\)/);
    assert.throws(() => defineGame({ ...duel, modifiers: [{ id: "a", of: "luck", run }, { id: "a", of: "damage", run }] }), /Modifier ID "a" is used twice/);
  });
});

describe("combine", () => {
  it("gives an ordinary game with the parts beside the game's own state", () => {
    assert.equal(both.id, "duel+armor@1+curse@2");
    assert.deepEqual(start(both).state, { hero: 20, ogre: 20, armor: { points: 3 }, curse: { on: false, healed: 0 } });
    assert.deepEqual(legalActions(both, start(both).state), [{ type: "hit", who: "hero", amount: 2 }, { type: "guess" }, { type: "curse" }]);
    assert.equal(step(both, play(both, { type: "curse" }), [{ type: "curse" }]).rejected[0].reason, "Already cursed");
  });

  it("does not change when the list does", () => {
    const other = combine(duel, [curse, armor], { after: { double: ["absorb"] } });
    const actions: ActionOf<typeof both>[] = [hit, { type: "curse" }, hit, { type: "guess" }];
    const [a, b] = [both, other].map((game) => {
      const recorder = createRecorder(game, { seed: 1 }, { checkpointEvery: 1 });
      for (const action of actions) recorder.record(step(game, recorder.world, [action]));
      return JSON.stringify(recorder.recording());
    });
    assert.equal(a, b);
  });

  it("refuses names that are used twice, all in one message", () => {
    const shape = { revision: 1, setup: () => ({}) };
    const action = { description: "", run: () => ({}) };
    const modules = [
      defineModule(duel, { ...shape, id: "one", events: { hurt: {}, spell: {} } }, { actions: { hit: action } }),
      defineModule(duel, { ...shape, id: "two", events: { spell: {} }, reads: { two: () => 1 } }, { actions: { cast: action } }),
      defineModule(duel, { ...shape, id: "two" }, { actions: { cast: action }, systems: [{ id: "tick", run: () => ({}) }] }),
      defineModule(duel, { ...shape, id: "six" }, { systems: [{ id: "tick", run: () => ({}) }] }),
    ];
    let message = "";
    try {
      combine(duel, modules, { after: { nobody: ["tick"] } });
    } catch (error) {
      message = (error as Error).message;
    }
    for (const part of [
      'Event "hurt" of module "one" is also in "duel". Rename one',
      'Event "spell" of module "two" is also in module "one". Rename one',
      'Action "hit" of module "one" is also in "duel". Rename one',
      'Action "cast" of module "two" is also in module "two". Rename one',
      'Two modules have the ID "two". Rename one',
      'Module "two" has its own ID under `reads`. Rename that entry',
      '`after` names "nobody", but no system, reaction or modifier has this ID',
      'System ID "tick" is used twice. Rename one',
    ]) assert.ok(message.includes(part), `${part}\nis not in\n${message}`);
  });

  it("refuses a module with the name of a field in the game's state", () => {
    const game = combine(duel, [defineModule(duel, { id: "hero", revision: 1, setup: () => ({}) }, {})]);
    assert.throws(() => start(game), /Module "hero" has the name of a field in the state of "duel"\. Rename the module/);
  });

  it("shows a module its own part and what it declared, and takes back only its own part", () => {
    let seen: any;
    const nosy = defineModule(duel, {
      id: "nosy", revision: 1, reads: { sum: ({ hero, ogre }) => hero + ogre }, setup: () => ({ hero: 1 }),
    }, {
      systems: [{ id: "look", run: (state) => (seen = state, { hero: 99 }) }],
    });
    const { state } = play(combine(duel, [armor, nosy]), hit);
    assert.deepEqual([seen.nosy, seen.sum, seen.hero, seen.armor, seen.state], [{ hero: 1 }, 33, undefined, undefined, undefined]);
    assert.deepEqual(state, { hero: 13, ogre: 20, armor: { points: 2 }, nosy: { hero: 99 } });
  });

  it("does not let a rule edit what it sees", () => {
    const edit = (run: (state: any) => any) =>
      () => play(combine(duel, [defineModule(duel, { id: "bad", revision: 1, setup: () => ({ n: 1 }) }, { systems: [{ id: "edit", run }] })]), hit);
    assert.throws(edit((state) => (state.bad.n = 2, state.bad)), /System "edit" failed: it edited its input/);
    assert.throws(edit((state) => (state.bad = { n: 2 }, state.bad)), /System "edit" failed: /);
    assert.throws(edit(() => undefined), /System "edit" failed: it returned nothing/);
  });

  it("says so when the part of a module is missing", () => {
    const old = { ...start(both), state: start(duel).state } as World<any>;
    assert.throws(() => step(both, old, [hit]), /modifier "absorb" of "damage": the state has no "armor", the part of that module\. A save from before/);
    const forgetful = defineGame({ ...duel, systems: [{ id: "forget", run: ({ hero, ogre }) => ({ hero, ogre }) }] });
    const game = combine(forgetful, [curse]);
    assert.throws(() => play(game, hit), /System "mercy" failed: the state has no "curse".*without `\.\.\.state`/);
  });

  it("can be combined again, for a module that needs another one", () => {
    const relic = defineModule(both, {
      id: "relic", revision: 1, reads: { cursed: ({ curse }) => curse.on }, setup: () => ({ seen: 0 }),
    }, {
      reactions: [{ id: "glow", on: "cursed", run: ({ relic }) => ({ seen: relic.seen + 1 }) }],
    });
    const game = combine(both, [relic]);
    assert.equal(game.id, "duel+armor@1+curse@2+relic@1");
    assert.deepEqual(play(game, { type: "curse" }).state.relic, { seen: 1 });
    assert.throws(() => combine(duel, [relic as any]), /Reaction "glow" is on "cursed", which is not an event/);
  });

  it("checks the invariants of its modules", () => {
    assert.equal(checkRandomPlay(both, { seed: 1 }).results.find(({ property }) => property.id === "curse-stays")!.verdict, "passed-within-bounds");
    const world = { ...start(both), state: { ...start(both).state, hero: 5, curse: { on: true, healed: 3 } } };
    assert.throws(() => step(checked(both), world, [{ type: "guess" }]), /"mercy-has-an-end" \(revision 1\): 4 HP/);
    const forgiving = combine(duel, [curse, defineModule(duel, { id: "z", revision: 1, setup: () => ({}) }, {})]);
    const lifted = { ...forgiving, systems: [{ id: "lift", run: (s: any) => ({ ...s, curse: { ...s.curse, on: false } }) }] };
    assert.throws(() => step(checked(lifted as AnyGame), { ...start(forgiving), state: { ...start(forgiving).state, curse: { on: true, healed: 0 } } }, [{ type: "guess" }] as any[]),
      /"curse-stays" \(revision 1\): it ended/);
  });

  it("makes recordings that fit only the same modules with the same revisions", () => {
    const recorder = createRecorder(both, { seed: 1 });
    recorder.record(step(both, recorder.world, [hit]));
    const recording = recorder.recording();
    assert.equal(replay(both, recording).divergence, null);
    const next = combine(duel, [{ ...armor, revision: 2 }, curse]);
    for (const other of [duel, combine(duel, [armor]), next] as AnyGame[]) {
      assert.throws(() => replay(other, recording as any), /This recording is from "duel\+armor@1\+curse@2"/);
    }
  });
});

describe("tools on a combined game", () => {
  const recorder = createRecorder(both, { seed: 1 });
  for (const action of [{ type: "curse" }, hit] as const) recorder.record(step(both, recorder.world, [action]));
  const recording = recorder.recording();

  it("explain names each modifier with the value before and after", () => {
    const { writes, attribution } = explainChange(both, recording, "state.hero", 2);
    assert.equal(attribution, "complete");
    assert.deepEqual(writes.map(({ by, before, after }) => [by, before, after]), [["action:hit", 20, 6], ["reaction:heal", 6, 7]]);
    assert.deepEqual(writes[0].modified!.map(({ by, of, about, before, after }) => ({ by, of, about, before, after })), [
      { by: "modifier:absorb", of: "damage", about: { who: "hero" }, before: 10, after: 7 },
      { by: "modifier:double", of: "damage", about: { who: "hero" }, before: 7, after: 14 },
    ]);
    assert.match(writes[0].modified![0].source!, /^runtime\/sim\/modules\.test\.ts:\d+$/);
    // The rule that a module wrote, not the engine's wrapper
    assert.deepEqual(writes[1].causes.map(({ by }) => by), ["system:mercy", "reaction:heal"]);
    assert.match(writes[1].causes[0].source!, /^runtime\/sim\/modules\.test\.ts:\d+$/);
    assert.equal(writes[1].modified, undefined);
  });

  it("explain the same with a live tracer, whose bound counts modifiers", () => {
    const tracer = createTracer(both, { fields: ["state.hero"], keep: 6 });
    let world = tracer.step(start(both), [hit]).world;
    // One write, one event and two modifiers
    assert.equal(tracer.held, 4);
    assert.equal(tracer.explain("state.hero").writes[0].modified!.length, 2);
    world = tracer.step(world, [hit]).world;
    assert.deepEqual([tracer.first, tracer.held <= 6, world.tick], [2, true, 2]);
  });

  it("find a modifier that changed since an explanation", () => {
    const explanation = explainChange(both, recording, "state.hero", 2);
    assert.deepEqual(staleRules(both, explanation), []);
    const [absorb, double] = both.modifiers!;
    const edited = { ...both, modifiers: [{ ...absorb, run: () => 1 }, double] } as unknown as AnyGame;
    assert.deepEqual(staleRules(edited, explanation).map(({ by, reason }) => [by, reason]), [["modifier:absorb", "changed"]]);
  });

  it("describe who asks for a value, who changes it and what each rule reads", () => {
    const manifest = parseManifest(JSON.stringify(describeGame(both, { runs: { fight: { recording } } })));
    assert.deepEqual(manifest.modifiable.map(({ id, askers, modifiers }) => [id, askers.map(({ by, basis }) => `${by} ${basis}`), modifiers]), [
      ["damage", ["action:hit inferred", "action:hit observed"], ["absorb", "double"]],
      ["luck", ["action:guess inferred"], []],
    ]);
    const readers = (path: string) => manifest.paths.find((entry) => entry.path === path)!.readers.map(({ by }) => by);
    assert.deepEqual(readers("state.armor.points"), ["modifier:absorb", "reaction:wear"]);
    // `mercy` declared the read. No other rule of the module used it.
    assert.deepEqual(readers("state.hero"), ["action:hit", "reaction:heal", "system:mercy"]);
    assert.ok(!readers("state").some((by) => ["reaction:wear", "system:mercy", "action:curse"].includes(by)));
    assert.deepEqual(manifest.unknown.filter(({ reason }) => /could not be followed/.test(reason)), []);
    assert.deepEqual(manifest.problems, []);
  });

  it("report modifiers of one value without a declared order", () => {
    const [problem, ...rest] = describeGame(combine(duel, [armor, curse])).problems;
    assert.deepEqual([problem.kind, problem.about, problem.names, rest.length], ["undeclared-order", ["modifier:absorb", "modifier:double"], ["damage"], 0]);
    assert.match(problem.message, /Modifiers "absorb" and "double" both change "damage"/);
  });

  it("give the lines of a module in errors", () => {
    const twin = { ...curse, id: "twin", events: {}, actions: {}, invariants: [] } as unknown as typeof curse;
    assert.throws(() => combine(duel, [curse, twin]), /System ID "mercy" is used twice\. Rename one\. See runtime\/sim\/modules\.test\.ts:\d+/);
  });
});

// Only checked by the compiler. Each line without its comment is an error.
export function _types() {
  const shape = { id: "m", revision: 1, setup: () => ({ n: 1 }) } as const;
  // Every kind of rule knows what is under `reads`
  defineModule(duel, { ...shape, reads: { weak: ({ hero }) => hero < 5 } }, {
    actions: { a: { description: "", available: ({ weak }) => weak || "No", run: ({ m, weak }) => ({ n: weak ? 1 : m.n }) } },
    systems: [{ id: "s", run: ({ m, weak }) => ({ n: weak ? 1 : m.n }) }],
    reactions: [{ id: "r", on: "hurt", run: ({ m, weak }, { amount }) => ({ n: weak ? amount : m.n }) }],
    modifiers: [{ id: "m", of: "damage", run: ({ m, weak }, amount, { who }) => weak && who === "hero" ? m.n : amount }],
    invariants: [{ id: "i", revision: 1, description: "", state: ({ m, weak }) => !weak || m.n > 0 || "No" }],
  });
  // @ts-expect-error No such value
  defineModule(duel, shape, { modifiers: [{ id: "x", of: "damge", run: (_, amount) => amount }] });
  // @ts-expect-error No such event
  defineModule(duel, shape, { reactions: [{ id: "x", on: "hurtt", run: ({ m }) => m }] });
  // @ts-expect-error `hero` is not under `reads`
  defineModule(duel, shape, { systems: [{ id: "x", run: ({ m, hero }) => (hero, m) }] });
  // @ts-expect-error No such field in its own part
  defineModule(duel, shape, { systems: [{ id: "x", run: ({ m }) => ({ n: m.nn }) }] });
  // @ts-expect-error No such field in the game
  defineModule(duel, { ...shape, reads: { weak: ({ heroo }) => heroo } }, {});
  // @ts-expect-error No such kind of rule
  defineModule(duel, shape, { system: [] });
  // @ts-expect-error No such action
  step(both, createWorld(both, { seed: 1 }), [{ type: "cruse" }]);
  // @ts-expect-error No such field in the part
  createWorld(both, { seed: 1 }).state.armor.point;
  // @ts-expect-error The game lacks what the module needs
  combine(defineGame({ id: "bare", revision: 1, setup: () => ({ hero: 1, ogre: 1 }), actions: {} }), [armor]);
}
