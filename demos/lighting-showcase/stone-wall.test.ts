import { assert, describe, it } from "../../runtime/testing/harness.ts";
import { assertTextDrawn, playFrame } from "../../runtime/testing/frames.ts";
import { encodeNormal, WALL_SIZE, wallNormals } from "./stone-wall.ts";
import "./lighting-showcase.ts";

describe("the stone wall", () => {
  it("has flat brick faces towards the viewer and edges that slope away from them", () => {
    assert.deepEqual(encodeNormal(0, 0, 1), [128, 128, 255]);
    const normals = wallNormals();
    const at = (x: number, y: number) => normals.slice((y * WALL_SIZE + x) * 4, (y * WALL_SIZE + x) * 4 + 2);
    // The brick at the top left covers 0 to 31 and 0 to 15. Its bevel is two pixels in.
    assert.ok(at(1, 8)[0] < 100, "left edge faces left");
    assert.ok(at(30, 8)[0] > 156, "right edge faces right");
    assert.ok(at(16, 1)[1] > 156, "top edge faces up");
    assert.ok(at(16, 14)[1] < 100, "bottom edge faces down");
  });

  it("is lit by a moving light, with materials that M turns off", () => {
    const wall = (keysPressed: string[] = []) => {
      const frame = playFrame({ keysPressed, dt: 0.5 });
      return { frame, lit: frame.sprites.filter((s) => s.material), light: frame.lighting.pointLights[0] };
    };
    const first = wall(["6"]);
    assertTextDrawn(first.frame, "Materials: ON");
    assert.ok(first.lit.length > 20);
    assert.ok(first.lit.some((s) => s.flipX) && first.lit.some((s) => s.rotation !== 0));
    assert.equal(new Set(first.lit.map((s) => s.materialId)).size, 1);
    assert.ok(wall().light.x !== first.light.x);
    assert.equal(wall(["m"]).lit.length, 0);
  });
});
