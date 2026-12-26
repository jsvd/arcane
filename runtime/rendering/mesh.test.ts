import { assert, describe, it } from "../testing/harness.ts";
import { assertNothingDrawnAt, recordFrame } from "../testing/frames.ts";
import { headless } from "../host/index.ts";
import { createMaterial, createRenderTarget, beginRenderTarget, drawMesh, drawSprite, endRenderTarget, withMask } from "./index.ts";

/** A right triangle with its corner at the origin. */
const wedge = () => ({
  positions: new Float32Array([0, 0, 10, 0, 0, 20]), uvs: new Float32Array([0, 0, 1, 0, 0, 1]), indices: new Uint16Array([0, 1, 2]),
});
const mesh = wedge();
const box = { textureId: 1, x: 0, y: 0, w: 8, h: 8 };

describe("drawMesh", () => {
  it("scales, mirrors and turns around the origin", () => {
    const { meshes, sprites } = recordFrame(() => {
      drawMesh(mesh, { textureId: 3, x: 100, y: 50 });
      drawMesh(mesh, { textureId: 3, x: 100, y: 50, scale: 2, flipX: true });
      drawMesh(mesh, { textureId: 3, x: 100, y: 50, flipX: true, rotation: Math.PI });
    });
    assert.equal(sprites.length, 0);
    const rounded = meshes.map(({ vertices }) => vertices.map(([x, y]) => [Math.round(x * 1e3) / 1e3, Math.round(y * 1e3) / 1e3]));
    assert.deepEqual(rounded, [
      [[100, 50], [110, 50], [100, 70]],
      [[100, 50], [80, 50], [100, 90]],
      [[100, 50], [110, 50], [100, 30]],
    ]);
    assert.deepEqual(meshes.map((m) => [m.textureId, m.scaleX, m.scaleY, m.deformed]), [[3, 1, 1, false], [3, -2, 2, false], [3, -1, 1, false]]);
  });

  it("takes everything that a sprite takes", () => {
    const materialId = createMaterial({ normal: "arm-n.png" });
    const [plain, all] = recordFrame(() => {
      drawMesh(mesh, { textureId: 1, x: 0, y: 0 });
      drawMesh(mesh, {
        textureId: 1, x: 0, y: 0, layer: -3, depth: 7.5, opacity: 0.5, blendMode: "screen",
        tint: { r: 0.25, g: 0.5, b: 0.75, a: 1 }, materialId, screenSpace: true,
      });
    }).meshes;
    assert.deepEqual([plain.layer, plain.depth, plain.materialId, plain.blendMode, plain.screenSpace], [0, undefined, 0, "alpha", false]);
    assert.deepEqual(
      [all.layer, all.depth, all.opacity, all.blendMode, all.tint, all.materialId, all.screenSpace],
      [-3, 7.5, 0.5, "screen", { r: 0.25, g: 0.5, b: 0.75, a: 1 }, materialId, true],
    );
  });

  it("keeps the vertices of each draw apart, in every place that can be drawn into", () => {
    const moved = (x: number) => new Float32Array([x, 0, x + 1, 0, x, 1]);
    const target = createRenderTarget(8, 8);
    const draw = (x: number) => drawMesh(mesh, { textureId: 1, x: 0, y: 0, vertices: moved(x) });
    const { meshes, sprites } = recordFrame(() => {
      draw(1);
      drawSprite(box);
      drawMesh(mesh, { textureId: 1, x: 0, y: 0 });
      draw(2);
      withMask(() => { draw(3); draw(4); }, () => { draw(5); draw(6); });
      beginRenderTarget(target);
      draw(7);
      endRenderTarget();
      for (let i = 8; i < 100; i++) draw(i); // More than the buffer has room for at first
    });
    const firsts = (list: { vertices: [number, number][] }[]) => list.map(({ vertices }) => vertices[0][0]);
    assert.deepEqual(firsts(meshes), [7, 1, 0, 2, ...Array.from({ length: 92 }, (_, i) => i + 8), 5, 6]);
    assert.deepEqual(firsts(meshes.at(-1)!.mask!.meshes), [3, 4]);
    assert.equal(sprites.length, 1);
    // The next frame starts over
    assert.deepEqual(firsts(recordFrame(() => draw(9)).meshes), [9]);
  });

  it("loads a mesh once, however often it is drawn", () => {
    const [first, second] = [wedge(), wedge()];
    const draw = () => recordFrame(() => {
      for (const each of [first, second, first]) drawMesh(each, { textureId: 1, x: 0, y: 0 });
    }).meshes.map(({ meshId }) => meshId);
    const [a, b, again] = draw();
    assert.deepEqual([b, again], [a + 1, a]);
    assert.deepEqual(draw(), [a, b, a]);
    assert.equal(headless!.mesh(b + 1), undefined);
  });

  it("refuses vertices of another mesh", () => {
    assert.throws(() => drawMesh(mesh, { textureId: 1, x: 0, y: 0, vertices: new Float32Array(8) }), /4 vertices for a mesh with 3/);
  });

  /** Four corners, and two triangles. The first one needs only three of them. */
  const square = {
    positions: new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), uvs: new Float32Array(8), indices: new Uint16Array([0, 1, 2, 2, 1, 3]),
  };
  const [red, green, blue] = [[1, 0, 0, 1], [0, 1, 0, 0.5], [0, 0, 1, 1]];

  it("draws only as many triangles as it is told", () => {
    const vertices = new Float32Array([5, 5, 6, 5, 5, 6]);
    const at = { textureId: 1, x: 0, y: 0 };
    const [part, all, atRest] = recordFrame(() => {
      drawMesh(square, { ...at, triangles: 0 });
      drawMesh(square, { ...at, triangles: 1, vertices });
      drawMesh(square, { ...at, triangles: 2 });
      drawMesh(square, { ...at, triangles: 1 });
    }).meshes;
    assert.deepEqual([part.vertices, part.triangles], [[[5, 5], [6, 5], [5, 6]], [[0, 1, 2]]]);
    assert.deepEqual([all.vertices.length, all.triangles.length], [4, 2]);
    assert.deepEqual(atRest.vertices, [[0, 0], [1, 0], [0, 1]]);
  });

  it("has a color for each vertex", () => {
    const at = { textureId: 1, x: 0, y: 0, tint: { r: 1, g: 1, b: 1, a: 1 } };
    const colors = new Float32Array([red, green, blue].flat());
    const [plain, still, moved, next] = recordFrame(() => {
      drawMesh(square, at);
      drawMesh(square, { ...at, triangles: 1, colors });
      drawMesh(square, { ...at, triangles: 1, colors, vertices: new Float32Array(6) });
      drawMesh(mesh, { ...at, vertices: new Float32Array([7, 7, 8, 7, 7, 8]) }); // Behind the colors
    }).meshes;
    assert.equal(plain.colors, undefined);
    assert.deepEqual([still.colors, still.deformed], [[red, green, blue], false]);
    assert.deepEqual([moved.colors, moved.vertices], [[red, green, blue], [[0, 0], [0, 0], [0, 0]]]);
    assert.deepEqual(next.vertices[0], [7, 7]);
  });

  it("refuses more than the mesh has, and less than is drawn", () => {
    const draw = (options: object) => () => drawMesh(square, { textureId: 1, x: 0, y: 0, ...options });
    assert.throws(draw({ triangles: 3 }), /triangles is 3, for a mesh with 2/);
    assert.throws(draw({ triangles: 0.5 }), /triangles is 0\.5/);
    assert.throws(draw({ colors: new Float32Array(12) }), /3 colors for a mesh with 4/);
    assert.throws(draw({ colors: new Float32Array(4), triangles: 1 }), /1 colors for a mesh with 4, of which 3 are drawn/);
    assert.throws(draw({ vertices: new Float32Array(10), triangles: 1 }), /5 vertices for a mesh with 4/);
    assert.throws(draw({ vertices: new Float32Array(6) }), /3 vertices for a mesh with 4/);
  });

  it("covers what its triangles cover, for assertNothingDrawnAt", () => {
    const frame = recordFrame(() => drawMesh(mesh, { textureId: 1, x: 100, y: 0, flipX: true }));
    assert.throws(() => assertNothingDrawnAt(frame, 98, 5), /A mesh covers \(98, 5\)/);
    assertNothingDrawnAt(frame, 92, 15); // In its bounding box, but past the long side
    assertNothingDrawnAt(frame, 102, 5);
  });
});
