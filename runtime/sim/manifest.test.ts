import { describe, it, assert } from "../testing/harness.ts";
import { createRecorder, defineGame, describeGame, encodeRecording, parseManifest, step } from "./index.ts";
import type { ActionOf, GameManifest, ReactionRule, Recording, SystemRule } from "./index.ts";
import { _DEFINED_AT, _placesOf } from "./source.ts";
import type { AnyGame } from "./types.ts";

type Unit = { hp: number; pos: { x: number } };
type State = { hero: Unit; foes: Unit[]; weapon: { power: number }; gold: number; log: string[]; extra?: { venom: number } };

const events = {
  hit: { target: ["foe", "hero"], amount: "int" },
  looted: { gold: "int" },
  won: {},
} as const;
type System = SystemRule<State, typeof events>;
type Reaction = ReactionRule<State, typeof events>;

const newState = (): State => ({
  hero: { hp: 10, pos: { x: 0 } }, foes: [{ hp: 6, pos: { x: 1 } }, { hp: 6, pos: { x: 2 } }],
  weapon: { power: 2 }, gold: 0, log: [],
});

/** The line of the caller, to compare with the places in a manifest. */
const line = (): number => Number(/:(\d+):\d+\)?$/.exec(new Error().stack!.split("\n")[2])![1]);
const FILE = "runtime/sim/manifest.test.ts";

const powerOf = (state: State): number => state.weapon.power; const powerLine = line();

const attackLine = line() + 6;
const actions = {
  attack: {
    description: "Hit the first foe",
    args: { twice: "boolean" },
    available: (s: State) => s.foes[0].hp > 0 || "It is dead",
    run(s: State, { twice }: { twice: boolean }, ctx: any): State {
      const amount = powerOf(s) * (twice ? 2 : 1);
      ctx.emit("hit", { target: "foe", amount });
      const [first, ...others] = s.foes;
      return { ...s, foes: [{ ...first, hp: first.hp - amount }, ...others] };
    },
  },
  wait: { description: "Do nothing", run: (s: State) => s },
} as const;

function arena(rules: { systems?: readonly System[]; reactions?: readonly Reaction[] } = {}) {
  return defineGame({
    id: "arena",
    revision: 3,
    turnBased: true,
    events,
    setup: newState,
    actions,
    ...rules,
  });
}
type Arena = ReturnType<typeof arena>;

const attack = { type: "attack", twice: false } as const;
function record<G extends AnyGame>(game: G, list: readonly ActionOf<G>[]): Recording<G> {
  const recorder = createRecorder(game, { seed: 1 } as never);
  for (const action of list) recorder.record(step(game, recorder.world, [action]));
  return recorder.recording();
}
/** Describe a game after two attacks. */
const played = (game: Arena, views?: Parameters<typeof describeGame<Arena>>[1]) =>
  describeGame(game, { runs: { fight: { recording: record(game, [attack, attack]) } }, ...views });

const pathOf = ({ paths }: GameManifest, path: string) => paths.find((entry) => entry.path === path);
const readersOf = (manifest: GameManifest, path: string) =>
  pathOf(manifest, path)?.readers.map(({ by, basis, whole }) => `${by} ${whole ? "whole" : basis}`) ?? [];
const writersOf = (manifest: GameManifest, path: string) => pathOf(manifest, path)?.writers.map(({ by }) => by) ?? [];
const reasonFor = ({ unknown }: GameManifest, ref: string) => unknown.find(({ about }) => about === ref)?.reason ?? "none";
const messageOf = (run: () => unknown): string => {
  try {
    run();
    return "none";
  } catch (error) {
    return (error as Error).message;
  }
};

const venom: Reaction = {
  id: "venom", on: "hit",
  run: (s) => ({ ...s, foes: s.foes.map((foe) => ({ ...foe, hp: foe.hp - 1 })), extra: { venom: (s.extra?.venom ?? 0) + 1 } }),
};
const drain: Reaction = { id: "drain", on: "hit", run: (s) => ({ ...s, hero: { ...s.hero, hp: s.hero.hp + 1 } }) };
const execute: Reaction = {
  id: "execute", on: "hit",
  run: (s) => ({ ...s, foes: s.foes.map((foe) => (foe.hp < 3 ? { ...foe, hp: 0 } : foe)) }),
};

