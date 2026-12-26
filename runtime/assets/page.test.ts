import { describe, it, assert } from "../testing/harness.ts";
import { createImage, pixel } from "./image.ts";
import type { Image } from "./image.ts";
import { pageOf, picturesOf } from "./page.ts";

function filled(width: number, height: number, color: readonly number[]): Image {
  const image = createImage(width, height);
  for (let i = 0; i < image.data.length; i += 4) image.data.set(color, i);
  return image;
}
const RED = [255, 0, 0, 255], GREEN = [0, 255, 0, 255];
const count = ({ data }: Image, color: readonly number[]): number =>
  Array.from({ length: data.length / 4 }, (_, i) => color.every((value, c) => data[i * 4 + c] === value)).filter(Boolean).length;

describe("a page to look at", () => {
  it("shows small sprites enlarged and in their own size, and all of a sheet in one scale", () => {
    // 110 / 20 is 5, also for the smaller one
    const page = pageOf([{ sheet: "imp", name: "a", pictures: [filled(10, 20, RED)] }, { sheet: "imp", name: "b", pictures: [filled(4, 4, GREEN)] }]);
    assert.equal(count(page, RED), 200 * 25 + 200);
    assert.equal(count(page, GREEN), 16 * 25 + 16);
  });
  it("shows every frame of a long animation, and a large picture as a whole", () => {
    const page = pageOf([{ sheet: "long", name: "walk", pictures: Array.from({ length: 60 }, () => filled(100, 100, RED)) }, { sheet: "room", name: "room", pictures: [filled(3001, 899, GREEN)] }]);
    assert.equal(count(page, RED), 60 * 100 * 100);
    assert.equal(count(page, GREEN), 1000 * 299);
  });
  it("takes the frames of a built sheet, with the first one of its other channels", () => {
    // Two frames of 6 x 6 with something visible at (1, 2) and at (3, 2)
    const color = createImage(12, 6), normal = filled(12, 6, [128, 128, 255, 255]);
    color.data.set(RED, (2 * 12 + 1) * 4); color.data.set(RED, (2 * 12 + 6 + 3) * 4);
    const sheets: Record<string, Image> = { "color.png": color, "normal.png": normal };
    const [{ sheet, name, pictures }] = picturesOf({
      id: "imp", primarySheet: "color.png", channels: { normal: "normal.png" }, sheetWidth: 12, sheetHeight: 6,
      sprites: { hop: { frames: [{ x: 0, y: 0, w: 6, h: 6 }, { x: 6, y: 0, w: 6, h: 6 }] } },
    }, (file) => sheets[file]);
    assert.deepEqual([sheet, name, pictures.length], ["imp", "hop", 3]);
    assert.deepEqual(pictures.map(({ width, height }) => [width, height]), [[3, 1], [3, 1], [3, 1]]);
    assert.deepEqual([pixel(pictures[0], 0, 0), pixel(pictures[1], 2, 0), pixel(pictures[2], 0, 0)], [RED, RED, [128, 128, 255, 255]]);
  });
});
