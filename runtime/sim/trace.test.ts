import { describe, it, assert } from "../testing/harness.ts";
import { encodeSnapshot } from "../state/snapshot-codec.ts";
import { battler } from "../../demos/card-battler/card-battler.ts";
import { encounter, routes } from "../../demos/roguelike/encounter.ts";
import { createRng } from "../state/rng.ts";
import {
  checked, createRecorder, createTracer, createWorld, defineGame, describeGame, explainChange, legalActions, staleRules, step,
} from "./index.ts";
import type { ActionOf, Explanation, Recording, World } from "./index.ts";
import type { AnyGame } from "./types.ts";

type Hero = { hp: number; armor: number };
type State = { hero: Hero; foes: { hp: number }[]; strikes: number; box: { inner: { gems: number } } };

const events = { attack: { amount: "int" }, wounded: { lost: "int" } } as const;

/** The line of the caller, to compare with the sources of an explanation. */
const line = (): number => Number(/:(\d+):\d+\)?$/.exec(new Error().stack!.split("\n")[2])![1]);

const afterArmor = (hero: Hero, amount: number): number => Math.max(0, amount - hero.armor); const armorLine = line();

const duelLine = line();
const duel = defineGame({
  id: "duel",
  revision: 1,
  events,
  setup: (): State => ({ hero: { hp: 10, armor: 2 }, foes: [{ hp: 4 }, { hp: 5 }], strikes: 0, box: { inner: { gems: 0 } } }),
  actions: {
    strike: {
      description: "A foe hits the hero",
      args: { amount: "int" },
      available: (_s, { amount }) => amount > 0 || "Too weak",
      run(s, { amount }, ctx): State {
        ctx.emit("attack", { amount });
        return { ...s, strikes: s.strikes + 1 };
      },
    },
    stab: {
      description: "The hero hits the second foe",
      run: (s): State => ({ ...s, foes: [s.foes[0], { hp: s.foes[1].hp - 2 }] }),
    },
    fail: {
      description: "Changes the hero and then breaks",
      run(s, _args, ctx): State {
        ctx.emit("attack", { amount: 1000 });
        return s;
      },
    },
  },
  reactions: [
    {
      id: "wound", on: "attack",
      run(s, { amount }, ctx): State {
        if (amount === 1000) throw new Error("broken");
        const lost = afterArmor(s.hero, amount);
        ctx.emit("wounded", { lost });
        return { ...s, hero: { ...s.hero, hp: s.hero.hp - lost } };
      },
    },
    { id: "bandage", on: "wounded", run: (s): State => ({ ...s, hero: { ...s.hero, hp: s.hero.hp + 1 } }) },
  ],
  systems: [
    // Only heals a hurt hero, so that a tick without a strike changes nothing at full health.
    { id: "heal", run: (s): State => (s.hero.hp < 10 ? { ...s, hero: { ...s.hero, hp: Math.min(10, s.hero.hp + 3) } } : s) },
  ],
});
type Duel = typeof duel;

const HP = "state.hero.hp";
const strike = (amount: number) => ({ type: "strike", amount }) as const;

/** Play ticks on a tracer and on a recorder. */
function play(ticks: readonly (readonly ActionOf<Duel>[])[], options?: Parameters<typeof createTracer>[1]) {
  const tracer = createTracer(duel, options);
  const recorder = createRecorder(duel, { seed: 1 });
  for (const actions of ticks) recorder.record(tracer.step(recorder.world, actions));
  return { tracer, recorder, recording: recorder.recording() };
}
/** Who changed the field, and from what to what. */
const steps = ({ writes }: Explanation) => writes.map(({ by, before, after }) => [by, before, after]);
const chain = ({ writes }: Explanation, i: number) =>
  writes[i].causes.map(({ by, event }) => event ? `${event.type} ${JSON.stringify(event.values)} > ${by}` : by);
const messageOf = (run: () => unknown): string => {
  try {
    run();
    return "none";
  } catch (error) {
    return (error as Error).message;
  }
};

