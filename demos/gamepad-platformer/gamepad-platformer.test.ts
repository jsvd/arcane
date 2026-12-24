// The demo has no separate logic module, so these tests run its frame callback.
import "./gamepad-platformer.ts";

import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { playFrame } from "../../runtime/testing/frames.ts";

describe("gamepad platformer frame", () => {
  it("runs on the engine clock, without the browser's performance object", () => {
    // arcane dev has no `performance`. Node does, so hide it for this frame.
    const original = Object.getOwnPropertyDescriptor(globalThis, "performance");
    Object.defineProperty(globalThis, "performance", { value: undefined, configurable: true });
    try {
      playFrame();
    } finally {
      if (original) Object.defineProperty(globalThis, "performance", original);
    }
  });

  it("draws the player as a 32x32 sprite", () => {
    const players = playFrame().sprites.filter((s) => s.color && s.w === 32 && s.h === 32);
    assert.equal(players.length, 1);
  });
});
