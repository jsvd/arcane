import type { Mist } from "../host/types.ts";
import { _asRule } from "../sim/rule-scope.ts";
import type { Volume } from "../spatial/index.ts";
import { spaceToPixels } from "../spatial/index.ts";
import { headless } from "../host/index.ts";
import { assert, describe, it as test } from "../testing/harness.ts";
import { playFrame, recordFrame } from "../testing/index.ts";
import { beginRenderTarget, createRenderTarget, drawMist, endRenderTarget, lightSpace, onFrame, _resetMist, setCamera, withMask } from "./index.ts";
import type { MistOptions } from "./index.ts";

const view = { tileW: 64, tileH: 32, tileZ: 32 };
/** Four by three tiles, away from the corner of the world. */
const area = { x0: 64, y0: 128, x1: 320, y1: 320 };
const box = (x0: number, y0: number, x1: number, y1: number, bottom: number, top: number, holes?: Volume["holes"]): Volume =>
  ({ id: `${x0} ${y0} ${bottom}`, area: { x0, y0, x1, y1 }, bottom, top, holes });

/** Show a frame of this many sixtieths of a second. */
function show(options: Partial<MistOptions> = {}, ticks = 1): Mist {
  return passesOf(() => drawMist({ view, area, ...options }), ticks).find((pass) => pass.mist)!.mist!;
}
let draw = () => {};
onFrame(() => draw());
function passesOf(drawing: () => void, ticks = 1) {
  draw = drawing;
  playFrame({ dt: ticks / 60 });
  return headless!.lastFrame!.passes;
}
/** Each test begins without air, and with a camera in the corner of the world. */
const it = (name: string, run: () => void) => test(name, () => {
  _resetMist();
  setCamera(0, 0, 1);
  run();
});

/** What `AirStep` says about who moves: where, how fast, how far and how much. */
const moversOf = (step: Float32Array): number[][] => {
  const count = new Uint32Array(step.buffer)[8];
  return Array.from({ length: count }, (_, i) => [...step.subarray(12 + i * 8, 18 + i * 8)].map((value) => Math.round(value * 1000) / 1000));
};

