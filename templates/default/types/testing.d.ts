// Arcane Engine — Testing Module Declarations
// Generated from runtime source. Do not edit manually.
// Regenerate with: ./scripts/generate-declarations.sh
//
// Import from: @arcane/runtime/testing

declare module "@arcane/runtime/testing" {
  import type { ActionOf } from "@arcane/runtime/sim";
  import type { AnyGame } from "@arcane/runtime/sim";
  import type { AudioCommand } from "@arcane/runtime/host";
  import type { Box } from "@arcane/runtime/spatial";
  import type { Explanation } from "@arcane/runtime/sim";
  import type { FrameInput } from "@arcane/runtime/host";
  import type { InputOverride } from "@arcane/runtime/rendering";
  import type { Lighting } from "@arcane/runtime/host";
  import type { Mist } from "@arcane/runtime/host";
  import type { NewWorld } from "@arcane/runtime/sim";
  import type { Recorder } from "@arcane/runtime/sim";
  import type { RecorderOptions } from "@arcane/runtime/sim";
  import type { Recording } from "@arcane/runtime/sim";
  import type { Rng } from "@arcane/runtime/state";
  import type { SdfShape } from "@arcane/runtime/host";
  import type { StartOf } from "@arcane/runtime/sim";
  import type { StateOf } from "@arcane/runtime/sim";
  import type { StepResult } from "@arcane/runtime/sim";
  import type { World } from "@arcane/runtime/sim";
  /** A comparison of two branches as short text. */
  export declare function branchesText(comparison: BranchComparison): string;

  /** Numbers and names that a set of rules is made from, as plain JSON. */
  export type RuleOptions = Readonly<Record<string, unknown>>;
  /** The rules of one branch. */
  export type BranchRules<G extends AnyGame> = Readonly<{
      /** Name of the branch. The other one needs another name. */
      name: string;
      /**
       * The game with these rules. Give rules that play differently another `id` or `revision`, so that a
       * recording of one is refused by the other.
       */
      game: G;
      /** What the game was made from. A manifest keeps them, so that another process can make it again. */
      options?: RuleOptions;
  }>;
  /** The same actions for both branches, whatever happens. */
  export type FixedInputs<G extends AnyGame> = Readonly<{
      /** The actions of each tick. */
      inputs: readonly (readonly ActionOf<G>[])[];
      /**
       * What a branch does when its rules refuse an action. Default: `"stop"`.
       *
       * - `"stop"` - It ends before that tick.
       * - `"skip"` - The action is left out, and the next ones still run.
       * - A policy - It ends before that tick, and the policy plays on from there.
       */
      refused?: "stop" | "skip" | Policy<G>;
  }>;
  /** What to compare. */
  export type BranchPlan<G extends AnyGame> = Readonly<{
      /** The tick of the parent where both branches start. */
      tick: number;
      branches: readonly [BranchRules<G>, BranchRules<G>];
      /** The same inputs for both, or a policy that looks at the state of its own branch and may act differently. */
      play: FixedInputs<G> | Readonly<{
          policy: Policy<G>;
      }>;
      /** Steps that a policy may play. Default: 200. */
      maxSteps?: number;
      /** Say when a game is over. A policy stops there. Fixed inputs go on, and the rules refuse them or not. */
      ended?(state: StateOf<G>): "won" | "lost" | null;
      /** The field to explain at the first difference, such as `state.hero.hp`. Default: the first one that differs. */
      field?: string;
  }>;
  /** A fixed input that the rules of a branch did not allow. */
  export type RefusedInput<G extends AnyGame = AnyGame> = Readonly<{
      /** The tick it was meant for. */
      tick: number;
      action: ActionOf<G>;
      reason: string;
      /** What the plan said to do: `"stop"`, `"skip"` or the policy that played on, such as `"cautious v1"`. */
      then: string;
  }>;
  /** How one branch went. */
  export type PlayedBranch<G extends AnyGame = AnyGame> = Readonly<{
      name: string;
      options: RuleOptions;
      /** From the shared tick to the end of the branch. It names the rules, and `replay` plays it with them. */
      recording: Recording<G>;
      refused: readonly RefusedInput<G>[];
      /** As in a corpus. `"stopped"`: at a refused input. `"played"`: every input was used, and the game goes on. */
      outcome: Outcome | "stopped" | "played";
      /** Why, for `"stuck"`, `"stopped"` and `"crash"`. */
      reason?: string;
      /** Every invariant, checked after each step of the branch. */
      contracts: VerificationReport;
  }>;
  /** The first tick after which the two branches are not in the same world. */
  export type BranchDifference = Readonly<{
      tick: number;
      /** Each field that differs, with its value in the first branch and in the second. Empty when one branch had already ended. */
      fields: readonly Readonly<{
          path: string;
          values: readonly [unknown, unknown];
      }>[];
      /** The name of a branch that ended before this tick while the other went on, or null. */
      ended: string | null;
  }>;
  /** Two branches from one world, side by side. Plain data. */
  export type BranchComparison<G extends AnyGame = AnyGame> = Readonly<{
      /** The shared start, with a hash of its world. */
      from: Readonly<{
          tick: number;
          world: string;
      }>;
      /** `"fixed"`: both got the same inputs. `"policy"`: each one was played by the policy, which may choose differently. */
      play: Readonly<{
          kind: "fixed";
          ticks: number;
          refused: string;
      } | {
          kind: "policy";
          policy: string;
      }>;
      branches: readonly [PlayedBranch<G>, PlayedBranch<G>];
      /** Null when both played the same to the end. */
      first: BranchDifference | null;
      /** Why the field has its value in each branch at the first difference, or null where that cannot be told. */
      explanations: readonly [Explanation | null, Explanation | null];
      /** Ticks with other actions. Null: that branch did not play this tick. */
      changedActions: readonly Readonly<{
          tick: number;
          actions: readonly [readonly unknown[] | null, readonly unknown[] | null];
      }>[];
      /**
       * The first branch played a second time and compared with itself. Not null: the same rules do not play the same
       * twice, so the differences above may not come from the rules.
       */
      control: BranchDifference | null;
  }>;
  /**
   * Play two sets of rules from the same tick of a recording, and find out where they part. The parent recording
   * does not change, and nothing is drawn, played or saved.
   *
   * With fixed inputs, both branches get the same actions, so only the rules can make a difference. An action that
   * one of them refuses is reported with its reason, and the plan says how that branch goes on. With a policy, each
   * branch is played by a player that reacts to it, so later differences come from the rules and from other choices.
   *
   * The first branch is played twice, as a `control`.
   *
   * @throws Error if the tick cannot be reached, as in {@link fork}, or if both branches have the same name.
   *
   * @example
   * const { first, explanations } = compareBranches(skirmish, recorder.recording(), {
   *   tick: 4,
   *   branches: [{ name: "now", game: skirmish }, { name: "armor", game: armored }],
   *   play: { inputs: recorder.recording().ticks.slice(4) },
   * });
   * first?.fields[0]; // { path: "state.goblin.hp", values: [1, 2] }
   */
  export declare function compareBranches<G extends AnyGame>(parent: G, recording: Recording<G>, plan: BranchPlan<G>): BranchComparison<G>;
  /**
   * Go on from a tick of a branch, with its rules. The recorder holds the branch from the shared tick on, so
   * `explainChange` can still say how it got there.
   *
   * @throws Error in the same cases as {@link seek}.
   */
  export declare function resumeBranch<G extends AnyGame>(game: G, recording: Recording<G>, tick: number): Recorder<G>;
  /** One branch as a file, for another process. It has everything but the code of the rules. */
  export type BranchManifest = Readonly<{
      format: "arcane.branch";
      version: 1;
      name: string;
      engine: Readonly<{
          version: string;
      }>;
      game: Readonly<{
          id: string;
          revision: number;
      }>;
      /** What the rules are made from. */
      options: RuleOptions;
      /** How the actions were chosen. The recording has the ones that ran. */
      play: BranchComparison["play"];
      refused: readonly RefusedInput[];
      outcome: PlayedBranch["outcome"];
      /** The other branch, and where the two part. Null: nowhere. */
      other: string;
      first: Readonly<{
          tick: number;
          field: string | null;
      }> | null;
      /** The text of `encodeRecording` as JSON. It starts with the shared world and has a hash for every tick. */
      recording: unknown;
  }>;
  /** Write both branches as plain data, each for a file of its own. {@link replayBranches} plays them again. */
  export declare function branchManifests(comparison: BranchComparison): readonly [BranchManifest, BranchManifest];
  /**
   * Play two manifests again and check that every tick and the place where they part are the same.
   *
   * @param make - Makes the rules of a branch from its options.
   * @returns Where the branches part, or null if they are the same.
   * @throws Error if a file is damaged or belongs to another comparison, if the rules changed, or if the branches part elsewhere.
   *
   * @example
   * const [a, b] = files.map((file) => JSON.parse(readFileSync(file, "utf8")));
   * replayBranches(encounterWith, [a, b]);
   */
  export declare function replayBranches<G extends AnyGame>(make: (options: any) => G, manifests: readonly [BranchManifest, BranchManifest]): BranchDifference | null;

