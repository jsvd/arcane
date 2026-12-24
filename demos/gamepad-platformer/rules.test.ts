import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { createWorld, step } from "../../runtime/sim/index.ts";
import type { ActionOf } from "../../runtime/sim/index.ts";
import { gamepadPlatformer } from "./rules.ts";

type Action = ActionOf<typeof gamepadPlatformer>;

/** The player at rest on the ground, whose top is at 450. */
function standing(x: number) {
  const world = createWorld(gamepadPlatformer, { seed: 1 });
  return { ...world, state: { ...world.state, player: { ...world.state.player, x, y: 418, onGround: true } } };
}
function play(world: ReturnType<typeof standing>, ticks: number, actionsAt: (tick: number) => Action[]) {
  for (let tick = 0; tick < ticks; tick++) world = step(gamepadPlatformer, world, actionsAt(tick)).world;
  return world.state;
}

describe("gamepad platformer rules", () => {
  it("walks 200 a second, only while asked, and stops at the edges", () => {
    assert.ok(Math.abs(play(standing(100), 60, (tick) => tick < 30 ? [{ type: "move", direction: "right" }] : []).player.x - 200) < 1e-9);
    assert.equal(play(standing(100), 60, () => [{ type: "move", direction: "left" }]).player.x, 0);
    assert.equal(play(standing(700), 60, () => [{ type: "move", direction: "right" }]).player.x, 768);
  });

  it("dashes forward and slows down", () => {
    const { player } = play(standing(100), 60, (tick) => tick === 0 ? [{ type: "dash" }] : []);
    // 600 / 60 in the first tick and 0.85 of the last one in each next tick add up to 10 / 0.15
    assert.ok(Math.abs(player.x - 100 - 10 / 0.15) < 0.01, `${player.x}`);
    assert.equal(player.onGround, true);
  });

  it("lets every coin be reached from the start", () => {
    // Six ticks for each letter: left or right. A capital one starts with a jump
    const way = "lrRrrrrrrrRrrrrrrrrrRrrrrrrrlllLllllllllllll";
    const { coins, score } = play(createWorld(gamepadPlatformer, { seed: 1 }), way.length * 6, (tick) => {
      const letter = way[Math.floor(tick / 6)];
      const walk: Action = { type: "move", direction: letter.toLowerCase() === "l" ? "left" : "right" };
      return tick % 6 === 0 && letter < "a" ? [walk, { type: "jump" }] : [walk];
    });
    assert.deepEqual([coins.length, score], [0, 40]);
  });

  it("gives ten points for a coin, once", () => {
    const world = standing(100);
    const near = { ...world, state: { ...world.state, player: { ...world.state.player, x: 240, y: 318 } } };
    const { coins, score } = play(near, 30, () => []);
    assert.deepEqual([coins.length, score], [3, 10]);
  });
});