describe("a traced change", () => {
  it("has every value and cause of damage, armor and healing in one tick, in order", () => {
    // 7 damage less 2 armor takes 10 to 5. The bandage adds 1, and healing adds 3.
    const { tracer, recording } = play([[strike(7)]]);
    const live = tracer.explain(HP, 1);
    assert.deepEqual([live.game, live.revision, live.field, live.tick], ["duel", 1, HP, 1]);
    assert.deepEqual([live.attribution, live.unknown, live.from, live.to], ["complete", [], 10, 9]);
    assert.deepEqual(steps(live), [["reaction:wound", 10, 5], ["reaction:bandage", 5, 6], ["system:heal", 6, 9]]);
    assert.deepEqual(chain(live, 0), ["action:strike", 'attack {"amount":7} > reaction:wound']);
    // A nested event leads back over the reaction that emitted it to the action.
    assert.deepEqual(chain(live, 1),
      ["action:strike", 'attack {"amount":7} > reaction:wound', 'wounded {"lost":5} > reaction:bandage']);
    assert.deepEqual(chain(live, 2), ["system:heal"]);
    assert.deepEqual(live.writes[0].causes[0].action, { type: "strike", amount: 7 });
    assert.deepEqual(live.writes[1].causes[2].event?.index, 1);

    // The recording also tells what the writer looked at. That is where the armor shows.
    const { reads = [] } = explainChange(duel, recording, HP, 1).writes[0];
    assert.deepEqual(reads.find(({ path }) => path === "state.hero.armor"),
      { path: "state.hero.armor", value: 2, at: `runtime/sim/trace.test.ts:${armorLine}` });
    assert.equal(reads.find(({ path }) => path === HP)?.value, 10);
  });

  it("names rules and lines as the manifest does", () => {
    const { tracer, recording } = play([[strike(7)]]);
    const { actions, reactions, systems } = describeGame(duel, { runs: { one: { recording } } });
    const sources = Object.fromEntries([
      ...actions.map(({ id, source }) => [`action:${id}`, source]), ...reactions.map(({ id, source }) => [`reaction:${id}`, source]),
      ...systems.map(({ id, source }) => [`system:${id}`, source]),
    ]);
    const causes = tracer.explain(HP, 1).writes.flatMap((write) => write.causes);
    assert.equal(causes.length, 6);
    for (const { by, source } of causes) assert.equal(source, sources[by]);
    // `run` of strike, 11 lines below, takes its arguments apart in its first line.
    assert.equal(causes[0].source, `runtime/sim/trace.test.ts:${duelLine + 11}`);
  });

  it("leaves out refused actions and says which of several did it", () => {
    const { tracer, recording } = play([[strike(0), strike(4), strike(-1), strike(5)]]);
    const explanation = tracer.explain("state.strikes", 1);
    assert.deepEqual(steps(explanation), [["action:strike", 0, 1], ["action:strike", 1, 2]]);
    assert.deepEqual(explanation.writes.map(({ causes }) => causes[0].action), [strike(4), strike(5)]);
    assert.deepEqual(explainChange(duel, recording, "state.strikes", 1).writes.map(({ causes }) => causes[0].action), [strike(4), strike(5)]);

    const refused = play([[strike(0)]]).tracer.explain(HP, 1);
    assert.deepEqual([refused.attribution, refused.writes, refused.from, refused.to], ["complete", [], 10, 10]);
  });

  it("keeps nothing of a step that throws", () => {
    const tracer = createTracer(duel);
    const world = tracer.step(createWorld(duel, { seed: 1 }), [strike(7)]).world;
    assert.match(messageOf(() => tracer.step(world, [strike(3), { type: "fail" }])), /broken/);
    assert.deepEqual([tracer.first, tracer.last], [1, 1]);
    tracer.step(world, [strike(4)]);
    // 9, less 4 with 2 armor.
    assert.deepEqual(steps(tracer.explain(HP, 2))[0], ["reaction:wound", 9, 7]);
  });

  it("finds the latest change when no tick is given", () => {
    const { tracer } = play([[strike(7)], [{ type: "stab" }], [], []]);
    assert.equal(tracer.explain("state.foes[1].hp").tick, 2);
    assert.deepEqual(steps(tracer.explain("state.foes[1].hp")), [["action:stab", 5, 3]]);
    const never = tracer.explain("state.foes[0].hp");
    assert.deepEqual([never.attribution, never.tick], ["unknown", null]);
    assert.match(never.unknown[0], /No change was seen in ticks 1 to 4/);
  });
});