  /** How one policy did on a corpus. */
  export type PolicySummary = Readonly<{
      policy: string;
      version: number;
      /** All games, blocked levels and crashes included. */
      games: number;
      outcomes: Readonly<Record<Outcome, number>>;
      /** Games won as a share of all games. */
      completion: Estimate;
      /** Steps of the games that were won. */
      stepsToWin: Estimate;
      /** The mean of each number that `measure` gave, over the games where it applies. */
      measures: Readonly<Record<string, Estimate>>;
      /** How often each reason was given, for outcomes that have one. */
      reasons: Readonly<Record<string, number>>;
  }>;
  /** One seed, played by the same policy in two versions of a game. */
  export type Pair = Readonly<{
      seed: number;
      before: number;
      after: number;
  }>;
  /** The mean of the paired differences, after minus before, and the pair with the largest one. */
  export type Change = Estimate & Readonly<{
      outlier: Pair | null;
  }>;
  /** What changed for one policy between two corpora. */
  export type PolicyComparison = Readonly<{
      policy: string;
      version: number;
      /** Seeds played in both. */
      pairs: number;
      /** Seeds by how they ended before and after, for example `"lost to won": 5`. */
      outcomes: Readonly<Record<string, number>>;
      wonOnlyBefore: readonly number[];
      wonOnlyAfter: readonly number[];
      /** The change in the share of games won. */
      completion: Estimate;
      /** Over the seeds won in both. */
      stepsToWin: Change;
      /** For each number, over the seeds where it applies in both. */
      measures: Readonly<Record<string, Change>>;
  }>;
  /** Two versions of a game, compared on the same seeds. */
  export type CorpusComparison = Readonly<{
      before: Pick<CorpusReport, "game" | "engine">;
      after: Pick<CorpusReport, "game" | "engine">;
      policies: readonly PolicyComparison[];
  }>;
  /** Work out rates and means for each policy. See {@link estimateShare} and {@link estimateMean} for the intervals. */
  export declare function summarizeCorpus(report: CorpusReport): readonly PolicySummary[];
  /**
   * Compare two versions of a game seed by seed. Both corpora must have the same seeds, starts,
   * policies and budget. The interval of a difference is about the seeds: what another sample of them
   * could have given. It says nothing about players. There is one interval for each number, so with
   * many of them expect some to miss.
   *
   * @throws Error if the corpora were not played with the same plan.
   */
  export declare function compareCorpora(before: CorpusReport, after: CorpusReport): CorpusComparison;
  /** A report as short text. */
  export declare function corpusText(report: CorpusReport): string;
  /** A comparison as short text. */
  export declare function comparisonText({ before, after, policies }: CorpusComparison): string;

