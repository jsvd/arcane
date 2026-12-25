import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { createRng } from "../../runtime/state/index.ts";
import { blocksVision, generateDungeon } from "./dungeon.ts";
import type { DungeonMap } from "./dungeon.ts";
import { computeFOV } from "./fov.ts";
import type { Look } from "./fov.ts";
import { lookAround } from "./view.ts";

/** Pairs of floor tiles in 20 dungeons of which at least one sees the other, and how many are one-sided. */
function countPairs(look: Look): { pairs: number; oneSided: number } {
  const count = { pairs: 0, oneSided: 0 };
  for (let seed = 1; seed <= 20; seed++) {
    const dungeon = generateDungeon(createRng(seed), 40, 30);
    const views = dungeon.tiles.map((row, y) => row.map((tile, x) => blocksVision(tile) ? null : look(dungeon, x, y, 8).visible));
    views.forEach((row, y) => row.forEach((view, x) => {
      for (let ty = y; view && ty < dungeon.height; ty++) for (let tx = ty === y ? x + 1 : 0; tx < dungeon.width; tx++) {
        const back = views[ty][tx];
        if (!back || !(view[ty][tx] || back[y][x])) continue;
        count.pairs++;
        if (view[ty][tx] !== back[y][x]) count.oneSided++;
      }
    }));
  }
  return count;
}

const rows = ["#######", "#.....#", "###.###", "#.....#", "#######"];
const dungeon: DungeonMap = { width: 7, height: 5, tiles: rows.map((row) => [...row].map((tile) => (tile === "#" ? 0 : 1))), rooms: [] };

describe("The view of the generated dungeon", () => {
  it("is the same in both directions for all floor tiles of 20 dungeons", () => {
    const { pairs, oneSided } = countPairs(lookAround);
    assert.equal(oneSided, 0);
    assert.ok(pairs > 200_000, `${pairs} pairs`);
  });

  it("is not with the view that the encounter keeps, as the control", () => {
    const { pairs, oneSided } = countPairs(computeFOV);
    assert.deepEqual({ pairs, oneSided }, { pairs: 243_036, oneSided: 22_177 }); // Counted in #208
  });

  it("keeps what was explored and changes nothing that it was given", () => {
    const before = lookAround(dungeon, 1, 1, 8);
    const copy = JSON.stringify(before);
    assert.deepEqual([before.visible[1][5], before.visible[3][1], before.explored[3][1]], [true, false, false]);

    const after = lookAround(dungeon, 1, 3, 8, before);
    assert.deepEqual([after.visible[1][5], after.explored[1][5]], [false, true]);
    assert.deepEqual([after.visible[3][5], after.explored[3][5]], [true, true]);
    assert.equal(JSON.stringify(before), copy);
  });
});
