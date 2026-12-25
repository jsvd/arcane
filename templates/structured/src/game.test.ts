/**
 * {{PROJECT_NAME}} - Tests
 *
 * Run with: arcane test
 */

import { registerAgent } from "@arcane/runtime/agent";
import { checked, createWorld, defineGame, describeGame, step } from "@arcane/runtime/sim";
import type { ActionOf, EventOf } from "@arcane/runtime/sim";
import { assert, assertPassed, checkRandomPlay, describe, it } from "@arcane/runtime/testing";
import { evidence, winningRun } from "./evidence.ts";
import { game } from "./game.ts";
import { attackOf, outcomeOf, take } from "./rules.ts";
import type { State } from "./rules.ts";
import { saves } from "./saves.ts";

type Action = ActionOf<typeof game>;
type Event = EventOf<typeof game>;

/** A new world, with parts of its state replaced. */
function start(state: Partial<State> = {}) {
  const world = createWorld(game, { seed: 1 });
  return { ...world, state: { ...world.state, ...state } };
}

/** Play actions one turn at a time. */
function play(actions: readonly Action[], world = start()) {
  const events: Event[] = [];
  const refused: string[] = [];
  for (const action of actions) {
    const result = step(game, world, [action]);
    world = result.world;
    events.push(...result.events);
    refused.push(...result.rejected.map(({ reason }) => reason));
  }
  return { world, events, refused };
}

const attack: Action = { type: "attack" };
/** Written by `saves.encode` in version 1, after one attack. Players have such saves, so never change it. */
const SAVE_V1 = '{"format":"arcane.save","metadata":{"slot":"default","timestamp":1798230180492,"version":1},"state":{"format":"arcane.snapshot","version":1,"data":["record",[["tick",1],["rng",["record",[["__brand","PRNGState"],["seed",1],["s0",-38683364],["s1",318956447],["s2",2025406479],["s3",-1977369768]]]],["state",["record",[["hero",["record",[["hp",28],["maxHp",30]]]],["inventory",["array",["dagger"]]],["weapon",null],["enemy",["record",[["id","goblin"],["hp",5]]]],["room",0]]]]]]}}';
const weakGoblin: State["enemy"] = { ...start().state.enemy, hp: 1 };

describe("{{PROJECT_NAME}}", () => {
  it("raises attack when a weapon is equipped, and tells the screen", () => {
    const { world, events } = play([{ type: "equip", item: "dagger" }]);
    assert.equal(attackOf(start().state), 1);
    assert.equal(attackOf(world.state), 2);
    assert.deepEqual(events[0], { type: "equipped", item: "dagger", attack: 2, cause: { action: "equip", index: 0 } });
  });

  it("uses the new attack in the next hit", () => {
    const { events } = play([attack, { type: "equip", item: "dagger" }, attack]);
    const hits = events.filter((event) => event.type === "damage" && "action" in event.cause);
    assert.deepEqual(hits.map((event) => event.type === "damage" && event.amount), [1, 2]);
  });

  it("gives the loot of a defeated enemy before the next one enters", () => {
    const { world, events } = play([attack], start({ enemy: weakGoblin }));
    assert.deepEqual(world.state.inventory, ["dagger", "sword"]);
    assert.deepEqual([world.state.enemy.id, world.state.enemy.hp], ["ogre", 15]);
    assert.deepEqual(events.slice(0, 4).map(({ type }) => type), ["damage", "defeated", "taken", "entered"]);
  });

  it("refuses illegal actions without spending a turn", () => {
    const world = start({ weapon: "dagger" });
    const illegal = [
      { type: "equip", item: "sword" }, { type: "equip", item: "dagger" }, { type: "equip", item: "spoon" }, { type: "flee" },
    ] as Action[];
    const after = play(illegal, world);
    assert.equal(after.world, world);
    assert.deepEqual(after.refused, [
      "There is no sword in the inventory",
      "The dagger is already in hand",
      'equip: "item" must be one of dagger, sword, not "spoon"',
      'Unknown action "flee". Use equip, attack',
    ]);
    assert.deepEqual(play([attack], start({ hero: { hp: 0, maxHp: 30 } })).refused, ["The game is over"]);
  });

  it("plays an agent's actions like a player's", () => {
    const actions: Action[] = [attack, { type: "equip", item: "sword" }, { type: "equip", item: "dagger" }, attack, attack];
    const expected = play(actions);

    let world = start();
    const events: Event[] = [];
    const agent = registerAgent({
      game,
      world: () => world,
      commit: (result) => {
        world = result.world;
        events.push(...result.events);
      },
    });
    const refused = actions.flatMap(({ type, ...args }) => agent.executeAction(type, JSON.stringify(args)).error ?? []);
    assert.deepEqual(world, expected.world);
    assert.deepEqual(events, expected.events);
    assert.deepEqual(refused, expected.refused);
  });

  it("does not depend on the order in which rules are listed", () => {
    const reversed = defineGame({ ...game, reactions: [...game.reactions!].reverse(), systems: [...game.systems!].reverse() });
    const world = start({ enemy: weakGoblin });
    assert.deepEqual(step(reversed, world, [attack]), step(game, world, [attack]));
  });

  it("keeps its invariants in 100 random games", () => {
    assertPassed(checkRandomPlay(game, { seed: 1 }));
  });

  it("notices a second owner in a live step and in random play", () => {
    const twice = defineGame({
      ...game,
      reactions: [...game.reactions!, { id: "greed", on: "defeated", run: (state, _event, ctx) => take(state, "sword", ctx) }],
    });
    const reason = "the sword belongs to hero and hero";
    assert.throws(() => step(checked(twice), start({ enemy: weakGoblin }), [attack]), new RegExp(`"one-owner" .*${reason}`));
    const { results } = checkRandomPlay(twice, { seed: 1 });
    assert.equal(results.find(({ property }) => property.id === "one-owner")!.reason, reason);
  });

  it("can be won", () => {
    assert.equal(outcomeOf(play(winningRun).world.state), "won");
  });

  it("goes on from an old save as if it had been played today", () => {
    const loaded = saves.decode(SAVE_V1);
    if (!loaded.ok) throw new Error(loaded.message);
    // A new field that is missing here needs a migration in saves.ts
    assert.deepEqual(loaded.state, play([attack]).world);
    assert.deepEqual(play([attack], loaded.state).world, play([attack, attack]).world);
  });

  it("shows agents every rule at work", () => {
    const { actions, reactions, systems, problems } = describeGame(game, evidence());
    const unseen = [...actions, ...systems, ...reactions].filter(({ calls }) => Object.keys(calls).length === 0).map(({ id }) => id);
    assert.deepEqual([unseen, problems], [[], []]);
  });
});
