import { describe, it, assert } from "../testing/harness.ts";
import { recordFrame } from "../testing/frames.ts";
import { drawSprite } from "./sprites.ts";

describe("drawSprite with tileW and tileH", () => {
  const drawn = (w: number, h: number, tile: { tileW?: number; tileH?: number }) =>
    recordFrame(() => drawSprite({ textureId: 1, x: 7, y: 9, w, h, ...tile })).sprites[0];

  it("repeats the texture over the same area", () => {
    const { x, y, w, h, uv } = drawn(320, 240, { tileW: 16, tileH: 16 });
    assert.deepEqual([x, y, w, h], [7, 9, 320, 240]);
    assert.deepEqual(uv, { x: 0, y: 0, w: 20, h: 15 });
  });

  it("stretches along the axis without a tile size", () => {
    assert.deepEqual(drawn(64, 64, { tileW: 32 }).uv, { x: 0, y: 0, w: 2, h: 1 });
  });

  it("cuts the last tile short", () => {
    assert.deepEqual(drawn(100, 100, { tileW: 32, tileH: 32 }).uv, { x: 0, y: 0, w: 3.125, h: 3.125 });
  });
});
