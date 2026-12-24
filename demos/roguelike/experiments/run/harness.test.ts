// No candidate is played here. Before the proposals were written that would have shown their results, so the
// trials are made up. The real checks and scores are tested in ../trial.test.ts.
import { describe, it, assert } from "../../../../runtime/testing/harness.ts";
import { DEFAULT_ENEMY_RULES, type EnemyRules } from "../../roguelike.ts";
import description from "../skeleton-disengage.json" with { type: "json" };
import { loadExperiment, revisionOf, type Experiment, type PolicyId } from "../experiment.ts";
import type { Trial } from "../trial.ts";
import { conclude, createHarness, effectOf, proposalProblems, readLog, type Entry, type Proposal, type Tools } from "./harness.ts";

const registered = loadExperiment(description, description.revision);
const small = {
  ...registered,
  seeds: { baseline: [1], tuning: registered.seeds.tuning.slice(0, 12), heldOut: registered.seeds.heldOut.slice(0, 20) },
};
const POLICIES = Object.keys(registered.policies) as PolicyId[];

const propose = (id: string, restEvery: number, alertRadius = 6): Proposal =>
  ({ id, rules: { alertRadius, restEvery }, reason: "made up", expects: "made up" });

/** Trials with these scores. A passive skeleton does nothing, and one that rests lets half of the heroes go. */
function madeUp(seed: number, { alertRadius, restEvery }: EnemyRules, away = restEvery > 0 && seed % 2 === 0, damage = 4): Trial[] {
  const passive = alertRadius === 0;
  return POLICIES.map((policy) => ({
    seed, policy, outcome: passive ? "won" : "turn-limit", turns: 9, damage: passive ? 0 : damage,
    contactTurn: passive && policy !== "break-away" ? null : 3, disengaged: policy === "break-away" && (passive || away),
    skeletonAlive: true, inputs: ["wait"], final: "{}", problems: [],
  }));
}

const passed: Tools["check"] = (experiment) =>
  experiment.hardChecks.map(({ id, version }) => ({ id, version, verdict: "pass", cases: 1, failures: [] }));

function harness(proposals: Proposal[], options: Partial<Tools> & { experiment?: Experiment; log?: Entry[] } = {}) {
  const { experiment = small, ...tools } = options;
  const log: Entry[] = options.log ?? [{ event: "open", experiment: experiment.revision, proposals: revisionOf({ proposals }), commit: "a" }];
  return {
    entries: log,
    ...createHarness(experiment, proposals, log, {
      write: (entry) => log.push(entry), now: () => 0, changedFiles: () => [], commit: "a", check: passed,
      play: (_, __, seed, rules) => madeUp(seed, rules), ...tools,
    }),
  };
}
const statuses = (entries: Entry[]) => readLog(entries).runs.map(({ id, set, status }) => `${id} ${set} ${status}`);

