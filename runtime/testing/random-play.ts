import { _candidates, _malformed, _ungenerated } from "../sim/candidates.ts";
import { _broken, _checksOf, _STEPS_COMPLETE } from "../sim/invariants.ts";
import { createRecorder } from "../sim/recording.ts";
import type { Recording, StartOf } from "../sim/recording.ts";
import { _runStep } from "../sim/step.ts";
import type { ActionOf, AnyGame, NewWorld, StateOf, StepResult, World } from "../sim/types.ts";
import { createRng } from "../state/rng.ts";
import type { Rng } from "../state/rng.ts";
import { createReport } from "./report.ts";
import type { BrokenRun, Counterexample, Finding, Stopped, VerificationReport } from "./report.ts";
import { ENGINE_VERSION } from "./version.ts";

type Check = ReturnType<typeof _checksOf>[number];
type Moment = Parameters<Check["run"]>[1];
type Steps = readonly (readonly any[])[];
type Tally = { check: Check; cases: number; applicable: number; counterexample?: Counterexample; stopped?: Stopped };

/** One game to play. `next` returns the actions of the next step, or null to end the game. */
type Play = Readonly<{
  start: StartOf<AnyGame>;
  next(world: World<any>, stepsTaken: number): readonly any[] | null;
}>;

/**
 * Options for {@link checkRandomPlay}. The `seed` picks the games and the actions, and the same seed
 * gives the same report. Start options for `setup` go in `options`. With `world`, every game starts there.
 */
