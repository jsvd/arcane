import { describe, it, assert } from "../testing/harness.ts";
import { packFrames } from "./frames.ts";
import type { Drawing, PackedFrames } from "./frames.ts";
import { createImage, pixel } from "./image.ts";
import type { Image } from "./image.ts";

type Color = [number, number, number, number];

/** What a player sees of one frame, on a canvas with the pivot at (px, py). Reads a page as the shader does. */
function unpack({ file, pages }: PackedFrames, clip: string, frame: number, width: number, height: number, px: number, py: number): Image {
  const image = createImage(width, height);
  const strips = file.clips[clip].frames[frame];
  for (let at = 0; at < strips.length; at += 8) {
    const [page, channel, x, y, w, h, dx, dy] = strips.slice(at, at + 8);
    for (let row = 0; row < h; row++) {
      for (let column = 0; column < w; column++) {
        const number = pixel(pages[page], x + column, y + row)[channel];
        const [r, g, b] = pixel(pages[page], number, 0);
        image.data.set([r, g, b, pixel(pages[page], number, 1)[0]], ((py + dy + row) * width + px + dx + column) * 4);
      }
    }
  }
  return image;
}

function draw(width: number, height: number, color: (x: number, y: number) => Color): Image {
  const image = createImage(width, height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) image.data.set(color(x, y), (y * width + x) * 4);
  return image;
}

const NOTHING: Color = [0, 0, 0, 0];

describe("packing frames", () => {
  // A figure that walks to the right, with feet, a face and an empty strip between two parts
  const walk: Drawing[] = [0, 1, 2, 3].map((step) => ({
    clip: "walk",
    image: draw(300, 250, (x, y) => {
      const from = 40 + step * 45;
      if (x < from || x >= from + 60) return NOTHING;
      if (y < 60) return [200, 150, 100, 255];
      if (y >= 200) return [20, (x - from) * 3, 60, 255];
      return NOTHING;
    }),
  }));
  const packed = packFrames("hero", walk, { pivot: { x: 150, y: 250 }, clips: { walk: { fps: 8, loop: false, points: { hand: [[160, 100], null, [150, 250], [0, 0]] } } } });

  it("gives every pixel back exactly if there are few colors", () => {
    assert.equal(packed.error, 0);
    walk.forEach(({ image }, i) => assert.deepEqual(unpack(packed, "walk", i, 300, 250, 150, 250).data, image.data));
  });

  it("keeps what frames have in common once, and leaves out what is empty", () => {
    const strips = packed.file.clips.walk.frames.map((strips) => strips.length / 8);
    assert.deepEqual(strips, [2, 2, 2, 2]); // The one in the middle has nothing
    const places = new Set(packed.file.clips.walk.frames.flatMap((strips) => [strips.slice(0, 6).join(), strips.slice(8, 14).join()]));
    assert.equal(places.size, 2);
    assert.equal(packed.pages.length, 1);
    assert.ok(packed.pages[0].width * packed.pages[0].height < 300 * 250, "less than one frame in the place of four");
  });

  it("says where points are from the pivot, and how a clip plays", () => {
    const { frames: _, ...clip } = packed.file.clips.walk;
    assert.deepEqual(clip, { fps: 8, loop: false, points: { hand: [[10, -150], null, [0, 0], [-150, -250]] } });
    assert.deepEqual(packed.file.pages, [{ file: "hero-0.png", height: packed.pages[0].height }]);
  });

  it("keeps many colors close, and flat ones exact", () => {
    const image = draw(200, 200, (x, y) => (y < 100 ? [30, 60, 90, 255] : [x, y, (x * y) % 256, 255]));
    const result = packFrames("p", [{ clip: "a", image }], { pivot: { x: 0, y: 0 } });
    assert.ok(result.error > 0 && result.error < 14, `${result.error}`);
    const seen = unpack(result, "a", 0, 200, 200, 0, 0);
    assert.deepEqual(pixel(seen, 50, 50), [30, 60, 90, 255]);
    const [r, g, b, a] = pixel(seen, 100, 150);
    assert.ok(Math.hypot(r - 100, g - 150, b - 152) < 40 && a === 255, `${[r, g, b, a]}`);
  });

  it("stores soft edges times their alpha", () => {
    const result = packFrames("p", [{ clip: "a", image: draw(8, 8, (x) => (x === 4 ? [255, 255, 255, 128] : NOTHING)) }]);
    // Half of the light of white is 188, and not 128
    assert.deepEqual(pixel(unpack(result, "a", 0, 8, 8, 4, 8), 4, 0), [188, 188, 188, 128]);
  });

  it("makes frames smaller by the light of what they cover", () => {
    const image = draw(64, 64, (x, y) => ((x + y) % 2 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
    const result = packFrames("p", [{ clip: "a", image }], { scale: 0.5, pivot: { x: 32, y: 64 } });
    assert.equal(result.file.scale, 0.5);
    const seen = unpack(result, "a", 0, 32, 32, 16, 32);
    assert.deepEqual([pixel(seen, 0, 0), pixel(seen, 31, 31)], [[188, 188, 188, 255], [188, 188, 188, 255]]);
  });

  it("has two pixels of the neighbours around each strip", () => {
    const image = draw(40, 192, () => [9, 9, 9, 255]);
    const { file, pages } = packFrames("p", [{ clip: "a", image }]);
    const [page, channel, x, y, , h] = file.clips.a.frames[0];
    assert.equal(h, 96);
    // Below the upper strip the lower one begins, and next to it there is nothing
    assert.deepEqual([pixel(pages[page], x, y + h + 1)[channel], pixel(pages[page], x + 41, y)[channel]], [1, 0]);
  });

  it("fills three pictures of a page, and needs more pages for more", () => {
    let seed = 1;
    const random = () => (seed = (seed * 48271) % 2147483647) % 200;
    const drawings = Array.from({ length: 100 }, () => {
      const colors = Array.from({ length: 400 }, random);
      return { clip: "a", image: draw(400, 380, (x, y) => [colors[(x >> 5) * 13 + (y >> 5)], 10, 10, 255]) };
    });
    const result = packFrames("p", drawings);
    const channels = new Set(result.file.clips.a.frames.flatMap((strips) => strips.filter((_, i) => i % 8 === 1)));
    assert.deepEqual([...channels].sort(), [0, 1, 2]);
    assert.ok(result.pages.length > 1);
    const memory = result.pages.reduce((sum, { width, height }) => sum + width * height, 0);
    assert.ok(memory < 100 * 400 * 380 / 2.5, `${memory}`);
    for (const i of [0, 51, 99]) assert.deepEqual(unpack(result, "a", i, 400, 380, 200, 380).data, drawings[i].image.data);
  });

  it("names everything that is wrong at once", () => {
    const small = { clip: "run", image: draw(4, 4, () => [1, 1, 1, 255]) };
    let message = "";
    try {
      packFrames("p", [...walk, small], { scale: 2, clips: { jump: {}, walk: { points: { hand: [[1, 1]] } } } });
    } catch (error) {
      message = (error as Error).message;
    }
    assert.match(message, /run, frame 0, has 4 x 4 pixels, and the first drawing 300 x 250/);
    assert.match(message, /scale must be more than 0 and at most 1, not 2/);
    assert.match(message, /clips\.jump: there are no drawings of it\. There are walk, run/);
    assert.match(message, /clips\.walk\.points\.hand has 1 places for 4 frames/);
  });
});