  /** A scripted player. It knows only what `play` gives it, so that the same seed plays the same game. */
  export type Policy<G extends AnyGame> = Readonly<{
      id: string;
      /** Raise it when the policy chooses differently, so that older results are not compared with new ones. */
      version: number;
      /**
       * Start one game and return the function that plays it. Whatever the policy remembers belongs in
       * here, because games are played in any order. Draw only from `rng`.
       *
       * The returned function gives the actions of the next step, or null when it does not know how to go on.
       */
      play(rng: Rng, game: AnyGame): (state: StateOf<G>) => readonly ActionOf<G>[] | null;
  }>;
  /**
   * How one game went.
   *
   * - `"won"`, `"lost"` - What `ended` said.
   * - `"stuck"` - The policy had no move, threw, or in a turn-based game had every action refused.
   * - `"unreachable"` - `unreachable` showed that the start cannot be won. No policy played it.
   * - `"crash"` - A rule threw, or a `checked` game broke an invariant.
   * - `"out-of-budget"` - Still going after `maxSteps`. That can be a slow policy or one that walks in circles.
   */
  export type Outcome = "won" | "lost" | "stuck" | "unreachable" | "crash" | "out-of-budget";
  /** Which games to play and how to judge them. */
  export type CorpusPlan<G extends AnyGame> = Readonly<{
      /** Every policy plays every seed once. */
      seeds: readonly number[];
      policies: readonly Policy<G>[];
      /** The step budget of one game. There is no time limit, because results would depend on the machine. */
      maxSteps: number;
      /** How the game of a seed starts. Default: `{ seed }`. */
      start?(seed: number): NewWorld<G>;
      /** Say when a game is over. */
      ended(state: StateOf<G>): "won" | "lost" | null;
      /** Look at a first state. Return why the game cannot be won from there, or null. Return a reason only if it is certain. */
      unreachable?(state: StateOf<G>): string | null;
      /**
       * Numbers to compare, such as damage taken, from all states of a game in order. Null means that a
       * number does not apply to this game. It is not called for `"unreachable"` and `"crash"`.
       */
      measure?(states: readonly StateOf<G>[]): Readonly<Record<string, number | null>>;
  }>;
  /** The game that one policy played on one seed. */
  export type CorpusGame = Readonly<{
      seed: number;
      policy: string;
      outcome: Outcome;
      /** Why, for `"stuck"`, `"unreachable"` and `"crash"`. */
      reason?: string;
      /** Steps played. */
      steps: number;
      /** What `measure` returned. Empty for `"unreachable"` and `"crash"`. */
      measures: Readonly<Record<string, number | null>>;
      /** A hash of the last world. Missing if nothing was played. */
      hash?: string;
  }>;
  /** Every game of a corpus as plain data, for `JSON.stringify`. Sorted by policy and seed. */
  export type CorpusReport = Readonly<{
      format: "arcane.corpus";
      /** Version of this format. */
      version: 1;
      game: Readonly<{
          id: string;
          revision: number;
      }>;
      engine: Readonly<{
          version: string;
      }>;
      policies: readonly Readonly<{
          id: string;
          version: number;
      }>[];
      maxSteps: number;
      /** How the game of each seed started. Every policy got the same start. */
      starts: readonly Readonly<{
          seed: number;
          start: NewWorld<AnyGame>;
      }>[];
      games: readonly CorpusGame[];
  }>;
  /** One game of a corpus, to look at or to keep. */
  export type PlayedGame<G extends AnyGame> = Readonly<{
      outcome: Outcome;
      reason?: string;
      /** The game up to its last complete step. `replay` plays it. */
      recording: Recording<G>;
      /** The actions of the step that crashed. To save the crash, give `[...recording.ticks, crashedOn]` to `checkExample`. */
      crashedOn?: readonly ActionOf<G>[];
  }>;
  /** Random legal actions: one per step in a turn-based game, otherwise up to two. */
  export declare const randomLegal: Policy<any>;
  /**
   * Play every policy on every seed and note how each game went. The rules are run by `step`, as in
   * the live game. The same plan gives the same report, whatever the order of its seeds. So a large
   * corpus can be split by seed, played in parallel and joined with {@link mergeCorpora}.
   *
   * @throws Error if a seed or a policy is listed twice, or if a function of the plan throws.
   *
   * @example
   * const report = playCorpus(skirmish, {
   *   seeds: [1, 2, 3, 4, 5, 6, 7, 8], policies: [randomLegal, headsOn], maxSteps: 200,
   *   ended: ({ hero, goblin }) => (goblin.hp <= 0 ? "won" : hero.hp <= 0 ? "lost" : null),
   *   measure: (states) => ({ damage: states[0].hero.hp - states.at(-1)!.hero.hp }),
   * });
   * console.log(corpusText(report));
   */
  export declare function playCorpus<G extends AnyGame>(game: G, plan: CorpusPlan<G>): CorpusReport;
  /**
   * Play one game of a corpus again and record it, for example an outlier that a comparison names.
   *
   * @example
   * const { recording } = recordGame(skirmish, plan, "heads-on", 7);
   * replay(skirmish, decodeRecording(encodeRecording(recording)));
   */
  export declare function recordGame<G extends AnyGame>(game: G, plan: CorpusPlan<G>, policy: string, seed: number): PlayedGame<G>;
  /**
   * Join reports about different seeds, such as those of several workers. The result is the report
   * that one call of {@link playCorpus} with all the seeds gives.
   *
   * @throws Error if the parts differ in more than their seeds, or share a seed.
   */
  export declare function mergeCorpora(parts: readonly CorpusReport[]): CorpusReport;

