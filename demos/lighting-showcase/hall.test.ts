import { assert, describe, it } from "../../runtime/testing/harness.ts";
import { recordFrame } from "../../runtime/testing/frames.ts";
import { drawHall, hallWalls } from "./hall.ts";
import { createWall } from "./stone-wall.ts";

const wall = createWall();
const view = { width: 800, height: 600 };
const hall = (y: number, cutaway = true) => recordFrame(() => drawHall(wall, { x: 400, y }, view, cutaway, 1));

describe("the hall", () => {
  it("cuts a hole into the walls in front of the hero and into no others", () => {
    const rows = [...new Set(hallWalls(view.width, view.height).map(({ feet }) => feet))];
    assert.deepEqual(rows, [270, 420, 570]);
    for (const [y, inFront] of [[100, 6], [270, 4], [500, 2], [590, 0]]) {
      const walls = hall(y).sprites.filter((s) => s.textureId === wall.windowsId);
      assert.equal(walls.length, 6);
      const cut = walls.filter((s) => s.mask);
      assert.equal(cut.length, inFront);
      assert.ok(cut.every((s) => s.mask!.inverted && s.depth! > y));
      assert.ok(walls.every((s) => s.mask || s.depth! <= y));
    }
    assert.equal(hall(100, false).sprites.filter((s) => s.textureId === wall.windowsId && s.mask).length, 0);
  });

  it("puts the glass behind its wall and blends it", () => {
    const { sprites } = hall(100);
    const glass = sprites.filter((s) => s.opacity < 1);
    assert.equal(glass.length, 2);
    assert.ok(glass.every((s) => s.depth === 419));
  });

  it("shows the moon in the well only where both masks let it", () => {
    const { shapes } = hall(100);
    assert.ok(shapes.length > 0);
    assert.ok(shapes.every(({ mask }) => mask!.inverted && !mask!.within!.inverted));
  });
});
