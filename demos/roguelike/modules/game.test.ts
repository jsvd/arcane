import { describe, it, assert } from "../../../runtime/testing/harness.ts";
import { checkRandomPlay } from "../../../runtime/testing/random-play.ts";
import { assertPassed } from "../../../runtime/testing/report.ts";
import { registerAgent } from "../../../runtime/agent/index.ts";
import { createSaveStore } from "../../../runtime/persistence/index.ts";
import type { Migration } from "../../../runtime/persistence/index.ts";
import {
  combine, createRecorder, createWorld, describeGame, explainChange, fork, replay, seek, step,
} from "../../../runtime/sim/index.ts";
import type { ActionOf, Recording, World } from "../../../runtime/sim/index.ts";
import type { AnyGame } from "../../../runtime/sim/types.ts";
import { encounter, routes, statusText } from "../encounter.ts";
import { armor } from "./armor.ts";
import { hardEncounter } from "./game.ts";
import { poison } from "./poison.ts";

type Hard = typeof hardEncounter;
type Action = ActionOf<Hard>;
const wait: Action = { type: "equip" };
const fight: readonly Action[] = [...routes.damage, wait, { type: "drink" }, { type: "move", direction: "right" }];

function record(actions: readonly Action[], options = {}): Recording<Hard> {
  const recorder = createRecorder(hardEncounter, { seed: 1 }, options);
  for (const action of actions) recorder.record(step(hardEncounter, recorder.world, [action]));
  return recorder.recording();
}
const summary = ({ state: { game, armor, poison } }: World<any>) =>
  [game.turn, game.player.hp, game.entities[0].hp, armor.points, poison.turns, poison.antidotes];

describe("Encounter with armor and poison", () => {
  it("plays a fight as worked out by hand", () => {
    const recording = record(fight, { checkpointEvery: 1 });
    // turn, hero, skeleton, armor, poisoned turns, antidotes
    assert.deepEqual(recording.checkpoints!.slice(-4).map(summary), [
      [6, 17, 2, 3, 2, 1], // hit for 8, take 4 - 2, then 1 from the poison
      [7, 12, 2, 2, 2, 1], // wait: take (4 - 2) * 2, then 1
      [8, 9, 2, 1, 2, 0], //  drink: take 4 - 2, poisoned again, then 1
      [9, 8, -4, 1, 1, 0], // the sword without Focus hits for 6. The dead do not hit
    ]);
    // Without an order, or with the modules the other way round, the same. With the curse first, (4 * 2) - 2
    for (const [game, expected] of [
      [combine(encounter, [poison, armor]), 12],
      [combine(encounter, [armor, poison], { after: { absorb: ["frail"] } }), 10],
    ] as const) {
      const world = fight.slice(0, 7).reduce((at, action) => step(game, at, [action]).world, createWorld(game, { seed: 1 }));
      assert.equal(world.state.game.player.hp, expected);
    }
  });

  it("keeps every promise of the encounter and of both modules", () => {
    const report = checkRandomPlay(hardEncounter, { seed: 1 });
    assertPassed(report);
    for (const id of ["one-turn-per-action", "steps-are-short", "armor-in-range"]) {
      assert.ok(report.results.some(({ property }) => property.id === id), id);
    }
  });

  it("explains what became of a hit", () => {
    const { writes } = explainChange(hardEncounter, record(fight), "state.game.player.hp", 7);
    assert.deepEqual(writes.map(({ by, before, after }) => [by, before, after]), [["system:enemies", 17, 13], ["reaction:hurt", 13, 12]]);
    assert.deepEqual(writes[0].modified!.map(({ by, before, after }) => [by, before, after]), [["modifier:absorb", 4, 2], ["modifier:frail", 2, 4]]);
    assert.match(writes[0].modified![0].source!, /^demos\/roguelike\/modules\/armor\.ts:\d+$/);
    // The loss from poison leads back to the module that asked for it
    assert.deepEqual(writes[1].causes.map(({ by }) => by), ["system:sting", "reaction:hurt"]);
  });

  it("has a manifest without problems, where the screen reads what it always read", () => {
    const { problems, paths, modifiable } = describeGame(hardEncounter, { runs: { fight: { recording: record(fight) } }, views: { status: statusText } });
    assert.deepEqual(problems, []);
    assert.deepEqual(modifiable[0].askers.map(({ by }) => by), ["action:move", "system:enemies"]);
    const { writers, readers } = paths.find(({ path }) => path === "state.game.player.hp")!;
    assert.deepEqual(writers.map(({ by }) => by), ["reaction:hurt", "system:enemies"]);
    assert.ok(readers.some(({ by }) => by === "view:status"));
    // Nobody but the module writes its part
    const own = paths.filter(({ path }) => path.startsWith("state.poison")).flatMap(({ writers }) => writers.map(({ by }) => by));
    assert.deepEqual([...new Set(own)].sort(), ["action:drink", "reaction:infect", "system:sting"]);
  });

  it("goes to any tick, and tries another future there", () => {
    const recording = record(fight, { checkpointEvery: 4 });
    assert.deepEqual(summary(seek(hardEncounter, recording, 7)), [7, 12, 2, 2, 2, 1]);
    const branch = createRecorder(hardEncounter, fork(hardEncounter, recording, 7, "attack"));
    branch.record(step(hardEncounter, branch.world, [{ type: "move", direction: "right" }]));
    assert.deepEqual(summary(branch.world), [8, 11, -4, 2, 1, 1]);
    assert.deepEqual(summary(replay(hardEncounter, recording).world), [9, 8, -4, 1, 1, 0]);
  });
});

