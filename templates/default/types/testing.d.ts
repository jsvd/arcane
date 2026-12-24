// Arcane Engine — Testing Module Declarations
// Generated from runtime source. Do not edit manually.
// Regenerate with: ./scripts/generate-declarations.sh
//
// Import from: @arcane/runtime/testing

declare module "@arcane/runtime/testing" {
  import type { ActionOf } from "@arcane/runtime/sim";
  import type { AnyGame } from "@arcane/runtime/sim";
  import type { InputOverride } from "@arcane/runtime/rendering";
  import type { NewWorld } from "@arcane/runtime/sim";
  import type { RecorderOptions } from "@arcane/runtime/sim";
  import type { Recording } from "@arcane/runtime/sim";
  import type { StartOf } from "@arcane/runtime/sim";
  import type { StateOf } from "@arcane/runtime/sim";
  import type { StepResult } from "@arcane/runtime/sim";
  import type { World } from "@arcane/runtime/sim";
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
      /** Longest game, in steps. Default: 50. */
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
          revision: number;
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
  export declare function createReport(parts: Omit<VerificationReport, "format" | "version" | "engine" | "results"> & Readonly<{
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
  export declare const ENGINE_VERSION = "0.26.1";

  /**
   * Draw call capture and visual assertion helpers.
   *
   * Captures the *intent* of draw calls (what the game code asked to render)
   * as structured data. Works in both headless and renderer modes — captures
   * happen at the TS level before the Rust op boundary.
   *
   * ## Usage
   *
   * ```typescript
   * import { enableDrawCallCapture, disableDrawCallCapture, getDrawCalls, clearDrawCalls } from "@arcane/runtime/testing";
   *
   * enableDrawCallCapture();
   * // ... run one frame of game logic ...
   * const calls = getDrawCalls();
   * // calls is an array of DrawCall objects describing everything drawn
   * disableDrawCallCapture();
   * ```
   *
   * ## Visual Assertions
   *
   * ```typescript
   * import { assertSpriteDrawn, assertTextDrawn, assertDrawCallCount } from "@arcane/runtime/testing";
   *
   * assertSpriteDrawn({ x: 100, y: 200 });           // at least one sprite at (100, 200)
   * assertTextDrawn("HP: 10");                         // text containing "HP: 10" was drawn
   * assertDrawCallCount("sprite", 5);                  // exactly 5 sprites drawn
   * ```
   */
  /** Discriminated union of all captured draw call types. */
  export type DrawCall = SpriteDrawCall | TextDrawCall | RectDrawCall | PanelDrawCall | BarDrawCall | LabelDrawCall | TilemapDrawCall | CircleDrawCall | LineDrawCall | TriangleDrawCall;
  /** A drawSprite() call. */
  export type SpriteDrawCall = {
      type: "sprite";
      textureId: number;
      x: number;
      y: number;
      w: number;
      h: number;
      layer: number;
      rotation: number;
      flipX: boolean;
      flipY: boolean;
      opacity: number;
      blendMode: string;
      shaderId: number;
      screenSpace: boolean;
  };
  /** A drawText() call (the full text, not individual glyph sprites). */
  export type TextDrawCall = {
      type: "text";
      content: string;
      x: number;
      y: number;
      scale: number;
      layer: number;
      screenSpace: boolean;
  };
  /** A drawRect() call. */
  export type RectDrawCall = {
      type: "rect";
      x: number;
      y: number;
      w: number;
      h: number;
      layer: number;
      screenSpace: boolean;
  };
  /** A drawPanel() call. */
  export type PanelDrawCall = {
      type: "panel";
      x: number;
      y: number;
      w: number;
      h: number;
      layer: number;
      screenSpace: boolean;
      borderWidth: number;
  };
  /** A drawBar() call. */
  export type BarDrawCall = {
      type: "bar";
      x: number;
      y: number;
      w: number;
      h: number;
      fillRatio: number;
      layer: number;
      screenSpace: boolean;
  };
  /** A drawLabel() call. */
  export type LabelDrawCall = {
      type: "label";
      content: string;
      x: number;
      y: number;
      scale: number;
      layer: number;
      screenSpace: boolean;
  };
  /** A drawTilemap() call. */
  export type TilemapDrawCall = {
      type: "tilemap";
      tilemapId: number;
      x: number;
      y: number;
      layer: number;
  };
  /** A drawCircle() call. */
  export type CircleDrawCall = {
      type: "circle";
      cx: number;
      cy: number;
      radius: number;
      layer: number;
      screenSpace: boolean;
  };
  /** A drawLine() call. */
  export type LineDrawCall = {
      type: "line";
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      thickness: number;
      layer: number;
      screenSpace: boolean;
  };
  /** A drawTriangle() call. */
  export type TriangleDrawCall = {
      type: "triangle";
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      x3: number;
      y3: number;
      layer: number;
      screenSpace: boolean;
  };
  /** Filter criteria for finding draw calls. All fields are optional — only specified fields are matched. */
  export type DrawCallFilter = {
      type?: DrawCall["type"];
      x?: number;
      y?: number;
      w?: number;
      h?: number;
      layer?: number;
      textureId?: number;
      content?: string;
      screenSpace?: boolean;
      /** Match x/y within this tolerance (default: 0.001). */
      tolerance?: number;
  };
  /**
   * Enable draw call capture. All subsequent drawSprite/drawText/drawRect/etc.
   * calls will be logged as structured DrawCall objects. Works in headless mode.
   *
   * Call {@link getDrawCalls} to retrieve captured calls.
   * Call {@link clearDrawCalls} between frames to reset.
   * Call {@link disableDrawCallCapture} to stop capturing.
   *
   * @param options.limit - Most calls to hold. Later ones are dropped, and reading the log then throws
   *   until it is cleared, because an assertion on part of a log proves nothing. Default: 100,000.
   */
  export declare function enableDrawCallCapture({ limit }?: {
      limit?: number;
  }): void;
  /**
   * Disable draw call capture and clear the log.
   */
  export declare function disableDrawCallCapture(): void;
  /**
   * Get all draw calls captured since the last {@link clearDrawCalls} or
   * {@link enableDrawCallCapture}. Returns a copy of the array.
   *
   * @returns Array of DrawCall objects, or empty array if capture is not enabled.
   * @throws Error if there were more calls than the capture may hold.
   */
  export declare function getDrawCalls(): DrawCall[];
  /**
   * Clear all captured draw calls without disabling capture.
   * Call this between frames to see only the current frame's draws.
   */
  export declare function clearDrawCalls(): void;
  /**
   * Find all captured draw calls matching the given filter.
   * Returns an empty array if none match or capture is not enabled.
   *
   * @param filter - Criteria to match against. All specified fields must match.
   * @returns Matching DrawCall objects.
   *
   * @example
   * const sprites = findDrawCalls({ type: "sprite", layer: 1 });
   * const hudText = findDrawCalls({ type: "text", screenSpace: true });
   */
  export declare function findDrawCalls(filter: DrawCallFilter): DrawCall[];
  /**
   * Assert that at least one sprite was drawn matching the given filter.
   * Throws with a descriptive message if no matching sprite is found.
   *
   * @param filter - Optional criteria. If omitted, asserts any sprite was drawn.
   *
   * @example
   * assertSpriteDrawn({ x: 100, y: 200 });
   * assertSpriteDrawn({ textureId: playerTex, layer: 1 });
   */
  export declare function assertSpriteDrawn(filter?: Omit<DrawCallFilter, "type">): void;
  /**
   * Assert that text containing the given content was drawn.
   * Matches against both drawText() and drawLabel() calls.
   *
   * @param content - Substring to search for in drawn text.
   * @param filter - Additional filter criteria (layer, screenSpace, etc.).
   *
   * @example
   * assertTextDrawn("HP: 10");
   * assertTextDrawn("Score", { screenSpace: true });
   */
  export declare function assertTextDrawn(content: string, filter?: Omit<DrawCallFilter, "type" | "content">): void;
  /**
   * Assert the exact number of draw calls of a given type.
   *
   * @param type - Draw call type to count.
   * @param expected - Expected count.
   *
   * @example
   * assertDrawCallCount("sprite", 5);
   * assertDrawCallCount("text", 2);
   */
  export declare function assertDrawCallCount(type: DrawCall["type"], expected: number): void;
  /**
   * Assert that no draw calls overlap a given point (within tolerance).
   * Checks sprites, rects, panels, and bars for bounding box containment.
   *
   * @param x - World X coordinate.
   * @param y - World Y coordinate.
   * @param tolerance - Padding around the point. Default: 0.
   *
   * @example
   * assertNothingDrawnAt(500, 500); // no sprites/rects cover this point
   */
  export declare function assertNothingDrawnAt(x: number, y: number, tolerance?: number): void;
  /**
   * Assert that at least one draw call exists on the given layer.
   *
   * @param layer - Layer number to check.
   *
   * @example
   * assertLayerHasDrawCalls(0);  // ground layer has something
   * assertLayerHasDrawCalls(90); // UI layer has something
   */
  export declare function assertLayerHasDrawCalls(layer: number): void;
  /**
   * Assert that a draw call of the given type was drawn in screen space (HUD).
   * Only applies to types that support screenSpace: text, rect, panel, bar, label.
   *
   * @param type - Draw call type.
   *
   * @example
   * assertScreenSpaceDrawn("text");  // at least one HUD text
   * assertScreenSpaceDrawn("bar");   // at least one HUD bar
   */
  export declare function assertScreenSpaceDrawn(type: "text" | "rect" | "panel" | "bar" | "label"): void;
  /**
   * Get a summary of all captured draw calls, grouped by type.
   * Useful for debugging and logging.
   *
   * @returns Object with type counts and total.
   *
   * @example
   * const summary = getDrawCallSummary();
   * // { total: 15, sprite: 10, text: 3, rect: 2, ... }
   */
  export declare function getDrawCallSummary(): Record<string, number>;

}