  /**
   * Live debug session — input injection + frame probes + analysis.
   *
   * Provides programmatic input injection into a live game loop and
   * per-frame probe sampling with analysis helpers.
   *
   * @example
   * const debug = createDebugSession();
   * debug.probe("camera", () => { const c = getCamera(); return { x: c.x, y: c.y }; });
   *
   * debug.run(debugScript()
   *   .holdKey("d", 60)
   *   .release()
   *   .measure("post-stop", 180, "camera")
   *   .onComplete((s) => {
   *     const cam = s.getMeasurement("post-stop", "camera");
   *     console.log(`Jumps: ${detectJumps(cam, 0.5).length}`);
   *   })
   *   .build());
   */
  /** A named per-frame sampler that captures a value each frame. */
  export interface Probe<T = any> {
      name: string;
      sampler: () => T;
      history: T[];
  }
  /** A single step in a debug script. */
  export type DebugStep = {
      type: "inject";
      override: InputOverride;
  } | {
      type: "wait";
      frames: number;
  } | {
      type: "measure";
      label: string;
      frames: number;
      probeName?: string;
  } | {
      type: "log";
      message: string;
  } | {
      type: "callback";
      fn: (session: DebugSession) => void;
  };
  /** A complete debug script: ordered steps + completion callback. */
  export interface DebugScript {
      steps: DebugStep[];
      onComplete?: (session: DebugSession) => void;
  }
  /** A detected position jump between consecutive frames. */
  export interface Jump {
      frame: number;
      distance: number;
      dx: number;
      dy: number;
  }
  /** Live debug session with frame probes and scripted input injection. */
  export interface DebugSession {
      /** Register a per-frame probe sampler. */
      probe<T>(name: string, sampler: () => T): void;
      /** Get full history for a named probe. */
      getHistory<T = any>(name: string): T[];
      /** Get the probe slice captured during a measurement window. */
      getMeasurement<T = any>(label: string, probeName: string): T[];
      /** Start executing a debug script. */
      run(script: DebugScript): void;
      /** Advance one frame: sample probes, advance script. Call from onFrame. */
      update(): void;
      /** Whether a script is currently running. */
      readonly running: boolean;
      /** Current frame count since session creation. */
      readonly frame: number;
  }
  /**
   * Create a new debug session.
   */
  export declare function createDebugSession(): DebugSession;
  /** Fluent builder for debug scripts. */
  export interface DebugScriptBuilder {
      /** Hold a key for N frames (injects keysDown + keysPressed on first frame, then keysDown only). */
      holdKey(key: string, frames: number): DebugScriptBuilder;
      /** Hold multiple keys for N frames. */
      holdKeys(keys: string[], frames: number): DebugScriptBuilder;
      /** Press a key for exactly 1 frame (keysDown + keysPressed), then release. */
      pressKey(key: string): DebugScriptBuilder;
      /** Click at a screen position (MouseLeft press for 1 frame, then release). */
      click(x: number, y: number): DebugScriptBuilder;
      /** Clear all input overrides. */
      release(): DebugScriptBuilder;
      /** Wait N frames with no input changes. */
      wait(frames: number): DebugScriptBuilder;
      /** Wait N frames while recording a measurement window for a probe. */
      measure(label: string, frames: number, probeName?: string): DebugScriptBuilder;
      /** Log a message (advances immediately). */
      log(message: string): DebugScriptBuilder;
      /** Register a completion callback. */
      onComplete(fn: (session: DebugSession) => void): DebugScriptBuilder;
      /** Build the final DebugScript. */
      build(): DebugScript;
  }
  /**
   * Create a debug script builder with a fluent DSL.
   */
  export declare function debugScript(): DebugScriptBuilder;
  /**
   * Detect frame-to-frame position jumps in a series of {x, y} samples.
   * Returns all jumps where distance exceeds the threshold.
   */
  export declare function detectJumps(samples: readonly {
      x: number;
      y: number;
  }[], threshold: number): Jump[];
  /**
   * Maximum distance any sample drifted from the first sample.
   */
  export declare function maxDrift(samples: readonly {
      x: number;
      y: number;
  }[]): number;
  /**
   * Check if all samples remain within threshold distance of the first sample.
   */
  export declare function isStable(samples: readonly {
      x: number;
      y: number;
  }[], threshold: number): boolean;

  /** A number worked out from a sample, and how far it can be trusted. */
  export type Estimate = Readonly<{
      /** The share or mean in the sample. Null without cases. */
      value: number | null;
      /** The 95% interval. Null when the sample cannot give one: no cases, or for a mean fewer than ten or all the same. */
      interval: readonly [low: number, high: number] | null;
      /** Cases in the sample. */
      n: number;
  }>;
  /**
   * A share of cases, such as games won, with the 95% Wilson score interval. The interval stays
   * inside 0 to 1, and is not empty when all cases agree.
   *
   * @example
   * estimateShare(8, 10); // { value: 0.8, interval: [0.49, 0.94], n: 10 }, rounded
   */
  export declare function estimateShare(count: number, n: number): Estimate;
  /**
   * A mean with a 95% percentile bootstrap interval: the sample is drawn again with replacement many
   * times, and the interval holds the middle 95% of the means. It makes no assumption about the shape
   * of the values. A few cases show too little of the spread, so with fewer than 10 there is no
   * interval, and with fewer than about 20 it is rather too narrow.
   *
   * For a paired comparison, give it the difference of each pair.
   *
   * @param options.resamples - Default: 10,000.
   * @param options.seed - Seed of the draws. Default: 1. The same values in the same order give the same interval.
   *
   * @example
   * estimateMean(pairs.map(({ before, after }) => after.damage - before.damage));
   */
  export declare function estimateMean(values: readonly number[], options?: Readonly<{
      resamples?: number;
      seed?: number;
  }>): Estimate;

  type Steps<G> = readonly (readonly ActionOf<G>[])[];
  /** Options for {@link checkReachableStates}: how the game starts, what to look for and how far to go. */
  export type ReachableStatesOptions<G> = StartOf<G> & Readonly<{
      /**
       * Return true where the game has ended as it should. The report then says whether the goal can be
       * reached, and whether it can still be reached from every state. If a defeat is a proper end too,
       * count it as one here, or every lost game is reported as a dead end.
       */
      goal?(state: StateOf<G>): boolean;
      /**
       * What can happen in one step, as in `findActions`. Default: each action that the arguments and
       * `choices` allow, alone, and in a real-time game also no action. Two keys held together need moves.
       */
      moves?: Steps<G>;
      /** Longest game, in steps. Default: no limit. */
      maxSteps?: number;
      /** Distinct states to find before stopping. Default: 10,000. Memory grows with it times the size of a state. */
      maxStates?: number;
      /** Stop after this many milliseconds. It is checked between steps. Default: no limit. */
      timeLimitMs?: number;
  }>;
  /**
   * Visit every state that a game can get to from one start, shortest way first, and check every
   * invariant on the way. Refused actions are tried too. With a `goal`, find out whether it can be
   * reached and whether any state has no way there, such as a key puzzle after the only key is spent.
   *
   * It is only an answer for the whole game when `explored.frontier` is 0. A search that ran into
   * `maxStates` or `timeLimitMs` reports `"unknown"` for everything it found no counterexample to.
   * With `maxSteps`, invariants can pass for games of that length, but the goal stays `"unknown"`.
   * A game whose state counts turns or keeps a log never comes back to an old state, so it has no end.
   *
   * Counterexamples are shortest games. Random draws are those of the given seed.
   *
   * @example
   * assertPassed(checkReachableStates(puzzle, { seed: 1, options: { chest: "key" }, goal: (s) => s.escaped }));
   */
  export declare function checkReachableStates<G extends AnyGame>(game: G, options: ReachableStatesOptions<G>): VerificationReport;
  export {};

