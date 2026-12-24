import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { loadAtlasFromDef } from "../../runtime/rendering/index.ts";
import { poseOf, sheet, strikes, updateHero } from "./knight.ts";
import type { Hero } from "./knight.ts";

const standing: Hero = { x: 1000, y: 600, facesLeft: false, action: "idle", time: 0 };
const still = { move: 0, attack: false };

describe("knight", () => {
  it("stands with its feet on its position in every frame", () => {
    const atlas = loadAtlasFromDef(sheet);
    // 30 rows of 6 units above the ground, and the feet 9 columns from the left.
    for (const [action, count] of [["idle", 2], ["walk", 4], ["attack", 3]] as const) {
      for (let frame = 0; frame < count; frame++) {
        const { x, y, w, h } = atlas.sprite(action, { ...poseOf(standing), frame });
        assert.deepEqual([x, y, w, h], [946, 420, 192, 180]);
      }
    }
  });

  it("hits with the blade in front of it, only while the sword is forward", () => {
    // In the drawing the forward blade covers columns 19 to 30 and rows 16 to 18.
    // So it reaches from 60 to 132 units, 66 to 84 above the ground.
    const at = (x: number) => ({ x, y: 520, w: 1, h: 1 });
    let hero = updateHero(standing, { move: 0, attack: true }, 1 / 60);
    const hitsAt = (x: number) => strikes(hero, at(x));
    assert.deepEqual([hero.action, hitsAt(1100)], ["attack", false]);
    hero = updateHero(hero, still, 0.15);
    assert.equal(hitsAt(1100), false, "the sword is still on its way down");
    hero = updateHero(hero, still, 0.1);
    assert.deepEqual([1058, 1061, 1131, 1133, 900].map(hitsAt), [false, true, true, false, false]);
    hero = { ...hero, facesLeft: true };
    assert.deepEqual([941, 938, 869, 866, 1100].map(hitsAt), [false, true, true, false, false]);
  });

  it("finishes an attack before it walks", () => {
    let hero = updateHero(standing, { move: 0, attack: true }, 0);
    hero = updateHero(hero, { move: 1, attack: false }, 0.29);
    assert.deepEqual([hero.action, hero.x], ["attack", 1000]);
    hero = updateHero(hero, { move: -1, attack: false }, 0.1);
    assert.deepEqual([hero.action, hero.x, hero.facesLeft], ["walk", 991, true]);
  });
});
