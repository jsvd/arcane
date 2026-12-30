import { describe, it, assert } from "../testing/harness.ts";
import { recordFrame } from "../testing/frames.ts";
import { drawBar, drawPanel, drawRect } from "../ui/index.ts";
import { createShaderFromSource } from "./shader.ts";
import { drawSprite, _resetColorTexCache } from "./sprites.ts";
import type { SpriteOptions } from "./types.ts";

const drawn = (options: SpriteOptions) => recordFrame(() => drawSprite(options)).sprites;
const RED = { r: 1, g: 0, b: 0, a: 1 };

describe("drawSprite with color", () => {
  it("shows that color", () => {
    const [sprite] = drawn({ color: RED, x: 10, y: 20, w: 32, h: 32, layer: 5 });
    assert.deepEqual(sprite.color, RED);
    assert.deepEqual([sprite.x, sprite.y, sprite.w, sprite.h, sprite.layer], [10, 20, 32, 32, 5]);
  });

  it("should use default layer 0 when not specified", () => {
    assert.equal(drawn({ color: RED, x: 0, y: 0, w: 16, h: 16 })[0].layer, 0);
  });

  it("uses one texture for all colors, also in widgets, so that a color that fades makes no new ones", () => {
    const { sprites } = recordFrame(() => {
      for (let a = 0; a <= 1; a += 0.01) drawSprite({ color: { ...RED, a }, x: 0, y: 0, w: 8, h: 8 });
      drawRect(0, 0, 8, 8, { color: { r: 0, g: 0.5, b: 0, a: 1 } });
      drawBar(0, 0, 8, 8, 0.5, { borderColor: RED, borderWidth: 1 });
      drawPanel(0, 0, 8, 8);
    });
    assert.ok(sprites.length > 100);
    assert.equal(new Set(sprites.map(({ textureId }) => textureId)).size, 1);
  });

  it("says in a test which color it is, and keeps to 0.0-1.0", () => {
    const { r, g, b, a } = drawn({ color: { r: 0.2, g: 1.4, b: -1, a: 0.6 }, x: 0, y: 0, w: 8, h: 8 })[0].color!;
    assert.deepEqual([r, g, b, a], [0.2, 1, 0, 0.6]);
  });

  it("multiplies its light with that of the tint, as a texture does", () => {
    const color = (tint: SpriteOptions["tint"]) => drawn({ color: { r: 0.8, g: 0.5, b: 0, a: 0.5 }, tint, x: 0, y: 0, w: 8, h: 8 })[0].color!;
    // 0.6038 and 0.2140 of light, by half of the light, which is 0.7354 as a color
    const { r, g, b, a } = color({ r: 0.7354, g: 0.7354, b: 1, a: 0.5 });
    assert.deepEqual([r, g, b, a].map((value) => Math.round(value * 255)), [149, 92, 0, 64]);
    assert.equal(color({ r: 1, g: 1, b: 1, a: 1 }).r, 0.8);
  });

  it("gives a shader of the game a texture of its color, because that is what it reads", () => {
    _resetColorTexCache();
    const shaderId = createShaderFromSource("color test", "fn fs_main() {}");
    const texture = (r: number) => drawn({ color: { r, g: 0.5, b: 0.5, a: 1 }, shaderId, x: 0, y: 0, w: 8, h: 8 })[0].textureId;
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
