import { describe, it, assert } from "../../../runtime/testing/harness.ts";
import { checkRandomPlay } from "../../../runtime/testing/random-play.ts";
import { assertPassed } from "../../../runtime/testing/report.ts";
import { combine, createWorld, step } from "../../../runtime/sim/index.ts";
import { encounter, routes } from "../encounter.ts";
import { encounterWith } from "../encounter-rules.ts";
import { armor } from "./armor.ts";

const armored = combine(encounter, [armor]);

describe("Armor alone", () => {
  it("takes 2 off the skeleton's hits of 4 until four hits have worn it out", () => {
    let world = routes.damage.reduce((world, action) => step(armored, world, [action]).world, createWorld(armored, { seed: 1 }));
    const seen = [];
    for (let i = 0; i < 6; i++) {
      seen.push([world.state.game.player.hp, world.state.armor.points]);
      // Drawing the sword again passes a turn beside the skeleton
      world = step(armored, world, [{ type: "equip" }]).world;
    }
    assert.deepEqual(seen, [[18, 3], [16, 2], [14, 1], [12, 0], [8, 0], [4, 0]]);
    // The hero hit once for 8. Armor is not for the skeleton
    assert.equal(world.state.game.entities[0].hp, 2);
  });

  it("works on the encounter with other rules for the skeleton", () => {
    const other = combine(encounterWith({ alertRadius: 7 }), [armor]);
    // This skeleton comes earlier. It hits on turn 5 and dies on turn 6. Without armor the hero keeps 16, see README.md
    const world = routes.damage.reduce((world, action) => step(other, world, [action]).world, createWorld(other, { seed: 1 }));
    assert.deepEqual([world.state.game.player.hp, world.state.game.entities[0].hp], [18, -6]);
  });

  it("holds its promises, and those of the encounter", () => {
    assertPassed(checkRandomPlay(armored, { seed: 1 }));
  });
});
