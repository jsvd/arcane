import { assert, describe, it } from "../testing/harness.ts";
import { builtinMetrics, parseMetrics } from "./msdf-metrics.ts";

const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);

describe("built-in font metrics", () => {
  it("covers ASCII 32 to 127, one 16x16 cell each in a 256x96 atlas", () => {
    const { glyphs, fontSize, lineHeight, distanceRange } = builtinMetrics();
    assert.deepEqual([glyphs.size, fontSize, lineHeight, distanceRange], [96, 8, 8, 4]);
    assert.equal(glyphs.get(31), undefined);
    assert.equal(glyphs.get(128), undefined);
    // "A" is glyph 33: column 1 of row 2
    const { uv, advance } = glyphs.get(65)!;
    assert.deepEqual([uv[0] * 256, uv[1] * 96, uv[2] * 256, uv[3] * 96, advance], [16, 32, 16, 16, 8]);
  });
});

describe("parseMetrics", () => {
  it("reads msdf-bmfont, whose sizes are pixels in the atlas", () => {
    const font = parseMetrics(JSON.stringify({
      info: { size: 48 },
      common: { lineHeight: 63, scaleW: 200, scaleH: 100 },
      distanceField: { distanceRange: 6 },
      chars: [{ id: 40, x: 50, y: 25, width: 16, height: 54, xoffset: 1, yoffset: 9, xadvance: 17 }],
    }));
    assert.deepEqual([font.fontSize, font.lineHeight, font.distanceRange], [48, 63, 6]);
    assert.deepEqual(font.glyphs.get(40), {
      char: 40, advance: 17, width: 16, height: 54, offsetX: 1, offsetY: 9, uv: [0.25, 0.25, 0.08, 0.54],
    });
  });

  it("reads msdf-atlas-gen, whose sizes are fractions of the font size", () => {
    const font = parseMetrics(JSON.stringify({
      atlas: { width: 256, height: 128, distanceRange: 4, size: 32 },
      metrics: { lineHeight: 1.25 },
      glyphs: [
        { unicode: 32, advance: 0.25 },
        {
          unicode: 65, advance: 0.6,
          atlasBounds: { left: 64, bottom: 32, right: 88, top: 0 },
          planeBounds: { left: 0.125, bottom: -0.25, right: 0.625, top: 0.75 },
        },
      ],
    }));
    assert.deepEqual([font.fontSize, font.lineHeight, font.distanceRange], [32, 40, 4]);
    const a = font.glyphs.get(65)!;
    near(a.advance, 19.2);
    assert.deepEqual([a.width, a.height, a.offsetX, a.offsetY], [16, 32, 4, 24]);
    assert.deepEqual(a.uv, [0.25, 0, 0.09375, 0.25]);
    // A space has an advance and no shape
    const space = font.glyphs.get(32)!;
    assert.deepEqual([space.advance, space.width, space.height], [8, 0, 0]);
  });

  it("says what is wrong with anything else", () => {
    assert.throws(() => parseMetrics("{ nope"), /Cannot read MSDF font metrics/);
    assert.throws(() => parseMetrics("{}"), /expected the JSON of msdf-bmfont or msdf-atlas-gen/);
  });
});
