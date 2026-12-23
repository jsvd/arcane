import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { STAIRS_DOWN } from "./dungeon.ts";
import { createEncounter, reloadStep, routes, stepEncounter, type Encounter } from "./encounter.ts";
import { createRoguelikeGame, movePlayer } from "./roguelike.ts";

function snapshot({ game, ...rest }: Encounter) {
  return { ...rest, game: { ...game, rng: game.rng.snapshot() } };
}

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
      let state = createEncounter();
      assert.equal(state.game.entities.length, 1);
      assert.ok(state.game.fov.visible[3][9]);
      assert.equal(state.game.dungeon.tiles[4][5], STAIRS_DOWN);
      const expected = [...common, last[route]];
      assert.equal(routes[route].length, expected.length - 1);
      for (let turn = 0; turn < expected.length; turn++) {
        const action = routes[route][turn - 1];
        if (turn) state = stepEncounter(state, action);
        const { player, entities, phase } = state.game;
        const enemy = entities[0];
        assert.equal(state.game.turn, turn);
        assert.deepEqual([
          action ?? "start", player.pos.x, player.pos.y, player.hp,
          enemy.pos.x, enemy.pos.y, enemy.hp, state.equipment,
          player.attack, state.effectTurns, phase, state.events,
        ], expected[turn], `${route} turn ${turn}`);
      }
    });

    it(`replays ${route} from the active Focus checkpoint`, () => {
      const actions = routes[route];
      const prefix = actions.slice(0, reloadStep);
      const checkpoint = prefix.reduce(stepEncounter, createEncounter());
      assert.equal(checkpoint.game.turn, 4);
      assert.equal(checkpoint.effectTurns, 2);
      const before = JSON.stringify(snapshot(checkpoint));
      const final = actions.slice(reloadStep).reduce(stepEncounter, checkpoint);
      assert.equal(JSON.stringify(snapshot(checkpoint)), before);
      assert.deepEqual(snapshot(final), snapshot(actions.reduce(stepEncounter, createEncounter())));
    });
  }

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
