import { describe, it, assert } from "../testing/harness.ts";
import { registerAgent } from "./protocol.ts";

// The getState/setState adapter. Games on `step` are covered by sim.test.ts and the contracts.
describe("agent action commits", () => {
  it("restores the original state on every rewind, even after the live state is edited", () => {
    let state = { hp: 10 };
    const agent = registerAgent({ name: "rewind", getState: () => state, setState: (s) => { state = s; } });
    for (let i = 0; i < 2; i++) {
      agent.rewind();
      assert.equal(state.hp, 10);
      state.hp = 0;
    }
  });

  it("gives each application its own arguments", () => {
    let state = { log: [] as number[][] };
    const agent = registerAgent({
      name: "log",
      getState: () => state,
      setState: (s) => { state = s; },
      actions: {
        append: {
          description: "Append values",
          handler: (s, args) => {
            const values = args.values as number[];
            values.push(values.length);
            return { log: [...s.log, values] };
          },
        },
      },
    });

    assert.deepEqual(agent.simulateAction("append", '{"values":[7]}').state, { log: [[7, 1]] });
    assert.deepEqual(agent.executeAction("append", '{"values":[7]}').state, { log: [[7, 1]] });
  });

  it("reports the same reason from preview and execution for any thrown value", () => {
    const state = { hp: 10 };
    const thrown: Record<string, unknown> = {
      error: new Error("blocked"), string: "blocked", null: null, opaque: Object.create(null),
    };
    const actions = Object.fromEntries(Object.entries(thrown).map(([name, value]) =>
      [name, { description: name, handler: () => { throw value; } }]));
    const agent = registerAgent({ name: "throws", getState: () => state, setState: () => {}, actions });

    for (const [name, reason] of [
      ["error", "blocked"], ["string", "blocked"], ["null", "null"], ["opaque", "unknown error"],
    ]) {
      for (const attempt of [agent.simulateAction, agent.executeAction]) {
        const { tick, ...result } = attempt(name);
        assert.deepEqual(result, {
          status: "rejected", ok: false, state, code: "error", error: `Action "${name}" failed: ${reason}`,
        });
      }
    }
  });

  it("calls a plain setter once per committed action and never for a preview or failure", () => {
    let state = { hp: 10 };
    const writes: number[] = [];
    const agent = registerAgent({
      name: "plain",
      getState: () => state,
      setState: (next) => { state = next; writes.push(next.hp); },
      actions: {
        hit: { description: "Lose 1 HP", handler: (s) => ({ hp: s.hp - 1 }) },
        fail: { description: "Fail", handler: (s) => { s.hp = 0; throw new Error("nope"); } },
        corrupt: { description: "Return an unsaveable state", handler: () => ({ hp: NaN }) },
      },
    });

    agent.simulateAction("hit");
    agent.simulateAction("fail");
    assert.equal(agent.executeAction("fail").ok, false);
    assert.equal(agent.executeAction("corrupt").ok, false);
    assert.deepEqual(writes, []);
    const { tick, ...result } = agent.executeAction("hit");
    assert.deepEqual(result, { status: "committed", ok: true, state: { hp: 9 } });
    assert.deepEqual(writes, [9]);
    agent.rewind();
    assert.deepEqual(writes, [9, 10]);
  });
  it("reports a plain setter that throws as a failure", () => {
    const agent = registerAgent({
      name: "read-only",
      getState: () => ({ hp: 10 }),
      setState: () => { throw new Error("read-only"); },
      actions: { hit: { description: "Lose 1 HP", handler: (s) => ({ hp: s.hp - 1 }) } },
    });
    const { tick, ...result } = agent.executeAction("hit");
    assert.deepEqual(result, {
      status: "rejected", ok: false, state: { hp: 10 }, code: "error", error: 'Action "hit" was not committed: read-only',
    });
  });
});
