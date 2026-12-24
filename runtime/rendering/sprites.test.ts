import { describe, it, assert } from "../testing/harness.ts";
import { recordFrame } from "../testing/frames.ts";
import { drawSprite } from "./sprites.ts";

describe("Sprites", () => {
  describe("drawSprite", () => {
    it("submits the sprite where it was asked to be", () => {
      const frame = recordFrame(() => drawSprite({
        textureId: 1,
        x: 100,
        y: 200,
        w: 32,
        h: 32,
        layer: 5,
      }));
      assert.equal(frame.sprites.length, 1);
      const { textureId, x, y, w, h, layer } = frame.sprites[0];
      assert.deepEqual([textureId, x, y, w, h, layer], [1, 100, 200, 32, 32, 5]);
    });

    it("uses default values for optional fields", () => {
      const frame = recordFrame(() => drawSprite({ textureId: 1, x: 0, y: 0, w: 16, h: 16 }));
      assert.equal(frame.sprites.length, 1);
      const call = frame.sprites[0];
      assert.equal(call.layer, 0);
      assert.equal(call.rotation, 0);
      assert.equal(call.flipX, false);
      assert.equal(call.flipY, false);
      assert.equal(call.opacity, 1);
      assert.equal(call.blendMode, "alpha");
    });
  });

  describe("shadow option", () => {
    it("draws shadow sprite before main sprite", () => {
      const frame = recordFrame(() => drawSprite({
        textureId: 1,
        x: 100,
        y: 100,
        w: 32,
        h: 32,
        layer: 5,
        shadow: {},
      }));
      // Shadow sprite + main sprite = 2
      assert.equal(frame.sprites.length, 2);

      // First comes the shadow (lower layer)
      const shadow = frame.sprites[0];
      assert.equal(shadow.layer, 4); // layer - 1

      // Then the main sprite
      const main = frame.sprites[1];
      assert.equal(main.layer, 5);
    });

    it("uses custom shadow offset", () => {
      const frame = recordFrame(() => drawSprite({
        textureId: 1,
        x: 100,
        y: 100,
        w: 32,
        h: 32,
        shadow: { offsetX: 10, offsetY: 20 },
      }));
      assert.equal(frame.sprites.length, 2);
      const shadow = frame.sprites[0];
      assert.equal(shadow.x, 110); // x + offsetX
    });

    it("uses custom shadow scaleY", () => {
      const frame = recordFrame(() => drawSprite({
        textureId: 1,
        x: 100,
        y: 100,
        w: 32,
        h: 64,
        shadow: { scaleY: 0.25 },
      }));
      assert.equal(frame.sprites.length, 2);
      const shadow = frame.sprites[0];
      // Shadow height = 64 * 0.25 = 16
      assert.equal(shadow.h, 16);
    });

    it("shadow has reduced opacity", () => {
      const frame = recordFrame(() => drawSprite({
        textureId: 1,
        x: 100,
        y: 100,
        w: 32,
        h: 32,
        shadow: { color: { r: 0, g: 0, b: 0, a: 0.5 } },
      }));
      assert.equal(frame.sprites.length, 2);
      const shadow = frame.sprites[0];
      assert.equal(shadow.opacity, 0.5);
    });

    it("no shadow without shadow option", () => {
      const frame = recordFrame(() => drawSprite({
        textureId: 1,
        x: 100,
        y: 100,
        w: 32,
        h: 32,
      }));
      assert.equal(frame.sprites.length, 1);
    });
  });
});
