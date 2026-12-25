import { assert, describe, it } from "../testing/harness.ts";
import { recordFrame } from "../testing/frames.ts";
import { headless } from "../host/index.ts";
import { drawSprite } from "./sprites.ts";

/** The bytes of the only pass. The layout is the one that parse_sprite in render_ops.rs reads. */
function packed(draw: () => void): DataView {
  recordFrame(draw);
  const [pass, ...rest] = headless!.lastFrame!.passes;
  assert.equal(rest.length, 0);
  return new DataView(pass.sprites.buffer, pass.sprites.byteOffset, pass.sprites.byteLength);
}

/** 21 four-byte values per sprite, little-endian. */
function unpack(bytes: DataView, sprite: number) {
  const view = new DataView(bytes.buffer, bytes.byteOffset + sprite * 84, 84);
  const floats = (from: number, to: number) =>
    Array.from({ length: to - from }, (_, i) => view.getFloat32((from + i) * 4, true));
  return {
    texture: view.getUint32(0, true), rect: floats(1, 5), layer: view.getInt32(20, true), uv: floats(6, 10),
    tint: floats(10, 14), rotation: floats(14, 15), origin: floats(15, 17), flags: view.getUint32(68, true),
    opacity: floats(18, 19), depth: floats(19, 20), shader: view.getUint32(80, true),
  };
}

describe("packed sprites", () => {
  it("holds every field where the host reads it", () => {
    const bytes = packed(() => drawSprite({
      textureId: 4_000_000_000, x: 1.5, y: -2, w: 3, h: 4, layer: -7, uv: { x: 0.25, y: 0.5, w: 0.125, h: 0.75 },
      tint: { r: 0.5, g: 0.25, b: 0.125, a: 1 }, rotation: 1.25, originX: 0, originY: 1, flipX: true, flipY: false,
      opacity: 0.5, blendMode: "screen", shaderId: 9, screenSpace: true, depth: 2.5,
    }));
    assert.equal(bytes.byteLength, 84);
    assert.deepEqual(unpack(bytes, 0), {
      texture: 4_000_000_000, rect: [1.5, -2, 3, 4], layer: -7, uv: [0.25, 0.5, 0.125, 0.75],
      tint: [0.5, 0.25, 0.125, 1], rotation: [1.25], origin: [0, 1],
      flags: 1 + 4 + 3 * 16, // flipX, a depth and the blend mode
      opacity: [0.5], depth: [2.5], shader: 1, // The first use of a shader in the frame
    });
    assert.deepEqual(headless!.lastFrame!.shaderUses, [{ shader: 9, values: new Float32Array(56) }]);
    assert.equal(headless!.lastFrame!.passes[0].space, "screen");
  });

  it("keeps the sprites of a frame in order, however many there are", () => {
    const count = 20_000;
    const bytes = packed(() => {
      for (let i = 0; i < count; i++) drawSprite({ textureId: i + 1, x: i, y: 0, w: 8, h: 8, layer: 2 });
    });
    assert.equal(bytes.byteLength, count * 84);
    for (const i of [0, 63, 64, 16_384, count - 1]) {
      const { texture, rect, layer } = unpack(bytes, i);
      assert.deepEqual([texture, rect, layer], [i + 1, [i, 0, 8, 8], 2]);
    }
    recordFrame(() => {});
    assert.equal(headless!.lastFrame!.passes.length, 0);
  });
});
