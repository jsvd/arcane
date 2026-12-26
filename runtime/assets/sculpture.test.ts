import { describe, it, assert } from "../testing/harness.ts";
import { crop, pixel, visibleBounds } from "./image.ts";
import type { Image } from "./image.ts";
import { AssetError, parseManifest } from "./manifest.ts";
import { cameraOf, paint, toLight } from "./painter.ts";
import type { View } from "./painter.ts";
import { ball, box, clay, lathe, limb, part, sin } from "./sculpt.ts";
import type { Color, Part, Sculpture } from "./sculpt.ts";
import { jobsOf, paintJob, sourcesOf } from "./sculpture.ts";

const RED: Color = [220, 40, 40], GREEN: Color = [40, 200, 60], BLUE: Color = [50, 70, 230];
const VIEWS: Record<string, View> = {
  side: { from: "side", tile: 64 }, above: { from: "above", tile: 64 }, slanted: { from: "slanted", tileW: 64, tileH: 32, tileZ: 40 },
};
const FRAME = { x: -40, y: -40, w: 80, h: 80 };
const colorAt = (image: Image, x: number, y: number): readonly number[] => pixel(image, x - FRAME.x, y - FRAME.y);
/** Which of the three it is, or nothing. */
const nameOf = ([r, g, b, a]: readonly number[]): string => (a === 0 ? "" : r > g && r > b ? "red" : g > b ? "green" : "blue");

describe("the three views", () => {
  // One ball ahead, one at the right hand, one above
  const three: Part[] = [part(ball([30, 0, 0], 5), RED), part(ball([0, 30, 0], 5), GREEN), part(ball([0, 0, 30], 5), BLUE)];
  const places: Record<string, [string, number, number][]> = {
    side: [["red", 30, 0], ["green", 0, 0], ["blue", 0, -30]],
    above: [["red", 30, 0], ["green", 0, 30], ["blue", 0, 0]],
    // Half a tile to the right is half of 32 pixels aside and half of 16 down, and up is 40 pixels for 64 units
    slanted: [["red", 15, 7], ["green", -15, 7], ["blue", 0, -19]],
  };
  for (const [from, expected] of Object.entries(places)) {
    it(`from ${from}: every ball is where the game draws that place`, () => {
      const { color } = paint({ parts: three, camera: cameraOf(VIEWS[from]), frame: FRAME });
      for (const [name, x, y] of expected) assert.equal(nameOf(colorAt(color, x, y)), name);
      assert.equal(nameOf(colorAt(color, 25, -25)), "");
    });
  }

  it("a turned figure is that figure in another direction", () => {
    const camera = cameraOf(VIEWS.above);
    // A quarter from +x to +y: down on a map
    const { color } = paint({ parts: three, camera, turn: Math.PI / 2, frame: FRAME });
    assert.equal(nameOf(colorAt(color, 0, 30)), "red");
    assert.equal(nameOf(colorAt(color, -30, 0)), "green");
  });

  it("the lamp is at the upper left of the picture, whichever way the figure looks", () => {
    for (const view of Object.values(VIEWS)) for (const turn of [0, 2, 4]) {
      const { color } = paint({ parts: [part(ball([0, 0, 0], 20), [128, 128, 128])], camera: cameraOf(view), turn, frame: FRAME });
      const [, light] = colorAt(color, -5, -9), [, dark] = colorAt(color, 5, 9);
      assert.ok(light > dark + 25, `${view.from}, turned by ${turn}: ${light} and ${dark}`);
    }
  });
});

describe("the maps", () => {
  it("have red to the right, green up and blue toward the viewer, in every view and direction", () => {
    for (const view of Object.values(VIEWS)) for (const turn of [0, 1, 3]) {
      const { normal } = paint({ parts: [part(ball([0, 0, 0], 16), RED)], camera: cameraOf(view), turn, frame: FRAME, maps: true });
      const facing = (x: number, y: number): number[] => colorAt(normal!, x, y).slice(0, 3).map((value) => Math.round((value - 128) / 25));
      // A ball is a little narrower from above in the slanted view, so look near its middle
      const [right, up, middle] = [facing(8, 0), facing(0, -8), facing(0, 0)];
      assert.ok(right[0] >= 2 && Math.abs(right[1]) <= 1 && right[2] >= 3, `right: ${right}`);
      assert.ok(up[1] >= 2 && Math.abs(up[0]) <= 1 && up[2] >= 3, `up: ${up}`);
      assert.deepEqual([Math.abs(middle[0]), Math.abs(middle[1]), middle[2]], [0, 0, 5]);
    }
  });

  it("glow only where something glows", () => {
    const camera = cameraOf(VIEWS.side);
    const lamp = part(ball([-20, 0, 0], 8), [255, 200, 80], { glow: 1 }), stone = part(ball([20, 0, 0], 8), [90, 90, 90]);
    const { glow } = paint({ parts: [lamp, stone], camera, frame: FRAME, maps: true });
    assert.deepEqual(colorAt(glow!, -20, 0), [255, 200, 80, 255]);
    assert.deepEqual(colorAt(glow!, 20, 0), [0, 0, 0, 0]);
    assert.equal(paint({ parts: [stone], camera, frame: FRAME, maps: true }).glow, undefined);
  });
});

