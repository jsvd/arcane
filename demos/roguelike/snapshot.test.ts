import { assert, describe, it } from "../../runtime/testing/harness.ts";
import { decodeSnapshot, encodeSnapshot } from "../../runtime/state/index.ts";
import { createRoguelikeGame, movePlayer, type RoguelikeState } from "./roguelike.ts";
import { createEncounter, reloadStep, routes, stepEncounter, type Encounter } from "./encounter.ts";

describe("roguelike snapshot", () => {
  it("resumes both outcomes from one saved turn with Focus active", () => {
    const checkpoint = routes.damage.slice(0, reloadStep).reduce(stepEncounter, createEncounter());
    const saved = encodeSnapshot(checkpoint);
    const a = decodeSnapshot<Encounter>(saved);
    const b = decodeSnapshot<Encounter>(saved);
    const damage = routes.damage.slice(reloadStep).reduce(stepEncounter, a);
    assert.equal(damage.game.player.hp, 16);
    assert.equal(damage.effectTurns, 0);
    assert.equal(b.effectTurns, 2);
    assert.equal(b.game.turn, 4);
    const escape = routes.escape.slice(reloadStep).reduce(stepEncounter, b);
    assert.equal(escape.game.phase, "won");
    assert.equal(escape.game.player.hp, 20);
    assert.equal(escape.effectTurns, 0);
    assert.equal(damage.game.rng.int(1, 1000), escape.game.rng.int(1, 1000));
    assert.equal(encodeSnapshot(checkpoint), saved);
  });

  it("preserves the generator cursor across 100 moves from a generated dungeon", () => {
    const initial = createRoguelikeGame(1);
    const saved = encodeSnapshot(initial);
    const branches = [decodeSnapshot<RoguelikeState>(saved), decodeSnapshot<RoguelikeState>(saved)];

    function play(game: RoguelikeState) {
      const trace = [];
      for (let i = 0; i < 100; i++) {
        const direction = game.rng.pick(["left", "right", "up", "down", "wait"] as const);
        game = movePlayer(game, direction);
        trace.push([direction, game.turn, game.player.pos.x, game.player.pos.y, game.player.hp]);
      }
      return { trace, final: encodeSnapshot(game) };
    }

    const expected = play(initial);
    for (const branch of branches) {
      assert.equal(encodeSnapshot(branch), saved);
      assert.deepEqual(play(branch), expected);
    }
  });
});
