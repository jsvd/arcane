import { encodeSnapshot } from "../state/snapshot-codec.ts";
import { _runStep } from "./step.ts";
import type { AnyGame, Broken, Invariant, StateOf, StepResult, World } from "./types.ts";
import { _show } from "./values.ts";

/** A world, and the step that led to it. The start of a game has no step. */
type Moment = Readonly<{
  world: World<any>;
  step?: Readonly<{ before: World<any>; actions: readonly any[]; result: StepResult }>;
}>;

type Check = Readonly<{
  id: string;
  revision: number;
  description: string;
  /** True, why it does not hold, or null where it does not apply. */
  run(game: AnyGame, moment: Moment): true | string | Broken | null;
}>;

// A step that throws has no result to look at, so random play reports this one itself.
export const _STEPS_COMPLETE = "engine.steps-complete";

const builtIn: readonly Check[] = [
  {
    id: _STEPS_COMPLETE,
    revision: 1,
    description: "Every step finishes. No rule throws, emits without end or returns state that a save would refuse",
    run: (_game, { step }) => (step ? true : null),
  },
  {
    id: "engine.rejection-is-atomic",
    revision: 1,
    description: "A refused action changes nothing, spends no random draws and emits no events",
    run: rejectionIsAtomic,
  },
];

/** Compare the step with one that never got the refused actions. */
function rejectionIsAtomic(game: AnyGame, { step }: Moment): true | string | null {
  if (!step || step.result.rejected.length === 0) return null;
  const { before, actions, result } = step;
  const refused = new Set(result.rejected.map(({ index }) => index));
  const kept = actions.map((_, index) => index).filter((index) => !refused.has(index));
  // Written out, because a step that wrongly lets time pass would do so without the actions too.
  const expected = game.turnBased && kept.length === 0
    ? { world: before, events: [] }
    : _runStep(game, before, kept.map((index) => actions[index]));
  const events = expected.events.map((event) =>
    "action" in event.cause ? { ...event, cause: { ...event.cause, index: kept[event.cause.index] } } : event);

  const parts = {
    state: [result.world.state, expected.world.state],
    "random cursor": [result.world.rng, expected.world.rng],
    tick: [result.world.tick, expected.world.tick],
    "list of events": [result.events, events],
  };
  const changed = Object.entries(parts).find(([, [a, b]]) => a !== b && encodeSnapshot(a) !== encodeSnapshot(b));
  if (!changed) return true;
  const names = result.rejected.map(({ action }) => _show((action as { type: string }).type)).join(", ");
  return `the ${changed[0]} is not the same as without the refused ${names}`;
}

function fromGame(invariant: Invariant<any, any, any>): Check {
  function judge<T>(holds: (subject: T) => unknown, when: ((subject: T) => boolean) | undefined, subject: T) {
    if (when && !when(subject)) return null;
    const outcome = holds(subject);
    if (outcome === true || (typeof outcome === "string" && outcome)) return outcome;
    const { code, reason } = (outcome ?? {}) as Partial<Broken>;
    if (typeof code === "string" && code && typeof reason === "string" && reason) return { code, reason };
    throw new Error(`it returned ${_show(outcome)}. Return true, or the reason why it does not hold`);
  }
  const { id, revision, description } = invariant;
  return {
    id, revision, description,
    run(_game, { world, step }) {
      if (invariant.state) return judge(invariant.state, invariant.when, world.state);
      if (!step) return null;
      const { before, actions, result: { events, applied, rejected } } = step;
      return judge(invariant.step, invariant.when,
        { before: before.state, actions, after: world.state, events, applied, rejected });
    },
  };
}

// The reason and code of an outcome that is not a pass.
export function _broken(outcome: string | Broken): Readonly<{ reason: string; code?: string }> {
  return typeof outcome === "string" ? { reason: outcome } : outcome;
}

// The engine's own invariants, then the game's.
export function _checksOf(game: AnyGame): readonly Check[] {
  return [...builtIn, ...(game.invariants ?? []).map(fromGame)];
}

function assertStep(game: AnyGame, before: World<any>, actions: readonly any[], result: StepResult): void {
  const problems: string[] = [];
  for (const { id, revision, run } of _checksOf(game)) {
    try {
      const outcome = run(game, { world: result.world, step: { before, actions, result } });
      if (outcome !== true && outcome !== null) problems.push(`"${id}" (revision ${revision}): ${_broken(outcome).reason}`);
    } catch (error) {
      problems.push(`"${id}" (revision ${revision}) could not be checked: ${error instanceof Error ? error.message : error}`);
    }
  }
  if (problems.length === 0) return;
  throw new Error(`The step from tick ${before.tick} of "${game.id}" with ${JSON.stringify(actions)} broke an invariant:\n- ` +
    problems.join("\n- "));
}

// Name the first invariant that a state breaks, or return null. Promises about steps are not checked.
export function _brokenState(game: AnyGame, state: unknown): string | null {
  for (const { id, run } of _checksOf(game)) {
    try {
      const outcome = run(game, { world: { state } as World<any> });
      if (outcome !== true && outcome !== null) return `"${id}": ${_broken(outcome).reason}`;
    } catch (error) {
      return `"${id}" could not be checked: ${error instanceof Error ? error.message : error}`;
    }
  }
  return null;
}

/**
 * Throw if a state breaks one of the game's `state` invariants. Promises about steps are not checked.
 * Use it to refuse a save that the rules could not have made. A store then also refuses to write one.
 *
 * @example
 * createSaveStore<State>({ version: 1, validate: (state) => assertState(game, state) });
 * createSaveStore<World<State>>({ version: 1, validate: ({ state }) => assertState(game, state) });
 */
export function assertState<G extends AnyGame>(game: G, state: StateOf<G>): void {
  const problem = _brokenState(game, state);
  if (problem) throw new Error(problem);
}

/**
 * The same game, with its invariants checked after every `step`. A step that breaks one throws, so
 * the broken world is never committed. Give it to `step` and `registerAgent` while developing, and
 * the plain game to players, whose steps then cost nothing extra.
 *
 * @example
 * const game = checked(skirmish);
 * step(game, world, [{ type: "hit" }]); // Throws: … broke an invariant: "hp-in-range" (revision 1): the goblin has -2 HP
 */
export function checked<G extends AnyGame>(game: G): G {
  return Object.freeze({ ...game, check: assertStep });
}
