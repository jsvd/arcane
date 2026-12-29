import { describe, it, assert } from "../testing/harness.ts";
import { headless } from "../host/index.ts";
import { recordFrame } from "../testing/frames.ts";
import { _asRule } from "../sim/rule-scope.ts";
import {
  createShaderFromSource, drawSheetFrame, getLoadingProgress, isFrameSheetReady, loadFrameSheet, loadJson, loadText, placeSheetPoint, preloadTextures,
  setShaderParam, sheetFrameAt, unloadFrameSheet,
} from "./index.ts";

const FILES: Record<string, string> = {
  "assets/hero.json": JSON.stringify({
    format: "arcane.frames", version: 2, colors: 256, width: 512, scale: 0.5,
    pages: [{ file: "hero-0.png", height: 256 }, { file: "hero-1.png", height: 128 }],
    clips: {
      walk: { fps: 10, loop: true, frames: [[0, 128, 64, 40, 96, -20, -100, 1, 0, 32, 30, 4, -10, -4], [0, 2, 4, 8, 8, 0, 0]], points: { hand: [[30, -60], null] } },
      hit: { fps: 10, loop: false, frames: [[], [], []] },
    },
  }),
  "level.txt": "a\nb",
  "broken.json": "{",
  "other.json": "{}",
  "old.json": JSON.stringify({ format: "arcane.frames", version: 1 }),
};

/** Files that are only here. */
function withFiles<T>(run: () => T): T {
  const real = headless!.readText;
  headless!.readText = (path) => {
    if (!(path in FILES)) throw new Error(`no ${path}`);
    return FILES[path];
  };
  try {
    return run();
  } finally {
    headless!.readText = real;
  }
}

describe("data files", () => {
  it("are read as text and as JSON, in a rule too", () => {
    withFiles(() => {
      assert.equal(loadText("level.txt"), "a\nb");
      assert.deepEqual(_asRule(() => loadJson("other.json")), {});
      assert.throws(() => loadJson("broken.json"), /broken\.json is not valid JSON/);
      assert.throws(() => loadText("gone.txt"), /gone\.txt/);
    });
  });
});

