import { describe, it, assert } from "./harness.ts";
import { checked, createWorld, decodeRecording, defineGame, encodeRecording, replay, step } from "../sim/index.ts";
import type { Invariant } from "../sim/index.ts";
import { checkExample, checkRandomPlay } from "./random-play.ts";
import { assertPassed, reportText } from "./report.ts";
import type { BrokenRun, VerificationReport } from "./report.ts";

const resultOf = (report: VerificationReport, id: string) => report.results.find(({ property }) => property.id === id)!;
/** Every step of a broken run, the breaking one last. */
const stepsOf = ({ recording, actions }: BrokenRun): any[] => (actions ? [...recording.ticks, actions] : []);
const verdicts = (report: VerificationReport) =>
  Object.fromEntries(report.results.map(({ property, verdict }) => [property.id, verdict]));
const COMPLETE = "engine.steps-complete", ATOMIC = "engine.rejection-is-atomic";

type Lock = { pressed: string; open: boolean };
const staysShut: Invariant<Lock, any, any> = {
  id: "stays-shut", revision: 2, description: "The vault never opens",
  state: ({ open, pressed }) => !open || `opened by ${pressed}`,
};

/** The vault opens after 2, 1, 3 in a row. */
const vault = (invariants: Invariant<Lock, any, any>[] = [staysShut]) => defineGame({
  id: "vault",
  revision: 4,
  turnBased: true,
  setup: (): Lock => ({ pressed: "", open: false }),
  actions: {
    press: {
      description: "Press a digit",
      args: { digit: ["1", "2", "3"] },
      available: ({ open }) => !open || "It is open",
      run(state, { digit }): Lock {
        const pressed = (state.pressed + digit).slice(-3);
        return { pressed, open: pressed === "213" };
      },
    },
  },
  invariants,
});

