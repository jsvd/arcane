import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { createWorld, step } from "../../runtime/sim/index.ts";
import type { ActionOf } from "../../runtime/sim/index.ts";
import { COINS, dungeon } from "./rules.ts";

const start = createWorld(dungeon, { seed: 1 });
const reasons = (world: typeof start, actions: ActionOf<typeof dungeon>[]) => step(dungeon, world, actions).rejected.map(({ reason }) => reason);

describe("isometric dungeon", () => {
  it("can be cleared by walking to the nearest coin", () => {
    let world = start;
    while (world.state.coins.length > 0) {
      const { tile } = world.state.player;
      const far = (coin: { x: number; y: number }) => Math.abs(coin.x - tile.x) + Math.abs(coin.y - tile.y);
      const [goal] = [...world.state.coins].sort((a, b) => far(a) - far(b));
      world = step(dungeon, world, [{ type: "goTo", ...goal }]).world;
      while (world.state.player.path.length > 0) world = step(dungeon, world, []).world;
      assert.deepEqual(world.state.player.tile, goal);
    }
    assert.equal(COINS.length, 15);
  });

  it("takes 15 ticks a tile and refuses walls and a second step on the way", () => {
    // A tile is 35.8 pixels, and the player walks 2.5 in a tick
    let { world } = step(dungeon, start, [{ type: "walk", direction: "right" }]);
    assert.deepEqual(reasons(world, [{ type: "walk", direction: "right" }]), ["Still walking"]);
    while (world.state.player.path.length > 0) world = step(dungeon, world, []).world;
    assert.deepEqual([world.tick, world.state.player.tile, world.state.coins.length], [15, { x: 2, y: 1 }, 14]);
    assert.deepEqual(reasons(start, [{ type: "walk", direction: "up" }, { type: "goTo", x: 0, y: 0 }, { type: "goTo", x: 1, y: 1 }]),
      ["The way is blocked", "There is no way to 0, 0", "There is no way to 1, 1"]);
  });
});