describe("describeGame", () => {
  it("lists what a game declares, with rules in the order they run", () => {
    const pay: System = { id: "pay", after: ["upkeep"], run: (s) => ({ ...s, gold: s.gold + 1 }) };
    const upkeep: System = { id: "upkeep", run: (s) => ({ ...s, gold: s.gold * 2 }) };
    const manifest = describeGame(arena({ systems: [pay, upkeep], reactions: [venom, { ...drain, after: ["venom"] }] }));
    assert.deepEqual([manifest.format, manifest.version, manifest.game, manifest.revision, manifest.turnBased, manifest.tickRate],
      ["arcane.manifest", 1, "arena", 3, true, null]);
    assert.deepEqual(manifest.actions.map(({ id, args, guard }) => [id, args, guard !== null]),
      [["attack", { twice: "boolean" }, true], ["wait", {}, false]]);
    assert.deepEqual(manifest.systems.map(({ id, after }) => [id, after]), [["upkeep", []], ["pay", ["upkeep"]]]);
    assert.deepEqual(manifest.reactions.map(({ id, on, after }) => [id, on, after]),
      [["venom", "hit", []], ["drain", "hit", ["venom"]]]);
    assert.deepEqual(manifest.events.map(({ id, fields, reactions }) => [id, fields, reactions]), [
      ["hit", { amount: "int", target: ["foe", "hero"] }, ["venom", "drain"]], ["looted", { gold: "int" }, []], ["won", {}, []],
    ]);
  });

  it("gives the same text for the same registrations in another order", () => {
    const reverse = <T extends object>(record: T): T => Object.fromEntries(Object.entries(record).reverse()) as T;
    const pay: System = { id: "pay", after: ["upkeep", "tax"], run: (s) => ({ ...s, gold: s.gold + 1 }) };
    const tax: System = { id: "tax", run: (s) => ({ ...s, gold: s.gold - 1 }) };
    const upkeep: System = { id: "upkeep", run: (s) => ({ ...s, gold: s.gold * 2 }) };
    const describeIn = (forward: boolean) => {
      const turn = <T>(items: T[]): T[] => (forward ? items : items.reverse());
      const game = arena({
        systems: turn([{ ...pay, after: turn(["upkeep", "tax"]) }, tax, upkeep]), reactions: turn([venom, drain, execute]),
      });
      const ordered = forward ? game : defineGame({
        ...game, actions: reverse(game.actions), events: { ...reverse(events), hit: reverse(events.hit) },
      });
      const runs = { a: { recording: record(game, [attack]) }, b: { recording: record(game, [attack, attack]) } };
      const views = { hud: (s: State) => s.hero.hp, map: turn(["state.gold", "state.nowhere", "state.gone"]) };
      return describeGame(ordered as Arena, { runs: forward ? runs : reverse(runs), views: forward ? views : reverse(views) });
    };
    const manifest = describeIn(true);
    // The other game is defined on another line.
    const same = { ...describeIn(false), source: manifest.source };
    assert.equal(JSON.stringify(same), JSON.stringify(manifest));
    assert.ok(manifest.problems.length > 2);
  });

  it("needs no world: nothing is set up, no rule gets past its first input, and the effects stay unknown", () => {
    const reached: string[] = [];
    const game = defineGame({
      ...arena(),
      setup: (): State => { throw new Error("setup was called"); },
      systems: [{ id: "burn", run(s: State) {
        const { hp } = s.hero;
        reached.push(`burn at ${hp}`);
        return s;
      } }],
    });
    const manifest = describeGame(game);
    assert.deepEqual(reached, []);
    assert.deepEqual([manifest.paths, manifest.runs, manifest.systems[0].calls], [[], [], {}]);
    assert.equal(reasonFor(manifest, "system:burn"), "There are no runs");
    assert.match(reasonFor(manifest, "game:arena"), /unknown/);
  });

  it("names a file from the project folder, or from the game if that lies elsewhere", () => {
    const [root] = /(?:file:\/\/)?\/[^\s()]*?(?=runtime\/sim\/manifest\.test\.ts)/.exec(new Error().stack!)!;
    const definedIn = (url: string) => _placesOf({ [_DEFINED_AT]: { url, line: 7 } }).source;
    assert.equal(definedIn(`${root}src/deep/game.ts`), "src/deep/game.ts:7");
    assert.equal(definedIn("file:///elsewhere/src/game.ts"), "game.ts:7");
  });

  it("says in which line of which file each rule starts", () => {
    const burnLine = line() + 1;
    const burn: System = { id: "burn", run: ({ hero, ...s }) => ({ ...s, hero }) };
    // This one never looks at its input, so there is nothing to find it by.
    const blind: System = { id: "blind", run: () => ({}) as State };
    const { source, actions: [found], systems } = describeGame(arena({ systems: [burn, blind] }));
    assert.match(source!, /^runtime\/sim\/manifest\.test\.ts:\d+$/);
    assert.equal(found.source, `${FILE}:${attackLine}`);
    assert.equal(found.guard!.source, `${FILE}:${attackLine - 1}`);
    assert.deepEqual(systems.map((rule) => [rule.id, rule.source]), [["blind", null], ["burn", `${FILE}:${burnLine}`]]);
  });
});

