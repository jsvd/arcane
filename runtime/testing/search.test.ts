import { describe, it, assert } from "./harness.ts";
import { defineGame } from "../sim/index.ts";
import type { RuleContext } from "../sim/index.ts";
import { createRng } from "../state/rng.ts";
import { createTASSession } from "./tas.ts";

type Choice = { type: "choose"; n: number };
const choices = (count: number) => Array.from({ length: count }, (_, n): Choice[] => [{ type: "choose", n }]);
const picks = (ticks: readonly (readonly Choice[])[]) => ticks.map(([{ n }]) => n);

/** A game with one action, which picks a number. */
function session<S>(first: S, choose: (state: S, n: number, rng: RuleContext<{}>["rng"]) => S, seed = 1) {
  const game = defineGame({
    id: "choices",
    revision: 1,
    setup: () => first,
    actions: {
      choose: { description: "Pick a number", args: { n: "int" }, run: (s: S, { n }, ctx) => choose(s, n, ctx.rng) },
    },
  });
  return createTASSession(game, { seed });
}
const counter = () => session({ x: 0 }, (s) => ({ x: s.x + 1 }));

/** Every sequence reaches a different state, so nothing can be merged. */
const history = session({ path: [] as number[] }, (s, n) => ({ path: [...s.path, n] }));

