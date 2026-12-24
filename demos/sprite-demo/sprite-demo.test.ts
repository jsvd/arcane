import { assert, describe, it } from "../../runtime/testing/harness.ts";
import { playFrame } from "../../runtime/testing/frames.ts";
import { loadTexture } from "../../runtime/rendering/index.ts";
import "./sprite-demo.ts";

/** The size of assets/character.png, which a test cannot load. */
const SHEET = { w: 192, h: 128 };

function character(keysDown: string[]) {
  const sheet = loadTexture("assets/character.png"); // The same ID as in the demo
  const [sprite, ...others] = playFrame({ keysDown }).sprites.filter(({ textureId }) => textureId === sheet);
  assert.equal(others.length, 0);
  return sprite;
}

describe("sprite demo", () => {
  for (const [what, keys] of [["standing", []], ["walking", ["ArrowRight"]]] as const) {
    it(`draws a whole frame at three times its size while ${what}`, () => {
      const { w, h, uv } = character([...keys]);
      assert.deepEqual([w, h], [72, 96]);
      assert.deepEqual([uv.w * SHEET.w, uv.h * SHEET.h], [24, 32]);
    });
  }
});
