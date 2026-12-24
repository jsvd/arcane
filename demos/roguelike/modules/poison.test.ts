import { describe, it, assert } from "../../../runtime/testing/harness.ts";
import { checkRandomPlay } from "../../../runtime/testing/random-play.ts";
import { assertPassed } from "../../../runtime/testing/report.ts";
import { checked, combine, createWorld, step } from "../../../runtime/sim/index.ts";
import type { ActionOf, World } from "../../../runtime/sim/index.ts";
import { encounter, routes } from "../encounter.ts";
import { poison } from "./poison.ts";

/** Every step of these tests checks the promises of the encounter too. */
const poisoned = checked(combine(encounter, [poison]));
type Action = ActionOf<typeof poisoned>;
const start = () => createWorld(poisoned, { seed: 1 });
type State = ReturnType<typeof start>["state"];

const play = (actions: readonly Action[], world: World<State> = start()) =>
  actions.reduce((world, action) => step(poisoned, world, [action]).world, world);
const hp = ({ state }: World<State>) => state.game.player.hp;

describe("Poison alone", () => {
  it("costs 1 HP after a hit, and doubles the next one", () => {
    const bitten = play(routes.damage);
    // 20, minus the hit of 4, minus 1
    assert.deepEqual([hp(bitten), bitten.state.poison], [15, { turns: 2, antidotes: 1 }]);
    // Minus a doubled hit of 8, minus 1
    assert.equal(hp(play([{ type: "equip" }], bitten)), 6);
  });

  it("wears off after three turns without a hit", () => {
    // The second blow kills the skeleton. The poison goes on, and the dead still do not hit
    const right = { type: "move", direction: "right" } as const;
    const left = { type: "move", direction: "left" } as const;
    const bitten = play(routes.damage);
    const turns = [right, left, left, left].map((_, i, all) => play(all.slice(0, i + 1), bitten));
    assert.deepEqual(turns.map((world) => [hp(world), world.state.poison.turns]), [[14, 1], [13, 0], [13, 0], [13, 0]]);
  });

  it("is cured by the antidote, which takes a turn and is there once", () => {
    const refusal = (world: World<State>) => step(poisoned, world, [{ type: "drink" }]).rejected[0]?.reason;
    assert.equal(refusal(start()), "You are not poisoned");
    const { world, events } = step(poisoned, play(routes.damage), [{ type: "drink" }]);
    assert.equal(world.state.game.turn, routes.damage.length + 1);
    // Cured before the skeleton's turn, so its hit is not doubled. It poisons again: 15 - 4 - 1
    assert.deepEqual([hp(world), world.state.poison], [10, { turns: 2, antidotes: 0 }]);
    assert.deepEqual(events.map(({ type }) => type), ["cured", "waited", "damage", "poisoned", "hurt"]);
    assert.equal(refusal(world), "There is no antidote left");
    assert.equal(refusal(play(routes.escape)), "The encounter is over");
  });

  it("can kill the hero, by the rules of the encounter", () => {
    const bitten = play(routes.damage);
    const weak = { ...bitten, state: { ...bitten.state, game: { ...bitten.state.game, player: { ...bitten.state.game.player, hp: 9 } } } };
    const { world } = step(poisoned, weak, [{ type: "equip" }]);
    assert.deepEqual([hp(world), world.state.game.phase], [0, "dead"]);
    assert.equal(step(poisoned, world, [{ type: "equip" }]).rejected[0].reason, "The encounter is over");
  });

  it("holds the promises of the encounter in random play", () => {
    assertPassed(checkRandomPlay(poisoned, { seed: 1 }));
  });
});
