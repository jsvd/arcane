import { describe, it, assert } from "./harness.ts";
import { checked, createWorld, decodeRecording, defineGame, encodeRecording, replay, step } from "../sim/index.ts";
import type { Invariant } from "../sim/index.ts";
import { randomInt, seed } from "../state/index.ts";
import { createRng } from "../state/rng.ts";
import { checkReachableStates } from "./explore.ts";
import { assertPassed, reportText } from "./report.ts";
import type { BrokenRun, VerificationReport } from "./report.ts";

const COMPLETE = "engine.steps-complete", REACHABLE = "engine.goal-reachable", STAYS = "engine.goal-stays-reachable";
const resultOf = (report: VerificationReport, id: string) => report.results.find(({ property }) => property.id === id)!;
const verdictOf = (report: VerificationReport, id: string) => resultOf(report, id).verdict;
/** Every step of a broken run, the breaking one last. */
const stepsOf = ({ recording, actions }: BrokenRun): any[] => (actions ? [...recording.ticks, actions] : []);

/** Rooms with numbered doors. `rooms[at][door]` is the next room, or -1 for a door that is shut. */
const maze = (rooms: readonly (readonly number[])[], invariants: Invariant<{ at: number }, any, any>[] = []) => defineGame({
  id: "maze", revision: 1, turnBased: true,
  setup: () => ({ at: 0 }),
  actions: {
    go: {
      description: "Go through a door",
      args: { door: "int" },
      choices: () => rooms[0].map((_, door) => ({ door })),
      available: ({ at }, { door }) => rooms[at][door] >= 0 || "It is shut",
      run: ({ at }, { door }) => ({ at: rooms[at][door] }),
    },
  },
  invariants,
});
const avoid = (room: number): Invariant<{ at: number }, any, any> => ({
  id: "avoid", revision: 1, description: "One room is never entered", state: ({ at }) => at !== room || `in room ${room}`,
});

