import { describe, it, assert } from "../../../runtime/testing/harness.ts";
import { check } from "./acceptance.mjs";
import { make } from "./reference.ts";

/** Every step in order, as the harness does it, with the saves of the steps before. */
function playAll(gameOf) {
  const old = [], failed = [];
  for (let step = 0; step <= 10; step++) {
    const { results, saves } = check(gameOf(step), step, old);
    old.push(...saves);
    failed.push(results.filter(({ ok }) => !ok).map(({ name }) => name));
  }
  return failed;
}
const from = (step, defect) => playAll((now) => make(now, now >= step ? [defect] : []));

describe("Held-out tests of the maintenance benchmark", () => {
  it("can all be passed, with every save of an earlier step", () => {
    assert.deepEqual(playAll((step) => make(step)), Array(11).fill([]));
  });

  it("find a game that did not do the step", () => {
    for (let step = 1; step <= 10; step++) {
      const old = check(make(step - 1), step - 1).saves;
      assert.ok(check(make(step - 1), step, old).results.some(({ ok, since }) => !ok && since === step), `step ${step}`);
    }
  });

  it("find saves that are not carried over", () => {
    const failed = from(6, "no-migration");
    assert.deepEqual(failed[5], []);
    assert.ok(failed[6].includes("a save of step 5 loads: start"));
    assert.ok(failed[8].includes("a save of step 7 loads: where the water will be"));
  });

  it("find a chest that doubles things, lost poison and the old combat", () => {
    assert.ok(from(3, "duplicates")[3].includes("the chest gives and takes back"));
    assert.ok(from(4, "forgets-poison")[4].includes("poison wears off"));
    assert.ok(from(8, "old-combat")[8].includes("a dying rat still bites"));
  });
});
