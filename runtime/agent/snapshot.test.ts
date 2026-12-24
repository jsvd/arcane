import { describe, it, assert } from "../testing/harness.ts";
import { createRng, type Rng } from "../state/rng.ts";
import { registerAgent } from "./protocol.ts";

/** A variable behind the getState/setState adapter. */
function holder<S>(initial: S) {
  let state = initial;
  return { getState: () => state, setState: (s: S) => { state = s; } };
}

describe("agent snapshots", () => {
  it("can preview the same fork action that executes", () => {
    const store = holder({ rng: createRng(1) });
    const agent = registerAgent({
      name: "fork preview",
      ...store,
      actions: {
        roll: { description: "Fork RNG", handler: (s) => ({ rng: s.rng.fork() }) },
      },
    });

    const start = agent.getState().rng.snapshot();
    const preview = agent.simulateAction("roll");
    assert.ok(preview.ok, preview.error);
    assert.deepEqual(agent.getState().rng.snapshot(), start);

    const executed = agent.executeAction("roll");
    assert.ok(executed.ok, executed.error);
    const expected = createRng(1).fork().int(1, 100);
    assert.equal(preview.state.rng.int(1, 100), expected);
    assert.equal(executed.state.rng.int(1, 100), expected);
  });

  it("matches 100 uninterrupted rolls after capture and each of two rewinds", () => {
    const rng = createRng(1);
    const control = createRng(1);
    for (let i = 0; i < 7; i++) {
      assert.equal(rng.float(), control.float());
    }
    const start = control.snapshot();
    const roll = (r: Rng) => r.int(1, 100);
    const draws = (r: Rng) => Array.from({ length: 100 }, () => roll(r));
    const expected = draws(control);
    const store = holder({ rng, lastRoll: 0 });
    const agent = registerAgent({
      name: "dice table",
      ...store,
      actions: {
        roll: {
          description: "Roll a die",
          handler: (s) => {
            const nextRng = createRng(s.rng.snapshot());
            return { rng: nextRng, lastRoll: roll(nextRng) };
          },
        },
      },
    });

    const captured = agent.captureSnapshot().state;
    const sibling = agent.captureSnapshot().state;
    assert.deepEqual(draws(captured.rng), expected);
    assert.deepEqual(sibling.rng.snapshot(), start);
    assert.deepEqual(draws(sibling.rng), expected);

    for (let pass = 0; pass < 3; pass++) {
      if (pass > 0) {
        const rewound = agent.rewind();
        assert.deepEqual(draws(rewound.rng), expected);
      }
      assert.deepEqual(agent.getState().rng.snapshot(), start);
      assert.equal(store.getState().lastRoll, 0);

      for (const value of expected) {
        const before = agent.getState().rng.snapshot();
        const preview = agent.simulateAction("roll");
        assert.ok(preview.ok, preview.error);
        assert.deepEqual(agent.getState().rng.snapshot(), before);

        const executed = agent.executeAction("roll");
        assert.ok(executed.ok, executed.error);
        assert.equal(preview.state.lastRoll, value);
        assert.equal(executed.state.lastRoll, value);
        assert.deepEqual(executed.state.rng.snapshot(), preview.state.rng.snapshot());
      }
      assert.deepEqual(agent.getState().rng.snapshot(), control.snapshot());
    }
  });

  it("reports unsupported input at registration, capture, and action boundaries", () => {
    const store = holder<{ journal: { bad: unknown } }>({ journal: { bad: Infinity } });
    const config = {
      name: "journal",
      ...store,
      actions: { wait: { description: "Wait", handler: () => ({ journal: { bad: null } }) } },
    };
    const path = /\$\.journal\.bad/;
    assert.throws(() => registerAgent(config), path);

    store.setState({ journal: { bad: null } });
    const agent = registerAgent(config);
    store.setState({ journal: { bad: Infinity } });
    assert.throws(() => agent.captureSnapshot(), path);
    for (const action of [agent.simulateAction, agent.executeAction]) {
      const result = action("wait");
      assert.equal(result.ok, false);
      assert.match(result.error!, path);
      assert.equal(store.getState().journal.bad, Infinity);
    }
  });

  it("discards tentative RNG draws when an action fails validation or throws", () => {
    const rng = createRng(1);
    const start = rng.snapshot();
    const store = holder<{ rng: Rng; journal: { bad: unknown } }>({ rng, journal: { bad: null } });
    const agent = registerAgent({
      name: "failed draw",
      ...store,
      actions: {
        invalid: {
          description: "Return an unsupported value",
          handler: (s) => {
            s.rng.float();
            return { ...s, journal: { bad: () => 1 } };
          },
        },
        fail: {
          description: "Throw after drawing",
          handler: (s) => {
            s.rng.float();
            throw new Error("interrupted draw");
          },
        },
      },
    });

    for (const action of [agent.simulateAction, agent.executeAction]) {
      const invalid = action("invalid");
      assert.equal(invalid.ok, false);
      assert.match(invalid.error!, /\$\.journal\.bad/);
      const failed = action("fail");
      assert.equal(failed.ok, false);
      assert.match(failed.error!, /interrupted draw/);
      assert.equal(store.getState().journal.bad, null);
      assert.deepEqual(agent.getState().rng.snapshot(), start);
    }
  });
});