  /** One saved run. */
  export type FailureTrace = Readonly<{
      /** What the invariant said when the run was saved. */
      reason: string;
      /** The actions of each step. The last step is the one that broke the invariant, refused actions included. */
      steps: readonly (readonly unknown[])[];
      /** A hash of the first world, then of the world after each step. A step that threw has none. */
      hashes: readonly string[];
  }>;
  /** A failure of one invariant, saved so that it can be played again. See `docs/simulation.md`. */
  export type Failure = Readonly<{
      format: "arcane.failure";
      version: 1;
      /** `"fails"` for a known defect, `"passes"` for a fixed one that must not come back. */
      expect: "fails" | "passes";
      /** For people. Nothing reads it. */
      note: string;
      /** `module` is a path from the project root and `export` the name of the game in it. */
      game: Readonly<{
          module: string;
          export: string;
          id: string;
          revision: number;
          tickRate?: number;
      }>;
      engine: Readonly<{
          version: string;
      }>;
      /** The `code` is the kind of failure. Without one, each trace must fail with exactly its reason. */
      invariant: Readonly<{
          id: string;
          revision: number;
          code?: string;
      }>;
      start: StartOf<AnyGame>;
      original: FailureTrace;
      shortened: FailureTrace;
  }>;
  /** Write a failure as readable JSON. */
  export declare function encodeFailure(failure: Failure): string;
  /**
   * Read a failure file.
   *
   * @throws Error if the text is damaged or has another format or version.
   */
  export declare function decodeFailure(text: string): Failure;
  /**
   * Play both traces of a failure and check them against `expect`. Returns one line that says what
   * was found.
   *
   * @throws Error if the game, its revision, the invariant or an action is not the saved one, if a
   *   saved world differs, or if the outcome is not the expected one. Any other error of the rules
   *   is never taken for the saved failure.
   *
   * @example
   * import saved from "./failures/goblin-hp.json" with { type: "json" };
   * replayFailure(skirmish, decodeFailure(JSON.stringify(saved)));
   */
  export declare function replayFailure(game: AnyGame, failure: Failure): string;
  /**
   * Change what a saved failure expects, after a fix or a deliberate rule change. The same inputs
   * are played on the current rules, and the revisions and hashes are taken from that. The file must
   * name the same game.
   *
   * @throws Error if the inputs can no longer be played or the game does not do what `expect` says.
   *
   * @example
   * // The bug is fixed. From now on it must stay fixed.
   * const fixed = updateFailure(skirmish, decodeFailure(text), "passes");
   */
  export declare function updateFailure(game: AnyGame, failure: Failure, expect: Failure["expect"]): Failure;
  /**
   * Save what a check found, as the original run and the shortened one. The failure expects `"fails"`.
   *
   * @param result - A failed result of `checkRandomPlay`, `checkExample` or `checkReachableStates`. A file
   *   cannot hold a goal, so write a dead end as an invariant first.
   * @param source - Where the checked game is exported from, and a note for people.
   *
   * @throws Error if there is no counterexample, if it does not repeat, or if shortening changed
   *   the reason and the invariant gives no code to show that it is the same failure.
   *
   * @example
   * const result = checkRandomPlay(skirmish, { seed: 1 }).results.find(({ verdict }) => verdict === "failed")!;
   * const text = encodeFailure(createFailure(skirmish, result,
   *   { module: "src/game.ts", export: "skirmish", note: "The last hit goes below zero" }));
   */
  export declare function createFailure(game: AnyGame, result: VerificationResult, source: Readonly<{
      module: string;
      export: string;
      note?: string;
  }>): Failure;

