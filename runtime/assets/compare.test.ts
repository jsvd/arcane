import { describe, it, assert } from "../testing/harness.ts";
import { compareFrames } from "./compare.ts";
import { GENERATORS } from "./generators.ts";
import { createImage } from "./image.ts";
import type { Image } from "./image.ts";

const colors: Record<string, readonly number[]> = { r: [200, 0, 0, 255], b: [0, 0, 200, 255] };

function picture(...rows: string[]): Image {
  const image = createImage(rows[0].length, rows.length);
  rows.forEach((row, y) => [...row].forEach((letter, x) => {
    if (letter !== ".") image.data.set(colors[letter], (y * row.length + x) * 4);
  }));
  return image;
}

const between = (method: string, image: Image, frame: { w: number; h: number }) =>
  GENERATORS.interpolate.generate([{ name: "keys", image }], { method, pairs: [[0, 1]] }, frame);

describe("comparing a generated frame with a hand-made one", () => {
  it("finds nothing in the same picture", () => {
    const same = picture("rr", "b.");
    assert.deepEqual(compareFrames(same, same, [same], { blue: colors.b }), {
      visible: 3, soft: 0, newColors: 0, missing: 0, extra: 0, recolored: 0, footY: 0, footX: 0, features: { blue: [1, 1] },
    });
  });

  it("counts lost, added and recolored pixels, and feet that slide and lift", () => {
    const handMade = picture("rrr.", "rbr.", "r...");
    const generated = picture("rrr.", "rrrr", "....");
    // Its lowest row is 1 higher. The middle of that row is 1.5 and the planted foot is at 0.
    assert.deepEqual(compareFrames(generated, handMade, [handMade], { blue: colors.b }), {
      visible: 7, soft: 0, newColors: 0, missing: 1, extra: 1, recolored: 1, footY: -1, footX: 1.5, features: { blue: [0, 1] },
    });
  });
});

describe("interpolation", () => {
  // A 2 x 2 block that moves 2 pixels to the right in a 6 x 4 frame. Halfway it has moved 1.
  const keys = picture(
    "............",
    ".rr......rr.",
    ".bb......bb.",
    "............",
  );
  const frame = { w: 6, h: 4 };
  const halfway = picture("......", "..rr..", "..bb..", "......");

  it("by following movement gives the block halfway", () => {
    assert.deepEqual(between("follow", keys, frame), halfway);
  });

  it("by mixing gives two half transparent copies", () => {
    const mixed = between("blend", keys, frame);
    // Both blocks are visible, at columns 1-2 and 3-4, and cover no common pixel.
    const { visible, soft, missing, extra } = compareFrames(mixed, halfway, [keys]);
    assert.deepEqual({ visible, soft, missing, extra }, { visible: 4, soft: 8, missing: 0, extra: 4 });
  });
});
