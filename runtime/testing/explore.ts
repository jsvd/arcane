import { _candidates, _malformed, _ungenerated } from "../sim/candidates.ts";
import { createRecorder } from "../sim/recording.ts";
import type { StartOf } from "../sim/recording.ts";
import type { ActionOf, AnyGame, StateOf, World } from "../sim/types.ts";
import {
  _brokenRun, _createTally, _DECLARED_ARGUMENTS, _PURE_RULES, _record, _shrink,
} from "./random-play.ts";
import { createReport } from "./report.ts";
import type { Counterexample, Finding, Stopped, VerificationReport } from "./report.ts";
import { _checkLimit, _DEFAULT_MAX_STATES, _search } from "./search.ts";
import { ENGINE_VERSION } from "./version.ts";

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

const REACHABLE = { id: "engine.goal-reachable", revision: 1, description: "The goal can be reached" };
const STAYS_REACHABLE = {
  id: "engine.goal-stays-reachable", revision: 1, description: "Every reachable state still has a way to the goal",
};

/** Go backwards over the links. Returns which states have a way to one of the targets. */
function whichReach(targets: Iterable<number>, sources: readonly (readonly number[] | undefined)[], states: number): Uint8Array {
  const reach = new Uint8Array(states);
  const queue: number[] = [];
  function mark(id: number): void {
    if (reach[id]) return;
    reach[id] = 1;
    queue.push(id);
  }
  for (const id of targets) mark(id);
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) sources[id]?.forEach(mark);
  return reach;
}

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
export function checkReachableStates<G extends AnyGame>(game: G, options: ReachableStatesOptions<G>): VerificationReport {
  const { goal, moves, maxSteps = Infinity, maxStates = _DEFAULT_MAX_STATES, timeLimitMs } = options;
  _checkLimit("maxSteps", maxSteps, 1, Infinity);
  const start: StartOf<AnyGame> = "world" in options ? { world: options.world }
    : { seed: options.seed, ...("options" in options ? { options: options.options } : {}) };
  const deadline = Date.now() + (timeLimitMs ?? Infinity);
  const expired = () => Date.now() >= deadline;

  const first = createRecorder(game, start, { hashes: false }).world;
  const tally = _createTally(game, expired);
  const malformed = _malformed(game);
  const goals: number[] = [];
  const sources: number[][] = [];
  const throwing = new Set<number>();
  let steps = 0;

  function everyMove(state: StateOf<G>): Steps<AnyGame> {
    const alone = [..._candidates(game, state).map(({ action }) => action), ...malformed].map((action) => [action]);
    return game.turnBased ? alone : [[], ...alone];
  }

  tally.look({ world: first }, { first, broken: (_actions, why) => _brokenRun(game, start, [], why) });
  const { ended, states, tried, depth, completeSteps, idOf, wayTo } = _search<any>(first, {
    moves: moves ? () => moves : everyMove,
    maxSteps,
    maxStates,
    expired,
    step(world, actions, from, wayTo) {
      steps++;
      const result = tally.step(world, actions, {
        first, broken: (last, why) => _brokenRun(game, start, [...wayTo(from), last ?? []], why),
      });
      if (!result) throwing.add(from);
      return result && result.world;
    },
    visit({ state }, id) {
      if (goal?.(state)) goals.push(id);
      return false;
    },
    link(from, to) {
      if (goal && from !== to) (sources[to] ??= []).push(from);
    },
  });

  const missing = moves ? [] : _ungenerated(game);
  const covered = `${states - tried} of ${states} states were not fully tried. Every game of up to ${completeSteps} steps was covered`;
  const cut: Stopped | undefined = ended === "time" ? { cause: "timeout", detail: `the time limit was reached. ${covered}` }
    : missing.length > 0 ? { cause: "unsupported", detail: missing.join(". ") }
    : ended === "states" ? { cause: "limit", detail: `the limit of ${maxStates} states was reached. ${covered}` }
    : undefined;
  // Invariants can hold for games of a chosen length. A way to the goal may be longer.
  const unfinished: Stopped | undefined = cut
    ?? (throwing.size > 0 ? { cause: "error", detail: `a rule throws in ${throwing.size} of ${states} states` } : undefined)
    ?? (ended === "steps" ? { cause: "limit", detail: `the limit of ${maxSteps} steps was reached. ${covered}` } : undefined);

  function goalFindings(): Finding[] {
    const every = { cases: states, applicable: states };
    const reachable: Finding = goals.length > 0
      ? { property: REACHABLE, cases: states, applicable: goals.length, witness: _record(game, start, wayTo(goals[0])) }
      : unfinished ? { property: REACHABLE, ...every, stopped: unfinished }
      : { property: REACHABLE, ...every, counterexample: atStart() };

    // Whatever follows a state that was not fully tried is unknown, so count it as a way to the goal.
    // Then a state without a way has only fully tried states after it. With actions missing, no state is.
    const open = missing.length > 0 ? 0 : tried;
    const unknown = Array.from({ length: states - open }, (_, i) => open + i);
    const reach = whichReach([...goals, ...unknown, ...throwing], sources, states);
    const lost = reach.reduce((count, found) => count + (found ? 0 : 1), 0);
    if (lost === 0) return [reachable, { property: STAYS_REACHABLE, ...every, ...(unfinished ? { stopped: unfinished } : {}) }];

    const why = {
      code: "dead-end",
      reason: `the goal cannot be reached any more. This is so in ${unfinished ? "at least " : ""}${lost} of ${states} states`,
    };
    const check = {
      ...STAYS_REACHABLE,
      run: (_game: AnyGame, { world }: { world: World<any> }) => reach[idOf(world) ?? -1] === 0 ? why : true,
    };
    const found = _shrink(game, first, _brokenRun(game, start, wayTo(reach.indexOf(0)), why), check, expired);
    // A nearer dead end may lie among the states that are unknown.
    return [reachable, { property: STAYS_REACHABLE, ...every, counterexample: { ...found, minimal: found.minimal && !unfinished } }];
  }

  function atStart(): Counterexample {
    const run = _brokenRun(game, start, [], {
      code: "goal-unreachable", reason: `none of the ${states} reachable states is the goal`,
    });
    return { ...run, minimal: true, repeats: true, original: run };
  }

  return createReport({
    game,
    method: "exhaustive",
    backend: { name: "arcane.explore", version: ENGINE_VERSION },
    assumptions: [
      _PURE_RULES,
      `Every game starts from the given ${"world" in options ? "world" : "seed and options"}, and draws follow its random cursor`,
      moves ? "Only the listed moves happen" : game.turnBased ? "One action per step" : "At most one action per step",
      ...(moves ? [] : [_DECLARED_ARGUMENTS]),
      ...(ended === "steps" ? [`No game is longer than ${maxSteps} steps`] : []),
    ],
    limits: {
      ...("seed" in start ? { seed: start.seed } : {}),
      maxStates,
      ...(maxSteps === Infinity ? {} : { maxSteps }),
      ...(timeLimitMs === undefined ? {} : { timeLimitMs }),
    },
    explored: { states, steps, depth, frontier: states - tried },
    actions: tally.actions,
    findings: [...tally.findings(cut), ...(goal ? goalFindings() : [])],
  });
}