  /** Where something was drawn. */
  export type DrawnIn = {
      /** True if it is in viewport pixels, unlit and on top of the world. */
      screenSpace: boolean;
      /** The render target it went into, or null for the window. */
      target: number | null;
      /** The mask that limits it. Undefined without one. */
      mask?: DrawnMask;
  };
  /** One call of `withMask()`. Everything that it limits refers to the same object. */
  export type DrawnMask = {
      inverted: boolean;
      /** What makes the area. */
      sprites: DrawnSprite[];
      meshes: DrawnMesh[];
      shapes: DrawnShape[];
      /** The mask that this one is nested in. */
      within?: DrawnMask;
  };
  /** One textured quad: a sprite, a glyph, a tile or a part of a UI widget. */
  export type DrawnSprite = DrawnIn & {
      textureId: number;
      /** What `drawSprite()` or a widget got as its color, times its tint, or the color of a solid texture. 0.0-1.0. Undefined for images. */
      color?: {
          r: number;
          g: number;
          b: number;
          a: number;
      };
      x: number;
      y: number;
      w: number;
      h: number;
      layer: number;
      /** Undefined without one. */
      depth?: number;
      uv: {
          x: number;
          y: number;
          w: number;
          h: number;
      };
      tint: {
          r: number;
          g: number;
          b: number;
          a: number;
      };
      rotation: number;
      originX: number;
      originY: number;
      flipX: boolean;
      flipY: boolean;
      opacity: number;
      blendMode: "alpha" | "additive" | "multiply" | "screen";
      shaderId: number;
      /** What the shader reads in this sprite, four numbers for each slot. Undefined without a shader. */
      shaderParams?: readonly (readonly number[])[];
      /** 0 without a material. */
      materialId: number;
      /** The channels of the material, as texture IDs or 0. Undefined without a material. */
      material?: {
          normal: number;
          emissive: number;
          emissiveIntensity: number;
      };
      /** Where it is in space. Undefined without a place. */
      inSpace?: Box & {
          upright: boolean;
      };
  };
  /** One mesh of `drawMesh()`, where it ended up: turned, scaled, mirrored and deformed. */
  export type DrawnMesh = Omit<DrawnSprite, "w" | "h" | "uv" | "originX" | "originY" | "flipX" | "flipY" | "inSpace"> & {
      /** The same mesh has the same ID in every frame. */
      meshId: number;
      /** Below 0 if the mesh is mirrored. */
      scaleX: number;
      scaleY: number;
      /** Whether the draw brought positions of its own. A mesh at rest does not. */
      deformed: boolean;
      /** Where each vertex is, in the units of `x` and `y`. */
      vertices: [number, number][];
      /** Red, green, blue and alpha of each vertex. Undefined without `colors`. */
      colors?: [number, number, number, number][];
      /** Three vertices for each triangle that is drawn. */
      triangles: [number, number, number][];
  };
  /** One triangle, one line with a thickness, or one ellipse. A circle is an ellipse too, and other shapes are made of triangles. */
  export type DrawnShape = DrawnIn & {
      type: "triangle" | "line" | "ellipse";
      /** Three corners, two ends, or the middle of an ellipse. */
      points: [number, number][];
      /** Of an ellipse, to the side and up. Undefined for others. */
      radii?: [number, number];
      /** 0 for all but lines. */
      thickness: number;
      color: {
          r: number;
          g: number;
          b: number;
          a: number;
      };
      layer: number;
  };
  /** One drawn text. Its glyphs are also in the frame's sprites. Characters that the font lacks are missing. */
  export type DrawnText = DrawnIn & {
      content: string;
      x: number;
      y: number;
      scale: number;
      layer: number;
  };
  /**
   * One frame as the host received it. Lists are in submission order: render targets, then the world,
   * then screen space. In each of them, masked draws come last. Within each of them, layers decide what covers what.
   */
  export type RecordedFrame = {
      sprites: DrawnSprite[];
      meshes: DrawnMesh[];
      shapes: DrawnShape[];
      texts: DrawnText[];
      sdf: (SdfShape & DrawnIn)[];
      camera: {
          x: number;
          y: number;
          zoom: number;
      };
      background: {
          r: number;
          g: number;
          b: number;
      };
      lighting: Lighting;
      /** Writes to post-processing effects, in order. */
      effectParams: DrawnParam[];
      audio: readonly AudioCommand[];
      /** What `drawMist()` asked for, packed for the shaders. Undefined without mist. */
      mist?: Mist;
  };
  /** One parameter write. `id` is the effect. */
  export type DrawnParam = {
      id: number;
      slot: number;
      values: number[];
  };
  /**
   * Run drawing code and return the frame it makes. What was drawn before the call is not in it.
   *
   * @example
   * const frame = recordFrame(() => drawSprite({ textureId: hero, x: 10, y: 20, w: 16, h: 16 }));
   * assertSpriteDrawn(frame, { x: 10, y: 20 });
   */
  export declare function recordFrame(draw: () => void): RecordedFrame;
  /**
   * The file of a sound, as the game loaded it, for the `sound` of a `play` in {@link RecordedFrame.audio}.
   *
   * @example
   * const [played] = recordFrame(() => forgeSounds.play("hammer")).audio;
   * if (played.type === "play") assert.equal(soundPath(played.sound), "assets/sounds/hammer-1.wav");
   */
  export declare function soundPath(id: number): string;
  /**
   * Run one frame of the game that was registered with `onFrame()`, and return what it draws.
   *
   * @param input - What the frame reads. By default 1/60 s pass and no key is held or pressed.
   *
   * @example
   * await import("./my-game.ts");
   * playFrame({ keysPressed: ["Enter"] });
   * assertTextDrawn(playFrame(), "Level 1");
   */
  export declare function playFrame(input?: Partial<FrameInput>): RecordedFrame;
  /** Fields that have to match. Numbers match within 0.001, because sprites hold 32-bit numbers. */
  export type DrawnFilter = {
      x?: number;
      y?: number;
      w?: number;
      h?: number;
      layer?: number;
      scale?: number;
      textureId?: number;
      screenSpace?: boolean;
      target?: number | null;
  };
  /**
   * Throw unless a sprite matches the filter.
   *
   * @example
   * assertSpriteDrawn(frame, { textureId: playerTexture, layer: 1 });
   */
  export declare function assertSpriteDrawn(frame: RecordedFrame, filter?: DrawnFilter): void;
  /**
   * Throw unless a drawn text contains `content` and matches the filter.
   *
   * @example
   * assertTextDrawn(frame, "HP 10", { screenSpace: true });
   */
  export declare function assertTextDrawn(frame: RecordedFrame, content: string, filter?: DrawnFilter): void;
  /**
   * Throw if a sprite or a mesh covers a point. The point is in the units of the draws: world units, or
   * viewport pixels for those in screen space. The rotation of sprites is ignored.
   *
   * @example
   * assertNothingDrawnAt(frame, 500, 500);
   */
  export declare function assertNothingDrawnAt(frame: RecordedFrame, x: number, y: number): void;

  /**
   * Universal test harness for Arcane — works in both Node.js and V8 (deno_core).
   *
   * In **Node mode**: delegates to `node:test` and `node:assert`.
   * In **V8 mode**: standalone implementations with result reporting via
   * `globalThis.__reportTest(suite, test, passed, error?)`.
   *
   * Test files import `{ describe, it, assert }` from this module and work
   * identically in both environments.
   *
   * @example
   * ```ts
   * import { describe, it, assert } from "../testing/harness.ts";
   *
   * describe("math", () => {
   *   it("adds numbers", () => {
   *     assert.equal(1 + 1, 2);
   *   });
   *
   *   it("supports deep equality", () => {
   *     assert.deepEqual({ a: 1 }, { a: 1 });
   *   });
   * });
   * ```
   */
  /** A synchronous or async test function. */
  type TestFn = () => void | Promise<void>;
  /** Function signature for `describe()` — defines a test suite. */
  type DescribeFn = (name: string, fn: () => void) => void;
  /** Function signature for `it()` — defines a single test case. */
  type ItFn = (name: string, fn: TestFn) => void;
  /**
   * Assertion interface providing common test assertions.
   *
   * All assertion methods throw on failure with a descriptive error message.
   */
  interface Assert {
      /**
       * Assert strict equality (`===`).
       * @param actual - The value to test.
       * @param expected - The expected value.
       * @param message - Optional custom failure message.
       */
      equal(actual: unknown, expected: unknown, message?: string): void;
      /**
       * Assert deep structural equality (recursive comparison of objects/arrays).
       * @param actual - The value to test.
       * @param expected - The expected structure.
       * @param message - Optional custom failure message.
       */
      deepEqual(actual: unknown, expected: unknown, message?: string): void;
      /**
       * Assert strict inequality (`!==`).
       * @param actual - The value to test.
       * @param expected - The value that `actual` must not equal.
       * @param message - Optional custom failure message.
       */
      notEqual(actual: unknown, expected: unknown, message?: string): void;
      /**
       * Assert that two values are NOT deeply equal.
       * @param actual - The value to test.
       * @param expected - The value that `actual` must not deeply equal.
       * @param message - Optional custom failure message.
       */
      notDeepEqual(actual: unknown, expected: unknown, message?: string): void;
      /**
       * Assert that a value is truthy.
       * @param value - The value to test.
       * @param message - Optional custom failure message.
       */
      ok(value: unknown, message?: string): void;
      /**
       * Assert that a string matches a regular expression.
       * @param actual - The string to test.
       * @param expected - The regex pattern to match against.
       * @param message - Optional custom failure message.
       */
      match(actual: string, expected: RegExp, message?: string): void;
      /**
       * Assert that a function throws an error.
       * @param fn - The function expected to throw.
       * @param expected - Optional regex to match against the error message.
       * @param message - Optional custom failure message.
       */
      throws(fn: () => unknown, expected?: RegExp, message?: string): void;
  }
  /**
   * Define a test suite. Can be nested with other describe() calls.
   * In V8 mode, nested suites have their test names prefixed with the parent suite name.
   *
   * @param name - Suite name displayed in test output.
   * @param fn - Function containing `it()` test cases and/or nested `describe()` calls.
   */
  export let describe: DescribeFn;
  /**
   * Define a single test case within a describe() suite.
   * Supports both synchronous and async test functions.
   *
   * @param name - Test name displayed in test output.
   * @param fn - Test function. Throw (or reject) to indicate failure; return to pass.
   */
  export let it: ItFn;
  /**
   * Assertion helpers for test cases. Methods throw on failure with descriptive messages.
   *
   * Available assertions: `equal`, `deepEqual`, `notEqual`, `notDeepEqual`, `ok`, `match`, `throws`.
   */
  export let assert: Assert;
  export { describe, it, assert };

