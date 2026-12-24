import { describe, it, assert } from "../testing/harness.ts";
import { recordFrame } from "../testing/frames.ts";
import { hud } from "./hud.ts";

const RED = { r: 1, g: 0, b: 0, a: 1 };

describe("hud", () => {
  describe("hud.text", () => {
    it("draws scaled text in screen space on layer 100", () => {
      const { texts } = recordFrame(() => hud.text("Score: 100", 10, 12));
      assert.deepEqual(texts, [
        { content: "Score: 100", x: 10, y: 12, scale: 2, layer: 100, screenSpace: true, target: null },
      ]);
    });

    it("takes a scale, a tint and a layer", () => {
      const { texts, sprites } = recordFrame(() => hud.text("Big", 0, 0, { scale: 4, tint: RED, layer: 200 }));
      assert.deepEqual([texts[0].scale, texts[0].layer], [4, 200]);
      assert.equal(sprites.length, 3);
      for (const glyph of sprites) assert.deepEqual([glyph.tint, glyph.layer], [RED, 200]);
    });
  });

  describe("hud.bar", () => {
    /** The background and, if there is any, the fill. */
    const bar = (ratio: number, options?: Parameters<typeof hud.bar>[3]) =>
      recordFrame(() => hud.bar(10, 30, ratio, options)).sprites;

    it("draws 80 by 12 pixels in screen space on layer 100", () => {
      const [background] = bar(0.75);
      const { x, y, w, h, layer, screenSpace } = background;
      assert.deepEqual([x, y, w, h, layer, screenSpace], [10, 30, 80, 12, 100, true]);
    });

    it("fills the part that the ratio asks for", () => {
      const width = (ratio: number) => bar(ratio, { width: 120, height: 20 })
        .filter((sprite) => sprite.layer === 101).map((sprite) => sprite.w);
      const [full] = width(1);
      assert.deepEqual(width(0.5), [full / 2]);
      assert.deepEqual(width(1.5), [full]);
      assert.deepEqual(width(-0.5), []);
    });

    it("takes a size and a layer", () => {
      const [background] = bar(0.5, { width: 120, height: 20, layer: 150 });
      assert.deepEqual([background.w, background.h, background.layer], [120, 20, 150]);
    });
  });

  describe("hud.label", () => {
    it("draws a panel on layer 110 with the text on top, in screen space", () => {
      const { texts, sprites } = recordFrame(() => hud.label("Game Over", 100, 200));
      assert.deepEqual([texts[0].content, texts[0].scale, texts[0].screenSpace], ["Game Over", 2, true]);
      const panel = sprites.filter((sprite) => sprite.color);
      assert.equal(Math.min(...panel.map((sprite) => sprite.layer)), 110);
      assert.ok(texts[0].layer > Math.max(...panel.map((sprite) => sprite.layer)));
      assert.ok(sprites.every((sprite) => sprite.screenSpace));
    });

    it("takes a scale, a layer and a padding", () => {
      const { texts, sprites } = recordFrame(() => hud.label("Hi", 0, 0, { scale: 3, layer: 200, padding: 16 }));
      assert.deepEqual([texts[0].x, texts[0].y, texts[0].scale], [16, 16, 3]);
      assert.equal(Math.min(...sprites.map((sprite) => sprite.layer)), 200);
    });
  });

  describe("hud.overlay", () => {
    it("covers the 800 by 600 view on layer 200", () => {
      const [overlay, ...rest] = recordFrame(() => hud.overlay({ r: 0, g: 0, b: 0, a: 1 })).sprites;
      assert.equal(rest.length, 0);
      const { x, y, w, h, layer, screenSpace, color } = overlay;
      assert.deepEqual([x, y, w, h, layer, screenSpace], [0, 0, 800, 600, 200, true]);
      assert.deepEqual(color, { r: 0, g: 0, b: 0, a: 1 });
    });

    it("should accept custom layer", () => {
      assert.equal(recordFrame(() => hud.overlay(RED, { layer: 300 })).sprites[0].layer, 300);
    });
  });
});