export type RandomPlayOptions<G> = (NewWorld<G> | Readonly<{ seed: number; world: World<StateOf<G>> }>) & Readonly<{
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

const message = (error: unknown): string => error instanceof Error ? error.message : String(error);

type Why = ReturnType<typeof _broken>;

/** Play from a start until the check fails. Returns the number of steps that took and why. */
function firstFailure(game: AnyGame, start: World<any>, steps: Steps, check: Check): (Why & { after: number }) | null {
  let world = start;
  let moment: Moment = { world };
  for (let after = 0; ; after++) {
    try {
      const outcome = check.run(game, moment);
      if (outcome !== true && outcome !== null) return { after, ..._broken(outcome) };
    } catch {
      return null; // A check that cannot run is another problem than the one looked for.
    }
    if (after === steps.length) return null;
    try {
      const result = _runStep(game, world, steps[after]);
      moment = { world: result.world, step: { before: world, actions: steps[after], result } };
      world = result.world;
    } catch (error) {
      return check.id === _STEPS_COMPLETE ? { after: after + 1, reason: message(error) } : null;
    }
  }
}

/** @internal Play steps and write them down as a recording. */
export function _record(game: AnyGame, start: StartOf<AnyGame>, steps: Steps): Recording {
  const recorder = createRecorder(game, start, { keep: "all" });
  for (const actions of steps) recorder.record(_runStep(game, recorder.world, actions));
  return recorder.recording();
}

/** @internal Write a run down as a recording and the step that breaks the check. */
export function _brokenRun(game: AnyGame, start: StartOf<AnyGame>, steps: Steps, { reason, code }: Why): BrokenRun {
  return {
    recording: _record(game, start, steps.slice(0, -1)), actions: steps.at(-1) ?? null, reason,
    ...(code === undefined ? {} : { code }),
  };
}

/** @internal Leave out steps and actions for as long as the same check still fails. */
export function _shrink(game: AnyGame, first: World<any>, original: BrokenRun, check: Check, expired: () => boolean): Counterexample {
  const { recording, actions, reason, code } = original;
  const { start } = recording;
  const found: Steps = actions ? [...recording.ticks, actions] : [];
  const replayed = firstFailure(game, first, found, check);
  if (!replayed) return { ...original, minimal: false, repeats: false, original };
  let best = { steps: found.slice(0, replayed.after), why: replayed as Why };

  function accept(steps: Steps): boolean {
    const failure = firstFailure(game, first, steps, check);
    // Two rules that throw are two problems, so an error must stay the same one. So must a code.
    if (!failure || failure.code !== code || (check.id === _STEPS_COMPLETE && failure.reason !== reason)) return false;
    best = { steps: steps.slice(0, failure.after), why: failure };
    return true;
  }

  let changed = true;
  while (changed && !expired()) {
    changed = false;
    for (let size = Math.max(1, best.steps.length >> 1); size >= 1; size >>= 1) {
      for (let from = 0; from < best.steps.length && !expired();) {
        if (accept([...best.steps.slice(0, from), ...best.steps.slice(from + size)])) changed = true;
        else from += size;
      }
    }
    for (let i = 0; i < best.steps.length; i++) {
      for (let j = 0; j < (best.steps[i]?.length ?? 0) && !expired();) {
        const actions = best.steps[i].filter((_, index) => index !== j);
        if (accept(best.steps.map((step, index) => (index === i ? actions : step)))) changed = true;
        else j++;
      }
    }
  }
  try {
    return { ..._brokenRun(game, start, best.steps, best.why), minimal: !expired(), repeats: true, original };
  } catch {
    // The same steps ran a moment ago, so a rule does not give the same result every time.
    return { ...original, minimal: false, repeats: false, original };
  }
}

/** How the game got to a world, in case the next step breaks something. */
type History = Readonly<{ first: World<any>; broken(actions: readonly any[] | null, why: Why): BrokenRun }>;

/** @internal Runs steps and keeps what every check said about them, with a shortened game for each one that failed. */
export function _createTally(game: AnyGame, expired: () => boolean) {
  const tallies = _checksOf(game).map((check): Tally => ({ check, cases: 0, applicable: 0 }));
  const actions = Object.fromEntries(Object.keys(game.actions).map((name) => [name, { applied: 0, refused: 0 }]));
  let broke: Stopped | undefined;

  function fail(tally: Tally, { first, broken }: History, actions: readonly any[] | null, why: Why): void {
    tally.counterexample = _shrink(game, first, broken(actions, why), tally.check, expired);
  }

  function look(moment: Moment, history: History): void {
    for (const tally of tallies) {
      if (tally.counterexample || tally.stopped) continue;
      tally.cases++;
      try {
        const outcome = tally.check.run(game, moment);
        if (outcome !== null) tally.applicable++;
        if (outcome !== true && outcome !== null) fail(tally, history, moment.step?.actions ?? null, _broken(outcome));
      } catch (error) {
        tally.stopped = { cause: "error", detail: `the check failed: ${message(error)}` };
      }
    }
  }

  return {
    actions,
    look,
    /** Run one step and look at it. Returns null when a rule throws. */
    step(before: World<any>, chosen: readonly any[], history: History): StepResult | null {
      let result: StepResult;
      try {
        result = _runStep(game, before, chosen);
      } catch (error) {
        const complete = tallies.find(({ check }) => check.id === _STEPS_COMPLETE)!;
        complete.cases++;
        complete.applicable++;
        if (!complete.counterexample) fail(complete, history, chosen, { reason: message(error) });
        broke ??= { cause: "error", detail: `a game ended early: ${message(error)}` };
        return null;
      }
      const refused = new Set(result.rejected.map(({ index }) => index));
      chosen.forEach(({ type }, index) => {
        if (Object.hasOwn(actions, type)) actions[type][refused.has(index) ? "refused" : "applied"]++;
      });
      look({ world: result.world, step: { before, actions: chosen, result } }, history);
      return result;
    },
    /** What was found. `stopped` is why the checks as a whole did not finish. */
    findings(stopped: Stopped | undefined = broke): Finding[] {
      return tallies.map(({ check: { id, revision, description }, ...tally }) =>
        ({ property: { id, revision, description }, ...tally, ...(tally.stopped ?? stopped ? { stopped: tally.stopped ?? stopped } : {}) }));
    },
  };
}

/** Play games, check every moment and count what happened. */
function playAndCheck(game: AnyGame, plays: Iterable<Play>, expired: () => boolean, unsupported: readonly string[]) {
  const tally = _createTally(game, expired);
  const explored = { runs: 0, steps: 0 };

  function playOne({ start, next }: Play): void {
    // Hashes are worked out for the runs that end up in the report.
    const recorder = createRecorder(game, start, { hashes: false, keep: "all" });
    const history: History = {
      first: recorder.world,
      broken: (actions, why) => ({ recording: recorder.recording(), actions, ...why }),
    };
    tally.look({ world: recorder.world }, history);
    for (let taken = 0; !expired(); taken++) {
      const chosen = next(recorder.world, taken);
      if (!chosen) return;
      const result = tally.step(recorder.world, chosen, history);
      if (!result) return;
      explored.steps++;
      recorder.record(result);
    }
  }

  for (const play of plays) {
    if (expired()) break;
    explored.runs++;
    playOne(play);
  }
  // Asked last, so that time running out in the last game counts too.
  const stopped: Stopped | undefined = expired() ? { cause: "timeout", detail: "the time limit was reached" }
    : unsupported.length > 0 ? { cause: "unsupported", detail: unsupported.join(". ") }
    : undefined;
  return { game, explored, actions: tally.actions, findings: tally.findings(stopped) };
}

/** @internal By name first, so an action with many arguments does not crowd out the others. */
export function _pickAction(rng: Rng, pool: readonly any[]): any {
  const type = rng.pick([...new Set(pool.map((action) => action.type))]);
  return rng.pick(pool.filter((action) => action.type === type));
}

/** Mostly legal actions, and one refused action in five so that refusals are tested too. */
function randomActions(game: AnyGame, rng: Rng, maxSteps: number): Play["next"] {
  const malformed = _malformed(game);
  let over = false;

  function pick(world: World<any>): any | null {
    const candidates = _candidates(game, world.state);
    const legal = candidates.filter((candidate) => candidate.legal).map(({ action }) => action);
    const refused = [...candidates.filter((candidate) => !candidate.legal).map(({ action }) => action), ...malformed];
    // Without a legal action a turn-based game is over. One refused action still tests that.
    if (game.turnBased && legal.length === 0) {
      if (over) return null;
      over = true;
    }
    const wanted = legal.length === 0 || rng.int(1, 5) === 1 ? refused : legal;
    const pool = wanted.length > 0 ? wanted : legal;
    if (pool.length === 0) return null;
    return _pickAction(rng, pool);
  }

  return (world, stepsTaken) => {
    if (stepsTaken >= maxSteps) return null;
    if (game.turnBased) {
      const action = pick(world);
      return action && [action];
    }
    return Array.from({ length: rng.int(0, 2) }, () => pick(world)).filter((action) => action !== null);
  };
}

function wholeNumber(name: string, value: number): number {
  if (Number.isInteger(value) && value > 0) return value;
  throw new Error(`${name} must be a whole number of at least 1, got ${value}`);
}

export const _PURE_RULES = "Rules and invariants read only what they are given";
export const _DECLARED_ARGUMENTS = "Arguments come from the declared values and `choices`";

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
export function checkRandomPlay<G extends AnyGame>(game: G, options: RandomPlayOptions<G>): VerificationReport {
  const { seed, timeLimitMs } = options;
  const world = "world" in options ? options.world : undefined;
  const runs = wholeNumber("runs", options.runs ?? 100);
  const steps = wholeNumber("steps", options.steps ?? 200);
  const deadline = Date.now() + (timeLimitMs ?? Infinity);
  const seeds = createRng(seed);

  function* plays(): Iterable<Play> {
    for (let run = 0; run < runs; run++) {
      // Two seeds, or the actions would follow the game's own dice.
      const [gameSeed, playSeed] = [seeds.int(0, 2 ** 31 - 1), seeds.int(0, 2 ** 31 - 1)];
      yield {
        start: world ? { world } : { seed: gameSeed, ...("options" in options ? { options: options.options } : {}) },
        next: randomActions(game, createRng(playSeed), steps),
      };
    }
  }

  return createReport({
    method: "random-testing",
    backend: { name: "arcane.random-play", version: ENGINE_VERSION },
    assumptions: [
      _PURE_RULES,
      world ? "Every game starts from the given world" : "Every game starts from a new world",
      game.turnBased ? "One action per step" : "Up to two actions per step",
      _DECLARED_ARGUMENTS,
    ],
    limits: { seed, runs, steps, ...(timeLimitMs === undefined ? {} : { timeLimitMs }) },
    ...playAndCheck(game, plays(), () => Date.now() >= deadline, _ungenerated(game)),
  });
}

/**
 * Play one written-out game and check every invariant after each step. To look at a counterexample
 * again, give it `recording.start` and `[...recording.ticks, actions]`.
 *
 * @example
 * checkExample(skirmish, { seed: 7 }, [[{ type: "hit" }], [{ type: "hit" }]]);
 */
export function checkExample<G extends AnyGame>(
  game: G, start: StartOf<G>, steps: readonly (readonly ActionOf<G>[])[],
): VerificationReport {
  const play: Play = { start, next: (_world, stepsTaken) => steps[stepsTaken] ?? null };
  return createReport({
    method: "example",
    backend: { name: "arcane.example", version: ENGINE_VERSION },
    assumptions: [_PURE_RULES],
    limits: { ...("seed" in start ? { seed: start.seed } : {}), steps: steps.length },
    ...playAndCheck(game, [play], () => false, []),
  });
}
