import { assert, describe, it } from "../testing/harness.ts";

// The module looks for the op when it loads, so the stand-in must exist first.
let batches: Uint8Array[] = [];
const deno = ((globalThis as any).Deno ??= {});
((deno.core ??= {}).ops ??= {}).op_submit_sprite_batch = (batch: Uint8Array) => batches.push(batch.slice());
const { _flushSpriteBatch, drawSprite } = await import("./sprites.ts");

/** The layout that op_submit_sprite_batch reads: 21 four-byte values, little-endian. */
function unpack(batch: Uint8Array, sprite: number) {
  const view = new DataView(batch.buffer, batch.byteOffset + sprite * 84, 84);
  const floats = (from: number, to: number) =>
    Array.from({ length: to - from }, (_, i) => view.getFloat32((from + i) * 4, true));
  return {
    texture: view.getUint32(0, true), rect: floats(1, 5), layer: view.getInt32(20, true), uv: floats(6, 10),
    tint: floats(10, 14), rotation: floats(14, 15), origin: floats(15, 17), flags: view.getUint32(68, true),
    opacity: floats(18, 19), blend: floats(19, 20), shader: view.getUint32(80, true),
  };
}

describe("sprite batch", () => {
  it("packs every field where the host reads it", () => {
    batches = [];
    drawSprite({
      textureId: 4_000_000_000, x: 1.5, y: -2, w: 3, h: 4, layer: -7, uv: { x: 0.25, y: 0.5, w: 0.125, h: 0.75 },
      tint: { r: 0.5, g: 0.25, b: 0.125, a: 1 }, rotation: 1.25, originX: 0, originY: 1, flipX: true, flipY: false,
      opacity: 0.5, blendMode: "screen", shaderId: 9, screenSpace: true,
    });
    _flushSpriteBatch();
    assert.equal(batches.length, 1);
    assert.equal(batches[0].length, 84);
    assert.deepEqual(unpack(batches[0], 0), {
      texture: 4_000_000_000, rect: [1.5, -2, 3, 4], layer: -7, uv: [0.25, 0.5, 0.125, 0.75],
      tint: [0.5, 0.25, 0.125, 1], rotation: [1.25], origin: [0, 1], flags: 1 | 4, // flipX and screen space
      opacity: [0.5], blend: [3], shader: 9,
    });
  });

  it("sends the sprites of a frame together, in order, and leaves nothing behind", () => {
    batches = [];
    drawSprite({ textureId: 1, x: 0, y: 0, w: 8, h: 8, layer: 2, shaderId: 5 });
    drawSprite({ textureId: 2, x: 8, y: 0, w: 8, h: 8 });
    _flushSpriteBatch();
    _flushSpriteBatch();
    assert.equal(batches.length, 1);
    const [first, second] = [unpack(batches[0], 0), unpack(batches[0], 1)];
    assert.deepEqual([first.texture, first.layer, first.shader], [1, 2, 5]);
    assert.deepEqual([second.texture, second.layer, second.shader], [2, 0, 0]);
    assert.deepEqual(second.rect, [8, 0, 8, 8]);
  });
});
