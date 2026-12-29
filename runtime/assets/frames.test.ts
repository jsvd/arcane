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
  for (let at = 0; at < strips.length; at += 7) {
    const [page, x, y, w, h, dx, dy] = strips.slice(at, at + 7);
    const byte = (x: number, y: number) => pages[page].data[y * pages[page].width + x];
    for (let row = 0; row < h; row++) {
      for (let column = 0; column < w; column++) {
        const number = byte(x + column, y + row);
        image.data.set([0, 1, 2, 3].map((channel) => byte(number, channel)), ((py + dy + row) * width + px + dx + column) * 4);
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
    const strips = packed.file.clips.walk.frames.map((strips) => strips.length / 7);
    assert.deepEqual(strips, [2, 2, 2, 2]); // The one in the middle has nothing
    const places = new Set(packed.file.clips.walk.frames.flatMap((strips) => [strips.slice(0, 5).join(), strips.slice(7, 12).join()]));
    assert.equal(places.size, 2);
    assert.equal(packed.pages.length, 1);
    assert.ok(packed.pages[0].width * packed.pages[0].height < 300 * 250 * 2, "two frames of 256 colors in the place of four");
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
    // Taller than a strip can be, so it is cut somewhere
    const image = draw(40, 300, () => [9, 9, 9, 255]);
    const { file, pages } = packFrames("p", [{ clip: "a", image }]);
    const [page, x, y, , h, , , ...lower] = file.clips.a.frames[0];
    assert.deepEqual([lower.length, h + lower[4]], [7, 300]);
    // Below the upper strip the lower one begins, and next to it there is nothing
    const { width, data } = pages[page];
    assert.deepEqual([data[(y + h + 1) * width + x], data[y * width + x + 41]], [1, 0]);
  });

  it("cuts along the shape: legs apart, and an arm without the space above it", () => {
    const parts = [{ x: 40, y: 0, w: 60, h: 200 }, { x: 100, y: 100, w: 150, h: 16 }, { x: 40, y: 200, w: 20, h: 90 }, { x: 80, y: 200, w: 20, h: 90 }];
    const image = draw(300, 300, (px, py) => (parts.some(({ x, y, w, h }) => px >= x && px < x + w && py >= y && py < y + h) ? [px % 7 + 1, py % 11, 5, 255] : NOTHING));
    const packed = packFrames("p", [{ clip: "a", image }]);
    const strips = packed.file.clips.a.frames[0];
    const area = Array.from({ length: strips.length / 7 }, (_, i) => strips[i * 7 + 3] * strips[i * 7 + 4]).reduce((sum, one) => sum + one, 0);
    const seen = 60 * 200 + 150 * 16 + 2 * 20 * 90;
    // Strips of 96 rows would hold 31,680 pixels, and one box around all of it 60,900
    assert.ok(area < seen * 1.2 && strips.length / 7 <= 5, `${area} pixels in ${strips.length / 7} strips for ${seen} that are seen`);
    assert.deepEqual(unpack(packed, "a", 0, 300, 300, 150, 300).data, image.data);
  });

  it("gives back shapes of any kind, and frames with nothing", () => {
    let seed = 7;
    const random = (most: number) => (seed = (seed * 48271) % 2147483647) % most;
    for (let round = 0; round < 40; round++) {
      const [width, height] = [1 + random(90), 1 + random(600)];
      const spots = Array.from({ length: random(6) }, () => ({ x: random(width), y: random(height), w: 1 + random(40), h: 1 + random(300), color: 1 + random(200) }));
      const image = draw(width, height, (px, py) => {
        const spot = spots.find(({ x, y, w, h }) => px >= x && px < x + w && py >= y && py < y + h);
        return spot ? [spot.color, 0, 0, 255] : NOTHING;
      });
      const packed = packFrames("p", [{ clip: "a", image }], { pivot: { x: 0, y: 0 } });
      assert.deepEqual(unpack(packed, "a", 0, width, height, 0, 0).data, image.data, `round ${round}`);
    }
  });

  it("asks for each drawing once, so that not all of them have to be in memory", () => {
    let asked = 0;
    const drawings = walk.map(({ clip, image }) => ({ clip, get image() { asked++; return image; } }));
    assert.deepEqual(packFrames("hero", drawings).canvas, { width: 300, height: 250 });
    assert.equal(asked, 4);
  });

  it("fills its pages, and needs more pages for more", () => {
    let seed = 1;
    const random = () => (seed = (seed * 48271) % 2147483647) % 200;
    const drawings = Array.from({ length: 100 }, () => {
      const colors = Array.from({ length: 400 }, random);
      return { clip: "a", image: draw(400, 380, (x, y) => [colors[(x >> 5) * 13 + (y >> 5)], 10, 10, 255]) };
    });
    const result = packFrames("p", drawings);
    assert.ok(result.pages.length > 1);
    const memory = result.pages.reduce((sum, { width, height }) => sum + width * height, 0);
    assert.ok(memory < 100 * 400 * 380 * 1.15, `${memory}`);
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