describe("what cannot be known is reported as unknown", () => {
  const edited = (world: World<State>, hp: number): World<State> => ({ ...world, state: { ...world.state, hero: { ...world.state.hero, hp } } });

  it("a world that was edited between two steps", () => {
    const tracer = createTracer(duel);
    const { world } = tracer.step(createWorld(duel, { seed: 1 }), []);
    tracer.step(edited(world, 4), [strike(3)]);
    const mixed = tracer.explain(HP, 2);
    // Healing then goes on from the edited value. Nobody is named for the edit itself.
    assert.deepEqual(steps(mixed), [[null, 10, 4], ["reaction:wound", 4, 3], ["reaction:bandage", 3, 4], ["system:heal", 4, 7]]);
    assert.deepEqual([mixed.attribution, mixed.writes[0].causes], ["incomplete", []]);
    assert.match(mixed.unknown[0], /changed outside the rules/);
    // Another field of the same tick is not affected.
    assert.equal(tracer.explain("state.strikes", 2).attribution, "complete");

    const again = createTracer(duel);
    const from = again.step(createWorld(duel, { seed: 1 }), []).world;
    again.step(edited(from, 10 + 5), []);
    assert.deepEqual([again.explain(HP, 2).attribution, steps(again.explain(HP, 2))], ["unknown", [[null, 10, 15]]]);
  });

  it("an object edited in place, also while an action is looked at", () => {
    // A frozen object that holds an unfrozen one is the way around the engine's freezing.
    const loose = (gems: number) => Object.freeze({ inner: { gems } });
    let touch: { gems: number } | null = null;
    const game = defineGame({
      ...duel,
      invariants: [],
      actions: {
        peek: {
          description: "Its guard edits the state",
          available: () => {
            if (touch) touch.gems += 100;
            return true;
          },
          run: (s: State): State => ({ ...s, strikes: s.strikes + 1 }),
        },
      },
    });
    const tracer = createTracer(game);
    const start = createWorld(game, { seed: 1 });
    const world = tracer.step({ ...start, state: { ...start.state, box: loose(1) } }, []).world;
    world.state.box.inner.gems = 7;
    const next = tracer.step(world, []).world;
    assert.deepEqual(steps(tracer.explain("state.box.inner.gems", 2)), [[null, 1, 7]]);
    touch = next.state.box.inner;
    tracer.step(next, [{ type: "peek" }]);
    assert.deepEqual(steps(tracer.explain("state.box.inner.gems", 3)), [[null, 7, 107]]);
    // What the trace holds is a copy, so a later edit does not reach it.
    touch.gems = 0;
    assert.equal(tracer.explain("state.box.inner.gems", 3).to, 107);
  });

  it("a tick that was dropped, not played or before the start", () => {
    const { tracer } = play(Array.from({ length: 10 }, () => [strike(3)]), { fields: [HP], keep: 10 });
    // One damage gets through and the bandage makes up for it, so each tick has 2 writes and 2 events.
    assert.deepEqual([tracer.first, tracer.last, tracer.held], [9, 10, 8]);
    assert.equal(tracer.explain(HP, 9).attribution, "complete");
    const dropped = tracer.explain(HP, 8);
    assert.deepEqual([dropped.attribution, dropped.writes, dropped.from, dropped.to], ["unknown", [], undefined, undefined]);
    assert.match(dropped.unknown[0], /Tick 8 is not in this trace. It covers ticks 9 to 10/);
    assert.match(tracer.explain(HP, 11).unknown[0], /Tick 11 is not in this trace/);
    assert.match(createTracer(duel).explain(HP, 1).unknown[0], /No step was traced yet/);
  });

  it("a field that is not traced or does not exist", () => {
    const { tracer } = play([[strike(7)]], { fields: [HP] });
    const other = tracer.explain("state.strikes", 1);
    assert.deepEqual([other.attribution, other.writes], ["unknown", []]);
    assert.match(other.unknown[0], /state.strikes is not traced. This trace has state.hero.hp/);
    assert.equal(tracer.explain("state.hero", 1).attribution, "unknown");
    const typo = play([[strike(7)]]).tracer.explain("state.hero.hpp", 1);
    assert.deepEqual([typo.attribution, typo.unknown], ["unknown", ["There is no state.hero.hpp at tick 1"]]);
    assert.match(messageOf(() => tracer.explain("hero.hp", 1)), /must start with "state"/);
    assert.match(messageOf(() => createTracer(duel, { fields: ["state..hp"] })), /state..hp/);
    assert.match(messageOf(() => tracer.explain("state.foes[*].hp", 1)), /one entry/);
  });

  it("what came before a rewind or another run", () => {
    const tracer = createTracer(duel);
    const start = createWorld(duel, { seed: 1 });
    const one = tracer.step(start, [strike(7)]).world;
    tracer.step(one, [strike(7)]);
    // Another future of tick 1. Its ticks must not be mixed with those of the one that was left.
    tracer.step(one, [{ type: "stab" }]);
    assert.deepEqual([tracer.first, tracer.last], [2, 2]);
    assert.deepEqual(steps(tracer.explain(HP, 2)), [["system:heal", 9, 10]]);
    // A loaded save with another tick is another run, not an edit.
    tracer.step({ ...edited(one, 3), tick: 40 }, []);
    assert.deepEqual([tracer.first, steps(tracer.explain(HP, 41))], [41, [["system:heal", 3, 6]]]);
  });
});