  /**
   * Options for {@link checkRandomPlay}. The `seed` picks the games and the actions, and the same seed
   * gives the same report. Start options for `setup` go in `options`. With `world`, every game starts there.
   */
  export type RandomPlayOptions<G> = (NewWorld<G> | Readonly<{
      seed: number;
      world: World<StateOf<G>>;
  }>) & Readonly<{
      /** Games to play. Default: 100. */
      runs?: number;
      /**
       * Longest game, in steps. Default: 200. What only happens late needs more, and a longer game finds it sooner than more
       * games do. If the report has as many steps as `runs` times `steps`, no game came to its end.
       */
      steps?: number;
      /**
       * Stop after this many milliseconds. Properties without a counterexample are then `"unknown"`.
       * It is checked between steps, so it cannot stop a rule that never returns. Default: no limit.
       */
      timeLimitMs?: number;
  }>;
  /**
   * Play random games and check every invariant after each step: those of the engine and those in
   * `game.invariants`. A failing game is shortened. Actions come from the declared arguments and
   * `choices`, and are legal except for one in five, which tests refusals.
   *
   * A pass says that nothing broke in these games. It is not a proof.
   *
   * @example
   * assertPassed(checkRandomPlay(skirmish, { seed: 1 }));
   */
  export declare function checkRandomPlay<G extends AnyGame>(game: G, options: RandomPlayOptions<G>): VerificationReport;
  /**
   * Play one written-out game and check every invariant after each step. To look at a counterexample
   * again, give it `recording.start` and `[...recording.ticks, actions]`.
   *
   * @example
   * checkExample(skirmish, { seed: 7 }, [[{ type: "hit" }], [{ type: "hit" }]]);
   */
  export declare function checkExample<G extends AnyGame>(game: G, start: StartOf<G>, steps: readonly (readonly ActionOf<G>[])[]): VerificationReport;

  /**
   * How a result was reached.
   *
   * - `"example"` - One written-out game.
   * - `"random-testing"` - Games picked by a seed. Anything not picked was not looked at.
   * - `"exhaustive"` - Every case within the limits. If it did not get that far, the results are `"unknown"`.
   * - `"proof"` - Every case there is, under the listed assumptions.
   */
  export type VerificationMethod = "example" | "random-testing" | "exhaustive" | "proof";
  /**
   * What a result says about one property. Only the first two are good news.
   *
   * - `"proved"` - Holds in every case, under the listed assumptions. Only a proof can say this.
   * - `"passed-within-bounds"` - Held in every case that was looked at. Others may break it.
   * - `"failed"` - There is a counterexample.
   * - `"not-applicable"` - No case applied, so nothing was tested.
   * - `"unknown"` - The check did not finish. `reason` says why.
   */
  export type Verdict = "proved" | "passed-within-bounds" | "failed" | "not-applicable" | "unknown";
  /**
   * Why a check gave no answer. `"limit"` is a search that ran out of states or steps. `"inconclusive"`
   * is a backend that finished without an answer, such as a solver's "unknown".
   */
  export type Stopped = Readonly<{
      cause: "timeout" | "limit" | "unsupported" | "error" | "inconclusive";
      detail: string;
  }>;
  /** A played game whose last step breaks a property. */
  export type BrokenRun = Readonly<{
      /** The game up to that step. `replay` plays it. Refused actions are left out, because they change nothing. */
      recording: Recording;
      /** The actions of the step that breaks the property, refused ones included. Null when the first world does. */
      actions: readonly unknown[] | null;
      /** What the property said. */
      reason: string;
      /** The kind of failure, if the invariant gave one. */
      code?: string;
  }>;
  /** The shortest broken run that was found, and the one it came from. */
  export type Counterexample = BrokenRun & Readonly<{
      /** True when no single step or action can be left out. A quite different, shorter game may still exist. */
      minimal: boolean;
      /** False when playing the steps again did not break the property, so a rule reads something outside the world. */
      repeats: boolean;
      original: BrokenRun;
  }>;
  /** What a backend found out about one property. The verdict follows from it. */
  export type Finding = Readonly<{
      property: Readonly<{
          id: string;
          revision?: number;
          description: string;
      }>;
      /** Cases looked at. */
      cases: number;
      /** Cases in which the property applied. A proof needs one too: a case that satisfies its conditions. */
      applicable: number;
      counterexample?: Counterexample;
      /** For a promise that something can happen: a shortest game in which it does. `replay` plays it. */
      witness?: Recording;
      stopped?: Stopped;
  }>;
  /** One checked property. */
  export type VerificationResult = Finding & Readonly<{
      verdict: Verdict;
      /** Why the verdict is not better. Missing for `"proved"` and `"passed-within-bounds"`. */
      reason?: string;
  }>;
  /** Results as plain data, for `JSON.stringify`. */
  export type VerificationReport = Readonly<{
      format: "arcane.verification";
      /** Version of this format. */
      version: 1;
      game: Readonly<{
          id: string;
          revision: number;
      }>;
      engine: Readonly<{
          version: string;
      }>;
      method: VerificationMethod;
      /** The tool that did the work. */
      backend: Readonly<{
          name: string;
          version: string;
      }>;
      /** What must be true for the results to mean anything. */
      assumptions: readonly string[];
      /** The bounds that were asked for. */
      limits: Readonly<Record<string, number>>;
      /** What was covered. */
      explored: Readonly<Record<string, number>>;
      /** How often each action ran and was refused. */
      actions?: Readonly<Record<string, Readonly<{
          applied: number;
          refused: number;
      }>>>;
      results: readonly VerificationResult[];
  }>;
  /**
   * Turn the findings of a backend into a report. The verdicts are worked out here, so a backend
   * cannot claim a pass for a check that never applied or never finished.
   */
  export declare function createReport(parts: Omit<VerificationReport, "format" | "version" | "engine" | "results" | "game"> & Readonly<{
      game: Readonly<{
          id: string;
          revision?: number;
      }>;
      findings: readonly Finding[];
  }>): VerificationReport;
  /** A report as short text. */
  export declare function reportText(report: VerificationReport): string;
  /**
   * Throw the report as text unless every property was proved or passed within the bounds. A check
   * that never applied or did not finish throws too.
   */
  export declare function assertPassed(report: VerificationReport): void;


