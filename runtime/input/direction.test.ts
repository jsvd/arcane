import { describe, it, assert } from "../testing/harness.ts";
import { directionName, oppositeDirection, rotateDirection, SpriteDirection } from "./direction.ts";

const CLOCKWISE = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;

describe("rotateDirection", () => {
  it("turns 45 degrees clockwise per step, counter-clockwise for negative steps", () => {
    for (const [from, name] of CLOCKWISE.entries()) {
      for (let steps = -17; steps <= 17; steps++) {
        const expected = CLOCKWISE[(from + steps + 24) % 8];
        assert.equal(directionName(rotateDirection(SpriteDirection[name], steps)), expected, `${name} by ${steps}`);
      }
    }
  });

  it("turns one step clockwise by default", () => {
    assert.equal(rotateDirection(SpriteDirection.NW), SpriteDirection.N);
  });
});

describe("oppositeDirection", () => {
  it("points the other way", () => {
    const pairs = [["N", "S"], ["NE", "SW"], ["E", "W"], ["SE", "NW"]] as const;
    for (const [a, b] of pairs) {
      assert.equal(oppositeDirection(SpriteDirection[a]), SpriteDirection[b]);
      assert.equal(oppositeDirection(SpriteDirection[b]), SpriteDirection[a]);
    }
  });
});