describe("checkRandomPlay", () => {
  it("finds the one combination that opens the vault and cuts the game down to it", () => {
    const report = checkRandomPlay(vault(), { seed: 5 });
    const { verdict, reason, counterexample } = resultOf(report, "stays-shut");
    assert.equal(verdict, "failed");
    assert.equal(reason, "opened by 213");
    assert.deepEqual(stepsOf(counterexample!), ["2", "1", "3"].map((digit) => [{ type: "press", digit }]));
    assert.equal(counterexample!.minimal, true);
    assert.equal(counterexample!.repeats, true);
    assert.ok(stepsOf(counterexample!.original).length > 3);
    assert.throws(() => assertPassed(report), /FAILED: stays-shut \(revision 2.*opened by 213[\s\S]*1\. press digit="2"/);
  });

  it("reports the same thing as a live step on the same actions", () => {
    const { counterexample } = resultOf(checkRandomPlay(vault(), { seed: 5 }), "stays-shut");
    const game = checked(vault());
    for (const run of [counterexample!, counterexample!.original]) {
      // The recording is an ordinary one. It plays up to the step that breaks the invariant.
      const { world, divergence } = replay(game, decodeRecording<typeof game>(encodeRecording(run.recording)));
      assert.equal(divergence, null);
      assert.throws(() => step(game, world, run.actions as any), /"stays-shut" \(revision 2\): opened by 213/);
      assert.equal(resultOf(checkExample(game, run.recording.start, stepsOf(run)), "stays-shut").reason, "opened by 213");
    }
    // Hashes let a later replay notice that the rules changed.
    assert.equal(counterexample!.recording.hashes!.length, 3);
  });

  it("gives the same report for the same seed, as plain data", () => {
    const report = checkRandomPlay(vault(), { seed: 5, runs: 10 });
    assert.deepEqual(checkRandomPlay(vault(), { seed: 5, runs: 10 }), report);
    assert.deepEqual(JSON.parse(JSON.stringify(report)), report);
  });

  it("records what was checked, with what, and how far", () => {
    const report = checkRandomPlay(vault([{ ...staysShut, state: () => true }]), { seed: 5, runs: 7, steps: 20 });
    const { results, actions, ...rest } = report;
    assert.deepEqual(rest, {
      format: "arcane.verification",
      version: 1,
      game: { id: "vault", revision: 4 },
      engine: { version: rest.engine.version },
      method: "random-testing",
      backend: { name: "arcane.random-play", version: rest.engine.version },
      assumptions: [
        "Rules and invariants read only what they are given",
        "Every game starts from a new world",
        "One action per step",
        "Arguments come from the declared values and `choices`",
      ],
      limits: { seed: 5, runs: 7, steps: 20 },
      explored: rest.explored,
    });
    assert.equal(rest.explored.runs, 7);
    const { applied, refused } = actions!.press;
    assert.equal(applied + refused, rest.explored.steps);
    assert.deepEqual(results[2], {
      property: { id: "stays-shut", revision: 2, description: "The vault never opens" },
      // Each game is also checked before its first step.
      cases: rest.explored.steps + 7,
      applicable: rest.explored.steps + 7,
      verdict: "passed-within-bounds",
    });
    // Whatever was refused is what the engine's own invariant looked at.
    assert.equal(results[1].applicable, refused);
    assert.ok(refused > 0, "no game got as far as an open vault");
    assertPassed(report);
    assert.match(reportText(report), /passed within these bounds: stays-shut/);
    assert.ok(!/prove/i.test(reportText(report)), "a random test must not mention proof");
  });

  it("does not let a vacuous invariant pass", () => {
    const vacuous: Invariant<Lock, any, any> = {
      id: "nine-is-safe", revision: 1, description: "Pressing 9 does nothing",
      when: ({ pressed }) => pressed.includes("9"),
      state: () => "this is never reached",
    };
    const report = checkRandomPlay(vault([vacuous]), { seed: 5 });
    const { verdict, applicable, cases } = resultOf(report, "nine-is-safe");
    assert.equal(verdict, "not-applicable");
    assert.equal(applicable, 0);
    assert.ok(cases > 100);
    assert.throws(() => assertPassed(report), /NOT TESTED: nine-is-safe \(revision 1, 0 of \d+ cases\)/);
  });

  it("does not let a check pass that ran out of time", () => {
    const report = checkRandomPlay(vault(), { seed: 5, timeLimitMs: 0 });
    assert.deepEqual(report.explored, { runs: 0, steps: 0 });
    for (const { verdict, reason } of report.results) {
      assert.equal(verdict, "unknown");
      assert.equal(reason, "timeout: the time limit was reached");
    }
    assert.throws(() => assertPassed(report), /UNKNOWN: stays-shut/);

    // Every step below takes at least 1 ms, so 20 ms cannot be enough for 100 games.
    const slow: Invariant<Lock, any, any> = {
      ...staysShut,
      state() {
        for (const until = Date.now() + 2; Date.now() < until;);
        return true;
      },
    };
    const partial = checkRandomPlay(vault([slow]), { seed: 5, timeLimitMs: 20 });
    assert.ok(partial.explored.steps < 100 * 50);
    assert.equal(resultOf(partial, "stays-shut").verdict, "unknown");
  });

  it("does not let a check pass that threw or gave no answer", () => {
    const lost = { ...staysShut, id: "lost", state: () => { throw new Error("no such field"); } };
    const silent = { ...staysShut, id: "silent", state: (() => {}) as unknown as () => true };
    const report = checkRandomPlay(vault([lost, silent, { ...staysShut, state: () => true }]), { seed: 5 });
    assert.equal(resultOf(report, "lost").verdict, "unknown");
    assert.equal(resultOf(report, "lost").reason, "error: the check failed: no such field");
    assert.match(resultOf(report, "silent").reason!, /it returned undefined/);
    assert.equal(resultOf(report, "stays-shut").verdict, "passed-within-bounds");
  });

  it("starts from a given world, and records it with a failure", () => {
    const game = vault();
    const world = { ...createWorld(game, { seed: 1 }), state: { pressed: "21", open: false } };
    const { counterexample } = resultOf(checkRandomPlay(game, { seed: 5, world }), "stays-shut");
    assert.deepEqual(stepsOf(counterexample!), [[{ type: "press", digit: "3" }]]);
    assert.deepEqual(counterexample!.recording.start, { world });

    const broken = { ...world, state: { pressed: "213", open: true } };
    const atOnce = resultOf(checkRandomPlay(game, { seed: 5, world: broken }), "stays-shut").counterexample!;
    assert.deepEqual([atOnce.recording.ticks, atOnce.actions, atOnce.reason], [[], null, "opened by 213"]);
  });

  it("passes start options to every game and records them", () => {
    const game = defineGame({
      id: "stock", revision: 1, turnBased: true,
      setup: (_rng, { apples }: { apples: number }) => ({ apples }),
      actions: { eat: { description: "Eat an apple", run: (s) => ({ apples: s.apples - 1 }) } },
      invariants: [{ id: "some-left", revision: 1, description: "One apple is left", state: ({ apples }) => apples > 0 || "all gone" }],
    });
    const { counterexample } = resultOf(checkRandomPlay(game, { seed: 5, options: { apples: 4 } }), "some-left");
    assert.equal(stepsOf(counterexample!).length, 4);
    const { start } = counterexample!.recording;
    assert.deepEqual("options" in start && start.options, { apples: 4 });
    // @ts-expect-error setup needs its options
    void (() => checkRandomPlay(game, { seed: 5 }));
  });

  it("refuses limits that would explore nothing", () => {
    assert.throws(() => checkRandomPlay(vault(), { seed: 1, runs: 0 }), /runs must be a whole number of at least 1, got 0/);
    assert.throws(() => checkRandomPlay(vault(), { seed: 1, steps: 1.5 }), /steps must be a whole number/);
  });
});

describe("generated actions", () => {
  type Pile = { coins: number };
  const pile = (choices?: (s: Pile) => { amount: number }[]) => defineGame({
    id: "pile", revision: 1, turnBased: true,
    setup: (): Pile => ({ coins: 5 }),
    actions: {
      take: {
        description: "Take coins", args: { amount: "int", greedy: "boolean" },
        choices: choices && ((s) => choices(s).map((args) => ({ ...args, greedy: false }))),
        available: (s, { amount }) => amount <= s.coins || "There are not that many",
        run: (s, { amount }): Pile => ({ coins: s.coins - amount }),
      },
      wait: { description: "Do nothing", run: (s) => s },
    },
    invariants: [{
      id: "no-debt", revision: 1, description: "Coins are never negative", state: ({ coins }) => coins >= 0 || `${coins} coins`,
    }],
  });

  it("does not pass a game with an argument it cannot generate", () => {
    const report = checkRandomPlay(pile(), { seed: 1 });
    assert.deepEqual(new Set(Object.values(verdicts(report))), new Set(["unknown"]));
    assert.equal(resultOf(report, "no-debt").reason, "unsupported: take was not played: declare `choices` for amount");
    assert.equal(report.actions!.take.applied, 0);
    assert.ok(report.actions!.wait.applied > 0, "the other actions are still played");
    assert.match(reportText(report), /Actions that never ran: take/);
  });

  it("takes numbers from `choices` and refuses some of them", () => {
    const report = checkRandomPlay(pile(({ coins }) => [{ amount: 1 }, { amount: coins + 1 }]), { seed: 1 });
    assert.deepEqual(new Set(Object.values(verdicts(report))), new Set(["passed-within-bounds"]));
    assert.ok(report.actions!.take.applied > 0);
    assert.ok(report.actions!.take.refused > 0);
  });

  it("explains `choices` that do not fit the arguments", () => {
    assert.throws(() => checkRandomPlay(pile(() => [{ amount: 0.5 }]), { seed: 1 }),
      /The choices of action "take" are wrong: "amount" must be a whole number, not 0.5/);
  });

  it("tries every listed string and both booleans", () => {
    const seen = new Set<string>();
    const game = defineGame({
      id: "switches", revision: 1, turnBased: true, setup: () => ({}),
      actions: {
        set: {
          description: "Set a switch", args: { side: ["left", "right"], on: "boolean" },
          run(s, { side, on }) { seen.add(`${side} ${on}`); return s; },
        },
      },
    });
    const report = checkRandomPlay(game, { seed: 1, runs: 2 });
    assert.deepEqual([...seen].sort(), ["left false", "left true", "right false", "right true"]);
    // Nothing here has a condition, so malformed actions are what tests refusals.
    assert.equal(verdicts(report)[ATOMIC], "passed-within-bounds");
  });
});

describe("rules that go wrong in random play", () => {
  it("reports a rule that throws, keeps the two errors apart, and passes nothing else", () => {
    const game = defineGame({
      id: "door", revision: 1, turnBased: true,
      setup: () => ({ key: false }),
      actions: {
        take: { description: "Take the key", run: () => ({ key: true }) },
        open: { description: "Open the door", run(s) { throw new Error(s.key ? "the key broke" : "the door is locked"); } },
      },
      invariants: [{ id: "fine", revision: 1, description: "Always holds", state: () => true }],
    });
    const found = new Set<string>();
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const report = checkRandomPlay(game, { seed });
      const { verdict, reason, counterexample } = resultOf(report, COMPLETE);
      found.add(reason!);
      assert.equal(verdict, "failed");
      // Without the key the door fails too, but in another way.
      assert.deepEqual(stepsOf(counterexample!).map(([action]) => action.type),
        reason === 'Action "open" failed: the key broke' ? ["take", "open"] : ["open"]);
      assert.equal(resultOf(report, "fine").reason, `error: a game ended early: ${counterexample!.original.reason}`);
      assert.equal(resultOf(report, "fine").verdict, "unknown");
    }
    assert.deepEqual([...found].sort(), ['Action "open" failed: the door is locked', 'Action "open" failed: the key broke']);
  });

  it("says so when a failure does not happen again", () => {
    let calls = 0;
    const game = defineGame({
      id: "clock", revision: 1, turnBased: true, setup: () => ({ time: 0 }),
      actions: { look: { description: "Read a clock outside the game", run: () => ({ time: ++calls }) } },
      invariants: [{ id: "early", revision: 1, description: "It is not yet 5", state: ({ time }) => time !== 5 || "it is 5" }],
    });
    const report = checkRandomPlay(game, { seed: 1, runs: 1 });
    const { verdict, counterexample } = resultOf(report, "early");
    assert.deepEqual([verdict, counterexample!.repeats, counterexample!.minimal], ["failed", false, false]);
    assert.equal(counterexample!.recording, counterexample!.original.recording);
    assert.match(reportText(report), /did not break it. A rule reads something outside the world/);
  });
});

