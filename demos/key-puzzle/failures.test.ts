import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { checkReachableStates } from "../../runtime/testing/explore.ts";
import { createFailure, decodeFailure, replayFailure } from "../../runtime/testing/failure.ts";
import { assertPassed } from "../../runtime/testing/report.ts";
import saved from "./failures/chest-takes-the-key.json" with { type: "json" };
import { puzzleWithWayOut } from "./way-out-policy.ts";

describe("Saved dead end", () => {
  const failure = decodeFailure(JSON.stringify(saved));

  it("plays again from its file", () => {
    assert.match(replayFailure(puzzleWithWayOut, failure), /^Reproduced: "way-out" breaks after 5 steps/);
  });

  it("is what a search finds now, five steps from the start", () => {
    const report = checkReachableStates(puzzleWithWayOut, { seed: 1, options: { chest: "gold" } });
    const found = report.results.find(({ verdict }) => verdict === "failed")!;
    assert.equal(found.counterexample!.code, "dead-end");
    const { shortened } = createFailure(puzzleWithWayOut, found, failure.game);
    assert.deepEqual(shortened, failure.shortened);
    assert.deepEqual(shortened.steps.at(-1), [{ type: "open", lock: "chest" }]);
  });

  it("is gone with a spare key in the chest", () => {
    assertPassed(checkReachableStates(puzzleWithWayOut, { seed: 1, options: { chest: "key" } }));
  });
});