describe("Experiment harness", () => {
  it("plays baseline, control and proposals, chooses the best and looks at the held-out seeds once", () => {
    const run = harness([propose("some", 3), propose("more", 2)], {
      play: (_, __, seed, rules) => madeUp(seed, rules, rules.restEvery === 2 ? seed % 4 > 0 : rules.restEvery === 3 && seed % 4 === 0),
    });
    run.tune();
    assert.equal(run.choose()!.id, "more");
    assert.deepEqual(run.holdOut()!.recommendation, "more");
    const { length } = run.entries;
    run.holdOut();
    run.choose();
    assert.equal(run.entries.length, length);
    assert.deepEqual(statuses(run.entries), [
      "baseline tuning finished", "passive-skeleton tuning finished", "some tuning finished", "more tuning finished",
      "baseline heldOut finished", "more heldOut finished",
    ]);
    // 4 runs on 12 seeds and 2 on 20, with 4 policies
    assert.equal(run.log().trials, 352);
    assert.throws(() => run.tune());
  });

  it("takes the earlier attempt on a tie", () => {
    const run = harness([propose("first", 4), propose("second", 2)]);
    run.tune();
    assert.equal(run.choose()!.id, "first");
  });

  it("refuses values outside the limits and changes to anything but the two values", () => {
    assert.deepEqual(proposalProblems(small, propose("x", 2, 3)), ["alertRadius is 3, permitted values are 4, 5, 6"]);
    assert.deepEqual(proposalProblems(small, propose("x", 0)), ["the candidate equals the baseline"]);
    for (const name of ["threat", "hardChecks", "preferences", "seeds", "budget", "files", "patch"]) {
      assert.deepEqual(proposalProblems(small, { ...propose("x", 2), [name]: {} }), [`a proposal cannot change "${name}"`]);
    }
    assert.deepEqual(proposalProblems(small, { ...propose("x", 2), rules: { alertRadius: 6, restEvery: 2, attack: 1 } }), ["attack is not an experiment parameter"]);
    assert.deepEqual(proposalProblems(small, propose("y", 2), [propose("x", 2)]), ['"x" has the same rules']);
    assert.equal(proposalProblems(small, { rules: { alertRadius: 4, restEvery: 2 } }).length, 1);
    assert.ok(proposalProblems(small, null).length > 0);
  });

  it("counts a refused proposal as an attempt and plays none of it", () => {
    const proposals = [propose("wide", 2, 3), ...[2, 3, 4].map((rest) => propose(`r6-${rest}`, rest)), ...[2, 3, 4].map((rest) => propose(`r5-${rest}`, rest, 5))];
    const run = harness(proposals);
    run.tune();
    const log = run.log();
    assert.deepEqual(log.refused.map(({ id }) => id), ["wide"]);
    assert.equal(run.attempts(), 6);
    assert.deepEqual(log.unplayed.map(({ id }) => id), ["r5-4"]);
    assert.equal(log.trials, (2 + 5) * 12 * 4);
  });

  it("stops when a file of the game, its tests or its goals changes, before and during a run", () => {
    const early = harness([propose("a", 2)], { changedFiles: () => ["demos/roguelike/roguelike.ts"] });
    early.tune();
    assert.deepEqual(early.entries.map(({ event }) => event), ["open", "stop"]);
    let checks = 0;
    const late = harness([propose("a", 2)], { changedFiles: () => ++checks > 2 ? ["demos/roguelike/encounter.test.ts"] : [] });
    late.tune();
    assert.deepEqual([late.log().stop!.rule, statuses(late.entries)], ["revision", ["baseline tuning finished"]]);
    assert.equal(late.choose(), null);
    assert.equal(late.log().conclusion!.recommendation, null);
  });

  it("recommends nothing when a file changes while the last game is played", () => {
    let edited = false;
    const last = small.seeds.heldOut.at(-1);
    const run = harness([propose("a", 2)], {
      changedFiles: () => edited ? ["runtime/"] : [],
      play: (_, __, seed, rules) => {
        edited = seed === last && rules.restEvery === 2;
        return madeUp(seed, rules);
      },
    });
    run.tune();
    run.choose();
    assert.deepEqual(run.holdOut(), { recommendation: null, reasons: ["stopped, revision: These files are not as they were: runtime/"] });
  });

  it("stops when the proposals change after the opening", () => {
    const { entries } = harness([propose("a", 2)]);
    const run = harness([propose("a", 3)], { log: entries });
    run.tune();
    assert.deepEqual([run.log().stop!.rule, run.log().trials], ["revision", 0]);
  });
});