describe("observed readers and writers", () => {
  it("name the rule, the first line that reads and the runs", () => {
    const manifest = played(arena());
    assert.deepEqual(pathOf(manifest, "state.weapon.power"), {
      path: "state.weapon.power", writers: [],
      readers: [{ by: "action:attack", basis: "observed", at: `${FILE}:${powerLine}`, runs: ["fight"] }],
    });
    assert.deepEqual(pathOf(manifest, "state.foes[*].hp")!.writers, [{ by: "action:attack", basis: "observed", runs: ["fight"] }]);
    assert.deepEqual(readersOf(manifest, "state.foes[*].hp"), ["action:attack observed", "guard:attack observed"]);
    assert.deepEqual(manifest.actions.map(({ calls, guard }) => [calls, guard?.calls]), [[{ fight: 2 }, { fight: 2 }], [{}, undefined]]);
    assert.equal(reasonFor(manifest, "action:wait"), "It did not run in any of the runs");
  });

  it("mark an object that was taken whole, because its use is unknown", () => {
    const manifest = played(arena());
    // The spread copies the state, and the second foe is passed on. Their fields are not listed as read.
    assert.deepEqual(readersOf(manifest, "state"), ["action:attack whole"]);
    assert.deepEqual(readersOf(manifest, "state.foes[*]"), ["action:attack whole"]);
    assert.equal(pathOf(manifest, "state.gold"), undefined);
    assert.equal(pathOf(manifest, "state.hero"), undefined);
  });

  it("follow lists, missing fields, key checks and shared objects", () => {
    const look: System = { id: "look", run(s) {
      const same = s.foes.find((foe) => foe.pos.x === 2) === s.foes[1];
      const rich = "gold" in s && Object.hasOwn(s.hero, "hp") && Object.keys(s.weapon).length > 0;
      return { ...s, log: [...s.log, `${same} ${rich} ${s.extra?.venom} ${JSON.stringify(s.hero.pos)}`] };
    } };
    const manifest = played(arena({ systems: [look] }));
    assert.equal(reasonFor(manifest, "system:look"), "none");
    const read = manifest.paths.flatMap(({ path, readers }) => readers.filter(({ by }) => by === "system:look")
      .map(({ whole }) => (whole ? `${path} whole` : path)));
    assert.deepEqual(read, [
      "state whole", "state.extra", "state.foes.length", "state.foes[*].pos.x", "state.gold", "state.hero.hp",
      "state.hero.pos whole", "state.log.length", "state.log[*]", "state.weapon whole",
    ]);
    assert.deepEqual(writersOf(manifest, "state.log[*]"), ["system:look"]);
  });

  it("list a conditional effect only for the runs that met the condition", () => {
    const finish: System = { id: "finish", run: (s) => (s.foes[0].hp > 0 ? s : { ...s, gold: 5 }) };
    const game = arena({ systems: [finish] });
    const manifest = describeGame(game, { runs: {
      long: { recording: record(game, [attack, attack, attack]), test: "arena.test.ts" }, short: { recording: record(game, [attack]) },
    } });
    assert.deepEqual(pathOf(manifest, "state.gold")!.writers, [{ by: "system:finish", basis: "observed", runs: ["long"] }]);
    assert.deepEqual(manifest.systems[0].calls, { long: 3, short: 1 });
    assert.deepEqual(manifest.runs, [
      { id: "long", ticks: 3, actions: { attack: 3 }, test: "arena.test.ts" }, { id: "short", ticks: 1, actions: { attack: 1 }, test: null },
    ]);
    assert.match(reasonFor(manifest, "game:arena"), /They may read, write and emit more/);
  });

  it("report a rule that cannot be followed as unknown, and still see what it writes", () => {
    let count = 0;
    const power = { power: 2 };
    const systems: System[] = [
      { id: "impure", run: (s) => ({ ...s, gold: s.gold + count++ }) },
      { id: "picky", run: (s) => (s.weapon === power ? { ...s, log: ["mine"] } : s) },
    ];
    const game = defineGame({ ...arena({ systems }), setup: (): State => ({ ...newState(), weapon: power }) });
    // Without hashes, the replay cannot see that the counter goes on.
    const recording = { ...record(game, [attack]), hashes: undefined };
    const manifest = describeGame(game, { runs: { fight: { recording } } });
    assert.match(reasonFor(manifest, "system:impure"), /could not be followed. It gave another state\.gold .* outside the state/);
    assert.match(reasonFor(manifest, "run:fight"), /ended differently when it was played again/);
    assert.match(reasonFor(manifest, "system:picky"), /gave another state\.log/);
    assert.deepEqual(readersOf(manifest, "state.gold"), []);
    assert.deepEqual(writersOf(manifest, "state.gold"), ["system:impure"]);
    assert.deepEqual(writersOf(manifest, "state.log[*]"), ["system:picky"]);
  });

  it("refuses a recording that these rules do not play the same", () => {
    const recording = record(arena(), [attack, attack]);
    assert.match(messageOf(() => describeGame(arena({ reactions: [venom] }), { runs: { old: { recording } } })),
      /^Run "old" does not play the same with these rules\. Tick 1: /);
  });

  it("changes nothing about the game or the recording", () => {
    const game = arena({ reactions: [venom] });
    const recording = record(game, [attack, attack]);
    const before = encodeRecording(recording);
    describeGame(game, { runs: { fight: { recording } } });
    assert.equal(encodeRecording(recording), before);
    assert.equal(encodeRecording(record(game, [attack, attack])), before);
  });
});