describe("a trace is bounded and filtered", () => {
  it("never holds more than asked for, not even within one tick", () => {
    const tracer = createTracer(duel, { keep: 12 });
    let world = createWorld(duel, { seed: 1 });
    for (let i = 0; i < 200; i++) {
      world = tracer.step(world, Array.from({ length: i % 9 }, () => strike(3))).world;
      assert.ok(tracer.held <= 12, `${tracer.held} held`);
    }
    // Eight strikes are more than fit, so even the latest tick is gone and says so.
    world = tracer.step(world, Array.from({ length: 8 }, () => strike(3))).world;
    assert.deepEqual([tracer.held, tracer.explain(HP, world.tick).attribution], [0, "unknown"]);
    for (const keep of [0, 1.5, -1]) assert.match(messageOf(() => createTracer(duel, { keep })), /keep/);
  });

  it("holds only changes of the given fields, and any entry of a list with [*]", () => {
    const ticks = [[strike(7)], [{ type: "stab" }], [{ type: "stab" }]] as const;
    // Two writes, one for each stab. The hits and their events are not kept.
    const { tracer } = play(ticks, { fields: ["state.foes[*].hp"] });
    assert.equal(tracer.held, 2);
    assert.deepEqual(steps(tracer.explain("state.foes[1].hp", 3)), [["action:stab", 3, 1]]);
    assert.deepEqual(steps(tracer.explain("state.foes[0].hp", 3)), []);
    const all = play(ticks).tracer;
    assert.deepEqual(steps(all.explain("state.foes[1].hp", 3)), [["action:stab", 3, 1]]);
    // A field inside an object that was replaced, and the object around a field.
    assert.deepEqual(steps(all.explain("state.hero", 1))[0], ["reaction:wound", { hp: 10, armor: 2 }, { hp: 5, armor: 2 }]);
  });
});

