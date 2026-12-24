import { describe, it, assert } from "../testing/harness.ts";
import { recordFrame } from "../testing/frames.ts";
import {
  drawNineSlice,
  _getNineSliceSpriteCount,
} from "./nineslice.ts";
import type { NineSliceBorder } from "./nineslice.ts";

describe("Nine-Slice Sprites", () => {
  describe("_getNineSliceSpriteCount", () => {
    it("returns 9 for standard panel with uniform border", () => {
      const count = _getNineSliceSpriteCount(200, 100, 16);
      assert.equal(count, 9);
    });

    it("returns 9 for per-edge border", () => {
      const border: NineSliceBorder = { top: 8, bottom: 12, left: 10, right: 14 };
      const count = _getNineSliceSpriteCount(200, 100, border);
      assert.equal(count, 9);
    });

    it("returns fewer when border equals or exceeds panel size", () => {
      // Width = 32, border = 16 each side => centerW = 0
      const count = _getNineSliceSpriteCount(32, 100, 16);
      // No top edge, no center, no bottom edge (centerW=0)
      // Corners (4) + left edge (1) + right edge (1) = 6
      assert.equal(count, 6);
    });

    it("returns fewer when height is too small for center", () => {
      // Height = 20, border = 10 each => centerH = 0
      const count = _getNineSliceSpriteCount(200, 20, 10);
      // No left edge, no center, no right edge (centerH=0)
      // Corners (4) + top edge (1) + bottom edge (1) = 6
      assert.equal(count, 6);
    });

    it("returns 1 when both center and edges exist but no corners (zero border)", () => {
      const count = _getNineSliceSpriteCount(200, 100, 0);
      // centerW = 200, centerH = 100, but all border sides are 0
      // Only center slice exists
      assert.equal(count, 1);
    });

    it("returns corner count when panel has zero size", () => {
      // When w=0, h=0 but border > 0, the corners still technically have
      // nonzero border dimensions (just zero center/edge), so 4 corners remain
      const count = _getNineSliceSpriteCount(0, 0, 16);
      assert.equal(count, 4);
    });
  });

  describe("drawNineSlice", () => {
    it("emits correct number of sprites", () => {
      const frame = recordFrame(() => drawNineSlice(1, 100, 50, 200, 100, {
        border: 16,
        textureWidth: 64,
        textureHeight: 64,
      }));
      assert.equal(frame.sprites.length, 9);

      // Together they cover the panel
      assert.equal(frame.sprites.reduce((area, { w, h }) => area + w * h, 0), 200 * 100);
      assert.equal(Math.min(...frame.sprites.map((s) => s.x)), 100);
      assert.equal(Math.max(...frame.sprites.map((s) => s.y + s.h)), 150);
    });

    it("emits correct UV for top-left corner", () => {
      const frame = recordFrame(() => drawNineSlice(1, 0, 0, 200, 100, {
        border: 16,
        textureWidth: 64,
        textureHeight: 64,
      }));
      // 16 of 64 pixels in each direction
      const topLeft = frame.sprites[0];
      assert.deepEqual([topLeft.x, topLeft.y, topLeft.w, topLeft.h], [0, 0, 16, 16]);
      assert.deepEqual(topLeft.uv, { x: 0, y: 0, w: 0.25, h: 0.25 });
      assert.equal(frame.sprites.length, 9);
    });

    it("handles per-edge border", () => {
      const frame = recordFrame(() => drawNineSlice(1, 0, 0, 300, 200, {
        border: { top: 8, bottom: 12, left: 10, right: 14 },
        textureWidth: 128,
        textureHeight: 128,
      }));
      assert.equal(frame.sprites.length, 9);
    });

    it("skips zero-sized slices", () => {
      // Panel exactly 2x border wide => no center column
      const frame = recordFrame(() => drawNineSlice(1, 0, 0, 32, 200, {
        border: 16,
        textureWidth: 64,
        textureHeight: 64,
      }));
      assert.equal(frame.sprites.length, 6); // 4 corners + 2 side edges
    });

    it("draws with custom layer and opacity", () => {
      const frame = recordFrame(() => drawNineSlice(1, 0, 0, 200, 100, {
        border: 16,
        layer: 50,
        opacity: 0.5,
        textureWidth: 64,
        textureHeight: 64,
      }));
      assert.equal(frame.sprites.length, 9);
      for (const sprite of frame.sprites) {
        assert.equal(sprite.layer, 50);
        assert.equal(sprite.opacity, 0.5);
      }
    });

    it("uses default texture dimensions when not specified", () => {
      // Should not throw with default 256x256 texture assumption
      const frame = recordFrame(() => drawNineSlice(1, 0, 0, 200, 100, { border: 16 }));
      assert.equal(frame.sprites.length, 9);
    });

    it("handles zero border (single center sprite)", () => {
      const frame = recordFrame(() => drawNineSlice(1, 0, 0, 200, 100, { border: 0 }));
      assert.equal(frame.sprites.length, 1); // Just the center
    });
  });
});