describe("real-time games", () => {
  it("shortens to the ticks and the one action that matter", () => {
    const bomb = defineGame({
      id: "bomb", revision: 1,
      setup: () => ({ lit: false, fuse: 3, sparks: 0 }),
      actions: {
        light: { description: "Light the fuse", available: (s) => !s.lit || "It is lit", run: (s) => ({ ...s, lit: true }) },
        spark: { description: "Make a spark", run: (s) => ({ ...s, sparks: s.sparks + 1 }) },
      },
      systems: [{ id: "burn", run: (s) => (s.lit ? { ...s, fuse: s.fuse - 1 } : s) }],
      invariants: [{ id: "safe", revision: 1, description: "It never explodes", state: ({ fuse }) => fuse > 0 || "boom" }],
    });
    const report = checkRandomPlay(bomb, { seed: 1 });
    // Lit in the first tick, it burns in that tick and the next two.
    assert.deepEqual(stepsOf(resultOf(report, "safe").counterexample!), [[{ type: "light" }], [], []]);
    assert.equal(verdicts(report)[ATOMIC], "passed-within-bounds");
    assert.match(reportText(report), /2\. \(no action\)/);
  });
});

describe("checkExample", () => {
  it("claims no more than one example", () => {
    const report = checkExample(vault(), { seed: 1 }, [[{ type: "press", digit: "2" }]]);
    assert.equal(report.method, "example");
    assert.deepEqual(report.explored, { runs: 1, steps: 1 });
    assert.deepEqual(verdicts(report), {
      // Nothing was refused, so nothing is known about refusals.
      [COMPLETE]: "passed-within-bounds", [ATOMIC]: "not-applicable", "stays-shut": "passed-within-bounds",
    });
    assert.match(reportText(report), /^vault revision 4, engine \S+: one example/);
  });
});