describe("checkReachableStates against a separate enumeration", () => {
  /** The number of steps from every room to every other, by repeated relaxation. */
  function distances(rooms: readonly (readonly number[])[]): number[][] {
    const steps = rooms.map((_, from) => rooms.map((_, to) => (from === to ? 0 : Infinity)));
    for (let round = 0; round < rooms.length; round++) {
      rooms.forEach((doors, from) => {
        for (const next of doors) {
          if (next >= 0) rooms.forEach((_, to) => { steps[from][to] = Math.min(steps[from][to], 1 + steps[next][to]); });
        }
      });
    }
    return steps;
  }

  /** Random rooms with what is true of them. Few doors, so that dead ends are common. */
  function* mazes(count: number, rng = createRng(17)) {
    for (let game = 0; game < count; game++) {
      const size = rng.int(2, 8);
      const doors = rng.int(1, 3);
      const rooms = Array.from({ length: size }, () => Array.from({ length: doors }, () => rng.int(0, 3) ? rng.int(0, size - 1) : -1));
      const [goal, forbidden] = [rng.int(0, size - 1), rng.int(1, size - 1)];
      const steps = distances(rooms);
      const reached = rooms.map((_, room) => room).filter((room) => steps[0][room] < Infinity);
      const stuck = reached.filter((room) => steps[room][goal] === Infinity);
      yield { game, rooms, goal, forbidden, steps, reached, stuck, limits: { maxStates: rng.int(1, size), maxSteps: rng.int(1, size) } };
    }
  }

  it("agrees on 400 small random games", () => {
    const seen: Record<string, number> = {};
    for (const { game, rooms, goal, forbidden, steps, reached, stuck } of mazes(400)) {
      const report = checkReachableStates(maze(rooms, [avoid(forbidden)]), { seed: 1, goal: ({ at }) => at === goal });
      const name = `game ${game}`;
      const { states, depth, frontier } = report.explored;
      const farthest = Math.max(...reached.map((room) => steps[0][room]));
      assert.deepEqual([states, depth, frontier], [reached.length, farthest, 0], name);

      const [way, stays, avoided] = [REACHABLE, STAYS, "avoid"].map((id) => resultOf(report, id));
      assert.equal(way.verdict, reached.includes(goal) ? "passed-within-bounds" : "failed", name);
      if (way.witness) {
        assert.equal(way.witness.ticks.length, steps[0][goal], name);
        assert.equal(replay(maze(rooms), way.witness).world.state.at, goal, name);
      }
      assert.equal(stays.verdict, stuck.length ? "failed" : "passed-within-bounds", name);
      if (stays.counterexample) {
        const { world } = replay(maze(rooms), stays.counterexample.recording);
        const last = stays.counterexample.actions;
        const { at } = last ? step(maze(rooms), world, last as any).world.state : world.state;
        assert.ok(stuck.includes(at), `${name}: room ${at} has a way to the goal`);
        assert.equal(stepsOf(stays.counterexample).length, Math.min(...stuck.map((room) => steps[0][room])), name);
        assert.equal(stays.counterexample.minimal, true, name);
      }
      assert.equal(avoided.verdict, reached.includes(forbidden) ? "failed" : "passed-within-bounds", name);
      if (avoided.counterexample) assert.equal(stepsOf(avoided.counterexample).length, steps[0][forbidden], name);
      for (const { property, verdict } of [way, stays, avoided]) {
        seen[`${property.id} ${verdict}`] = (seen[`${property.id} ${verdict}`] ?? 0) + 1;
      }
    }
    // Guard against a generator that only produces one kind of game.
    assert.equal(Object.keys(seen).length, 6);
    assert.ok(Object.values(seen).every((count) => count > 40), JSON.stringify(seen));
  });

  it("claims nothing false, and no more than it looked at, when a limit cuts it short", () => {
    const seen = new Set<string>();
    for (const { game, rooms, goal, forbidden, steps, reached, stuck, limits } of mazes(400)) {
      for (const [limit, bound] of Object.entries(limits)) {
        const report = checkReachableStates(maze(rooms, [avoid(forbidden)]), { seed: 1, goal: ({ at }) => at === goal, [limit]: bound });
        const name = `game ${game}, ${limit} ${bound}`;
        const { states, frontier } = report.explored;
        const whole = frontier === 0;
        if (whole) assert.equal(states, reached.length, name);
        if (limit === "maxStates") assert.equal(whole, bound >= reached.length, name);
        else assert.equal(states, reached.filter((room) => steps[0][room] <= bound).length, name);

        const [way, stays, avoided] = [REACHABLE, STAYS, "avoid"].map((id) => resultOf(report, id));
        if (way.verdict === "passed-within-bounds") assert.ok(reached.includes(goal), name);
        if (way.verdict === "failed") assert.ok(whole && !reached.includes(goal), `${name}: no way found is not no way`);
        if (stays.verdict === "passed-within-bounds") assert.ok(whole && stuck.length === 0, name);
        if (stays.counterexample) {
          const run = stepsOf(stays.counterexample);
          const at = run.reduce((room, [{ door }]) => rooms[room][door], 0);
          assert.ok(stuck.includes(at), `${name}: room ${at} has a way to the goal`);
          if (!whole) assert.equal(stays.counterexample.minimal, false, name);
        }
        const near = reached.includes(forbidden) && (limit !== "maxSteps" || steps[0][forbidden] <= bound);
        if (avoided.verdict === "passed-within-bounds") assert.ok(!near && (whole || limit === "maxSteps"), name);
        if (avoided.verdict === "failed") assert.equal(stepsOf(avoided.counterexample!).length, steps[0][forbidden], name);
        if (!whole) for (const { property, verdict } of [way, stays, avoided]) seen.add(`${limit} ${property.id} ${verdict}`);
      }
    }
    // Everything a cut search may say, and nothing else. "failed" for a dead end needs all that follows it.
    assert.deepEqual([...seen].sort(), [
      `maxStates avoid failed`, `maxStates avoid unknown`,
      `maxStates ${REACHABLE} passed-within-bounds`, `maxStates ${REACHABLE} unknown`,
      `maxStates ${STAYS} failed`, `maxStates ${STAYS} unknown`,
      `maxSteps avoid failed`, `maxSteps avoid passed-within-bounds`,
      `maxSteps ${REACHABLE} passed-within-bounds`, `maxSteps ${REACHABLE} unknown`,
      `maxSteps ${STAYS} failed`, `maxSteps ${STAYS} unknown`,
    ]);
  });
});

