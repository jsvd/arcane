import { describe, it, assert } from "../testing/harness.ts";
import { recordFrame } from "../testing/frames.ts";
import { drawSprite, _resetColorTexCache } from "./sprites.ts";
import type { SpriteOptions } from "./types.ts";

const drawn = (options: SpriteOptions) => recordFrame(() => drawSprite(options)).sprites;
const RED = { r: 1, g: 0, b: 0, a: 1 };

describe("drawSprite with color", () => {
  it("draws a solid texture of that color", () => {
    const [sprite] = drawn({ color: RED, x: 10, y: 20, w: 32, h: 32, layer: 5 });
    assert.deepEqual(sprite.color, RED);
    assert.deepEqual([sprite.x, sprite.y, sprite.w, sprite.h, sprite.layer], [10, 20, 32, 32, 5]);
  });

  it("should use default layer 0 when not specified", () => {
    assert.equal(drawn({ color: RED, x: 0, y: 0, w: 16, h: 16 })[0].layer, 0);
  });

  it("uses one texture per color", () => {
    _resetColorTexCache();
    const texture = (r: number) => drawn({ color: { r, g: 0.5, b: 0.5, a: 1 }, x: 0, y: 0, w: 8, h: 8 })[0].textureId;
    assert.equal(texture(0.5), texture(0.5));
    assert.notEqual(texture(0.5), texture(0.25));
  });

  it("textureId takes priority over color", () => {
    const sprites = drawn({ textureId: 42, color: RED, x: 0, y: 0, w: 16, h: 16 });
    assert.deepEqual(sprites.map((s) => s.textureId), [42]);
  });

  it("no-ops when neither textureId nor color provided", () => {
    assert.equal(drawn({ x: 0, y: 0, w: 16, h: 16 }).length, 0);
  });
});
