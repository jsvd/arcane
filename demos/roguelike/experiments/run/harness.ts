/**
 * Runs the experiment of ../skeleton-disengage.json within its limits. Every step is a line in a log, and all that
 * is known about the run is read from that log. So a run that was cut off can go on, and what it had used stays used.
 * The checks, scores and seeds are those of the brief. Nothing here changes them.
 */
import { estimateMean, type Estimate } from "../../../../runtime/testing/estimate.ts";
import { DEFAULT_ENEMY_RULES, type EnemyRules } from "../../roguelike.ts";
import { hardChecks, minimumThreat, preferences, runCorpus, type CheckResult } from "../evaluate.ts";
import { candidateProblems, revisionOf, type Experiment, type PolicyId } from "../experiment.ts";
import type { Trial } from "../trial.ts";

/** A proposal is two numbers and words. There is no field for a goal, a check or a file, so it cannot change one. */
export type Proposal = Readonly<{ id: string; rules: EnemyRules; reason: string; expects: string }>;
type PlaySet = "tuning" | "heldOut";
/** One trial, without what only the hard checks read. */
type Row = [PolicyId, Trial["outcome"], turns: number, damage: number, contactTurn: number | null, disengaged: 0 | 1, skeletonAlive: 0 | 1];

export type Effect = Estimate & Readonly<{ contactShare: number }>;
export type Result = Readonly<{
  checks: readonly CheckResult[];
  threat: ReturnType<typeof minimumThreat>;
  scores: ReturnType<typeof preferences>;
  /** Null for the baseline itself. */
  effect: Effect | null;
  /** Why it may not be ranked or recommended. Empty when it passed every hard check and minimum threat. */
  rejected: readonly string[];
}>;
export type Choice = Readonly<{ id: string | null; ranking: readonly { id: string; disengageShare: number }[] }>;
export type Conclusion = Readonly<{ recommendation: string | null; reasons: readonly string[] }>;

export type Entry =
  | Readonly<{ event: "open"; experiment: string; proposals: string; commit: string }>
  | Readonly<{ event: "start"; id: string; set: PlaySet; rules: EnemyRules; commit: string }>
  | Readonly<{ event: "seed"; seed: number; ms: number; digest: string; rows: readonly Row[] }>
  | Readonly<{ event: "end"; ms: number; result: Result }>
  | Readonly<{ event: "crash"; reason: string }>
  | Readonly<{ event: "refused"; id: string; problems: readonly string[] }>
  | Readonly<{ event: "unplayed"; id: string; reason: string }>
  | Readonly<{ event: "stop"; rule: string; reason: string }>
  | (Readonly<{ event: "choice" }> & Choice)
  | (Readonly<{ event: "conclusion" }> & Conclusion);

export type Run = {
  id: string; set: PlaySet; rules: EnemyRules; commit: string;
  /** `cut-off` when the log goes on, or stops, without saying how the run ended. */
  status: "cut-off" | "finished" | "crashed" | "stopped";
  trials: number; ms: number;
  seeds: Extract<Entry, { event: "seed" }>[];
  result: Result | null;
};

/** What a log says. `entries` are its lines in order. */
export function readLog(entries: readonly Entry[]) {
  const runs: Run[] = [];
  const all = <E extends Entry["event"]>(event: E) => entries.filter((entry): entry is Extract<Entry, { event: E }> => entry.event === event);
  for (const entry of entries) {
    const run = runs.at(-1)!;
    if (entry.event === "start") {
      const { id, set, rules, commit } = entry;
      runs.push({ id, set, rules, commit, status: "cut-off", trials: 0, ms: 0, seeds: [], result: null });
    } else if (entry.event === "seed") {
      run.seeds.push(entry);
      run.trials += entry.rows.length;
      run.ms += entry.ms;
    } else if (entry.event === "end") {
      run.status = "finished";
      run.ms += entry.ms;
      run.result = entry.result;
    } else if (entry.event === "crash") run.status = "crashed";
    else if (entry.event === "stop" && run?.status === "cut-off") run.status = "stopped";
  }
  return {
    runs, open: all("open")[0] ?? null, refused: all("refused"), unplayed: all("unplayed"), stop: all("stop")[0] ?? null,
    choice: all("choice")[0] ?? null, conclusion: all("conclusion")[0] ?? null,
    trials: runs.reduce((sum, { trials }) => sum + trials, 0),
    seconds: runs.reduce((sum, { ms }) => sum + ms, 0) / 1000,
  };
}
export type Log = ReturnType<typeof readLog>;