describe("Experiment harness, interrupted", () => {
  it("goes on after a cut at any line, never plays a proposal twice and stays within its attempts", () => {
    const proposals = [propose("a", 2), propose("b", 3)];
    const whole = harness(proposals);
    whole.tune();
    const { entries } = whole;
    for (let cut = 1; cut < entries.length; cut++) {
      const run = harness(proposals, { log: entries.slice(0, cut) });
      run.tune();
      const { runs, trials } = run.log();
      const lost = runs.filter(({ status }) => status === "cut-off");
      const at = `cut after line ${cut}`;
      assert.ok(lost.length <= 1, at);
      for (const { id } of proposals) assert.equal(runs.filter((each) => each.id === id).length, 1, at);
      for (const id of ["baseline", "passive-skeleton"]) assert.equal(runs.filter((each) => each.id === id && each.status === "finished").length, 1, at);
      // What the lost run had played stays counted
      assert.equal(trials, (4 - lost.filter(({ id }) => id === "a" || id === "b").length) * 48 + lost.reduce((sum, each) => sum + each.trials, 0), at);
      assert.equal(run.attempts(), 2 + lost.filter(({ id }) => id !== "a" && id !== "b").length, at);
    }
  });

  it("does not look at the held-out seeds a second time", () => {
    const proposals = [propose("a", 2)];
    const whole = harness(proposals);
    whole.tune();
    whole.choose();
    const chosen = whole.entries.length;
    whole.holdOut();
    for (let cut = chosen + 1; cut < whole.entries.length; cut++) {
      const run = harness(proposals, { log: whole.entries.slice(0, cut) });
      const { trials } = run.log();
      assert.equal(run.holdOut()!.recommendation, null);
      assert.ok(run.log().conclusion!.reasons[0].startsWith("out-of-budget: the held-out evaluation was interrupted"));
      assert.equal(run.log().trials, trials);
    }
  });

  it("keeps a crash apart, counts it and goes on with the next proposal", () => {
    const run = harness([propose("bad", 2), propose("good", 3)], {
      play: (_, __, seed, rules) => {
        if (rules.restEvery === 2 && seed === small.seeds.tuning[3]) throw new Error("the rule threw");
        return madeUp(seed, rules);
      },
    });
    run.tune();
    assert.deepEqual(statuses(run.entries).slice(2), ["bad tuning crashed", "good tuning finished"]);
    assert.ok(run.entries.some((entry) => entry.event === "crash" && entry.reason === `seed ${small.seeds.tuning[3]}: the rule threw`));
    assert.equal(run.attempts(), 2);
    assert.equal(run.choose()!.id, "good");
  });
});

describe("Experiment harness, out of budget", () => {
  const withBudget = (budget: Partial<Experiment["budget"]>) => ({ ...small, budget: { ...small.budget, ...budget } });

  it("stops at the last trial that fits and recommends nothing", () => {
    // Baseline and control need 96 trials, and 14 are left for the first proposal: three seeds
    const run = harness([propose("a", 2), propose("b", 3)], { experiment: withBudget({ maxTrials: 110 }) });
    run.tune();
    assert.deepEqual(statuses(run.entries), ["baseline tuning finished", "passive-skeleton tuning finished", "a tuning stopped"]);
    assert.equal(run.log().trials, 108);
    run.tune();
    assert.equal(run.log().trials, 108);
    assert.equal(run.choose(), null);
    assert.deepEqual(run.log().conclusion, { event: "conclusion", recommendation: null, reasons: ["stopped, budget: 110 trials are used up"] });
  });

  it("stops at the time limit, also over several sessions", () => {
    let clock = 0;
    const slow = { experiment: withBudget({ maxSeconds: 20 }), now: () => clock, play: (_: Experiment, __: string, seed: number, rules: EnemyRules) => {
      clock += 1000;
      return madeUp(seed, rules);
    } };
    const first = harness([propose("a", 2)], slow);
    first.tune();
    assert.equal(first.log().seconds, 20);
    assert.deepEqual([first.log().stop!.rule, statuses(first.entries)[1]], ["budget", "passive-skeleton tuning stopped"]);
    // Cut off after ten seconds: the next session has ten left
    const second = harness([propose("a", 2)], { ...slow, log: first.entries.slice(0, 12) });
    second.tune();
    assert.equal(second.log().seconds, 20);
  });

  it("recommends nothing when the limit is reached on the held-out seeds", () => {
    const run = harness([propose("a", 2)], { experiment: withBudget({ maxTrials: 3 * 48 + 100 }) });
    run.tune();
    run.choose();
    assert.deepEqual(run.holdOut(), { recommendation: null, reasons: ["stopped, budget: 244 trials are used up"] });
  });
});

