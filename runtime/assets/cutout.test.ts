import { describe, it, assert } from "../testing/harness.ts";
import { compilePuppet, deformMesh, placePuppet } from "../rig/index.ts";
import { cutPuppet, drawLook } from "./cutout.ts";
import type { CutSettings } from "./cutout.ts";
import { createImage, pixel } from "./image.ts";
import type { Image } from "./image.ts";

function draw(width: number, height: number, color: (x: number, y: number) => readonly number[] | null): Image {
  const image = createImage(width, height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const value = color(x, y);
    if (value) image.data.set(value, (y * width + x) * 4);
  }
  return image;
}
/** A red body from 20 to 80 with a green leg below it that goes over it a little. */
const figure = draw(100, 120, (x, y) =>
  x >= 40 && x < 56 && y >= 30 && y < 110 ? [0, 200, 0, 255] : x >= 20 && x < 80 && y >= 10 && y < 50 ? [200, 0, 0, 255] : null);
const settings: CutSettings = {
  pictures: { front: "figure.png" }, origin: [50, 110], scale: 0.5, detail: 1, limbs: ["near-foot"],
  bones: {
    body: { at: [50, 30], to: [70, 30] }, "near-thigh": { parent: "body", at: [48, 40], to: [44, 70] },
    "near-shin": { parent: "near-thigh", at: [44, 70], to: [48, 100] }, "near-foot": { parent: "near-shin", at: [48, 100], to: [54, 108] },
  },
  layers: [
    { id: "far", copy: "near", shift: [10, -2], tint: [0.5, 0.5, 1] },
    { id: "body", bones: ["body"], outline: [[0, 0], [100, 0], [100, 50], [0, 50]], grid: 20 },
    { id: "near", bones: ["near-thigh", "near-shin", "near-foot"], outline: [[40, 30], [56, 30], [56, 120], [40, 120]], fade: 6, grid: 10 },
  ],
};
const cut = (change: Partial<CutSettings> = {}) => cutPuppet("figure", { front: figure }, { ...settings, ...change });