/** The trials of a run, with empty values for what a log leaves out. Threat and scores do not read those. */
const trialsOf = ({ seeds }: Run): Trial[] => seeds.flatMap(({ seed, rows }) =>
  rows.map(([policy, outcome, turns, damage, contactTurn, disengaged, skeletonAlive]) => ({
    seed, policy, outcome, turns, damage, contactTurn, disengaged: disengaged === 1, skeletonAlive: skeletonAlive === 1,
    inputs: [], final: "", problems: [],
  })));

const rowOf = ({ policy, outcome, turns, damage, contactTurn, disengaged, skeletonAlive }: Trial): Row =>
  [policy, outcome, turns, damage, contactTurn, disengaged ? 1 : 0, skeletonAlive ? 1 : 0];

/** Play the four trials of one seed. */
export function playSeed(experiment: Experiment, set: PlaySet, seed: number, rules: EnemyRules): Trial[] {
  return runCorpus({ ...experiment, seeds: { ...experiment.seeds, [set]: [seed] } }, set, rules);
}
export const digestOf = (trials: readonly Trial[]): string => revisionOf({ trials });

/** Why a proposal may not run. */
export function proposalProblems(experiment: Experiment, proposal: unknown, earlier: readonly Proposal[] = []): string[] {
  const { id, rules, reason, expects, ...others } = Object(proposal) as Record<string, unknown>;
  const same = earlier.find((other) => JSON.stringify([other.rules?.alertRadius, other.rules?.restEvery]) ===
    JSON.stringify([(rules as EnemyRules)?.alertRadius, (rules as EnemyRules)?.restEvery]));
  return [
    ...Object.keys(others).map((name) => `a proposal cannot change "${name}"`),
    ...(typeof id === "string" && id && typeof reason === "string" && reason && typeof expects === "string" && expects
      ? [] : ["a proposal needs an id, a reason and what it expects"]),
    ...(earlier.some((other) => other.id === id) ? [`the id "${id}" was used before`] : []),
    ...candidateProblems(experiment, rules),
    ...(same ? [`"${same.id}" has the same rules`] : []),
  ];
}

/** The registered comparison: the paired difference in disengaging, over the seeds with contact in both runs. */
export function effectOf(experiment: Experiment, baseline: readonly Trial[], candidate: readonly Trial[]): Effect {
  const runner = (trials: readonly Trial[]) => trials.filter(({ policy }) => policy === "break-away");
  const now = new Map(runner(candidate).map((trial) => [trial.seed, trial]));
  const pairs = runner(baseline).flatMap((was) => {
    const is = now.get(was.seed);
    return is ? [{ was, is }] : [];
  });
  const met = pairs.filter(({ was, is }) => was.contactTurn !== null && is.contactTurn !== null);
  const differences = met.map(({ was, is }) => Number(is.disengaged) - Number(was.disengaged));
  const estimate = estimateMean(differences, { seed: 53 });
  // The brief registers a percentile bootstrap. Drawn from equal values it gives that value at both ends, and the
  // engine's function gives no interval then. See "Deviations" in README.md
  const { value, n } = estimate;
  const interval = estimate.interval ?? (value !== null && n >= 10 ? [value, value] as const : null);
  return { value, n, interval, contactShare: pairs.length ? met.length / pairs.length : 0 };
}

const rejections = (checks: readonly CheckResult[], threat: Result["threat"]): string[] => [
  ...checks.filter(({ verdict }) => verdict !== "pass").map(({ id, verdict, failures }) =>
    verdict === "fail" ? `${id} fails ${failures.length} times: ${failures[0]}` : `check-without-cases: ${id}`),
  ...(threat.verdict === "pass" ? [] : threat.verdict === "inconclusive" ? ["no-baseline-threat"]
    : [`minimum threat: hits ${percent(threat.loiterHitShare!)} of the waiting heroes and keeps ${percent(threat.carelessDamageShare!)} of the damage`]),
];
const percent = (share: number): string => `${Math.round(share * 1000) / 10}%`;

