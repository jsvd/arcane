import { describe, it, assert } from "./harness.ts";
import { checked, createWorld, decodeRecording, defineGame, encodeRecording, legalActions, replay, step } from "../sim/index.ts";
import { compareCorpora, comparisonText, corpusText, summarizeCorpus } from "./corpus-summary.ts";
import { mergeCorpora, playCorpus, randomLegal, recordGame } from "./corpus.ts";
import type { CorpusPlan, Policy } from "./corpus.ts";
import { createFailure, decodeFailure, encodeFailure, replayFailure } from "./failure.ts";
import { checkExample } from "./random-play.ts";

// --- Fixture: a corridor from 0 to the exit. Each step to the right hurts ---

type Way = { exit: number; sting: number; wall?: number; pit?: number; door?: number };
type Walk = Way & { at: number; hp: number };

const corridor = defineGame({
  id: "corridor",
  revision: 1,
  turnBased: true,
  setup: (_rng, way: Way): Walk => ({ ...way, at: 0, hp: 6 }),
  actions: {
    walk: {
      description: "Go one step to the right",
      available: ({ at, wall, door }) =>
        at + 1 === wall ? "There is a wall" : at + 1 === door ? "The door is locked" : true,
      run(state): Walk {
        if (state.at + 1 === state.pit) throw new Error("no floor");
        return { ...state, at: state.at + 1, hp: state.hp - state.sting };
      },
    },
    rest: { description: "Wait a turn", run: (state) => ({ ...state }) },
  },
  invariants: [{ id: "short", revision: 1, description: "Nobody walks past 50", state: ({ at }) => at <= 50 || "too far" }],
});
type Game = typeof corridor;

/** The walker's fate on each seed, worked out by hand with 6 HP and 10 steps. */
const WAYS: Record<number, Way> = {
  1: { exit: 3, sting: 1 }, // won after 3 steps with 3 damage
  2: { exit: 5, sting: 2 }, // lost after 3 steps with 6 damage
  3: { exit: 4, sting: 1, wall: 2 }, // cannot be won
  4: { exit: 4, sting: 1, pit: 2 }, // the rule throws on the second step
  5: { exit: 40, sting: 0 }, // takes longer than the budget
  6: { exit: 4, sting: 1, door: 2 }, // the policy walks into a locked door
  7: { exit: 4, sting: 1 }, // won after 4 steps with 4 damage
};

const walker: Policy<Game> = { id: "walker", version: 1, play: () => () => [{ type: "walk" }] };
/** Rests on every other step. The memory belongs to one game. */
const stroller: Policy<Game> = {
  id: "stroller", version: 3,
  play: () => {
    let steps = 0;
    return () => [{ type: steps++ % 2 ? "walk" : "rest" }];
  },
};
const plan: CorpusPlan<Game> = {
  seeds: [1, 2, 3, 4, 5, 6, 7],
  policies: [walker, stroller, randomLegal],
  maxSteps: 10,
  start: (seed) => ({ seed, options: WAYS[seed] }),
  ended: ({ at, exit, hp }) => (at === exit ? "won" : hp <= 0 ? "lost" : null),
  unreachable: ({ wall, exit }) => (wall !== undefined && wall <= exit ? `a wall at ${wall}` : null),
  measure: (states) => ({ damage: states[0].hp - states.at(-1)!.hp, halfway: states.at(-1)!.at > 1 ? 1 : null }),
};
const alone = (policy: Policy<Game>, seeds = plan.seeds) => ({ ...plan, seeds, policies: [policy] });