describe("goal search results", () => {
  for (const [order, moves] of [["last", choices(11)], ["first", choices(11).reverse()]] as const) {
    it(`finds the five-tick solution when the winning move is tried ${order}`, () => {
      const lock = session({ n: 0, valid: true }, (s, n) => ({ n: s.n + 1, valid: s.valid && n === 10 }));
      const result = lock.findActions({ goal: (s) => s.valid && s.n === 5, moves, maxTicks: 5 });
      assert.equal(result.status, "found");
      if (result.status === "found") assert.deepEqual(picks(result.ticks), [10, 10, 10, 10, 10]);
    });
  }

  it("reports the state limit instead of a negative when every state is distinct", () => {
    const goal = (s: { path: number[] }) => s.path.join() === "10,10,10,10,10";
    const search = { goal, moves: choices(11), maxTicks: 5 };
    // 1 + 11 + 121 + 1,331 = 1,464 states cover three ticks. Four ticks need 16,105.
    assert.deepEqual(history.findActions(search), {
      status: "incomplete", completeTicks: 3, explored: 10_000, maxTicks: 5, maxStates: 10_000,
    });
    const result = history.findActions({ ...search, maxStates: 200_000 });
    assert.equal(result.status, "found");
    if (result.status === "found") assert.deepEqual(picks(result.ticks), [10, 10, 10, 10, 10]);
  });

  it("completes when the state space exactly fits the limit and stops one state short of it", () => {
    const search = { goal: () => false, moves: choices(2), maxTicks: 3 };
    assert.deepEqual(history.findActions({ ...search, maxStates: 15 }), {
      status: "not-within-ticks", explored: 15, maxTicks: 3, maxStates: 15,
    });
    assert.deepEqual(history.findActions({ ...search, maxStates: 14 }), {
      status: "incomplete", completeTicks: 2, explored: 14, maxTicks: 3, maxStates: 14,
    });
  });

  it("completes a finite state space without a tick limit", () => {
    // The world's tick keeps rising, but no rule can see it, so the third step is back at the start.
    const rooms = session({ room: 0 }, (s) => ({ room: (s.room + 1) % 3 }));
    assert.deepEqual(rooms.findActions({ goal: (s) => s.room === 7, moves: choices(1), maxTicks: Infinity }), {
      status: "not-within-ticks", explored: 3, maxTicks: Infinity, maxStates: 10_000,
    });
  });

  it("handles zero ticks, no moves and an already satisfied goal", () => {
    const bounds = { explored: 1, maxStates: 10_000 };
    const goal = (s: { x: number }) => s.x === 1;
    assert.deepEqual(counter().findActions({ goal, moves: choices(1), maxTicks: 0 }),
      { status: "not-within-ticks", ...bounds, maxTicks: 0 });
    assert.deepEqual(counter().findActions({ goal, moves: [], maxTicks: 9 }),
      { status: "not-within-ticks", ...bounds, maxTicks: 9 });
    assert.deepEqual(counter().findActions({ goal: (s) => s.x === 0, moves: [], maxTicks: 0 }),
      { status: "found", ticks: [], ...bounds, maxTicks: 0 });
  });

  it("rejects bounds that would make a negative meaningless", () => {
    for (const bounds of [{ maxTicks: NaN }, { maxTicks: -1 }, { maxTicks: 1.5 }, { maxTicks: 1, maxStates: 0 },
      { maxTicks: 1, maxStates: NaN }, { maxTicks: 1, maxStates: Infinity }]) {
      assert.throws(() => counter().findActions({ goal: () => false, moves: [], ...bounds }), /maxTicks|maxStates/);
    }
  });

  it("keeps states apart when only inventory or the random cursor differs", () => {
    // Waiting looks like standing still, but it draws. The door opens on a high roll.
    const room = session({ key: false, open: false }, (s, n, rng) =>
      n === 0 ? { ...s, key: true } : { ...s, open: rng.int(1, 100) > 90 && s.key }, 3);
    const control = createRng(3);
    let rolls = 1;
    while (control.int(1, 100) <= 90) rolls++;

    const result = room.findActions({ goal: (s) => s.open, moves: choices(2), maxTicks: 200 });
    assert.equal(result.status, "found");
    if (result.status === "found") {
      assert.equal(result.ticks.length, rolls + 1);
      assert.equal(room.branch((branch) => branch.play(result.ticks)).state.open, true);
    }
    assert.equal(room.state.open, false);
    assert.equal(room.world.tick, 0);
  });

  it("counts a tick without actions, and tries actions of one tick together", () => {
    const waiting = counter().findActions({ goal: (s) => s.x === 2, moves: [[], ...choices(1)], maxTicks: 3 });
    assert.equal(waiting.status === "found" && waiting.ticks.length, 2);
    const [once] = choices(1);
    const pairs = counter().findActions({ goal: (s) => s.x === 6, moves: [once, [...once, ...once]], maxTicks: 9 });
    assert.deepEqual(pairs.status === "found" && pairs.ticks.map((actions) => actions.length), [2, 2, 2]);
  });

  it("does not let a goal corrupt the search", () => {
    const goal = (s: { x: number }) => (s.x = 3) === 3;
    assert.throws(() => counter().findActions({ goal, moves: choices(1), maxTicks: 3 }), /read only/);
  });

  it("agrees with exhaustive enumeration on 300 small random games", () => {
    const rng = createRng(58);
    const seen: Record<string, number> = {};
    for (let game = 0; game < 300; game++) {
      const states = rng.int(2, 7);
      const actions = rng.int(1, 3);
      const maxTicks = rng.int(0, 5);
      const goal = rng.int(1, states - 1);
      const table = Array.from({ length: states }, () =>
        Array.from({ length: actions }, () => rng.int(0, states - 1)));

      // Try every sequence, shortest first, with no search code in common.
      let expected = -1;
      for (let length = 0; length <= maxTicks && expected < 0; length++) {
        for (let code = 0; code < actions ** length && expected < 0; code++) {
          let at = 0;
          for (let i = 0, rest = code; i < length; i++, rest = Math.floor(rest / actions)) {
            at = table[at][rest % actions];
          }
          if (at === goal) expected = length;
        }
      }

      const maze = session({ at: 0 }, (s, n) => ({ at: table[s.at][n] }));
      const result = maze.findActions({ goal: (s) => s.at === goal, moves: choices(actions), maxTicks });
      assert.equal(result.status, expected < 0 ? "not-within-ticks" : "found", `game ${game}`);
      if (result.status === "found") {
        assert.equal(result.ticks.length, expected, `game ${game}`);
        assert.equal(maze.branch((branch) => branch.play(result.ticks)).state.at, goal);
      }
      seen[result.status] = (seen[result.status] ?? 0) + 1;
    }
    // Guard against a generator that only produces one kind of game.
    assert.ok(seen["found"] > 50 && seen["not-within-ticks"] > 50, JSON.stringify(seen));
  });
});
