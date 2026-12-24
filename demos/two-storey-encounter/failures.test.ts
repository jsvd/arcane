import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { decodeFailure, replayFailure } from "../../runtime/testing/index.ts";
import { encounter } from "./encounter.ts";
import saved from "./failures/bat-over-the-step.json" with { type: "json" };

describe("saved failures of the gatehouse", () => {
  it("keeps the bat out of a hero on a step, who reaches up to the floor above", () => {
    assert.match(replayFailure(encounter, decodeFailure(JSON.stringify(saved))), /^Stays fixed: "encounter.everyone-fits"/);
  });
});