describe("playCorpus", () => {
  it("tells the ways a game can end apart", () => {
    const { games } = playCorpus(corridor, alone(walker));
    assert.deepEqual(games.map(({ seed, outcome, steps, reason, measures }) => [seed, outcome, steps, measures.damage, reason]), [
      [1, "won", 3, 3, undefined],
      [2, "lost", 3, 6, undefined],
      [3, "unreachable", 0, undefined, "a wall at 2"],
      [4, "crash", 1, undefined, 'Action "walk" failed: no floor'],
      [5, "out-of-budget", 10, 0, undefined],
      [6, "stuck", 1, 1, "The door is locked"],
      [7, "won", 4, 4, undefined],
    ]);
  });

  it("calls a policy without a move stuck, and one that throws too", () => {
    const outcomeOf = (play: Policy<Game>["play"]) => {
      const { games: [{ outcome, reason }] } = playCorpus(corridor, alone({ id: "odd", version: 1, play }, [1]));
      return [outcome, reason];
    };
    assert.deepEqual(outcomeOf(() => () => null), ["stuck", "the policy has no move"]);
    assert.deepEqual(outcomeOf(() => () => []), ["stuck", "the policy chose nothing in a turn-based game"]);
    assert.deepEqual(outcomeOf(() => () => { throw new Error("lost my map"); }), ["stuck", "the policy threw: lost my map"]);
  });

  it("calls a setup that throws and a broken invariant of a checked game a crash", () => {
    const broken = defineGame({ ...corridor, setup: (_rng, _way: Way): Walk => { throw new Error("no level"); } });
    const [setup] = playCorpus(broken, alone(walker, [1])).games;
    assert.deepEqual([setup.outcome, setup.steps, /no level/.test(setup.reason!)], ["crash", 0, true]);
    const long = { ...alone(walker, [5]), maxSteps: 60, start: (seed: number) => ({ seed, options: { exit: 55, sting: 0 } }) };
    assert.equal(playCorpus(corridor, long).games[0].outcome, "won");
    const [far] = playCorpus(checked(corridor), long).games;
    assert.deepEqual([far.outcome, far.steps, /too far/.test(far.reason!)], ["crash", 50, true]);
  });

  it("records the revisions, the versions, the budget and every start", () => {
    const report = playCorpus(corridor, plan);
    assert.deepEqual(JSON.parse(JSON.stringify(report)), report);
    assert.deepEqual(report.game, { id: "corridor", revision: 1 });
    assert.deepEqual(report.policies, [
      { id: "random-legal", version: 1 }, { id: "stroller", version: 3 }, { id: "walker", version: 1 },
    ]);
    assert.equal(report.maxSteps, 10);
    assert.deepEqual(report.starts[2], { seed: 3, start: { seed: 3, options: WAYS[3] } });
    assert.equal(report.games.length, 21);
  });

  it("refuses to count a seed or a policy twice", () => {
    assert.throws(() => playCorpus(corridor, { ...plan, seeds: [1, 2, 1] }), /Seed 1 is listed twice/);
    assert.throws(() => playCorpus(corridor, { ...plan, policies: [walker, walker] }), /Policy walker is listed twice/);
    assert.throws(() => playCorpus(corridor, { ...plan, seeds: [] }), /at least one seed/);
    assert.throws(() => playCorpus(corridor, { ...plan, maxSteps: 0 }), /maxSteps/);
  });

  it("gives the same report for any order and any split of the seeds", () => {
    const whole = playCorpus(corridor, plan);
    const backwards = { ...plan, seeds: [...plan.seeds].reverse(), policies: [...plan.policies].reverse() };
    assert.deepEqual(playCorpus(corridor, backwards), whole);
    for (const workers of [2, 3, 7]) {
      const parts = Array.from({ length: workers }, (_, worker) =>
        playCorpus(corridor, { ...plan, seeds: plan.seeds.filter((_, i) => i % workers === worker) }));
      assert.deepEqual(mergeCorpora(parts.reverse()), whole, `${workers} workers`);
    }
  });

  it("does not merge parts of different corpora", () => {
    const part = (seeds: number[], change: Partial<CorpusPlan<Game>> = {}, revision = 1) =>
      playCorpus(defineGame({ ...corridor, revision }), { ...plan, seeds, ...change });
    const first = part([1, 2]);
    assert.throws(() => mergeCorpora([first, part([2, 3])]), /Seed 2 is listed twice/);
    assert.throws(() => mergeCorpora([first, part([3], { maxSteps: 11 })]), /10 steps, the other a budget of 11/);
    assert.throws(() => mergeCorpora([first, part([3], { policies: [walker] })]), /policies/);
    assert.throws(() => mergeCorpora([first, part([3], {}, 2)]), /revisions differ/);
  });
});