describe("what makes two states the same", () => {
  const ring = (counter: boolean) => defineGame({
    id: "ring", revision: 1, turnBased: true,
    setup: () => ({ room: 0, turn: 0 }),
    actions: { walk: { description: "Go to the next room", run: (s) => ({ room: (s.room + 1) % 3, turn: s.turn + (counter ? 1 : 0) }) } },
  });

  it("does not count the world's tick, but does count a turn in the state", () => {
    const options = { seed: 1, goal: (s: { room: number }) => s.room === 7, maxStates: 50 };
    const finite = checkReachableStates(ring(false), options);
    assert.deepEqual([finite.explored.states, finite.explored.frontier], [3, 0]);
    assert.equal(verdictOf(finite, REACHABLE), "failed");
    assert.equal(resultOf(finite, REACHABLE).reason, "none of the 3 reachable states is the goal");
    assert.equal(resultOf(finite, REACHABLE).counterexample!.code, "goal-unreachable");

    const endless = checkReachableStates(ring(true), options);
    assert.deepEqual([endless.explored.states, endless.explored.frontier], [50, 1]);
    assert.equal(verdictOf(endless, REACHABLE), "unknown");
  });

  it("keeps equal positions with different inventory apart", () => {
    // The box never runs out, so nothing but the bag tells whether a key was taken.
    const vault = defineGame({
      id: "vault", revision: 1, turnBased: true,
      setup: () => ({ at: "hall", keys: 0 }),
      actions: {
        take: { description: "Take a key from the box", available: ({ keys }) => keys === 0 || "One is enough", run: (s) => ({ ...s, keys: 1 }) },
        enter: { description: "Use up a key", available: ({ at, keys }) => (at === "hall" && keys > 0) || "It is locked", run: () => ({ at: "vault", keys: 0 }) },
      },
    });
    const report = checkReachableStates(vault, { seed: 1, goal: ({ at }) => at === "vault" });
    assert.deepEqual(verdictOf(report, REACHABLE), "passed-within-bounds", "a merged inventory hides the way");
    // Each place, with and without a key.
    assert.equal(report.explored.states, 4);
    assert.equal(resultOf(report, REACHABLE).witness!.ticks.length, 2);
  });

  // Waiting leaves everything as it was but the dice. The door opens on a high roll.
  const roll = createRng(3);
  let rolls = 1;
  while (roll.int(1, 100) <= 90) rolls++;
  assert.ok(rolls > 1, "the first roll must fail, or waiting is no use");
  const high = (n: number) => n > 90;
  const inWorld = defineGame({
    id: "dice", revision: 1, turnBased: true, setup: () => ({ open: false }),
    actions: {
      wait: { description: "Roll and ignore it", run(s, _args, { rng }) { rng.int(1, 100); return s; } },
      push: { description: "Open on a high roll", run: (_s, _args, { rng }) => ({ open: high(rng.int(1, 100)) }) },
    },
  });
  const inState = defineGame({
    id: "dice", revision: 1, turnBased: true, setup: () => ({ open: false, dice: seed(3) }),
    actions: {
      wait: { description: "Roll and ignore it", run: (s) => ({ ...s, dice: randomInt(s.dice, 1, 100)[1] }) },
      push: { description: "Open on a high roll", run(s) { const [n, dice] = randomInt(s.dice, 1, 100); return { open: high(n), dice }; } },
    },
  });
  for (const [place, game] of [["world", inWorld], ["state", inState]] as const) {
    it(`keeps states apart that differ only in the random cursor of the ${place}`, () => {
      const report = checkReachableStates<any>(game, { seed: 3, goal: ({ open }: any) => open, maxSteps: rolls });
      assert.equal(verdictOf(report, REACHABLE), "passed-within-bounds", "a merged cursor hides the way");
      const { ticks } = resultOf(report, REACHABLE).witness!;
      assert.equal(ticks.length, rolls);
      assert.equal(ticks.at(-1)![0].type, "push");
      // Each roll gives a new cursor, so this game has no end.
      assert.ok(report.explored.frontier > 0);
      assert.equal(verdictOf(report, STAYS), "unknown");
    });
  }
});