describe("edges", () => {
  const camera = cameraOf(VIEWS.side), parts = [part(ball([0, 0, 0], 9), RED)];
  const alphas = ({ data }: Image): number[] => [...new Set(data.filter((_, i) => i % 4 === 3))].sort((a, b) => a - b);
  it("hard ones are there or not, with few colors", () => {
    const { color } = paint({ parts, camera, frame: FRAME, edges: "hard" });
    assert.deepEqual(alphas(color), [0, 255]);
    const colors = new Set(Array.from({ length: 80 * 80 }, (_, i) => color.data.slice(i * 4, i * 4 + 4).join()));
    assert.ok(colors.size <= 7, `${colors.size} colors`);
    assert.deepEqual(visibleBounds(color), { x: 31, y: 31, w: 18, h: 18 });
  });
  it("smooth ones cover a part of a pixel", () => assert.ok(alphas(paint({ parts, camera, frame: FRAME }).color).length > 3));
  it("an outline goes around everything, one pixel wide by default", () => {
    for (const edges of ["hard", "smooth"] as const) {
      const { color } = paint({ parts, camera, frame: FRAME, edges, outline: { color: BLUE } });
      assert.deepEqual(visibleBounds(color), { x: 30, y: 30, w: 20, h: 20 });
      assert.equal(nameOf(colorAt(color, 0, -10)), "blue");
      assert.equal(nameOf(colorAt(color, 0, -7)), "red");
    }
  });
});

it("colors are as in a color picker where nothing shades them", () => {
  // Worked out with the formula of the standard, IEC 61966-2-1
  for (const [value, light] of [[0, 0], [10, 0.003035], [128, 0.215861], [200, 0.577580], [255, 1]]) assert.ok(Math.abs(toLight(value) - light) < 1e-6);
  const { color } = paint({ parts: [part(box([0, 0, 0], [20, 20, 20]), [200, 128, 10])], camera: cameraOf(VIEWS.side), frame: FRAME, light: ({ color }) => color });
  assert.deepEqual(colorAt(color, 0, 0), [200, 128, 10, 255]);
});

// --- Sheets ---

/** Somebody with a lamp, who goes up and down a little. */
const walker = (step: number): Part[] => [
  part(clay(4, ball([0, 0, 18], [6, 7, 9]), ball([0, 0, 32], 7)), (_x, _y, z) => (z > 26 ? [240, 190, 150] : BLUE)),
  ...[-1, 1].map((side) => part(limb([0, side * 4, 10], [5 * step * side, side * 4, 3], 3), RED)),
  part(ball([8 + step, 9, 20], 3), [255, 220, 110], { glow: 1 }),
  part(lathe([0, 0, 36], [[0, 8], [2, 8], [3, 5], [9, 4]]), GREEN, { shine: 0.6 }),
];
const step = (t: number): number => sin(t * 2 * Math.PI);
const SCULPTURE: Sculpture = {
  id: "walker", view: VIEWS.slanted, edges: "hard", maps: true, outline: { color: [20, 16, 30] },
  sprites: {
    walk: { frames: 4, fps: 8, loop: true, directions: 2, make: (t) => walker(step(t)), points: { lamp: (t) => [8 + step(t), 9, 20], head: [0, 0, 32] } },
    pot: { make: () => [part(lathe([0, 0, 0], [[0, 6], [9, 10], [14, 6]]), RED)] },
  },
};
const make = (sculpture: Sculpture) => {
  const jobs = jobsOf(sculpture);
  return { jobs, ...sourcesOf(sculpture, jobs, jobs.map((job) => paintJob(sculpture, job)), { script: "../tools/walker.ts", code: "abc" }) };
};

