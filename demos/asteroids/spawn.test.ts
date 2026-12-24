import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { createRng } from "../../runtime/state/index.ts";
import { asteroidSpawnPosition } from "./spawn.ts";

describe("asteroid spawn position", () => {
  it("stays at least 150 from the ship when the field has room", () => {
    const rng = createRng(1);
    for (let i = 0; i < 200; i++) {
      const { x, y } = asteroidSpawnPosition(rng, 800, 600, 400, 300);
      assert.ok(Math.hypot(x - 400, y - 300) >= 150);
    }
  });

  it("falls back to half a field from the ship when nowhere is far enough", () => {
    // Every point of a 200x200 field is within 142 of its center.
    const position = asteroidSpawnPosition(createRng(1), 200, 200, 100, 100);
    assert.deepEqual(position, { x: 0, y: 0 });
  });
});