  /**
   * Sessions for exploring a game built with `defineGame`: step it tick by tick, go back to named
   * checkpoints, try things in a branch, and search for the shortest way to a goal.
   *
   * The name comes from tool-assisted speedruns. A session uses the game's own actions and the same
   * `step` as a player, and what it did can be saved as a recording.
   *
   * @example
   * ```ts
   * const session = createTASSession(sokoban, { seed: 1, options: { level } });
   * session.step([{ type: "move", direction: "right" }]);
   * session.save("beside the box");
   *
   * const moves = (["up", "down", "left", "right"] as const).map((direction) => [{ type: "move", direction } as const]);
   * const solution = session.findActions({ goal: (state) => state.won, moves, maxTicks: 40 });
   * if (solution.status === "found") session.play(solution.ticks);
   *
   * const json = encodeRecording(session.recording());
   * ```
   */
  /** What a goal search looks for, and how far. */
  export type GoalSearchOptions<G extends AnyGame> = Readonly<{
      /** Return true when the wanted state is reached. */
      goal: (state: StateOf<G>) => boolean;
      /**
       * What can be done in one tick. Each entry is the list of actions of a tick, so `[]` waits and two
       * actions in one list happen together. Only these are tried.
       */
      moves: readonly (readonly ActionOf<G>[])[];
      /** Longest solution to look for, in ticks. */
      maxTicks: number;
      /**
       * Distinct states to check before stopping. Default: 10,000. Memory grows with this number times
       * the size of an encoded state, so raise it freely for small states and with care for large ones.
       */
      maxStates?: number;
  }>;
  /** What a goal search covered. */
  export type GoalSearchSummary = Readonly<{
      /** Distinct states checked, including the starting state. */
      explored: number;
      /** The tick limit that applied. */
      maxTicks: number;
      /** The state limit that applied. */
      maxStates: number;
  }>;
  /**
   * Result of a goal search. Check `status` before drawing a conclusion.
   *
   * - `"found"` - `ticks` is a shortest way to the goal. Give it to `play`.
   * - `"not-within-ticks"` - No way of up to `maxTicks` ticks reaches the goal.
   *   A longer one, or an action that was not listed, still might.
   * - `"incomplete"` - The state limit stopped the search, so nothing is known about the goal beyond
   *   `completeTicks`. Never read this as unreachable. Raise `maxStates` to look further.
   */
  export type GoalSearchResult<G extends AnyGame> = GoalSearchSummary & (Readonly<{
      status: "found";
      ticks: (readonly ActionOf<G>[])[];
  }> | Readonly<{
      status: "not-within-ticks";
  }> | Readonly<{
      status: "incomplete";
      /** Every way of up to this many ticks was checked. */
      completeTicks: number;
  }>);
  /** A session for playing a game tick by tick. */
  export type TASSession<G extends AnyGame> = Readonly<{
      /** The current world. */
      world: World<StateOf<G>>;
      /** The state of the current world. */
      state: StateOf<G>;
      /** Play one tick. Refused actions are in the result's `rejected`. */
      step(actions?: readonly ActionOf<G>[]): StepResult<G>;
      /** Play many ticks. Each entry is the list of actions of one tick. */
      play(ticks: readonly (readonly ActionOf<G>[])[]): World<StateOf<G>>;
      /** Name the current world, to come back to it with `load`. */
      save(name: string): void;
      /** Go back to a named world. The recording forgets what came after it. */
      load(name: string): void;
      /** Run a function in a session of its own, which starts at the current world. This one does not change. */
      branch<R>(fn: (session: TASSession<G>) => R): R;
      /**
       * Find the shortest way to a goal by trying every list of moves. Does not advance the session.
       *
       * Two states are merged only when their snapshots are identical, random cursor included. The tick
       * does not count, because rules cannot see it.
       */
      findActions(options: GoalSearchOptions<G>): GoalSearchResult<G>;
      /** Everything played so far, without what `load` went back over. */
      recording(): Recording<G>;
  }>;
  /**
   * Start a session at a new world or at an existing one.
   *
   * @param start - `{ seed, options }` for a new world, or `{ world }`.
   * @param options - What the recording keeps. A session keeps every tick unless `keep` says otherwise.
   *
   * @example
   * const session = createTASSession(encounter, { seed: 1 });
   * session.play([[{ type: "equip" }], [{ type: "focus" }]]);
   * session.save("ready");
   * session.step([{ type: "move", direction: "right" }]);
   * session.load("ready");
   */
  export declare function createTASSession<G extends AnyGame>(game: G, start: StartOf<G>, options?: RecorderOptions): TASSession<G>;

  /** The version of the engine in reports. `scripts/bump-version.sh` changes it with the crates. */
  export declare const ENGINE_VERSION = "0.32.0";

  export type { InputOverride, } from "@arcane/runtime/rendering";
}
