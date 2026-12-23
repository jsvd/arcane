import { assert, describe, it } from "../testing/harness.ts";
import { cloneSnapshot, createRng, transaction, update, type Mutation } from "./index.ts";

describe("RNG handles in transaction drafts", () => {
  it("keeps a rejected draw private and reports a committed draw at the RNG path", () => {
    const initial = { rng: createRng(7), turn: 0 };
    const cursor = initial.rng.snapshot();
    const draw: Mutation<typeof initial> = {
      type: "draw", path: "rng", description: "Draw once",
      apply(state) {
        state.rng.float();
        return state;
      },
    };
    const rejected = transaction(initial, [
      draw, update("turn", () => { throw new Error("cancel"); }),
    ]);
    assert.equal(rejected.valid, false);
    assert.deepEqual(initial.rng.snapshot(), cursor);

    const accepted = transaction(initial, [draw]);
    assert.equal(accepted.valid, true);
    assert.deepEqual(accepted.diff.entries.map(entry => entry.path), ["rng"]);
    const control = createRng(7);
    control.float();
    assert.deepEqual(cloneSnapshot(accepted.state).rng.snapshot(), control.snapshot());
    assert.deepEqual(initial.rng.snapshot(), cursor);
    const unchanged = transaction(accepted.state, [update("rng", rng => rng)]);
    assert.equal(unchanged.valid, true);
    assert.deepEqual(unchanged.diff.entries, []);
  });
});
