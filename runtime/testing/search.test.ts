import { describe, it, assert } from "./harness.ts";
import { createRng } from "../state/rng.ts";
import type { Rng } from "../state/rng.ts";
import { createTASSession } from "./tas.ts";
import { emptyFrame } from "./replay.ts";
import type { InputFrame } from "./replay.ts";

const choice = (n: number) => emptyFrame({ mouseX: n });
const choices = (count: number) => Array.from({ length: count }, (_, n) => choice(n));
const picks = (inputs: readonly InputFrame[]) => inputs.map((frame) => frame.mouseX);

/** Every sequence reaches a different state, so nothing can be merged. */
const history = createTASSession({ path: [] as number[] }, (s, f) => ({ path: [...s.path, f.mouseX] }));

describe("goal search results", () => {
  for (const [order, inputs] of [["last", choices(11)], ["first", choices(11).reverse()]] as const) {
    it(`finds the five-input solution when the winning input is tried ${order}`, () => {
      const session = createTASSession({ n: 0, valid: true }, (s, f) => ({
        n: s.n + 1, valid: s.valid && f.mouseX === 10,
      }));
      const result = session.findInput({ goal: (s) => s.valid && s.n === 5, inputs, maxFrames: 5 });
      assert.equal(result.status, "found");
      if (result.status === "found") assert.deepEqual(picks(result.inputs), [10, 10, 10, 10, 10]);
    });
  }

  it("reports the state limit instead of a negative when every state is distinct", () => {
    const goal = (s: { path: number[] }) => s.path.join() === "10,10,10,10,10";
    const search = { goal, inputs: choices(11), maxFrames: 5 };
    // 1 + 11 + 121 + 1,331 = 1,464 states cover three frames. Four frames need 16,105.
    assert.deepEqual(history.findInput(search), {
      status: "incomplete", cause: "state-limit", completeFrames: 3,
      explored: 10_000, requestedFrames: 5, maxFrames: 5, maxStates: 10_000,
    });
    const result = history.findInput({ ...search, maxStates: 200_000 });
    assert.equal(result.status, "found");
    if (result.status === "found") assert.deepEqual(picks(result.inputs), [10, 10, 10, 10, 10]);
  });

  it("completes when the state space exactly fits the limit and stops one state short of it", () => {
    const search = { goal: () => false, inputs: choices(2), maxFrames: 3 };
    assert.deepEqual(history.findInput({ ...search, maxStates: 15 }), {
      status: "not-within-frames", explored: 15, requestedFrames: 3, maxFrames: 3, maxStates: 15,
    });
    assert.deepEqual(history.findInput({ ...search, maxStates: 14 }), {
      status: "incomplete", cause: "state-limit", completeFrames: 2,
      explored: 14, requestedFrames: 3, maxFrames: 3, maxStates: 14,
    });
  });

  it("reports a search shortened by the session's frame limit", () => {
    const session = createTASSession({ x: 0 }, (s) => ({ x: s.x + 1 }), { maxSearchFrames: 3 });
    const search = { goal: (s: { x: number }) => s.x === 5, inputs: [emptyFrame()] };
    assert.deepEqual(session.findInput({ ...search, maxFrames: 5 }), {
      status: "incomplete", cause: "frame-limit", completeFrames: 3,
      explored: 4, requestedFrames: 5, maxFrames: 3, maxStates: 10_000,
    });
    assert.equal(session.findInput({ ...search, maxFrames: 3 }).status, "not-within-frames");
  });

  it("completes a finite state space even when the frame limit is shorter than requested", () => {
    const session = createTASSession({ room: 0 }, (s) => ({ room: (s.room + 1) % 3 }), { maxSearchFrames: 10 });
    assert.deepEqual(session.findInput({ goal: (s) => s.room === 7, inputs: [emptyFrame()], maxFrames: Infinity }), {
      status: "not-within-frames", explored: 3, requestedFrames: Infinity, maxFrames: 10, maxStates: 10_000,
    });
  });

  it("handles zero frames, no inputs and an already satisfied goal", () => {
    const session = createTASSession({ x: 0 }, (s) => ({ x: s.x + 1 }));
    const bounds = { explored: 1, maxStates: 10_000 };
    const goal = (s: { x: number }) => s.x === 1;
    assert.deepEqual(session.findInput({ goal, inputs: [emptyFrame()], maxFrames: 0 }), {
      status: "not-within-frames", ...bounds, requestedFrames: 0, maxFrames: 0,
    });
    assert.deepEqual(session.findInput({ goal, inputs: [], maxFrames: 9 }), {
      status: "not-within-frames", ...bounds, requestedFrames: 9, maxFrames: 9,
    });
    assert.deepEqual(session.findInput({ goal: (s) => s.x === 0, inputs: [], maxFrames: 0 }), {
      status: "found", inputs: [], ...bounds, requestedFrames: 0, maxFrames: 0,
    });
  });

  it("rejects bounds that would make a negative meaningless", () => {
    const session = createTASSession({ x: 0 }, (s) => s);
    for (const bounds of [{ maxFrames: NaN }, { maxFrames: -1 }, { maxFrames: 1.5 }, { maxFrames: 1, maxStates: 0 },
      { maxFrames: 1, maxStates: NaN }, { maxFrames: 1, maxStates: Infinity }]) {
      assert.throws(() => session.findInput({ goal: () => false, inputs: [], ...bounds }), /maxFrames|maxStates/);
    }
    const unbounded = createTASSession({ x: 0 }, (s) => s, { maxSearchFrames: NaN });
    assert.throws(() => unbounded.findInput({ goal: () => false, inputs: [], maxFrames: 1 }), /maxSearchFrames/);
  });

  it("keeps states apart when only inventory or the RNG cursor differs", () => {
    // Waiting looks like standing still, but it advances the RNG. The door opens on a high roll.
    type Room = { rng: Rng; key: boolean; open: boolean };
    const session = createTASSession<Room>({ rng: createRng(3), key: false, open: false }, (s, f) => {
      if (f.mouseX === 0) return { ...s, key: true };
      const roll = s.rng.int(1, 100);
      return { ...s, open: s.key && roll > 90 };
    });
    const control = createRng(3);
    let rolls = 1;
    while (control.int(1, 100) <= 90) rolls++;

    const result = session.findInput({ goal: (s) => s.open, inputs: choices(2), maxFrames: 200 });
    assert.equal(result.status, "found");
    if (result.status === "found") {
      assert.equal(result.inputs.length, rolls + 1);
      assert.equal(session.branch((branch) => branch.stepN(result.inputs)).open, true);
    }
    assert.equal(session.state.open, false);
    assert.equal(session.frame, 0);
  });

  it("never shortens a solution when a listed input is missing", () => {
    const session = createTASSession({ x: 0 }, (s) => ({ x: s.x + 1 }));
    const missing = choices(1)[5];
    const result = session.findInput({ goal: (s) => s.x === 3, inputs: [missing], maxFrames: 3 });
    assert.equal(result.status, "found");
    if (result.status === "found") assert.equal(result.inputs.length, 3);
  });

  it("does not let a goal or update function corrupt the search", () => {
    const inputs = [choice(1)];
    const session = createTASSession({ x: 0 }, (s, f) => {
      s.x += f.mouseX;
      (f as { mouseX: number }).mouseX = 99;
      return s;
    });
    const result = session.findInput({
      goal: (s) => { const done = s.x === 3; s.x = -1; return done; }, inputs, maxFrames: 3,
    });
    assert.equal(result.status, "found");
    if (result.status === "found") assert.deepEqual(picks(result.inputs), [1, 1, 1]);
    assert.deepEqual(picks(inputs), [1]);
  });

  it("agrees with exhaustive enumeration on 300 small random games", () => {
    const rng = createRng(58);
    const seen: Record<string, number> = {};
    for (let game = 0; game < 300; game++) {
      const states = rng.int(2, 7);
      const actions = rng.int(1, 3);
      const maxFrames = rng.int(0, 5);
      const goal = rng.int(1, states - 1);
      const table = Array.from({ length: states }, () =>
        Array.from({ length: actions }, () => rng.int(0, states - 1)));

      // Try every sequence, shortest first, with no search code in common.
      let expected = -1;
      for (let length = 0; length <= maxFrames && expected < 0; length++) {
        for (let code = 0; code < actions ** length && expected < 0; code++) {
          let at = 0;
          for (let i = 0, rest = code; i < length; i++, rest = Math.floor(rest / actions)) {
            at = table[at][rest % actions];
          }
          if (at === goal) expected = length;
        }
      }

      const session = createTASSession({ at: 0 }, (s, f) => ({ at: table[s.at][f.mouseX] }));
      const result = session.findInput({ goal: (s) => s.at === goal, inputs: choices(actions), maxFrames });
      assert.equal(result.status, expected < 0 ? "not-within-frames" : "found", `game ${game}`);
      if (result.status === "found") {
        assert.equal(result.inputs.length, expected, `game ${game}`);
        assert.equal(session.branch((branch) => branch.stepN(result.inputs)).at, goal);
      }
      seen[result.status] = (seen[result.status] ?? 0) + 1;
    }
    // Guard against a generator that only produces one kind of game.
    assert.ok(seen["found"] > 50 && seen["not-within-frames"] > 50, JSON.stringify(seen));
  });
});
