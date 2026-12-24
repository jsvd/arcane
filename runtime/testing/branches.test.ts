import { describe, it, assert } from "./harness.ts";
import { createRecorder, defineGame, step } from "../sim/index.ts";
import type { ActionOf } from "../sim/index.ts";
import { branchManifests, branchesText, compareBranches, replayBranches, resumeBranch } from "./index.ts";
import type { BranchPlan } from "./index.ts";

/** A runner in real time. `speed` and `ceiling` are the rules that change. `extra` runs in each tick, for rules that cheat. */
const runner = ({ speed = 1, ceiling = 9, extra = (x: number) => x } = {}) => defineGame({
  id: `runner ${speed} ${ceiling}`,
  revision: 1,
  tickRate: 60,
  setup: () => ({ x: 0, y: 0, coins: 0 }),
  actions: {
    jump: { description: "Up", available: ({ y }) => y < ceiling || "The ceiling is too low", run: (s) => ({ ...s, y: s.y + 1 }) },
    coin: { description: "Take a coin", run: (s) => ({ ...s, coins: s.coins + 1 }) },
    trip: { description: "Fall", run: (s) => { if (speed > 1) throw new Error("no legs left"); return s; } },
  },
  systems: [{ id: "run", run: (s, ctx) => ({ ...s, x: extra(s.x + speed + ctx.rng.int(0, 2)) }) }],
  invariants: [{ id: "below-the-ceiling", revision: 1, description: "Nobody is in the ceiling", state: ({ y }) => y <= ceiling || `at ${y}` }],
});
type Game = ReturnType<typeof runner>;
type Plan = BranchPlan<Game>;
const [jump, coin, trip]: ActionOf<Game>[] = [{ type: "jump" }, { type: "coin" }, { type: "trip" }];

const usual = runner();
const main = createRecorder(usual, { seed: 3 });
for (let i = 0; i < 10; i++) main.record(step(usual, main.world, []));
const compare = (game: Game, play: Plan["play"], more: Partial<Plan> = {}) =>
  compareBranches(usual, main.recording(), { tick: 4, branches: [{ name: "usual", game: usual }, { name: "other", game }], play, ...more });

describe("two branches of a real-time game", () => {
  it("keep the same tick apart from a refused action, and leave out only that one when told to skip", () => {
    const inputs = [[], [jump, coin], [coin]];
    const low = runner({ ceiling: 0 });
    const { branches: [, skipped], first } = compare(low, { inputs, refused: "skip" });
    assert.deepEqual(skipped.refused, [{ tick: 6, action: jump, reason: "The ceiling is too low", then: "skip" }]);
    assert.deepEqual(skipped.recording.ticks, [[], [coin], [coin]]);
    assert.deepEqual([first!.tick, first!.fields], [6, [{ path: "state.y", values: [1, 0] }]]);

    // Without "skip" nothing of that tick happens, the coin included
    const stopped = compare(low, { inputs });
    assert.deepEqual([stopped.branches[1].recording.ticks, stopped.branches[1].outcome], [[[]], "stopped"]);
    assert.deepEqual(stopped.first, { tick: 6, fields: [], ended: "other" });
    assert.deepEqual(stopped.explanations, [null, null]);
    assert.match(branchesText(stopped), /First difference at tick 6: "other" had already ended/);
  });

  it("draw the same random numbers, so only the rule shows", () => {
    const { first, control } = compare(runner({ speed: 3 }), { inputs: [[]] });
    assert.equal(control, null);
    const [{ path, values: [a, b] }] = first!.fields;
    assert.deepEqual([first!.fields.length, path, (b as number) - (a as number)], [1, "state.x", 2]);
  });

  it("report a rule that throws, and what broke an invariant", () => {
    const { branches: [fine, broken] } = compare(runner({ speed: 2 }), { inputs: [[], [trip], []] });
    assert.equal(fine.outcome, "played");
    assert.equal(broken.outcome, "crash");
    assert.match(broken.reason!, /no legs left/);
    assert.equal(broken.recording.ticks.length, 1);
    assert.equal(broken.contracts.results.find(({ property }) => property.id === "engine.steps-complete")!.verdict, "failed");

    const loose = { ...usual, id: "loose", invariants: [{ ...usual.invariants![0], state: ({ y }: { y: number }) => y === 0 || `at ${y}` }] } as Game;
    const { first, branches } = compare(loose, { inputs: [[jump]] });
    assert.equal(first, null);
    assert.deepEqual(branches.map(({ contracts }) => contracts.results.find(({ property }) => property.id === "below-the-ceiling")!.verdict),
      ["passed-within-bounds", "failed"]);
    assert.match(branchesText(compare(loose, { inputs: [[jump]] })), /BROKEN below-the-ceiling: at 1/);
  });

  it("say that the control failed when the same rules do not play the same twice", () => {
    let calls = 0;
    const cheat = runner({ extra: (x) => x + calls++ });
    const comparison = compareBranches(usual, main.recording(), {
      tick: 4, branches: [{ name: "cheat", game: cheat }, { name: "usual", game: usual }], play: { inputs: [[], []] },
    });
    assert.deepEqual([comparison.control!.tick, comparison.control!.fields[0].path], [5, "state.x"]);
    assert.deepEqual(comparison.explanations, [null, null]);
    assert.match(branchesText(comparison), /CONTROL FAILED: cheat played twice differs at tick 5/);
  });

  it("stop a policy at the budget, and say when it is stuck", () => {
    const lazy = { id: "lazy", version: 2, play: () => ({ y }: { y: number }) => (y < 2 ? [jump] : null) };
    const { play, branches } = compare(runner({ ceiling: 1 }), { policy: lazy }, { maxSteps: 5 });
    assert.deepEqual(play, { kind: "policy", policy: "lazy v2" });
    assert.deepEqual(branches.map(({ outcome, recording }) => [outcome, recording.ticks.length]), [["stuck", 2], ["out-of-budget", 5]]);
  });

  it("refuse two branches with one name and ticks that are not there", () => {
    assert.throws(() => compare(usual, { inputs: [[]] }, { branches: [{ name: "a", game: usual }, { name: "a", game: usual }] }), /Both branches are named "a"/);
    assert.throws(() => compare(usual, { inputs: [[]] }, { tick: 11 }), /This recording covers ticks 0 to 10/);
  });
});