describe("randomLegal", () => {
  it("picks only legal actions, and picks the same ones for the same seed", () => {
    const { state } = createWorld(corridor, { seed: 1, options: WAYS[6] });
    assert.deepEqual(legalActions(corridor, state), [{ type: "walk" }, { type: "rest" }]);
    assert.deepEqual(legalActions(corridor, { ...state, at: 1 }), [{ type: "rest" }]);
    const long = { ...alone(randomLegal, [6]), maxSteps: 40 };
    const [game] = playCorpus(corridor, long).games;
    // Behind the locked door only resting is left, so a refusal would end the game early.
    assert.deepEqual([game.outcome, game.steps, game.measures.damage], ["out-of-budget", 40, 1]);
    assert.equal(playCorpus(corridor, long).games[0].hash, game.hash);
  });

  it("says which action it cannot list", () => {
    const typed = defineGame({
      ...corridor, actions: { ...corridor.actions, jump: { description: "Jump", args: { by: "int" }, run: (s: Walk) => s } },
    });
    const { games: [{ outcome, reason }] } = playCorpus(typed, { ...plan, seeds: [1], policies: [randomLegal] });
    assert.deepEqual([outcome, /declare `choices` for by/.test(reason!)], ["stuck", true]);
  });
});

describe("summarizeCorpus", () => {
  it("counts every game and works out rates and means by policy", () => {
    const summary = summarizeCorpus(playCorpus(corridor, plan)).find(({ policy }) => policy === "walker")!;
    assert.deepEqual(summary.outcomes, { won: 2, lost: 1, stuck: 1, "out-of-budget": 1, unreachable: 1, crash: 1 });
    // The blocked level and the crash count as games that were not won.
    assert.deepEqual([summary.completion.value, summary.completion.n], [2 / 7, 7]);
    assert.deepEqual([summary.stepsToWin.value, summary.stepsToWin.n], [3.5, 2]);
    // Damage of seeds 1, 2, 5, 6 and 7. Nothing is known for the other two.
    assert.deepEqual([summary.measures.damage.value, summary.measures.damage.n], [14 / 5, 5]);
    assert.equal(summary.measures.halfway.n, 4);
    assert.equal(summary.reasons["a wall at 2"], 1);
  });
});

describe("compareCorpora", () => {
  const softer = defineGame({ ...corridor, revision: 2, setup: (rng, way: Way) => ({ ...corridor.setup(rng, way), sting: Math.min(1, way.sting) }) });

  it("pairs the seeds of two revisions", () => {
    const both = compareCorpora(playCorpus(corridor, plan), playCorpus(softer, plan));
    assert.deepEqual([both.before.game.revision, both.after.game.revision], [1, 2]);
    const walked = both.policies.find(({ policy }) => policy === "walker")!;
    // Only seed 2 differs: 5 steps to the exit now cost 5 damage. It was lost with 6.
    assert.deepEqual(walked.outcomes, {
      "won to won": 2, "lost to won": 1, "unreachable to unreachable": 1, "crash to crash": 1,
      "out-of-budget to out-of-budget": 1, "stuck to stuck": 1,
    });
    assert.deepEqual([walked.wonOnlyBefore, walked.wonOnlyAfter], [[], [2]]);
    assert.deepEqual([walked.completion.value, walked.completion.n], [1 / 7, 7]);
    assert.deepEqual([walked.measures.damage.value, walked.measures.damage.n], [-1 / 5, 5]);
    assert.deepEqual(walked.measures.damage.outlier, { seed: 2, before: 6, after: 5 });
    // Won in both: seeds 1 and 7, with the same steps.
    assert.deepEqual([walked.stepsToWin.value, walked.stepsToWin.interval, walked.stepsToWin.n], [0, null, 2]);
  });

  it("finds no difference between a game and itself", () => {
    const report = playCorpus(corridor, plan);
    for (const { completion, measures, wonOnlyBefore, wonOnlyAfter } of compareCorpora(report, playCorpus(corridor, plan)).policies) {
      assert.deepEqual([completion.value, completion.interval, measures.damage.value], [0, null, 0]);
      assert.deepEqual([wonOnlyBefore, wonOnlyAfter], [[], []]);
    }
  });

  it("refuses corpora that are not pairs", () => {
    const report = playCorpus(corridor, plan);
    const changed = (change: Partial<CorpusPlan<Game>>) => playCorpus(softer, { ...plan, ...change });
    assert.throws(() => compareCorpora(report, changed({ seeds: [1, 2] })), /seeds or starts differ/);
    assert.throws(() => compareCorpora(report, changed({ start: (seed) => ({ seed, options: WAYS[1] }) })), /seeds or starts differ/);
    assert.throws(() => compareCorpora(report, changed({ maxSteps: 11 })), /budget/);
    const smarter = { ...walker, version: 2 };
    assert.throws(() => compareCorpora(report, changed({ policies: [smarter, stroller, randomLegal] })), /walker v1.*walker v2/);
  });
});

