import "./juice-showcase.ts";

import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { playFrame } from "../../runtime/testing/frames.ts";

describe("juice showcase", () => {
  it("switches the effects with Space", () => {
    const label = () => playFrame().texts.find(({ content }) => content.startsWith("JUICE"))!.content;
    assert.equal(label(), "JUICE: ON");
    playFrame({ keysPressed: ["Space"] });
    assert.equal(label(), "JUICE: OFF");
  });
});