describe("tracing changes nothing", () => {
  /** Play random legal and refused actions with and without a tracer. */
  function same<G extends AnyGame>(game: G, seed: number, length: number): void {
    const rng = createRng(seed);
    const tracer = createTracer(game);
    let world = createWorld(game, { seed } as never);
    let traced = world;
    let changes = 0;
    for (let i = 0; i < length; i++) {
      const legal = legalActions(game, world.state);
      if (legal.length === 0) break;
      const actions = [rng.pick(legal), { type: "no such action" } as never, rng.pick(legal)].slice(0, rng.int(1, 3));
      const [plain, watched] = [step(game, world, actions), tracer.step(traced, actions)];
      assert.equal(encodeSnapshot(watched), encodeSnapshot(plain));
      if (plain.world.state !== world.state) changes++;
      [world, traced] = [plain.world, watched.world];
    }
    assert.ok(changes > 10, `only ${changes} ticks changed anything`);
  }
  it("in random games, with dice, shuffles and refused actions", () => {
    for (const seed of [1, 2, 3, 4, 5]) same(battler, seed, 150);
    for (const seed of [1, 2, 3]) same(encounter, seed, 12);
  });

  it("and still checks the invariants of a checked game", () => {
    const never = { id: "unhurt", revision: 1, description: "The hero is never hurt", state: (s: State) => s.hero.hp === 10 || "hurt" };
    const game = checked(defineGame({ ...duel, invariants: [never] }));
    const tracer = createTracer(game);
    assert.match(messageOf(() => tracer.step(createWorld(game, { seed: 1 }), [strike(9)])), /unhurt/);
  });
});

describe("an explanation from a recording", () => {
  const withoutReads = ({ writes, ...rest }: Explanation): unknown => ({ ...rest, writes: writes.map(({ reads: _, ...write }) => write) });

  it("is the one from the live game", () => {
    const { tracer, recording } = play([[strike(0), strike(7)], [], [{ type: "stab" }, strike(9)]]);
    for (const [path, tick] of [[HP, 1], [HP, 2], [HP, 3], ["state.foes[1].hp", 3], ["state.strikes", 2]] as const) {
      assert.deepEqual(withoutReads(explainChange(duel, recording, path, tick)), withoutReads(tracer.explain(path, tick)));
    }
    // The hit that ends the encounter: 5 attack, 1 for the sword and 2 for Focus.
    const recorder = createRecorder(encounter, { seed: 1 });
    for (const action of routes.damage) recorder.record(step(encounter, recorder.world, [action]));
    const hit = explainChange(encounter, recorder.recording(), "state.game.entities[0].hp", 6);
    assert.deepEqual(steps(hit), [["action:move", 10, 2]]);
    const read = (path: string) => hit.writes[0].reads?.find((entry) => entry.path === path)?.value;
    assert.deepEqual([read("state.game.player.attack"), read("state.equipment"), read("state.focusUntil")], [5, "Sword", 6]);
  });

  it("refuses another revision and rules that play it differently", () => {
    const { recording } = play([[strike(7)], [strike(7)]]);
    assert.match(messageOf(() => explainChange({ ...duel, revision: 2 }, recording, HP, 1)), /revision 1, but the game is at revision 2/);
    const weaker = { ...duel, systems: [{ id: "heal", run: (s: State) => ({ ...s, hero: { ...s.hero, hp: s.hero.hp + 1 } }) }] } as unknown as Duel;
    assert.match(messageOf(() => explainChange(weaker, recording, HP, 2)), /no longer play the recording the same/);
    assert.match(messageOf(() => explainChange(weaker, recording, HP, 1)), /no longer play the recording the same/);
    // With the world of every tick in the recording, only playing the tick itself shows the difference.
    const recorder = createRecorder(duel, { seed: 1 }, { checkpointEvery: 1, hashes: false });
    recorder.record(step(duel, recorder.world, [strike(7)]));
    assert.match(messageOf(() => explainChange(weaker, recorder.recording(), HP, 1)), /Cannot explain tick 1.*state.hero.hp differs/);
    assert.equal(explainChange(duel, recorder.recording(), HP, 1).attribution, "complete");
  });

  it("does not claim more than the recording can show", () => {
    const { recording } = play([[strike(7)], [strike(7)]]);
    const { hashes: _, ...unchecked } = recording;
    const doubtful = explainChange(duel, unchecked as Recording<Duel>, HP, 1);
    assert.deepEqual([doubtful.attribution, steps(doubtful).length], ["incomplete", 3]);
    assert.match(doubtful.unknown[0], /no hash/);
    for (const [tick, reason] of [[0, /starts at tick 0/], [3, /covers ticks 0 to 2/]] as const) {
      const outside = explainChange(duel, recording, HP, tick);
      assert.deepEqual([outside.attribution, outside.writes], ["unknown", []]);
      assert.match(outside.unknown[0], reason);
    }
    const short = createRecorder(duel, { seed: 1 }, { keep: 3 });
    for (let i = 0; i < 20; i++) short.record(step(duel, short.world, [strike(3)]));
    assert.match(explainChange(duel, short.recording(), HP, 2).unknown[0], /were dropped/);
  });

  it("says when what a rule reads could not be followed", () => {
    // The stand-ins that show what a rule reads are not frozen, so this rule gives them another answer.
    const fussy = {
      ...duel, systems: [{ id: "heal", run: (s: State): State => ({ ...s, hero: { ...s.hero, hp: Object.isFrozen(s.hero) ? 1 : 2 } }) }],
    } as unknown as Duel;
    const recorder = createRecorder(fussy, { seed: 1 });
    recorder.record(step(fussy, recorder.world, []));
    const explanation = explainChange(fussy, recorder.recording(), HP, 1);
    assert.deepEqual([explanation.attribution, steps(explanation)], ["complete", [["system:heal", 10, 1]]]);
    assert.equal(explanation.writes[0].reads, undefined);
    assert.match(explanation.unknown[0], /system:heal reads could not be followed/);
  });
});