describe("cutting a painting", () => {
  it("shows the painting at rest: each point is over its own pixel of the texture", () => {
    const { file, picture } = cut();
    assert.deepEqual(file.layers.map(({ id }) => id), ["far", "body", "near"]);
    const { positions, uvs } = file.layers[1];
    for (let i = 0; i < positions.length; i += 2) {
      // Half a pixel to the inside of the painting, because a point can be on an edge
      const [px, py] = [positions[i] / 0.5 + 50, positions[i + 1] / 0.5 + 110];
      const inside = [px < 50 ? 1.5 : -1.5, py < 30 ? 1.5 : -1.5];
      const expected = pixel(figure, Math.floor(px + inside[0]), Math.floor(py + inside[1]));
      const got = pixel(picture, Math.floor(uvs[i] * picture.width + inside[0]), Math.floor(uvs[i + 1] * picture.height + inside[1]));
      assert.deepEqual(got, expected);
    }
  });

  it("places the bones where they were in the painting", () => {
    const { file } = cut();
    const puppet = compilePuppet(file);
    const { skeleton, bones } = placePuppet(puppet, {});
    const at = Object.fromEntries(skeleton.bones.map(({ id }, i) => [id, [Math.round(bones[i].x * 10) / 10, Math.round(bones[i].y * 10) / 10]]));
    assert.deepEqual(at["near-shin"], [-3, -20]);
    assert.deepEqual(at["far-shin"], [2, -21]);
    const leg = puppet.layers[2];
    const moved = deformMesh(leg, { skeleton, bones });
    assert.ok(moved.every((value, i) => Math.abs(value - leg.positions[i]) < 0.01));
  });

  it("copies a leg with its bones, its foot and a darker color", () => {
    const { file, picture } = cut();
    assert.deepEqual(file.limbs, ["near-foot", "far-foot"]);
    assert.deepEqual(file.layers[0].bones, ["far-thigh", "far-shin", "far-foot"]);
    assert.equal(file.skeleton.bones.find(({ id }) => id === "far-thigh")!.parent, "body");
    assert.equal(file.skeleton.bones.find(({ id }) => id === "far-shin")!.parent, "far-thigh");
    const { uvs } = file.layers[0];
    const middle = [0, 1].map((k) => (Math.min(...uvs.filter((_, i) => i % 2 === k)) + Math.max(...uvs.filter((_, i) => i % 2 === k))) / 2);
    assert.deepEqual(pixel(picture, Math.floor(middle[0] * picture.width), Math.floor(middle[1] * picture.height)), [0, 100, 0, 255]);
  });

  it("softens the edge where the outline goes through the painting, and not at its own edge", () => {
    const alphaIn = (fade: number) => {
      const { file, picture } = cut({ layers: [{ ...settings.layers[2], fade } as CutSettings["layers"][number]] });
      const [left, top] = [0, 1].map((k) => Math.min(...file.layers[0].uvs.filter((_, i) => i % 2 === k)) * [picture.width, picture.height][k]);
      return (x: number, y: number) => pixel(picture, Math.round(left) + 1 + x - 40, Math.round(top) + 1 + y - 30)[3];
    };
    const [hard, soft] = [alphaIn(0), alphaIn(6)];
    assert.deepEqual([hard(41, 40), hard(41, 80)], [255, 255]);
    assert.ok(soft(41, 40) < 100, `${soft(41, 40)}`);
    assert.equal(soft(48, 45), 255);
    assert.equal(soft(41, 80), 255);
  });

  it("makes a color behind the figure clear", () => {
    const back = draw(100, 120, (x, y) => (pixel(figure, x, y)[3] ? pixel(figure, x, y) : [255, 0, 255, 255]));
    const { file } = cutPuppet("figure", { front: back }, { ...settings, background: "#ff00ff" });
    assert.deepEqual(file.layers.map(({ positions }) => positions), cut().file.layers.map(({ positions }) => positions));
  });

  it("needs a quarter of the texture for half the detail", () => {
    const [all, half] = [cut(), cut({ detail: 0.5 })].map(({ picture }) => picture.width * picture.height);
    assert.ok(half < all / 2, `${half} of ${all}`);
  });

  it("names everything that is wrong at once", () => {
    let message = "";
    try {
      cut({
        limbs: ["near-thigh", "tail"], bones: { ...settings.bones, a: { parent: "b", at: [0, 0], to: [1, 1] }, b: { parent: "a", at: [0, 0], to: [0, 0] } },
        layers: [...settings.layers, { id: "near", copy: "arm" }, { id: "wing", bones: ["wings"], picture: "back", outline: [[0, 0]] }],
      });
    } catch (error) {
      message = (error as Error).message;
    }
    for (const line of [
      /bones\.a: the bones hang on each other in a circle: a -> b -> a/, /bones\.b: it ends where it begins/, /limbs: "near-thigh" has to be the last of three bones/,
      /limbs: there is no bone "tail"\. Known: body,/, /layers\.near: there are two layers/, /layers\.near\.copy: there is no layer "arm" to copy\. Known: body, near/,
      /layers\.wing\.picture: there is no "back"\. Known: front/, /layers\.wing\.outline: has to be at least three points/, /layers\.wing\.bones: there is no bone "wings"/,
    ]) assert.match(message, line);
    assert.throws(() => cut({ layers: [{ id: "air", bones: ["body"], outline: [[0, 0], [5, 0], [0, 5]] }] }), /layers\.air: there is nothing of the painting inside its outline/);
  });

  it("draws its bones over the painting", () => {
    const look = drawLook({ front: figure }, settings);
    assert.deepEqual(pixel(look, 44, 70), [230, 0, 90, 255]);
  });
});
