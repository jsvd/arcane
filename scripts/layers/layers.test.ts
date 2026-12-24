import { assert, describe, it } from "../../runtime/testing/harness.ts";
import { createImage, pixel } from "../../runtime/assets/image.ts";
import type { Image } from "../../runtime/assets/image.ts";
import { compileMesh, compileSkeleton, deformMesh, placeBones } from "../../runtime/rig/index.ts";
import { applyVertexPose, bindMesh, buildMeshes, meshFromAlpha, vertexPose } from "./meshes.ts";
import type { Rig } from "./meshes.ts";
import { paintMesh, stack } from "./painter.ts";
import { splitLayers } from "./split.ts";
import type { Marks } from "./split.ts";

const INK = [30, 20, 40], RED = [200, 50, 50], GREEN = [60, 160, 80];

/** An upright box with soft edges at a quarter of a pixel and an outline of two pixels. */
function box(image: Image, left: number, top: number, right: number, bottom: number, color: number[]): void {
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const inside = Math.min(x + 0.5 - left, right - x - 0.5, y + 0.5 - top, bottom - y - 0.5);
      const alpha = Math.max(0, Math.min(1, inside + 0.5));
      if (alpha === 0) continue;
      const ink = Math.max(0, Math.min(1, 2.5 - inside));
      image.data.set([...color.map((value, i) => Math.round(value * (1 - ink) + INK[i] * ink)), Math.round(alpha * 255)], (y * image.width + x) * 4);
    }
  }
}

// A green post that goes on behind a red board
const post = createImage(40, 40), board = createImage(40, 40);
box(post, 14, 4, 26, 36, GREEN);
box(board, 4.25, 2.25, 35.75, 18.25, RED);
const flat = stack([post, board]);
const marks: Marks = {
  ink: "#1e1428",
  layers: [
    { id: "post", strokes: [[[20, 24], [20, 32]]], hidden: [{ x: 20, y: 10, r: 6 }] },
    { id: "board", strokes: [[[10, 10], [30, 10]]] },
  ],
};
const farthest = (a: Image, b: Image) => Math.max(...a.data.map((value, i) => Math.abs(value - b.data[i])));

describe("splitting a flattened picture", () => {
  const layers = splitLayers(flat, marks);

  it("gives the picture back when the layers are put together", () => {
    assert.ok(farthest(stack(layers), flat) <= 2, `${farthest(stack(layers), flat)}`);
  });

  it("takes the outline in front apart from the color behind it", () => {
    // The board ends at 18.25, so it covers a quarter of the pixels in row 18
    assert.deepEqual(pixel(board, 20, 18), [...INK, 64]);
    const [r, g, b, a] = pixel(layers[1], 20, 18);
    assert.deepEqual([r, g, b], INK);
    assert.ok(Math.abs(a - 64) <= 3, `${a}`);
    assert.deepEqual(pixel(layers[0], 20, 18), [...GREEN, 255]);
  });

  it("goes on with the post behind the board up to the marked disc, with an outline", () => {
    assert.deepEqual(pixel(layers[0], 20, 12), [...GREEN, 255]);
    assert.deepEqual(pixel(layers[0], 14, 12).slice(0, 3), INK);
    assert.deepEqual([pixel(layers[0], 20, 3)[3], pixel(layers[0], 11, 12)[3]], [0, 0]);
  });

  it("needs a stroke on a visible pixel", () => {
    const outside: Marks = { ...marks, layers: [{ id: "post", strokes: [[[1, 39]]] }] };
    assert.throws(() => splitLayers(flat, outside), /a stroke of "post" leaves the picture at 1, 39/);
  });
});

const rig: Rig = {
  skeleton: { id: "sign", bones: [{ id: "foot", x: 20, y: 36 }, { id: "top", parent: "foot", x: 0, y: -20 }] },
  layers: { post: { bones: ["foot", "top"], soft: 4 }, board: { bones: ["top"] } },
};
const hash = (text: string) => String([...text].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) | 0, 7) >>> 0).padStart(12, "0");
const layersOf = (front: Image) => [{ id: "post", image: post }, { id: "board", image: front }];

describe("meshes from alpha", () => {
  const skeleton = compileSkeleton(rig.skeleton);

  it("covers every visible pixel, so that the layer looks the same at rest", () => {
    for (const { id, image } of layersOf(board)) {
      const mesh = compileMesh(bindMesh(meshFromAlpha({ id, image }), rig, skeleton), { skeleton });
      assert.equal(farthest(paintMesh(image, mesh), image), 0, id);
      assert.ok(mesh.indices.length / 6 < 25, "empty squares are left out");
    }
  });

  it("stays the same for other colors and changes with the outline", () => {
    const painted = createImage(40, 40), taller = createImage(40, 40);
    box(painted, 4.25, 2.25, 35.75, 18.25, GREEN);
    box(taller, 4.25, 2.25, 35.75, 30.25, RED);
    const first = buildMeshes(layersOf(board), rig, hash);
    assert.deepEqual(first.changed, ["post", "board"]);
    assert.deepEqual(buildMeshes(layersOf(painted), rig, hash, first.file).changed, []);
    assert.deepEqual(buildMeshes(layersOf(painted), rig, hash).file, first.file);
    assert.deepEqual(buildMeshes(layersOf(taller), rig, hash, first.file).changed, ["board"]);
  });

  it("refuses moves of vertices that were made for another mesh", () => {
    const taller = createImage(40, 40);
    box(taller, 4.25, 2.25, 35.75, 30.25, RED);
    const [first, second] = [board, taller].map((front) => buildMeshes(layersOf(front), rig, hash).file.layers.board);
    const bones = placeBones(skeleton, { top: { rotation: 0.5 } });
    const moved = deformMesh(compileMesh(first.mesh, { skeleton }), bones);
    const pose = vertexPose(first, moved);
    const back = applyVertexPose(first, pose);
    assert.ok(back.every((value, i) => Math.abs(value - moved[i]) < 1e-4));
    assert.throws(() => applyVertexPose(second, pose), /moves the vertices of another mesh of "board"/);
  });
});