describe("a sculpture", () => {
  it("becomes frames for every direction, and a manifest that the build takes", () => {
    const { manifest, images } = make(SCULPTURE);
    assert.deepEqual(parseManifest(JSON.stringify(manifest)), manifest);
    assert.deepEqual(Object.keys(manifest.sprites), ["walk.0", "walk.1", "pot"]);
    assert.deepEqual(manifest.sprites["walk.1"].cells, [4, 5, 6, 7]);
    assert.deepEqual([manifest.sprites["walk.1"].fps, manifest.sprites["walk.1"].loop, manifest.sprites.pot.fps], [8, true, undefined]);
    assert.deepEqual(manifest.sources.color.channels, { normal: "normal", emissive: "glow" });
    assert.deepEqual(Object.keys(images), ["color", "normal", "glow"]);
    assert.equal(manifest.alpha, "hard");
  });

  it("stands on its pivot, and a point is on the picture of what it names", () => {
    const { manifest: { frame, pivot, sprites }, images: { color, glow } } = make(SCULPTURE);
    const points = sprites["walk.0"].points!.lamp as readonly { x: number; y: number }[];
    const heads = sprites["walk.0"].points!.head as readonly { x: number; y: number }[];
    const columns = color.width / frame.w;
    for (const [i, { x, y }] of points.entries()) {
      const cell = { x: (i % columns) * frame.w, y: Math.floor(i / columns) * frame.h };
      assert.equal(pixel(glow, cell.x + x, cell.y + y)[3], 255);
      // 32 units are 20 pixels, straight above the pivot
      assert.deepEqual(heads[i], { x: pivot.x, y: pivot.y - 20 });
    }
    // The lamp is ahead and to the right hand, so near the viewer. The other way around it is far away, higher in the picture
    const [lamp] = sprites["walk.1"].points!.lamp as readonly { x: number; y: number }[];
    assert.equal(points[0].y - lamp.y, 9);
  });

  it("with smooth edges has its color beside them, so that no filter mixes in black", () => {
    const { manifest: { frame }, images: { color } } = make({ ...SCULPTURE, edges: "smooth", maps: false, outline: undefined });
    const cell = crop(color, { x: 0, y: 0, ...frame });
    let beside = 0;
    for (let y = 0; y < frame.h; y++) for (let x = 1; x < frame.w; x++) {
      if (pixel(cell, x, y)[3] !== 0 || pixel(cell, x - 1, y)[3] === 0) continue;
      beside++;
      assert.ok(pixel(cell, x, y).some((value) => value > 0), `${x}, ${y}`);
    }
    assert.ok(beside > 10);
  });

  it("has the same pixels on every computer", () => {
    // Every solid, paint by place, a light with shadows, and all maps. If it changes on purpose, all sheets of all games do.
    const hash = (sculpture: Sculpture): string => {
      let h = 0x811c9dc5;
      for (const { data } of Object.values(make(sculpture).images)) for (const byte of data) h = Math.imul(h ^ byte, 0x01000193) >>> 0;
      return h.toString(16);
    };
    assert.deepEqual([hash(SCULPTURE), hash({ ...SCULPTURE, edges: "smooth" }), hash({ ...SCULPTURE, view: VIEWS.side, light: "plain" })], ["d0ce6483", "d246b561", "c5e398c5"]);
  });

  it("says what is wrong, and where", () => {
    const wrong = (sprites: Sculpture["sprites"]): string => {
      try { make({ ...SCULPTURE, sprites }); } catch (error) { if (error instanceof AssetError) return error.message; throw error; }
      return "";
    };
    assert.equal(wrong({ hop: { frames: 0, make: () => walker(0) } }), "sprites.hop.frames is 0. It has to be a whole number from 1");
    assert.equal(wrong({ hop: { directions: 2.5, make: () => walker(0) } }), "sprites.hop.directions is 2.5. It has to be a whole number from 1");
    assert.equal(wrong({ hop: { frames: 2, directions: 2, make: (t) => (t > 0 ? [] : walker(0)) } }), "sprites.hop.0, frame 1 has no parts");
    assert.match(wrong({ hop: { make: () => [...walker(0), part(ball([NaN, 0, 4], 3), RED)] } }), /^sprites\.hop, frame 0: part 5 is at NaN, 0, 4 and reaches 3/);
    assert.match(wrong({ hop: { make: () => [part(ball([0, 0, 0], 9000), RED)] } }), /pixels large\. 64 units are a tile$/);
  });
});