describe("Experiment harness, without a winner", () => {
  it("chooses nothing when every candidate lost its threat, and leaves the held-out seeds alone", () => {
    const run = harness([propose("a", 2), propose("b", 3)], {
      play: (_, __, seed, rules) => madeUp(seed, rules, rules.restEvery > 0, rules.restEvery > 0 ? 1 : 4),
    });
    run.tune();
    assert.deepEqual(run.choose(), { id: null, ranking: [] });
    assert.deepEqual(run.holdOut()!.reasons, ["no candidate passed the hard checks and minimum threat"]);
    assert.ok(run.log().runs.every(({ set }) => set === "tuning"));
    assert.deepEqual(run.log().runs[2].result!.rejected, ["minimum threat: hits 100% of the waiting heroes and keeps 25% of the damage"]);
  });

  it("does not rank a candidate whose hard check failed or had no cases, however good it scores", () => {
    for (const verdict of ["fail", "inconclusive"] as const) {
      const run = harness([propose("best", 2), propose("sound", 3)], {
        play: (_, __, seed, rules) => madeUp(seed, rules, rules.restEvery === 2 || seed % 2 === 0),
        check: (experiment, trials, rules) => passed!(experiment, trials, rules).map((result) =>
          rules.restEvery === 2 && result.id === "winning-witness" ? { ...result, verdict, failures: ["seed 1 has no replayable win"] } : result),
      });
      run.tune();
      assert.deepEqual(run.choose()!.ranking.map(({ id }) => id), ["sound"]);
    }
  });

  it("stops when the control is not rejected", () => {
    const run = harness([propose("a", 2)], { play: (_, __, seed) => madeUp(seed, DEFAULT_ENEMY_RULES) });
    run.tune();
    assert.deepEqual([run.log().stop!.rule, run.log().runs.length], ["baseline-drift", 2]);
  });

  it("gives no recommendation for a weak or uncertain effect, or few contacts", () => {
    const judge = (away: (i: number) => boolean, met: (i: number) => boolean = () => true, seeds = small.seeds.heldOut, awayBefore: typeof away = () => false) => {
      const before = seeds.flatMap((seed, i) => madeUp(seed, DEFAULT_ENEMY_RULES, awayBefore(i)));
      const after = seeds.flatMap((seed, i) => madeUp(seed, propose("a", 2).rules, away(i)).map((trial) => met(i) ? trial : { ...trial, contactTurn: null }));
      const effect = effectOf(small, before, after);
      return { effect, ...conclude(small, "a", { rejected: [], effect } as never) };
    };
    // 15 of 100: surely more than none, and less than the 20 points of the brief
    const small15 = judge((i) => i < 15, undefined, Array.from({ length: 100 }, (_, i) => i + 1));
    assert.ok(small15.effect.value === 0.15 && small15.effect.interval![0] > 0);
    assert.ok(small15.reasons[0].startsWith("weak-effect: 15% over 100 seeds"));
    // 9 of 20 get better and 4 get worse: 25 points, and they could be chance
    const unsure = judge((i) => i < 9, undefined, undefined, (i) => i >= 16);
    assert.ok(unsure.effect.value === 0.25 && unsure.effect.interval![0] <= 0);
    assert.equal(unsure.recommendation, null);
    assert.equal(judge((i) => i < 10).recommendation, "a");
    // 15 of 20 seeds have contact in both, below 80%
    assert.deepEqual(judge(() => true, (i) => i < 15).reasons, ["few-contacts: 75% of the seeds"]);
    // Every pair changes in the same way: the bootstrap has one value
    assert.deepEqual(judge(() => true).effect.interval, [1, 1]);
    assert.equal(judge(() => false).recommendation, null);
  });
});