describe("The text of a corpus", () => {
  it("names sample sizes, intervals and revisions, and claims nothing about people", () => {
    const text = corpusText(playCorpus(corridor, alone(walker)));
    assert.match(text, /^corridor revision 1, engine [\d.]+: 7 seeds, up to 10 steps per game\nwalker v1: won 28\.57% \(95% interval [\d.]+% to [\d.]+%, 7 games\)/);
    assert.match(text, /outcomes: won 2, lost 1, stuck 1, out-of-budget 1, unreachable 1, crash 1/);
    const changed = comparisonText(compareCorpora(playCorpus(corridor, alone(walker)), playCorpus(defineGame({ ...corridor, revision: 2 }), alone(walker))));
    assert.match(changed, /^corridor: from revision 1 .* to revision 2 /);
    assert.match(changed, /damage: 0 \(no interval, 5 pairs\)/);
    for (const each of [text, changed]) assert.match(each, /do not measure whether the game is fun/);
  });
});

describe("recordGame", () => {
  it("plays the game of a corpus again as a recording that replays", () => {
    const report = playCorpus(corridor, plan);
    for (const row of report.games.filter(({ outcome }) => outcome !== "crash")) {
      const { recording, outcome, reason } = recordGame(corridor, plan, row.policy, row.seed);
      assert.deepEqual([outcome, reason, recording.ticks.length], [row.outcome, row.reason, row.steps]);
      const { divergence, checked: compared } = replay(corridor, decodeRecording<Game>(encodeRecording(recording)));
      assert.deepEqual([divergence, compared], [null, row.steps + 1]);
      if (row.hash) assert.equal(recording.hashes!.at(-1), row.hash);
    }
    assert.throws(() => recordGame(corridor, plan, "runner", 1), /No policy "runner".*walker/);
  });

  it("keeps a long game from its first step", () => {
    const long = { ...alone(walker, [1]), maxSteps: 40_000, start: (seed: number) => ({ seed, options: { exit: 50_000, sting: 0 } }) };
    const { recording } = recordGame(corridor, long, "walker", 1);
    assert.deepEqual([recording.ticks.length, "seed" in recording.start], [40_000, true]);
  });

  it("keeps the step that crashed, to be saved as a failure", () => {
    const { recording, crashedOn, outcome } = recordGame(corridor, plan, "walker", 4);
    assert.deepEqual([outcome, crashedOn, recording.ticks.length], ["crash", [{ type: "walk" }], 1]);
    const result = checkExample(corridor, recording.start, [...recording.ticks, crashedOn!])
      .results.find(({ verdict }) => verdict === "failed")!;
    const saved = encodeFailure(createFailure(corridor, result, { module: "runtime/testing/corpus.test.ts", export: "corridor" }));
    assert.match(replayFailure(corridor, decodeFailure(saved)), /^Reproduced: "engine.steps-complete" breaks after 2 steps/);
  });
});

describe("A real-time game", () => {
  it("lets time pass without an action, and plays random ones", () => {
    const { turnBased: _, ...rules } = corridor;
    const live = defineGame({ ...rules, tickRate: 10 });
    const idle: Policy<Game> = { id: "idle", version: 1, play: () => () => [] };
    const { games } = playCorpus(live, { ...plan, seeds: [1, 7], policies: [idle, randomLegal] });
    assert.deepEqual(games.map(({ policy, outcome }) => `${policy} ${outcome}`).slice(0, 2), ["idle out-of-budget", "idle out-of-budget"]);
    assert.ok(games.slice(2).some(({ measures }) => measures.damage! > 0));
    // It walks on every other tick, so 3 of its 6 steps hurt. In the way of seed 2 each of them costs 2 HP.
    const strolled = playCorpus(live, { ...plan, seeds: [1, 2], policies: [stroller] }).games;
    assert.deepEqual(strolled.map(({ outcome, steps, measures }) => [outcome, steps, measures.damage]), [["won", 6, 3], ["lost", 6, 6]]);
    assert.equal(step(live, createWorld(live, { seed: 1, options: WAYS[1] }), []).world.tick, 1);
  });
});
