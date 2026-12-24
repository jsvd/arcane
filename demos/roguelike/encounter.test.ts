import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { encodeSnapshot } from "../../runtime/state/index.ts";
import { defineGame, step } from "../../runtime/sim/index.ts";
import type { Invariant } from "../../runtime/sim/index.ts";
import { checkExample, checkRandomPlay } from "../../runtime/testing/random-play.ts";
import { assertPassed } from "../../runtime/testing/report.ts";
import { STAIRS_DOWN } from "./dungeon.ts";
import { attackOf, createEncounter, encounter, eventText, focusLeft, reloadStep, routes, type Action } from "./encounter.ts";
import type { Encounter } from "./encounter.ts";
import { createRoguelikeGame, movePlayer } from "./roguelike.ts";

const play = (world: ReturnType<typeof createEncounter>, action: Action) => step(encounter, world, [action]).world;

// Each row records action, hero (x, y, HP), skeleton (x, y, HP), weapon,
// attack, Focus turns left, phase and the events in resolution order.
const chase = ["Hero moves.", "Skeleton moves."];
const common = [
  ["start", 2, 3, 20, 9, 3, 10, "Dagger", 5, 0, "playing", []],
  ["equip", 2, 3, 20, 9, 3, 10, "Sword",  6, 0, "playing", ["Equipped Sword."]],
  ["focus", 2, 3, 20, 9, 3, 10, "Sword",  8, 4, "playing", ["Focus begins."]],
  ["right", 3, 3, 20, 8, 3, 10, "Sword",  8, 3, "playing", chase],
  ["right", 4, 3, 20, 7, 3, 10, "Sword",  8, 2, "playing", chase],
  ["right", 5, 3, 20, 6, 3, 10, "Sword",  8, 1, "playing", chase],
];
const last = {
  damage: ["right", 5, 3, 16, 6, 3, 2, "Sword", 6, 0, "playing", [
    "You hit the skeleton for 8 damage.", "The skeleton hits you for 4 damage!", "Focus ends.",
  ]],
  escape: ["down", 5, 4, 20, 6, 3, 10, "Sword", 6, 0, "won", [
    "Hero moves.", "You descend the stairs... You win!", "Focus ends.",
  ]],
};

describe("Roguelike encounter", () => {
  for (const route of ["damage", "escape"] as const) {
    it(`checks the ${route} trace turn by turn`, () => {
      let world = createEncounter();
      let state = world.state;
      let events: string[] = [];
      assert.equal(state.game.entities.length, 1);
      assert.ok(state.game.fov.visible[3][9]);
      assert.equal(state.game.dungeon.tiles[4][5], STAIRS_DOWN);
      const expected = [...common, last[route]];
      assert.equal(routes[route].length, expected.length - 1);
      for (let turn = 0; turn < expected.length; turn++) {
        const action = routes[route][turn - 1];
        if (turn) {
          const result = step(encounter, world, [action]);
          world = result.world;
          state = world.state;
          events = result.events.map(eventText);
        }
        const { player, entities, phase } = state.game;
        const enemy = entities[0];
        assert.equal(state.game.turn, turn);
        assert.deepEqual([
          action?.type === "move" ? action.direction : action?.type ?? "start", player.pos.x, player.pos.y, player.hp,
          enemy.pos.x, enemy.pos.y, enemy.hp, state.equipment,
          attackOf(state), focusLeft(state), phase, events,
        ], expected[turn], `${route} turn ${turn}`);
      }
    });

    it(`replays ${route} from the active Focus checkpoint`, () => {
      const actions = routes[route];
      const prefix = actions.slice(0, reloadStep);
      const checkpoint = prefix.reduce(play, createEncounter());
      assert.equal(checkpoint.state.game.turn, 4);
      assert.equal(focusLeft(checkpoint.state), 2);
      const before = encodeSnapshot(checkpoint);
      const final = actions.slice(reloadStep).reduce(play, checkpoint);
      assert.equal(encodeSnapshot(checkpoint), before);
      assert.deepEqual(final, actions.reduce(play, createEncounter()));
    });
  }

  it("spends no turn on a wall or after the end, and says why", () => {
    const refused = (world: ReturnType<typeof createEncounter>, action: Action) => {
      const result = step(encounter, world, [action]);
      assert.equal(result.world, world);
      return result.rejected[0].reason;
    };
    const wall = play(play(createEncounter(), { type: "move", direction: "up" }), { type: "move", direction: "up" });
    assert.equal(wall.state.game.turn, 2);
    assert.equal(refused(wall, { type: "move", direction: "up" }), "A wall is in the way");
    const escaped = routes.escape.reduce(play, createEncounter());
    assert.equal(refused(escaped, { type: "equip" }), "The encounter is over");
    assert.equal(refused(escaped, { type: "move", direction: "up" }), "The encounter is over");
  });

  it("gives the same turns when its systems are listed in reverse", () => {
    const reversed = defineGame({ ...encounter, systems: [...encounter.systems!].reverse() });
    let world = createEncounter();
    for (const action of routes.damage) {
      const result = step(encounter, world, [action]);
      assert.deepEqual(step(reversed, world, [action]), result);
      world = result.world;
    }
  });

  it("keeps a generated control with distinct spawns (seed 1)", () => {
    let game = createRoguelikeGame(1);
    const positions = [game.player, ...game.entities].map(e => `${e.pos.x},${e.pos.y}`);
    assert.equal(new Set(positions).size, positions.length);
    assert.deepEqual(game.player.pos, { x: 3, y: 5 });
    assert.deepEqual(game.entities[0].pos, { x: 12, y: 6 });
    for (const direction of ["wait", "wait", "right", "right", "right", "right"] as const) {
      game = movePlayer(game, direction);
    }
    assert.equal(game.turn, 6);
    assert.deepEqual(game.player.pos, { x: 7, y: 5 });
    assert.equal(game.player.hp, 20);
    assert.deepEqual(game.entities[0].pos, { x: 11, y: 6 });
  });
});

describe("Roguelike encounter invariants", () => {
  it("hold in random play", () => {
    assertPassed(checkRandomPlay(encounter, { seed: 1 }));
  });

  // Known and left alone: hits do not stop at zero. The hero's 20 HP divide evenly by the skeleton's 4.
  it("finds that the last hit can leave the skeleton below zero HP", () => {
    const hpInRange: Invariant<Encounter, any, any> = {
      id: "hp-in-range", revision: 1, description: "HP is never below zero",
      state({ game: { player, entities } }) {
        const unit = [player, ...entities].find(({ hp }) => hp < 0);
        return !unit || `${unit.name} has ${unit.hp} HP`;
      },
    };
    const game = { ...encounter, invariants: [hpInRange] };
    const resultOf = (report: ReturnType<typeof checkRandomPlay>) =>
      report.results.find(({ property }) => property.id === "hp-in-range")!;
    assert.match(resultOf(checkRandomPlay(game, { seed: 1 })).reason!, /^skeleton has -\d HP$/);

    // The damage route leaves it 2 HP. Focus has ended, so the sword's next hit takes 6.
    const actions = [...routes.damage, routes.damage.at(-1)!].map((action) => [action]);
    const { original } = resultOf(checkExample(game, { seed: 1 }, actions)).counterexample!;
    assert.deepEqual([original.recording.ticks.length, original.reason], [6, "skeleton has -4 HP"]);
  });
});