/** What a save store of a later version does with a save of the encounter alone, or the other way round. */
describe("Saves when modules come and go", () => {
  const played = <G extends AnyGame>(game: G, actions: readonly any[]) =>
    actions.reduce((world, action) => step(game, world, [action]).world, createWorld(game as AnyGame, { seed: 1 })) as World<any>;
  // As in docs/save-migrations.md: numbers are written out, not taken from today's module
  const addModules: Migration = {
    version: 2, description: "add armor and poison",
    up: (data) => ({ ...(data as object), armor: { points: 4 }, poison: { turns: 0, antidotes: 1 } }),
  };
  const dropPoison: Migration = {
    version: 3, description: "remove poison",
    up(data) {
      const { poison: _, ...rest } = data as { poison: unknown };
      return rest;
    },
  };
  function carry(state: unknown, from: number, migrations: Migration[]): any {
    let text = "";
    const storage = { write: (_: string, value: string) => void (text = value), read: () => text || null, remove() {}, list: () => ["x"] };
    assert.ok(createSaveStore({ version: from, storage, migrations: migrations.filter(({ version }) => version <= from) }).save(state).ok);
    const loaded = createSaveStore<any>({ version: migrations.at(-1)!.version, storage, migrations }).load();
    if (!loaded.ok) throw new Error(loaded.message);
    return loaded.state;
  }
  const before = routes.damage.slice(0, -1);
  const last = routes.damage.at(-1)!;

  it("a module that joins needs a migration, and without one the first rule that misses its part says so", () => {
    const old = played(encounter, before);
    assert.throws(() => step(hardEncounter, old, [last]), /the state has no "armor", the part of that module\. A save from before the module was added needs a migration/);
    const world = { ...old, state: carry(old.state, 1, [addModules]) };
    assert.deepEqual(world.state, played(hardEncounter, before).state);
    assert.deepEqual(summary(step(hardEncounter, world, [last]).world), [6, 17, 2, 3, 2, 1]);
  });

  it("a module that leaves takes its part along, and the rest is a state of the game without it", () => {
    const old = played(hardEncounter, before);
    const armored = combine(encounter, [armor]);
    const world = { ...old, state: carry(old.state, 2, [addModules, dropPoison]) };
    assert.deepEqual(world.state, played(armored, before).state);
    assert.equal(step(armored, world, [last]).world.state.game.player.hp, 18);
    // Without the migration the old part is carried along and changes nothing
    const kept = step(armored, old as any, [last]).world.state as any;
    assert.deepEqual([kept.game.player.hp, kept.poison], [18, old.state.poison]);
  });

  it("a recording is never carried over", () => {
    const recording = record(fight);
    const changed = combine(encounter, [armor, { ...poison, revision: 2 }]);
    for (const game of [encounter, combine(encounter, [armor]), changed] as AnyGame[]) {
      assert.throws(() => replay(game, recording as any),
        /This recording is from "roguelike-encounter\+armor@1\+poison@1" revision 1, not from "roguelike-encounter/);
    }
  });

  /** Old code, played for some turns, then new code that is loaded in its place. */
  function reload(old: AnyGame, next: AnyGame, saves?: { version: number; migrations: Migration[] }) {
    const load = (game: AnyGame, actions: readonly any[], extra = {}) => {
      const live = { world: played(game, []) };
      const agent = registerAgent({ game, world: () => live.world, commit: ({ world }) => void (live.world = world), ...extra });
      live.world = played(game, actions);
      return { live, agent };
    };
    const kept = JSON.parse(load(old, before).agent.keepWorld()).kept;
    const { live, agent } = load(next, [], saves ? { saves } : {});
    const { error } = JSON.parse(agent.restoreWorld(kept));
    return error ?? summary(step(next, live.world, [last]).world);
  }

  it("a reload goes on with an edited module, and with a new one after a migration", () => {
    const weaker = { ...armor, modifiers: [{ id: "absorb", of: "damage", run: (_: any, amount: number) => amount - 1 }] } as typeof armor;
    // The hero takes 4 - 1 and 1 from the poison
    const edited = reload(hardEncounter, combine(encounter, [weaker, poison], { after: { frail: ["absorb"] } }));
    assert.deepEqual([edited[1], edited[3]], [16, 3]);
    assert.deepEqual(reload(encounter, hardEncounter, { version: 2, migrations: [addModules] }), [6, 17, 2, 3, 2, 1]);
    assert.match(reload(encounter, hardEncounter), /state\.armor is new\..*Raise saves\.version in registerAgent to 2 and add a migration/);
  });
});