describe("events", () => {
  it("keep emitters named in the text apart from emitters that were seen", () => {
    const report = (ctx: any, gold: number) => ctx.emit("looted", { gold });
    const loot: System = { id: "loot", run(s, ctx) {
      report(ctx, 1);
      if (s.foes.every(({ hp }) => hp <= 0)) ctx.emit("won");
      return s;
    } };
    const manifest = played(arena({ systems: [loot] }));
    const emitters = Object.fromEntries(manifest.events.map(({ id, emitters }) => [id, emitters]));
    assert.deepEqual(emitters, {
      hit: [{ by: "action:attack", basis: "inferred" }, { by: "action:attack", basis: "observed", runs: ["fight"] }],
      // A helper emits this one. The text of the rule does not say so.
      looted: [{ by: "system:loot", basis: "observed", runs: ["fight"] }],
      won: [{ by: "system:loot", basis: "inferred" }],
    });
    assert.equal(reasonFor(describeGame(arena({ systems: [loot] })), "event:looted"), "No rule was found to emit it");
  });
});

describe("views and invariants", () => {
  it("show what the screen reads, by calling it or by a list, and keep the two apart", () => {
    const hudLine = line() + 1;
    const hud = ({ hero }: State) => `HP ${hero.hp}`;
    const manifest = played(arena(), { views: { hud, map: ["state.foes[*].pos.x", "state.hero.hp"] } });
    assert.deepEqual(pathOf(manifest, "state.hero.hp")!.readers, [
      { by: "view:hud", basis: "observed", at: `${FILE}:${hudLine}`, runs: ["fight"] },
      { by: "view:map", basis: "declared", at: null },
    ]);
    assert.deepEqual(manifest.views, [{ id: "hud", source: `${FILE}:${hudLine}`, calls: { fight: 3 } }, { id: "map", source: null, calls: {} }]);
  });

  it("reports a declared path that no state has, and says so when there is nothing to check it against", () => {
    const views = { map: ["state.hero.mana", "state.foes[*].hp", "state.foes[*].name", "hero.hp"] };
    const { problems } = played(arena(), { views });
    assert.deepEqual(problems.map(({ kind, about, names }) => [kind, about, names]), [
      ["unresolved-path", ["view:map"], ["hero.hp"]], ["unresolved-path", ["view:map"], ["state.foes[*].name"]],
      ["unresolved-path", ["view:map"], ["state.hero.mana"]],
    ]);
    const unplayed = describeGame(arena(), { views });
    assert.deepEqual(unplayed.problems, []);
    assert.match(reasonFor(unplayed, "view:map"), /There are no runs to check hero.hp against/);
  });

  it("list invariants with the fields they protect", () => {
    const invariants = [
      { id: "steps", revision: 2, description: "Gold never falls",
        step: ({ before, after, applied }: { before: State; after: State; applied: readonly unknown[] }) =>
          applied.length === 0 || after.gold >= before.gold || "it fell" },
      { id: "alive", revision: 1, description: "The hero lives", state: (s: State) => s.hero.hp > 0 || "dead" },
    ];
    const manifest = played({ ...arena(), invariants } as Arena);
    assert.deepEqual(manifest.invariants.map(({ id, revision, description, calls }) => [id, revision, description, calls]),
      [["alive", 1, "The hero lives", { fight: 3 }], ["steps", 2, "Gold never falls", { fight: 2 }]]);
    assert.deepEqual(readersOf(manifest, "state.hero.hp"), ["invariant:alive observed"]);
    assert.deepEqual(readersOf(manifest, "state.gold"), ["invariant:steps observed"]);
    assert.equal(reasonFor(manifest, "invariant:steps"), "none");
  });
});

