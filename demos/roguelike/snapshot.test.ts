import { assert, describe, it } from "../../runtime/testing/harness.ts";
import { createRng, decodeSnapshot, encodeSnapshot } from "../../runtime/state/index.ts";
import { createRoguelikeGame, movePlayer, type RoguelikeState } from "./roguelike.ts";
import { step, type World } from "../../runtime/sim/index.ts";
import { createEncounter, encounter, focusLeft, reloadStep, routes, type Action, type Encounter } from "./encounter.ts";

const play = (world: World<Encounter>, action: Action) => step(encounter, world, [action]).world;

describe("roguelike snapshot", () => {
  it("resumes both outcomes from one saved turn with Focus active", () => {
    const checkpoint = routes.damage.slice(0, reloadStep).reduce(play, createEncounter());
    const saved = encodeSnapshot(checkpoint);
    const a = decodeSnapshot<World<Encounter>>(saved);
    const b = decodeSnapshot<World<Encounter>>(saved);
    const damage = routes.damage.slice(reloadStep).reduce(play, a);
    assert.equal(damage.state.game.player.hp, 16);
    assert.equal(focusLeft(damage.state), 0);
    assert.equal(focusLeft(b.state), 2);
    assert.equal(b.state.game.turn, 4);
    const escape = routes.escape.slice(reloadStep).reduce(play, b);
    assert.equal(escape.state.game.phase, "won");
    assert.equal(escape.state.game.player.hp, 20);
    assert.equal(focusLeft(escape.state), 0);
    assert.equal(createRng(damage.rng).int(1, 1000), createRng(escape.rng).int(1, 1000));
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
