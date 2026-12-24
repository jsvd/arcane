import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { createWorld, step } from "../../runtime/sim/index.ts";
import type { ActionOf } from "../../runtime/sim/index.ts";
import { characterController } from "./rules.ts";

type Action = ActionOf<typeof characterController>;
const start = createWorld(characterController, { seed: 1 });
const right: Action = { type: "move", direction: "right" };

describe("character controller rules", () => {
  it("attacks with the timing that the animation used to have", () => {
    // Counted in the frames of the old demo, which attacked in frame 0 while D was held
    let world = step(characterController, start, [right, { type: "attack" }]).world;
    const refused: string[] = [];
    const [stuck, again]: number[][] = [[], []];
    for (let tick = 1; tick <= 25; tick++) {
      const { x } = world.state.player;
      const result = step(characterController, world, [right, ...(tick === 10 || tick >= 24 ? [{ type: "attack" } as const] : [])]);
      world = result.world;
      refused.push(...result.rejected.map(({ reason }) => reason));
      if (world.state.player.x === x) stuck.push(tick);
      if (result.events.length > 0) again.push(tick);
    }
    assert.deepEqual([stuck[0], stuck.at(-1), stuck.length], [1, 16, 16]);
    assert.deepEqual(again, [25]);
    assert.deepEqual([...new Set(refused)], ["The attack is not over", "Too soon after the last attack"]);
  });

  it("hits an enemy in front of the player, once, from the fifth tick on", () => {
    const at = (x: number, facingRight: boolean) => {
      let world = { ...start, state: { ...start.state, player: { ...start.state.player, x, facingRight } } };
      const scores: number[] = [];
      for (let tick = 0; tick < 20; tick++) {
        world = step(characterController, world, tick === 0 ? [{ type: "attack" }] : []).world;
        scores.push(world.state.score);
      }
      return [scores.indexOf(100), scores[19]];
    };
    // The first enemy stands from 500 to 532. The player is 48 wide, and the blade reaches 40
    assert.deepEqual([at(413, true), at(412, true), at(450, false), at(571, false), at(572, false)], [[5, 100], [-1, 0], [-1, 0], [5, 100], [-1, 0]]);
  });
});
