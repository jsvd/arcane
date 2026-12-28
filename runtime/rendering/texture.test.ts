import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { headless } from "../host/index.ts";
import type { TextureState } from "../host/types.ts";
import { recordFrame } from "../testing/frames.ts";
import {
  createRenderTarget, createShaderFromSource, createSolidTexture, createTilemap, drawSprite, drawTilemap, getFailedTextures,
  getLoadingProgress, isTextureLoaded, loadTexture, preloadTextures, setTile, unloadTexture, uploadRgbaTexture,
} from "./index.ts";

/** Let the host say this about files while `run` runs. What is not in it is loading. */
function withStates(states: Record<string, TextureState>, run: () => void): void {
  const real = headless!.textureState;
  headless!.textureState = (id) => {
    const asset = headless!.texture(id);
    return asset?.type === "image" && states[asset.path] || "loading";
  };
  try {
    run();
  } finally {
    headless!.textureState = real;
  }
}

describe("loading textures", () => {
  it("is done when nothing was asked for, and knows no file", () => {
    assert.equal(getLoadingProgress(), 1);
    assert.equal(isTextureLoaded("never-asked.png"), false);
    preloadTextures([]);
    assert.equal(getLoadingProgress(), 1);
  });

  it("counts what the host has, and not what was asked for", () => {
    const states: Record<string, TextureState> = {};
    withStates(states, () => {
      preloadTextures(["a.png", "b.png", "c.png", "d.png", "a.png"]);
      assert.deepEqual([getLoadingProgress(), isTextureLoaded("a.png")], [0, false]);
      states["a.png"] = "loaded";
      assert.deepEqual([getLoadingProgress(), isTextureLoaded("a.png"), isTextureLoaded("b.png")], [0.25, true, false]);
      states["b.png"] = states["c.png"] = "loaded";
      assert.equal(getLoadingProgress(), 0.75);
      states["d.png"] = "loaded";
      assert.equal(getLoadingProgress(), 1);
    });
  });

  it("ends with a file that is missing, and names it", () => {
    withStates({ "there.png": "loaded", "gone.png": "failed" }, () => {
      preloadTextures(["there.png", "gone.png"]);
      assert.equal(getLoadingProgress(), 1);
      assert.equal(isTextureLoaded("gone.png"), false);
      assert.deepEqual(getFailedTextures(), ["gone.png"]);
    });
  });

  it("is only about the last list", () => {
    withStates({ "new.png": "loaded" }, () => {
      preloadTextures(["old.png"]);
      preloadTextures(["new.png"]);
      assert.equal(getLoadingProgress(), 1);
    });
  });

  it("gives loadTexture() the same texture, and only that waits", () => {
    preloadTextures(["hero.png"], { filtering: "linear" });
    const id = loadTexture("hero.png", { filtering: "linear" });
    assert.deepEqual(headless!.texture(id), { type: "image", path: "hero.png", filtering: "linear", background: true });
    const other = loadTexture("other.png");
    assert.deepEqual(headless!.texture(other), { type: "image", path: "other.png", filtering: "nearest" });
    assert.notEqual(loadTexture("hero.png"), id);
  });

  it("says that a file is there when all its textures are", () => {
    const smooth = loadTexture("twice.png", { filtering: "linear" });
    loadTexture("twice.png");
    const real = headless!.textureState;
    headless!.textureState = (id) => id === smooth ? "loaded" : "loading";
    assert.equal(isTextureLoaded("twice.png"), false);
    headless!.textureState = real;
    assert.equal(isTextureLoaded("twice.png"), true);
  });
});

describe("a texture with one byte for each pixel", () => {
  it("is one of its own, and is counted and given back as others are", () => {
    preloadTextures(["numbers.png"], { format: "r8" });
    const id = loadTexture("numbers.png", { format: "r8" });
    assert.deepEqual(headless!.texture(id), { type: "image", path: "numbers.png", filtering: "nearest", background: true, red: true });
    assert.notEqual(loadTexture("numbers.png"), id);
    assert.equal(loadTexture("numbers.png", { format: "rgba8" }), loadTexture("numbers.png"));
    unloadTexture(id);
    assert.notEqual(loadTexture("numbers.png", { format: "r8" }), id);
  });
});

describe("giving textures back", () => {
  it("frees the picture and gives it a new number afterwards", () => {
    const [a, b] = [loadTexture("level/a.png"), loadTexture("level/b.png")];
    unloadTexture(a);
    assert.equal(headless!.texture(a), undefined);
    assert.equal(isTextureLoaded("level/a.png"), false);
    const again = loadTexture("level/a.png");
    assert.notEqual(again, a);
    assert.deepEqual(headless!.texture(again), { type: "image", path: "level/a.png", filtering: "nearest" });
    assert.deepEqual([loadTexture("level/a.png"), loadTexture("level/b.png")], [again, b]);
  });

  it("takes solid colors and pixels too, and does nothing the second time", () => {
    const red = createSolidTexture("level red", { r: 1, g: 0, b: 0, a: 1 });
    const dot = uploadRgbaTexture("level dot", 1, 1, new Uint8Array(4));
    for (const id of [red, dot, red, dot]) unloadTexture(id);
    assert.deepEqual([headless!.texture(red), headless!.texture(dot)], [undefined, undefined]);
  });

  it("refuses what it does not know, such as a render target", () => {
    const target = createRenderTarget(8, 8);
    assert.throws(() => unloadTexture(target), /destroyRenderTarget/);
    assert.throws(() => unloadTexture(0), /is not from loadTexture/);
    assert.equal(headless!.texture(target)?.type, "target");
  });

  it("is only about one filtering of a file", () => {
    const [crisp, smooth] = [loadTexture("both.png"), loadTexture("both.png", { filtering: "linear" })];
    unloadTexture(crisp);
    assert.equal(isTextureLoaded("both.png"), true);
    assert.equal(loadTexture("both.png", { filtering: "linear" }), smooth);
  });

  it("shows who still draws it in pink, without its shader, and says so once", () => {
    const id = loadTexture("level/old.png");
    const shader = createShaderFromSource("reads numbers", "@fragment fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> { return in.tint; }");
    unloadTexture(id);
    const said: string[] = [];
    const real = console.warn;
    console.warn = (message: string) => { said.push(message); };
    try {
      const { sprites } = recordFrame(() => {
        drawSprite({ textureId: id, x: 1, y: 2, w: 3, h: 4, shaderId: shader, tint: { r: 0, g: 0, b: 0, a: 1 } });
        drawSprite({ textureId: id, x: 5, y: 6, w: 7, h: 8 });
        const map = createTilemap({ textureId: id, width: 1, height: 1, tileSize: 16, atlasColumns: 1, atlasRows: 1 });
        setTile(map, 0, 0, 1);
        drawTilemap(map, 0, 0);
      });
      assert.equal(sprites.length, 3);
      for (const sprite of sprites) {
        assert.deepEqual(headless!.texture(sprite.textureId), { type: "color", name: "__released", r: 255, g: 0, b: 255, a: 255 });
        assert.deepEqual([sprite.shaderId, sprite.tint.r], [0, 1]);
      }
      assert.deepEqual([sprites[0].x, sprites[1].w], [1, 7]);
    } finally {
      console.warn = real;
    }
    assert.equal(said.length, 1);
    assert.match(said[0], /"level\/old\.png", is drawn after unloadTexture/);
  });
});
