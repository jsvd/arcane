// Expected pictures are drawn here by hand. None of them comes from the interpolator.
import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { createImage } from "../../runtime/assets/image.ts";
import type { Image } from "../../runtime/assets/image.ts";
import { inbetween } from "./gated-flow.ts";

const colors: Record<string, readonly number[]> = { r: [200, 0, 0, 255], b: [0, 0, 200, 255], h: [0, 0, 200, 128] };

function picture(...rows: string[]): Image {
  const image = createImage(rows[0].length, rows.length);
  rows.forEach((row, y) => [...row].forEach((letter, x) => {
    if (letter !== ".") image.data.set(colors[letter], (y * row.length + x) * 4);
  }));
  return image;
}
/** A 3 x 3 block whose left side is at `x`, in a frame 24 pixels wide. */
const block = (x: number) => {
  const row = (letters: string) => (".".repeat(x) + letters).padEnd(24, ".");
  return picture(row(""), row("rrr"), row("rbr"), row("rrr"), row(""));
};

describe("the prototype interpolator", () => {
  it("moves a block to where it is at each time", () => {
    for (const options of [{ pixels: "soft", gate: false }, { pixels: "hard" }] as const) {
      assert.deepEqual(inbetween(block(2), block(8), 1 / 2, options), block(5));
      assert.deepEqual(inbetween(block(2), block(8), 1 / 3, options), block(4));
      assert.deepEqual(inbetween(block(8), block(2), 1 / 3, options), block(6));
    }
  });

  it("leaves ghosts of a quarter opacity with the gate, where the block was and where it will be", () => {
    // One frame is solid there and the other clear, so a = 0.5. The mask trusts the clear one, so m = 0 or 1.
    // m a + 0.5 (1 - a) then gives the solid one a weight of 0.25, and 0.25 x 255 = 64.
    const { data } = inbetween(block(2), block(8), 1 / 2, { pixels: "soft" });
    const alphas = Array.from({ length: 24 }, (_, x) => data[(24 + x) * 4 + 3]);
    assert.deepEqual(alphas.slice(0, 13), [0, 0, 64, 64, 64, 255, 255, 255, 64, 64, 64, 0, 0]);
  });

  it("finds a movement of five times the size of the block from coarse to fine, and not without", () => {
    assert.deepEqual(inbetween(block(1), block(17), 1 / 2, { pixels: "hard" }), block(9));
    assert.notDeepEqual(inbetween(block(1), block(17), 1 / 2, { pixels: "hard", levels: 1 }), block(9));
  });

  it("returns a held frame byte for byte, soft edges included", () => {
    const held = picture("..h.", ".rbh", ".rr.");
    for (const time of [0.25, 0.5, 0.9]) assert.deepEqual(inbetween(held, held, time, { pixels: "soft" }).data, held.data);
  });

  it("never shows the color that a clear pixel has in the file", () => {
    const green = (image: Image) => {
      const data = image.data.slice();
      for (let at = 0; at < data.length; at += 4) if (data[at + 3] === 0) data.set([0, 255, 0, 0], at);
      return { ...image, data };
    };
    const [from, to] = [block(2), block(7)];
    assert.deepEqual(inbetween(green(from), green(to), 1 / 2, { pixels: "soft" }), inbetween(from, to, 1 / 2, { pixels: "soft" }));
  });

  it("gives the frames of a hard sprite only solid pixels in their colors", () => {
    // 5 pixels: halfway lies between two pixels, where the soft result has mixed colors.
    const { data } = inbetween(block(2), block(7), 1 / 2, { pixels: "hard" });
    const found = new Set(Array.from({ length: data.length / 4 }, (_, i) => data.subarray(i * 4, i * 4 + 4).join()));
    assert.deepEqual([...found].sort(), ["0,0,0,0", "0,0,200,255", "200,0,0,255"]);
  });
});