/** The verdict on the held-out seeds, with the reasons of the brief. */
export function conclude({ preferences: { primary }, budget }: Experiment, id: string, { rejected, effect }: Result): Conclusion {
  const { value, interval, n, contactShare } = effect!;
  const reasons = [...rejected];
  if (contactShare < primary.minContactShare) reasons.push(`few-contacts: ${percent(contactShare)} of the seeds`);
  if (value === null || !interval || interval[0] <= 0 || value < primary.minEffect) {
    reasons.push(`weak-effect: ${value === null ? "no pairs" : percent(value)} over ${n} seeds, 95% interval ${interval?.map(percent).join(" to ") ?? "unknown"}`);
  }
  return reasons.length ? { recommendation: null, reasons } : { recommendation: id, reasons: [`every rule of the brief holds within ${budget.maxTrials} trials`] };
}

export type Tools = Readonly<{
  /** Adds a line to the log, before the next thing happens. */
  write(entry: Entry): void;
  now(): number;
  /** Files of the game, its tests, goals or contracts that are not as they were. */
  changedFiles(): readonly string[];
  /** The commit that the run is played at. */
  commit: string;
  play?: typeof playSeed;
  check?: typeof hardChecks;
}>;

/** The three stages. Each one goes on where the log ends, and none can be done twice. */
export function createHarness(experiment: Experiment, proposals: readonly Proposal[], log: readonly Entry[], tools: Tools) {
  const { write, now, changedFiles, commit, play = playSeed, check = hardChecks } = tools;
  const entries = [...log];
  const { budget, control } = experiment;
  const add = (entry: Entry): void => {
    entries.push(entry);
    write(entry);
  };
  const read = () => readLog(entries);
  const stop = (rule: string, reason: string): null => {
    add({ event: "stop", rule, reason });
    return null;
  };
  const isProposal = (id: string) => id !== "baseline" && id !== control.id;
  /** A refusal, a crash and an interrupted run each use one. A baseline or control that was cut off counts too. */
  const attempts = (): number => {
    const { runs, refused } = read();
    return refused.length + runs.filter(({ id, set, status }) => set === "tuning" && (isProposal(id) || status === "cut-off")).length;
  };
  const finished = (id: string, set: PlaySet) => read().runs.find((run) => run.id === id && run.set === set && run.status === "finished");

  /** Whether nothing may be played any more. The log says why. */
  function blocked(): boolean {
    if (read().stop) return true;
    const files = changedFiles();
    if (files.length) stop("revision", `These files are not as they were: ${files.join(", ")}`);
    else if (read().open?.experiment !== experiment.revision) stop("revision", `The log is for ${read().open?.experiment}, the brief is ${experiment.revision}`);
    else if (read().open?.proposals !== revisionOf({ proposals })) stop("revision", "The proposals changed after the run was opened");
    return read().stop !== null;
  }

  /** Play a run to its end, or return null when a limit, a crash or a changed file ends it. */
  function playRun(id: string, set: PlaySet, rules: EnemyRules): Run | null {
    if (blocked()) return null;
    add({ event: "start", id, set, rules, commit });
    const trials: Trial[] = [];
    for (const seed of experiment.seeds[set]) {
      const used = read();
      const perSeed = Object.keys(experiment.policies).length;
      if (used.trials + perSeed > budget.maxTrials) return stop("budget", `${budget.maxTrials} trials are used up`);
      if (used.seconds >= budget.maxSeconds) return stop("budget", `${budget.maxSeconds} seconds are used up`);
      const from = now();
      try {
        const played = play(experiment, set, seed, rules);
        trials.push(...played);
        const digest = digestOf(played);
        add({ event: "seed", seed, ms: now() - from, digest, rows: played.map(rowOf) });
      } catch (error) {
        add({ event: "crash", reason: `seed ${seed}: ${error instanceof Error ? error.message : String(error)}` });
        return null;
      }
    }
    const from = now();
    const base = finished("baseline", set);
    const baseline = base ? trialsOf(base) : trials;
    const checks = check(experiment, trials, rules).map((result) => ({ ...result, failures: result.failures.slice(0, 5) }));
    const threat = minimumThreat(experiment, baseline, trials);
    const effect = base ? effectOf(experiment, baseline, trials) : null;
    add({ event: "end", ms: now() - from, result: { checks, threat, scores: preferences(experiment, trials), effect, rejected: rejections(checks, threat) } });
    // Someone could have edited the game while it was played
    return blocked() ? null : finished(id, set)!;
  }

  /** The control has to look best and be rejected for its lack of threat alone. Otherwise the scores mean nothing. */
  function controlHolds(baseline: Result, passive: Result): boolean {
    const [was, is] = [baseline.scores, passive.scores];
    return passive.checks.every(({ verdict }) => verdict === "pass") && passive.threat.verdict === "fail" &&
      is.turnsToContact > was.turnsToContact && is.escapeShare > was.escapeShare && is.damage < was.damage &&
      (is.disengageShare ?? 0) >= (was.disengageShare ?? 0);
  }

  return {
    log: read, attempts,

    /** Baseline, control and every proposal on the tuning seeds. */
    tune(): void {
      if (blocked()) return;
      if (read().choice) throw new Error("The choice was made. Tuning is over");
      for (const [id, rules] of [["baseline", DEFAULT_ENEMY_RULES], [control.id, control.rules]] as const) {
        if (finished(id, "tuning")) continue;
        if (attempts() >= budget.maxAttempts) return void stop("attempts", `${id} was interrupted until no attempt was left`);
        if (!playRun(id, "tuning", rules)) return void (read().stop ?? stop("baseline-drift", `${id} did not finish`));
      }
      const [baseline, passive] = [finished("baseline", "tuning")!.result!, finished(control.id, "tuning")!.result!];
      if (baseline.rejected.length) return void stop("baseline-drift", `The baseline is rejected: ${baseline.rejected.join("; ")}`);
      if (!controlHolds(baseline, passive)) return void stop("baseline-drift", "The control does not behave as the brief expects");

      for (const [i, proposal] of proposals.entries()) {
        const { runs, refused, unplayed } = read();
        if ([...runs, ...refused, ...unplayed].some(({ id }) => id === proposal.id)) continue;
        if (attempts() >= budget.maxAttempts) {
          add({ event: "unplayed", id: proposal.id, reason: `${budget.maxAttempts} attempts are used up` });
          continue;
        }
        const problems = proposalProblems(experiment, proposal, proposals.slice(0, i));
        if (problems.length) add({ event: "refused", id: proposal.id, problems });
        else if (!playRun(proposal.id, "tuning", proposal.rules) && read().stop) return;
      }
    },

    /** Rank what passed. The highest disengage share wins, and on a tie the earlier attempt. */
    choose(): Choice | null {
      if (blocked()) {
        const { stop: ending, conclusion } = read();
        if (!conclusion) add({ event: "conclusion", recommendation: null, reasons: [`stopped, ${ending!.rule}: ${ending!.reason}`] });
        return null;
      }
      const { runs, choice, refused, unplayed } = read();
      if (choice) return choice;
      const seen = [...runs, ...refused, ...unplayed];
      if (!proposals.every(({ id }) => seen.some((each) => each.id === id))) throw new Error("Not every proposal was tried. Run tune first");
      const ranking = runs
        .filter(({ id, set, status, result }) => isProposal(id) && set === "tuning" && status === "finished" && !result!.rejected.length)
        .map(({ id, result }) => ({ id, disengageShare: result!.scores.disengageShare ?? 0 }))
        .sort((a, b) => b.disengageShare - a.disengageShare);
      const made: Choice = { id: ranking[0]?.id ?? null, ranking };
      add({ event: "choice", ...made });
      if (made.id === null) add({ event: "conclusion", recommendation: null, reasons: ["no candidate passed the hard checks and minimum threat"] });
      return made;
    },

    /** The one look at the held-out seeds. If it was cut off, there is no second one. */
    holdOut(): Conclusion | null {
      const { choice, conclusion, runs } = read();
      if (conclusion) return conclusion;
      if (!choice) throw new Error("There is no choice yet. Run choose first");
      const end = (made: Conclusion): Conclusion => {
        add({ event: "conclusion", ...made });
        return made;
      };
      const unfinished = (what: string): Conclusion => {
        const { stop: ending } = read();
        return end({ recommendation: null, reasons: [ending ? `stopped, ${ending.rule}: ${ending.reason}` : `out-of-budget: ${what}`] });
      };
      if (runs.some(({ set }) => set === "heldOut")) return unfinished("the held-out evaluation was interrupted, and it runs only once");
      const { id, rules } = runs.find((run) => run.id === choice.id)!;
      if (!playRun("baseline", "heldOut", DEFAULT_ENEMY_RULES)) return unfinished("the baseline crashed");
      const run = playRun(id, "heldOut", rules);
      return run ? end(conclude(experiment, id, run.result!)) : unfinished("the candidate crashed");
    },
  };
}