describe("what a truncated search says", () => {
  it("names the limit, the states, the depth and the frontier", () => {
    const line = maze([[1], [2], [3], [4], [4]]);
    const report = checkReachableStates(line, { seed: 1, maxStates: 3, goal: ({ at }) => at === 4 });
    assert.deepEqual(report.limits, { seed: 1, maxStates: 3 });
    // The step out of the third room was taken, but there was no space for where it led.
    assert.deepEqual(report.explored, { states: 3, steps: 3, depth: 2, frontier: 1 });
    for (const { reason, verdict } of report.results) {
      assert.equal(verdict, "unknown");
      assert.equal(reason, "limit: the limit of 3 states was reached. 1 of 3 states were not fully tried. Every game of up to 2 steps was covered");
    }
    assert.throws(() => assertPassed(report), /Explored: states 3, steps 3, depth 2, frontier 1\.[\s\S]*UNKNOWN: engine.goal-reachable/);

    const whole = checkReachableStates(line, { seed: 1, maxStates: 5, goal: ({ at }) => at === 4 });
    assert.deepEqual(whole.explored, { states: 5, steps: 5, depth: 4, frontier: 0 });
    assert.equal(verdictOf(whole, STAYS), "passed-within-bounds");
  });

  it("lets invariants pass for games of a chosen length, but says nothing about the goal", () => {
    const line = maze([[1], [2], [3], [4], [4]], [avoid(4)]);
    const report = checkReachableStates(line, { seed: 1, maxSteps: 3, goal: ({ at }) => at === 4 });
    assert.equal(verdictOf(report, "avoid"), "passed-within-bounds");
    assert.ok(report.assumptions.includes("No game is longer than 3 steps"));
    assert.match(resultOf(report, REACHABLE).reason!, /^limit: the limit of 3 steps was reached\. 1 of 4 states/);
    assert.equal(verdictOf(checkReachableStates(line, { seed: 1, maxSteps: 4 }), "avoid"), "failed");
  });

  it("does not pass anything when time runs out", () => {
    const report = checkReachableStates(maze([[0]]), { seed: 1, timeLimitMs: 0, goal: () => false });
    assert.deepEqual(report.explored, { states: 1, steps: 0, depth: 0, frontier: 1 });
    for (const { verdict, reason } of report.results) {
      assert.equal(verdict, "unknown");
      assert.match(reason!, /^timeout: the time limit was reached/);
    }
  });

  it("refuses limits that would explore nothing", () => {
    for (const limits of [{ maxSteps: 0 }, { maxSteps: NaN }, { maxStates: 0 }, { maxStates: Infinity }]) {
      assert.throws(() => checkReachableStates(maze([[0]]), { seed: 1, ...limits }), /max(Steps|States) must be a whole number/);
    }
  });
});

describe("what a search tries", () => {
  type Pile = { coins: number; sold: boolean };
  const pile = defineGame({
    id: "pile", revision: 1, turnBased: true,
    setup: (): Pile => ({ coins: 5, sold: false }),
    actions: {
      take: {
        description: "Take coins", args: { amount: "int" },
        available: (s, { amount }) => amount <= s.coins || "There are not that many",
        run: (s, { amount }): Pile => ({ ...s, coins: s.coins - amount }),
      },
      sell: { description: "Close the shop", run: (s) => ({ ...s, sold: true }) },
    },
  });
  const goal = ({ coins }: Pile) => coins === 0;

  it("claims no dead end for a game with an argument it cannot generate", () => {
    const report = checkReachableStates(pile, { seed: 1, goal });
    for (const { verdict, reason } of report.results) {
      assert.equal(verdict, "unknown");
      assert.equal(reason, "unsupported: take was not played: declare `choices` for amount");
    }
  });

  it("tries listed moves instead, and says that it tried no others", () => {
    const take = (amount: number) => [{ type: "take", amount } as const];
    const report = checkReachableStates(pile, { seed: 1, goal, moves: [take(2), take(3)] });
    assert.equal(verdictOf(report, REACHABLE), "passed-within-bounds");
    assert.equal(resultOf(report, REACHABLE).witness!.ticks.length, 2);
    // 5 - 2 - 2 leaves 1 coin that neither move can take.
    assert.deepEqual(stepsOf(resultOf(report, STAYS).counterexample!), [take(2), take(2)]);
    assert.ok(report.assumptions.includes("Only the listed moves happen"));
    assert.equal(report.actions!.sell.applied, 0);
  });

  it("waits and acts in a real-time game, and leaves out what a failure does not need", () => {
    const bomb = defineGame({
      id: "bomb", revision: 1,
      setup: () => ({ lit: false, fuse: 3 }),
      actions: {
        light: { description: "Light the fuse", available: (s) => !s.lit || "It is lit", run: (s) => ({ ...s, lit: true }) },
        look: { description: "Look at it", run: (s) => s },
      },
      systems: [{ id: "burn", run: (s) => (s.lit && s.fuse > 0 ? { ...s, fuse: s.fuse - 1 } : s) }],
      invariants: [{ id: "safe", revision: 1, description: "It never explodes", state: ({ fuse }) => fuse > 0 || "boom" }],
    });
    const light = { type: "light" } as const, look = { type: "look" } as const;
    const report = checkReachableStates(bomb, { seed: 1, goal: ({ fuse }) => fuse === 0 });
    // Not lit, or lit with 2, 1 or 0 left.
    assert.deepEqual([report.explored.states, report.explored.frontier], [4, 0]);
    assert.deepEqual(stepsOf(resultOf(report, "safe").counterexample!), [[light], [], []]);
    assert.equal(resultOf(report, REACHABLE).witness!.ticks.length, 3);
    const noisy = checkReachableStates(bomb, { seed: 1, moves: [[look, light, look], [look]] });
    assert.deepEqual(stepsOf(resultOf(noisy, "safe").counterexample!), [[light], [], []]);
  });

  it("starts from a given world, and gives the same plain data each time", () => {
    const game = maze([[1, 2], [1, -1], [0, 2]]);
    const world = { ...createWorld(game, { seed: 1 }), state: { at: 2 } };
    const goal = ({ at }: { at: number }) => at === 0;
    const report = checkReachableStates(game, { world, goal });
    assert.deepEqual(resultOf(report, STAYS).counterexample!.recording.start, { world });
    assert.deepEqual(stepsOf(resultOf(report, STAYS).counterexample!).length, 2);
    assert.deepEqual(checkReachableStates(game, { world, goal }), report);
    assert.deepEqual(JSON.parse(JSON.stringify(report)), report);
    assert.ok(!/prove/i.test(reportText(report)), "a search must not mention proof");
  });
});

