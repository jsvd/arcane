import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { createEncounter } from "./encounter.ts";
import { computeFOV } from "./fov.ts";
import {
  DEFAULT_ENEMY_RULES, movePlayer, type Direction, type EnemyRules, type RoguelikeState,
} from "./roguelike.ts";

/** Hero at `heroX` and skeleton at `enemyX`, both on the top row of the encounter room. */
function topRow(heroX: number, enemyX: number): RoguelikeState {
  const { game } = createEncounter();
  return {
    ...game,
    player: { ...game.player, pos: { x: heroX, y: 1 } },
    entities: [{ ...game.entities[0], pos: { x: enemyX, y: 1 } }],
    fov: computeFOV(game.dungeon, heroX, 1, 8),
  };
}

function play(start: RoguelikeState, inputs: Direction[], rules?: EnemyRules) {
  let state = start;
  const enemyX = inputs.map(input => (state = movePlayer(state, input, rules)).entities[0].pos.x);
  return { enemyX, hp: state.player.hp };
}

const wait = (turns: number): Direction[] => Array.from({ length: turns }, () => "wait");

describe("Roguelike enemy rules", () => {
  it("defaults to a six-tile alert radius without rests", () => {
    assert.deepEqual(DEFAULT_ENEMY_RULES, { alertRadius: 6, restEvery: 0 });
    assert.deepEqual(play(topRow(2, 9), wait(1)).enemyX, [9]);
    assert.deepEqual(play(topRow(2, 8), wait(6)), { enemyX: [7, 6, 5, 4, 3, 3], hp: 16 });
  });

  it("ignores a hero outside the alert radius", () => {
    const rules = { alertRadius: 4, restEvery: 0 };
    assert.deepEqual(play(topRow(2, 7), wait(3), rules).enemyX, [7, 7, 7]);
    assert.deepEqual(play(topRow(2, 6), wait(3), rules).enemyX, [5, 4, 3]);
  });

  it("does nothing at radius zero, even next to the hero", () => {
    assert.deepEqual(play(topRow(2, 3), wait(3), { alertRadius: 0, restEvery: 0 }), { enemyX: [3, 3, 3], hp: 20 });
  });

  it("skips the pursuit step on every rest turn", () => {
    assert.deepEqual(play(topRow(2, 8), wait(6), { alertRadius: 6, restEvery: 2 }).enemyX, [7, 7, 6, 6, 5, 5]);
  });

  it("still attacks on a rest turn", () => {
    assert.equal(play(topRow(2, 3), wait(2), { alertRadius: 6, restEvery: 2 }).hp, 12);
  });

  it("lets a running hero open a gap only when the enemy rests", () => {
    const run: Direction[] = ["right", "right", "right", "right", "right", "right"];
    assert.deepEqual(play(topRow(2, 1), run).enemyX, [2, 3, 4, 5, 6, 7]);
    assert.deepEqual(play(topRow(2, 1), run, { alertRadius: 6, restEvery: 2 }).enemyX, [2, 2, 3, 3, 4, 4]);
  });
});