describe("rules that changed after an explanation was made", () => {
  const { tracer } = play([[strike(7)]]);
  const explanation = JSON.parse(JSON.stringify(tracer.explain(HP, 1))) as Explanation;
  const reasons = (game: AnyGame) => staleRules(game, explanation).map(({ by, reason }) => `${by}: ${reason}`);

  it("are named, whether they moved, changed or are gone", () => {
    assert.deepEqual(staleRules(duel, explanation), []);
    const [bandage, wound] = duel.reactions!;
    assert.deepEqual(reasons({ ...duel, reactions: [wound] }), ["reaction:bandage: gone"]);
    // The same text on another line.
    const copied: typeof bandage = { id: "bandage", on: "wounded", run: (s): State => ({ ...s, hero: { ...s.hero, hp: s.hero.hp + 1 } }) };
    assert.deepEqual(reasons({ ...duel, reactions: [wound, copied] } as AnyGame), ["reaction:bandage: moved"]);
    const doubled = { ...bandage, run: (s: State): State => ({ ...s, hero: { ...s.hero, hp: s.hero.hp + 2 } }) };
    assert.deepEqual(reasons({ ...duel, reactions: [wound, doubled] } as AnyGame), ["reaction:bandage: changed"]);
    const [{ was, now }] = staleRules({ ...duel, reactions: [wound, doubled] } as AnyGame, explanation);
    assert.ok(was !== now && /^runtime\/sim\/trace.test.ts:\d+$/.test(now!), `${was} ${now}`);
  });

  it("make every rule doubtful when the game or its revision is another one", () => {
    assert.deepEqual(reasons({ ...duel, revision: 2 }), ["game:duel: revision"]);
    assert.deepEqual(reasons({ ...duel, id: "other" }), ["game:duel: gone"]);
  });
});