describe("a branch that somebody goes on with", () => {
  it("starts at the tick asked for, and still has the ticks before it", () => {
    const fast = runner({ speed: 3 });
    const { branches: [, { recording }] } = compare(fast, { inputs: [[jump], [coin], []] });
    const run = resumeBranch(fast, recording, 6);
    assert.deepEqual([run.first, run.world.tick, run.world.state.coins], [4, 6, 1]);
    assert.deepEqual(run.recording().hashes, recording.hashes!.slice(0, 3));
    run.record(step(fast, run.world, [coin]));
    assert.equal(recording.ticks.length, 3);
    assert.throws(() => resumeBranch(usual, recording, 6), /This recording is from "runner 3 9" revision 1, not from "runner 1 9"/);
    assert.throws(() => resumeBranch(fast, recording, 8), /Cannot go to tick 8/);
  });
});

describe("branch manifests in another process", () => {
  const make = (options: Parameters<typeof runner>[0]) => runner(options);
  const saved = (inputs: ActionOf<Game>[][] = [[], [jump], []]): any[] => JSON.parse(JSON.stringify(branchManifests(compareBranches(usual, main.recording(), {
    tick: 4, branches: [{ name: "usual", game: usual, options: {} }, { name: "low", game: runner({ ceiling: 0 }), options: { ceiling: 0 } }],
    play: { inputs, refused: "skip" },
  }))));

  it("play again from their text", () => {
    const { tick, fields } = replayBranches(make, saved() as any)!;
    assert.deepEqual([tick, fields], [6, [{ path: "state.y", values: [1, 0] }]]);
  });

  it("are refused when the rules, the files or the place where they part changed", () => {
    const [a, b] = saved();
    const refuse = (files: any[], reason: RegExp, using = make) => assert.throws(() => replayBranches(using, files as any), reason);
    refuse([{ ...a, version: 2 }, b], /format "arcane\.branch" and version 1/);
    refuse([a, { ...b, options: {} }], /This recording is from "runner 1 0"/);
    refuse([a, b], /Branch "usual" does not play the same any more/, (options) => runner({ ...options, extra: (x) => x + 1 }));
    refuse([a, saved([[coin], [jump], []])[1]], /says that they part at \{"tick":6,"field":"state\.y"\}, but it is \{"tick":5,"field":"state\.coins"\}/);
    refuse([a, { ...b, other: "third" }], /not from the same comparison/);
    const data = [a.recording.data[0], a.recording.data[1].filter(([name]: [string]) => name !== "hashes")];
    refuse([{ ...a, recording: { ...a.recording, data } }, b], /Branch "usual" has no hash for every tick/);
  });
});