describe("drawMist", () => {
  it("belongs to the frame that calls it, to the world of the window", () => {
    assert.deepEqual(passesOf(() => drawMist({ view, area, layer: 3 })).map(({ space, target, mist }) => [space, target, mist?.layer]), [["world", null, 3]]);
    assert.deepEqual(passesOf(() => {}), []);
  });

  it("starts with fresh air, and again only for another area", () => {
    assert.deepEqual([show().fresh, show().fresh, show({ height: 30 }).fresh], [true, false, false]);
    assert.deepEqual([show({ floor: 64 }).fresh, show().fresh], [true, true]);
    assert.ok(show({ area: { ...area, x1: 384 } }).fresh);
  });

  it("covers the area with cells, which get larger when there would be more than 256", () => {
    assert.deepEqual([...show().cells], [96, 72]);
    const wide = show({ area: { x0: 0, y0: 0, x1: 2560, y1: 640 } });
    assert.deepEqual([...wide.cells], [256, 64]);
    assert.equal(wide.steps[0][0], 10);
    assert.equal(wide.walls.length, 256 * 64);
  });

  it("moves the air in steps of a sixtieth of a second, whatever a frame takes", () => {
    show();
    // Frames of a third of a step, then of two and a half
    const thirds = [1, 2, 3, 4, 5, 6].map(() => show({}, 1 / 3).steps.length);
    assert.equal(thirds.reduce((sum, steps) => sum + steps, 0), 2);
    assert.deepEqual([show({}, 2.5).steps.length, show({}, 2.5).steps.length], [2, 3]);
    assert.equal(show({}, 0).steps.length, 0);
    assert.equal(show({}, 60).steps.length, 3, "a slow device gets slow mist");
  });

  it("finds out how fast somebody goes, and where they were in each step", () => {
    const at = (x: number, y = 200) => ({ movers: [{ id: "hero", x, y }] });
    assert.deepEqual(moversOf(show(at(100)).steps.at(-1)!), [[36, 72, 0, 0, 21, 1]], "nobody has seen it move yet");
    // 4 units in two steps are 120 a second
    assert.deepEqual(show(at(104), 2).steps.map(moversOf), [[[38, 72, 120, 0, 21, 1]], [[40, 72, 120, 0, 21, 1]]]);
    // A fast display has frames without a step. What was walked in them counts in the next one
    assert.equal(show(at(105), 0.5).steps.length, 0);
    assert.deepEqual(show(at(106), 0.5).steps.map(moversOf), [[[42, 72, 120, 0, 21, 1]]]);
    // Put somewhere else, not gone there
    assert.deepEqual(show(at(300)).steps.map(moversOf), [[[236, 72, 0, 0, 21, 1]]]);
    // Away for a frame
    show();
    assert.deepEqual(show(at(302)).steps.map(moversOf), [[[238, 72, 0, 0, 21, 1]]]);
  });

  it("knows movers by their ids, with a size and a push of their own", () => {
    show({ movers: [{ id: "a", x: 100, y: 200 }, { id: "b", x: 200, y: 200 }] });
    const [step] = show({ movers: [{ id: "b", x: 201, y: 200, radius: 10, push: 0.5 }, { id: "a", x: 100, y: 202 }] }).steps;
    assert.deepEqual(moversOf(step), [[137, 72, 60, 0, 10, 0.5], [36, 74, 0, 120, 21, 1]]);
    assert.throws(() => show({ movers: [{ id: "a", x: 0, y: 0 }, { id: "a", x: 9, y: 9 }] }), /same id/);
  });

  it("blows where a gust is", () => {
    const [step] = show({ gusts: [{ x: 164, y: 228 }, { x: 64, y: 128, radius: 50, power: 8 }] }).steps;
    assert.equal(new Uint32Array(step.buffer)[9], 2);
    assert.deepEqual([...step.subarray(12 + 32 * 8, 20 + 32 * 8)], [100, 100, 34, 16, 0, 0, 50, 8]);
  });

  it("takes what fits, and says once what does not", () => {
    const { warn } = console;
    const said: string[] = [];
    console.warn = (text: string) => { said.push(text); };
    try {
      const crowd = { movers: Array.from({ length: 40 }, (_, i) => ({ id: `${i}`, x: i, y: 0 })), gusts: Array.from({ length: 6 }, (_, i) => ({ x: i, y: 0 })) };
      const [step] = show(crowd).steps;
      show(crowd);
      assert.deepEqual([...new Uint32Array(step.buffer).subarray(8, 10)], [32, 4]);
    } finally {
      console.warn = warn;
    }
    assert.equal(said.length, 1);
    assert.match(said[0], /32 movers and 4 gusts/);
  });

  it("makes walls of what stands in the mist, without its holes", () => {
    const wallsIn = (solids: Volume[], more: Partial<MistOptions> = {}) => {
      const { walls, cells: [w] } = show({ solids, ...more });
      const found = [...walls.keys()].filter((i) => walls[i] === 255);
      if (!found.length) return null;
      const [xs, ys] = [found.map((i) => i % w), found.map((i) => Math.floor(i / w))];
      return { count: found.length, x: [Math.min(...xs), Math.max(...xs)], y: [Math.min(...ys), Math.max(...ys)] };
    };
    // 32 by 64 units from the corner on are 12 by 24 cells
    assert.deepEqual(wallsIn([box(64, 128, 96, 192, 0, 100)]), { count: 288, x: [0, 11], y: [0, 23] });
    assert.equal(wallsIn([box(64, 128, 96, 192, -16, 0), box(64, 128, 96, 192, 0, 10), box(64, 128, 96, 192, 100, 116)]), null, "ground, a step and a roof");
    assert.deepEqual(wallsIn([box(0, 0, 80, 144, 0, 100)]), { count: 36, x: [0, 5], y: [0, 5] }, "the part in the area");
    assert.deepEqual(wallsIn([box(64, 128, 128, 160, 0, 100, [{ x0: 80, y0: 128, x1: 128, y1: 160 }])]), { count: 72, x: [0, 5], y: [0, 11] });
    assert.deepEqual(wallsIn([box(64, 128, 96, 192, 180, 300)], { floor: 192 }), { count: 288, x: [0, 11], y: [0, 23] }, "upstairs");
    assert.equal(wallsIn([box(900, 900, 990, 990, 0, 100)]), null);
  });

  it("keeps the same walls while none moves, so that a host can tell", () => {
    const door = [box(64, 128, 96, 192, 0, 100)];
    const { walls } = show({ solids: door });
    assert.ok(show({ solids: [...door] }).walls === walls);
    const open = show({ solids: [] });
    assert.ok(open.walls !== walls && !open.fresh);
  });

  it("has a picture of what the camera sees of it, in dots that stay where they are", () => {
    const { look, dots } = show();
    const [x, y, dot] = look;
    assert.ok([1, 2, 4].includes(dot));
    const [left, right] = [spaceToPixels(area.x0, area.y1, 0, view).x, spaceToPixels(area.x1, area.y0, 0, view).x];
    const [top, bottom] = [spaceToPixels(area.x0, area.y0, 52, view).y, spaceToPixels(area.x1, area.y1, 0, view).y];
    setCamera(-400, -100, 1);
    const all = show();
    assert.ok(all.look[0] < left && all.look[0] > left - 2 * dot - 1 && all.look[0] + all.dots[0] * dot > right);
    assert.ok(all.look[1] < top && all.look[1] + all.dots[1] * dot > bottom && all.look[1] + all.dots[1] * dot < bottom + 3 * dot);
    // The first camera cuts off what is left of 0
    assert.ok(left < 0 && x <= 0 && x > -2 * dot - 1 && dots[0] < all.dots[0] && y === all.look[1]);
    setCamera(-400.7, -99.3, 1);
    const moved = show();
    assert.deepEqual([moved.look[0] % dot, moved.look[1] % dot].map(Math.abs), [0, 0]);
    setCamera(5000, 0, 1);
    assert.deepEqual([...show().dots], [0, 0]);
  });

  it("has dots of about the same size on the screen, and never too many", () => {
    const sizes = [0.5, 1, 1.1, 2, 4].map((zoom) => { setCamera(-160, 0, zoom); return show().look[2]; });
    assert.deepEqual(sizes, [8, 4, 2, 2, 1]);
    setCamera(-4000, 0, 0.1);
    const { dots } = show({ area: { x0: 0, y0: 0, x1: 6400, y1: 6400 } });
    assert.ok(Math.max(...dots) <= 1024);
  });

  it("tells the shaders where it lies and how it looks", () => {
    const { look, view: how, ambient } = show({ floor: 64, height: 40, thickness: 0.5, color: { r: 1, g: 0.5, b: 0.25 } });
    assert.deepEqual([look[3], look[6], look[7]], [64, 40, 0.5]);
    assert.deepEqual([...look.subarray(8, 14)], [64, 128, 256, 192, 256, 192]);
    assert.deepEqual([...look.subarray(16, 19)], [1, 0.5, 0.25]);
    assert.ok(Math.abs(look[14] + look[15] - 1) < 1e-6, "of the two ways back, one covers for the other");
    assert.deepEqual([how, ambient], [view, { r: 1, g: 1, b: 1 }]);
  });

  it("starts each way back again every five seconds, two and a half apart, when it counts nothing", () => {
    const restarts: [number, number][] = [];
    for (let tick = 1; tick <= 660; tick++) {
      const { steps: [step], look } = show();
      [0, 1].forEach((way) => {
        if (!step[4 + way]) return;
        restarts.push([way, tick]);
        assert.ok(look[14 + way] < 0.01, `way ${way} at ${tick}`);
      });
    }
    assert.deepEqual(restarts, [[1, 150], [0, 300], [1, 450], [0, 600]]);
  });

  it("refuses what it cannot do", () => {
    assert.throws(() => _asRule(() => drawMist({ view, area })), /drawMist/);
    assert.throws(() => show({ area: { ...area, x1: area.x0 } }), /needs an area/);
    assert.throws(() => show({ height: 0 }), /needs an area and a height/);
    assert.throws(() => show({ layer: 0.5 }), /whole number/);
    assert.throws(() => recordFrame(() => { drawMist({ view, area }); drawMist({ view, area }); }), /one mist/);
    assert.throws(() => recordFrame(() => withMask(() => {}, () => drawMist({ view, area }))), /window/);
    const target = createRenderTarget(32, 32);
    assert.throws(() => recordFrame(() => { beginRenderTarget(target); try { drawMist({ view, area }); } finally { endRenderTarget(); } }), /window/);
  });

  it("does not change the light of anything else", () => {
    const { lighting } = recordFrame(() => drawMist({ view, area }));
    assert.equal(lighting.space, undefined);
    const lit = recordFrame(() => { drawMist({ view, area }); lightSpace({ solids: [], view, lights: [], ambient: { r: 0, g: 0, b: 0 }, shadows: "rays" }); });
    assert.deepEqual(lit.lighting.space!.lights, []);
  });
});
