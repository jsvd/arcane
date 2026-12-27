import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { headless } from "../host/index.ts";
import type { TextureState } from "../host/types.ts";
import { getFailedTextures, getLoadingProgress, isTextureLoaded, loadTexture, preloadTextures } from "./texture.ts";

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
