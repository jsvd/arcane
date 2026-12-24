import { describe, it, assert } from "../testing/harness.ts";
import {
  clearDrawCalls,
  disableDrawCallCapture,
  enableDrawCallCapture,
  getDrawCalls,
  type SpriteDrawCall,
} from "../testing/visual.ts";
import {
  spawnBurst,
  getManagedBurstCount,
  updateParticles,
  clearEmitters,
} from "./emitter.ts";

/** Run one frame and return the sprites it draws. */
function frame(dt: number): SpriteDrawCall[] {
  enableDrawCallCapture();
  clearDrawCalls();
  updateParticles(dt);
  const sprites = getDrawCalls().filter((call) => call.type === "sprite");
  disableDrawCallCapture();
  return sprites;
}

describe("spawnBurst", () => {
  it("draws particles that move at their speed and fall with gravity", () => {
    clearEmitters();
    spawnBurst(100, 200, {
      count: 1, duration: 0.1, lifetime: [10, 10], speedMin: 100, speedMax: 100,
      direction: 0, spread: 0, scaleMin: 2, scaleMax: 2, gravityY: 300, size: 8, layer: 7,
    });
    // Speed after 0.1 s is (100, 30), so the center moves to (110, 203).
    let [sprite] = frame(0.1);
    assert.deepEqual([sprite.x, sprite.y, sprite.w, sprite.h, sprite.layer], [102, 195, 16, 16, 7]);
    // Then (100, 60), so it moves to (120, 209).
    [sprite] = frame(0.1);
    assert.deepEqual([Math.round(sprite.x), Math.round(sprite.y)], [112, 201]);
    clearEmitters();
  });

  it("keeps the speed within its range in every direction", () => {
    clearEmitters();
    spawnBurst(0, 0, { count: 200, speedMin: 90, speedMax: 100, gravityY: 0, size: 0, lifetime: [10, 10] });
    const distances = frame(1).map((sprite) => Math.hypot(sprite.x, sprite.y));
    assert.equal(distances.length, 200);
    assert.ok(Math.min(...distances) >= 89.99 && Math.max(...distances) <= 100.01);
    clearEmitters();
  });

  it("emits exactly the requested count at any frame rate", () => {
    for (const dt of [1 / 240, 1 / 60, 0.25]) {
      clearEmitters();
      spawnBurst(0, 0, { count: 20, duration: 0.1, lifetime: [10, 10] });
      let alive = 0;
      for (let time = 0; time < 0.5; time += dt) alive = frame(dt).length;
      assert.equal(alive, 20, `dt ${dt}`);
    }
    clearEmitters();
  });

  it("creates a managed burst", () => {
    clearEmitters();
    spawnBurst(100, 200);
    assert.equal(getManagedBurstCount(), 1);
    clearEmitters();
  });

  it("auto-cleans up after particles die", () => {
    clearEmitters();
    spawnBurst(50, 50, {
      count: 5,
      duration: 0.01,
      lifetime: [0.01, 0.02],
    });
    assert.equal(getManagedBurstCount(), 1);

    // Advance time well past duration + lifetime
    for (let i = 0; i < 60; i++) {
      updateParticles(0.1); // 6 seconds total
    }

    assert.equal(getManagedBurstCount(), 0);
    clearEmitters();
  });

  it("accepts custom options", () => {
    clearEmitters();
    spawnBurst(200, 300, {
      count: 50,
      duration: 0.2,
      lifetime: [1, 2],
      speedMin: 10,
      speedMax: 100,
      direction: Math.PI / 2,
      spread: Math.PI,
      scaleMin: 1,
      scaleMax: 2,
      alphaStart: 0.8,
      alphaEnd: 0.1,
      gravityX: 10,
      gravityY: 500,
      size: 16,
      layer: 10,
    });
    assert.equal(getManagedBurstCount(), 1);
    clearEmitters();
  });

  it("clearEmitters clears managed bursts", () => {
    clearEmitters();
    spawnBurst(0, 0);
    spawnBurst(100, 100);
    assert.equal(getManagedBurstCount(), 2);
    clearEmitters();
    assert.equal(getManagedBurstCount(), 0);
  });
});