describe("what a search finds", () => {
  it("gives a shortest game that breaks an invariant, which a live step breaks too", () => {
    const game = maze([[1, 0], [0, 2], [2, 3], [3, 3]], [avoid(3)]);
    const { counterexample } = resultOf(checkReachableStates(game, { seed: 1 }), "avoid");
    assert.deepEqual(stepsOf(counterexample!), [0, 1, 1].map((door) => [{ type: "go", door }]));
    const { world, divergence } = replay(game, decodeRecording<typeof game>(encodeRecording(counterexample!.recording)));
    assert.equal(divergence, null);
    assert.throws(() => step(checked(game), world, counterexample!.actions as any), /"avoid" \(revision 1\): in room 3/);
  });

  it("reports a rule that throws, and does not guess what lies behind it", () => {
    const game = defineGame({
      id: "bridge", revision: 1, turnBased: true,
      setup: () => ({ at: "bank" as "bank" | "bridge" | "pit" }),
      actions: {
        walk: {
          description: "Walk on", available: ({ at }) => at !== "pit" || "It is too deep",
          run({ at }) { if (at === "bridge") throw new Error("the bridge is not built"); return { at: "bridge" as const }; },
        },
        jump: { description: "Jump down", available: ({ at }) => at === "bank" || "Not here", run: () => ({ at: "pit" as const }) },
      },
    });
    const report = checkReachableStates(game, { seed: 1, goal: () => false });
    assert.equal(verdictOf(report, COMPLETE), "failed");
    assert.equal(stepsOf(resultOf(report, COMPLETE).counterexample!).length, 2);
    assert.equal(resultOf(report, REACHABLE).reason, "error: a rule throws in 1 of 3 states");
    // The pit is a dead end whatever the bridge leads to. The bank and the bridge may not be.
    assert.deepEqual(stepsOf(resultOf(report, STAYS).counterexample!), [[{ type: "jump" }]]);
    assert.match(resultOf(report, STAYS).reason!, /at least 1 of 3 states/);
  });

  it("does not let a vacuous invariant pass", () => {
    const vacuous: Invariant<{ at: number }, any, any> = {
      id: "vacuous", revision: 1, description: "Room 9 is quiet", when: ({ at }) => at === 9, state: () => true,
    };
    assert.equal(verdictOf(checkReachableStates(maze([[0]], [vacuous]), { seed: 1 }), "vacuous"), "not-applicable");
  });
});
