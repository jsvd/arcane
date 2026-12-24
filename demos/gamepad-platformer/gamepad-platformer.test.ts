// The demo has no separate logic module, so these tests run its frame callback.
import "./gamepad-platformer.ts";

import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { enableDrawCallCapture, disableDrawCallCapture, getDrawCalls } from "../../runtime/testing/visual.ts";

const host = globalThis as unknown as { __frameCallback: () => void };

describe("gamepad platformer frame", () => {
  it("runs on the engine clock, without the browser's performance object", () => {
    // arcane dev has no `performance`. Node does, so hide it for this frame.
    const original = Object.getOwnPropertyDescriptor(globalThis, "performance");
    Object.defineProperty(globalThis, "performance", { value: undefined, configurable: true });
    try {
      host.__frameCallback();
    } finally {
      if (original) Object.defineProperty(globalThis, "performance", original);
    }
  });

  it("draws the player as a 32x32 sprite", () => {
    enableDrawCallCapture();
    host.__frameCallback();
    const players = getDrawCalls().filter((c) => c.type === "sprite" && c.w === 32 && c.h === 32);
    disableDrawCallCapture();
    assert.equal(players.length, 1);
  });
});