describe("frame sheets", () => {
  const hero = withFiles(() => loadFrameSheet("assets/hero.json"));

  it("draws each strip where it was in the drawing", () => {
    const { sprites } = recordFrame(() => drawSheetFrame(hero, "walk", 0, { x: 300, y: 400, layer: 3 }));
    // Two units for one pixel of the page, because the drawings were made half as large
    const seen = sprites.map(({ x, y, w, h, layer, uv }) => ({ x, y, w, h, layer, uv }));
    assert.deepEqual(seen, [
      { x: 260, y: 200, w: 80, h: 192, layer: 3, uv: { x: 0.25, y: 0.25, w: 0.078125, h: 0.375 } },
      { x: 280, y: 392, w: 60, h: 8, layer: 3, uv: { x: 0, y: 0.25, w: 0.05859375, h: 0.03125 } },
    ]);
    assert.deepEqual(headless!.texture(sprites[1].textureId), { type: "image", path: "assets/hero-1.png", filtering: "nearest", red: true });
  });

  it("mirrors around the pivot", () => {
    const { sprites } = recordFrame(() => drawSheetFrame(hero, "walk", 0, { x: 300, y: 400, scale: 0.5, flipX: true }));
    assert.deepEqual(sprites.map(({ x, w, flipX }) => [x, w, flipX]), [[280, 40, true], [280, 30, true]]);
  });

  it("turns upside down around the pivot", () => {
    const { sprites } = recordFrame(() => drawSheetFrame(hero, "walk", 0, { x: 300, y: 400, flipY: true }));
    // The first strip was 200 to 8 above the pivot, and the second one 8 to 0
    assert.deepEqual(sprites.map(({ x, y, h, flipX, flipY }) => [x, y, h, flipX, flipY]), [[260, 408, 192, false, true], [280, 400, 8, false, true]]);
  });

  it("turns all strips around the same point, mirrored or not", () => {
    for (const flipY of [false, true]) {
      const { sprites } = recordFrame(() => drawSheetFrame(hero, "walk", 0, { x: 300, y: 400, rotation: 1, flipY }));
      for (const { x, y, w, h, originX, originY, rotation } of sprites) {
        assert.deepEqual([Math.round((x + originX * w) * 1e3) / 1e3, Math.round((y + originY * h) * 1e3) / 1e3, rotation], [300, 400, 1]); // 32 bits
      }
    }
  });

  it("is drawn with a shader of the game, and with its numbers", () => {
    const cracks = createShaderFromSource("cracks", "");
    const { sprites } = recordFrame(() => {
      setShaderParam(cracks, 0, 7);
      drawSheetFrame(hero, "walk", 0, { x: 0, y: 0, shaderId: cracks });
      drawSheetFrame(hero, "walk", 0, { x: 0, y: 0 });
    });
    assert.deepEqual(sprites.map(({ shaderId }) => shaderId === cracks), [true, true, false, false]);
    assert.deepEqual(sprites.slice(0, 2).map(({ shaderParams }) => shaderParams?.[0]), [[7, 0, 0, 0], [7, 0, 0, 0]]);
    assert.ok(sprites[2].shaderId, "without one it has that of the engine");
  });

  it("says which frame it is time for", () => {
    const at = (clip: string, seconds: number) => sheetFrameAt(hero, clip, seconds);
    assert.deepEqual([at("walk", 0), at("walk", 0.15), at("walk", 0.25), at("hit", 0.15), at("hit", 9), at("hit", -1)], [0, 1, 0, 1, 2, 0]);
  });

  it("finds points in the world, in a rule too", () => {
    const at = (options: object) => _asRule(() => placeSheetPoint(hero, "walk", 0, "hand", { x: 100, y: 200, ...options }));
    assert.deepEqual([at({}), at({ flipX: true, scale: 0.5 }), at({ flipY: true })], [{ x: 130, y: 140 }, { x: 85, y: 170 }, { x: 130, y: 260 }]);
    const turned = at({ rotation: Math.PI / 2 })!;
    assert.ok(Math.abs(turned.x - 160) < 1e-9 && Math.abs(turned.y - 230) < 1e-9);
    assert.equal(placeSheetPoint(hero, "walk", 1, "hand", { x: 0, y: 0 }), null);
  });

  it("names what does not exist, and what there is", () => {
    assert.throws(() => drawSheetFrame(hero, "run", 0, { x: 0, y: 0 }), /assets\/hero\.json has no clip "run"\. It has walk, hit/);
    assert.throws(() => drawSheetFrame(hero, "walk", 2, { x: 0, y: 0 }), /has frames 0 to 1, and no 2/);
    assert.throws(() => placeSheetPoint(hero, "walk", 0, "foot", { x: 0, y: 0 }), /no point "foot"\. It has hand/);
    assert.throws(() => withFiles(() => loadFrameSheet("other.json")), /not a frame sheet/);
    assert.throws(() => withFiles(() => loadFrameSheet("old.json")), /old\.json is not a frame sheet .* Pack the frames again/);
  });

  it("is loaded once, counts for a loading screen, and can be given back", () => {
    const real = headless!.textureState;
    let state: "loading" | "loaded" = "loading";
    headless!.textureState = () => state;
    try {
      withFiles(() => {
        assert.equal(loadFrameSheet("assets/hero.json"), hero);
        unloadFrameSheet(hero);
        preloadTextures([]);
        const again = loadFrameSheet("assets/hero.json", { background: true });
        assert.notEqual(again, hero);
        assert.deepEqual([isFrameSheetReady(again), getLoadingProgress()], [false, 0]);
        state = "loaded";
        assert.deepEqual([isFrameSheetReady(again), getLoadingProgress()], [true, 1]);
      });
    } finally {
      headless!.textureState = real;
    }
  });
});