describe("problems", () => {
  const found = (game: Arena) => played(game).problems.map(({ kind, about, names }) => [kind, ...about, ...names]);

  it("report two reactions to one event that use the same field without a declared order", () => {
    const [problem, ...others] = played(arena({ reactions: [venom, execute, drain] })).problems;
    assert.deepEqual(others, []);
    assert.deepEqual([problem.kind, problem.about, problem.names], ["undeclared-order", ["reaction:execute", "reaction:venom"], ["state.foes[*].hp"]]);
    assert.match(problem.message, /^Reactions to "hit": "execute" and "venom" both use state\.foes\[\*\]\.hp, but no "after" says which runs first/);
    assert.ok(problem.at.every((place) => /^runtime\/sim\/manifest\.test\.ts:\d+$/.test(place!)), JSON.stringify(problem.at));
  });

  it("are gone once the order is declared, directly or through another reaction", () => {
    assert.deepEqual(found(arena({ reactions: [venom, { ...execute, after: ["venom"] }] })), []);
    assert.deepEqual(found(arena({ reactions: [venom, { ...drain, after: ["venom"] }, { ...execute, after: ["drain"] }] })), []);
  });

  it("cover systems, and one rule that reads what the other writes", () => {
    const earn: System = { id: "earn", run: (s) => ({ ...s, gold: s.gold + 1 }) };
    const tell: System = { id: "tell", run: (s) => ({ ...s, log: [`${s.gold}`] }) };
    const rest: System = { id: "rest", run: (s) => ({ ...s, hero: { ...s.hero, hp: 10 } }) };
    assert.deepEqual(found(arena({ systems: [earn, tell, rest] })), [["undeclared-order", "system:earn", "system:tell", "state.gold"]]);
  });

  it("report events that lead back to themselves through reactions", () => {
    const thorns: Reaction = { id: "thorns", on: "hit", run(s, { target }, ctx) {
      if (target === "foe") ctx.emit("looted", { gold: 1 });
      return s;
    } };
    const greed: Reaction = { id: "greed", on: "looted", run(s, _event, ctx) {
      if (s.gold > 100) ctx.emit("hit", { target: "hero", amount: 1 });
      return s;
    } };
    const { problems } = played(arena({ reactions: [thorns, greed] }));
    assert.deepEqual(problems.map(({ kind, about, names }) => [kind, about, names]),
      [["event-cycle", ["reaction:greed", "reaction:thorns"], ["hit", "looted"]]]);
    assert.deepEqual(found(arena({ reactions: [thorns] })), []);
  });

  it("that stop a game from being defined say where the rules are", () => {
    const first = line() + 1;
    const a: System = { id: "a", after: ["b"], run: (s) => ({ ...s }) };
    const b: System = { id: "b", after: ["a"], run: (s) => ({ ...s }) };
    const c: System = { id: "c", after: ["nobody"], run: (s) => ({ ...s }) };
    const at = (...offsets: number[]) => offsets.map((offset) => `${FILE}:${first + offset}`).join(", ");
    const problemOf = (...systems: System[]) => messageOf(() => arena({ systems })).split("\n- ")[1];
    assert.equal(problemOf(a, { ...b, id: "a" }), `System ID "a" is used twice. Rename one. See ${at(0, 1)}`);
    assert.equal(problemOf(c), `System "c" is after "nobody", which does not exist. Known: c. See ${at(2)}`);
    assert.equal(problemOf(a, b), `System order has a cycle: "a" after "b" after "a". Remove one "after". See ${at(1, 0)}`);
  });
});

describe("a new effect", () => {
  it("appears everywhere by being registered, and nowhere else is it listed", () => {
    const before = played(arena());
    const after = played(arena({ reactions: [venom] }));
    assert.deepEqual(before.events[0].reactions, []);
    assert.deepEqual(after.events[0].reactions, ["venom"]);
    assert.deepEqual(writersOf(before, "state.foes[*].hp"), ["action:attack"]);
    assert.deepEqual(writersOf(after, "state.foes[*].hp"), ["action:attack", "reaction:venom"]);
    assert.deepEqual(writersOf(after, "state.extra"), ["reaction:venom"]);
  });
});

describe("parseManifest", () => {
  const text = JSON.stringify(played(arena({ reactions: [venom] }), { views: { hud: ["state.hero.hp"] } }));
  const problemWith = (from: string, to: string) => {
    assert.ok(text.includes(from), from);
    return messageOf(() => parseManifest(text.replace(from, to)));
  };

  it("reads back what describeGame wrote", () => {
    assert.equal(JSON.stringify(parseManifest(text)), text);
  });

  it("refuses another format or version, wrong fields and names that nothing defines", () => {
    assert.match(problemWith('"arcane.manifest"', '"arcane.recording"'), /manifest\.format must be "arcane\.manifest"/);
    assert.match(problemWith('"version":1', '"version":2'), /manifest\.version must be 1, not 2/);
    assert.match(problemWith('"revision":3,', ""), /manifest\.revision is missing/);
    assert.match(problemWith('"turnBased":true', '"turnBased":true,"color":1'), /manifest\.color is not part of version 1/);
    assert.match(problemWith('"twice":"boolean"', '"twice":"bool"'), /manifest\.actions\[0\]\.args\.twice must be "int" or/);
    assert.match(problemWith('"basis":"declared"', '"basis":"guessed"'), /readers\[\d\]\.basis must be "declared" or "observed", not "guessed"/);
    assert.match(problemWith('"by":"view:hud"', '"by":"view:gone"'), /it uses "view:gone", which it does not describe/);
    assert.match(problemWith('"runs":["fight"]', '"runs":["other"]'), /it uses "run:other"/);
  });
});
