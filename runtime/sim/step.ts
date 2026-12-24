import { createRng } from "../state/rng.ts";
import { _ruleScope } from "./rule-scope.ts";
import type {
  ActionOf, AnyGame, Cause, EventOf, Rejection, RuleContext, StateOf, StepResult, World,
} from "./types.ts";
import { _errorMessage, _seal, _show, _valueProblem } from "./values.ts";

type EmittedEvent = Readonly<{ type: string; cause: Cause }>;

function causeName(cause: Cause): string {
  return "action" in cause ? cause.action : "system" in cause ? cause.system : cause.reaction;
}

/** A rule's message, with a hint when it tripped over the frozen state. */
function explain(error: unknown): string {
  const message = _errorMessage(error);
  const edited = error instanceof TypeError && /read only|not extensible|Cannot delete/.test(message);
  return edited ? `it edited its input (${message}). Return a new object, as in { ...state, hp: 1 }` : message;
}

// Why an action cannot run in a state, or null. Keys, agents and lists of legal actions all ask this.
export function _refusal(
  game: AnyGame, state: unknown, type: string, args: Readonly<Record<string, unknown>>,
): Readonly<{ code: "unknown-action" | "invalid-arguments" | "unavailable"; reason: string }> | null {
  if (!Object.hasOwn(game.actions, type)) {
    return { code: "unknown-action", reason: `Unknown action ${_show(type)}. Use ${Object.keys(game.actions).join(", ")}` };
  }
  const rule = game.actions[type];
  const problem = _valueProblem(rule.args ?? {}, args);
  if (problem) return { code: "invalid-arguments", reason: `${type}: ${problem}` };
  const available = rule.available?.(state, args) ?? true;
  return available === true ? null : { code: "unavailable", reason: available };
}

/**
 * Apply actions to a world and return the next one. The given world does not change.
 *
 * Each action runs in turn, then each system. The reactions to a rule's events run before the
 * next action or system. A rejected action changes nothing and the others still run.
 *
 * @throws Error if a rule throws or emits without end. The message names the rule, and `cause` is
 *   the original error. A `checked` game also throws when an invariant does not hold. Nothing is
 *   committed, because the caller still holds the old world.
 *
 * @example
 * let world = createWorld(skirmish, { seed: 7 });
 * const result = step(skirmish, world, [{ type: "hit" }]);
 * world = result.world;
 * result.events; // [{ type: "damage", target: "goblin", amount: 2, cause: { action: "hit", index: 0 } }]
 */
export function step<G extends AnyGame>(
  game: G, world: World<StateOf<G>>, actions: readonly ActionOf<G>[],
): StepResult<G> {
  return _watchedStep(game, world, actions);
}

// Called with the state before each rule, without a cause, and after it, with the rule as the cause.
type Watch = (state: unknown, cause: Cause | null) => void;

// `step`, with someone looking on.
export function _watchedStep<G extends AnyGame>(
  game: G, world: World<StateOf<G>>, actions: readonly ActionOf<G>[], watch?: Watch,
): StepResult<G> {
  const result = _runStep(game, world, actions, watch);
  game.check?.(game, world, actions, result);
  return result;
}

// One step without the checks of a `checked` game.
export function _runStep<G extends AnyGame>(
  game: G, world: World<StateOf<G>>, actions: readonly ActionOf<G>[], watch?: Watch,
): StepResult<G> {
  const { maxEvents = 1000 } = game;
  const rng = createRng(world.rng);
  const events: EmittedEvent[] = [];
  const applied: ActionOf<G>[] = [];
  const rejected: Rejection<G>[] = [];
  let state: StateOf<G> = world.state;
  let cause: Cause;
  let handled = 0;
  let running = "The given world";

  function emit(type: string, values: Readonly<Record<string, unknown>> = {}): void {
    if (!Object.hasOwn(game.events ?? {}, type)) throw new Error(`${_show(type)} is not one of the game's events`);
    const problem = _valueProblem(game.events[type], values);
    if (problem) throw new Error(`event "${type}": ${problem}`);
    if (events.length >= maxEvents) {
      const last = events.slice(-4).map((event) => `${event.type} by ${causeName(event.cause)}`).join(", ");
      throw new Error(`more than ${maxEvents} events in one step. Do reactions answer each other? The last were ${last}`);
    }
    events.push(Object.freeze({ type, ...values, cause }));
  }
  const ctx: RuleContext<any> = { rng, emit: emit as RuleContext<any>["emit"] };

  function apply(rule: () => StateOf<G>): void {
    watch?.(state, null);
    const next = rule();
    if (next === undefined) throw new Error("it returned nothing. Return the next state");
    state = _seal(next);
    watch?.(state, cause);
  }

  /** Run one action or system, then the reactions to its events and to theirs. */
  function resolve(name: string, by: Cause, rule: () => StateOf<G>): void {
    running = name;
    cause = by;
    apply(rule);
    for (; handled < events.length; handled++) {
      const event = events[handled];
      for (const reaction of game.reactions ?? []) {
        if (reaction.on !== event.type) continue;
        running = `Reaction "${reaction.id}" to "${event.type}"`;
        cause = { reaction: reaction.id, event: handled };
        apply(() => reaction.run(state, event, ctx));
      }
    }
  }

  const nested = _ruleScope.active;
  _ruleScope.active = true;
  try {
    _seal(state);
    actions.forEach((action, index) => {
      const { type, ...args } = action as { type: string };
      running = `Action "${type}"`;
      const reason = _refusal(game, state, type, args)?.reason ?? null;
      if (reason !== null) {
        rejected.push({ index, action, reason });
        return;
      }
      applied.push(Object.freeze({ ...action }));
      resolve(running, { action: type, index }, () => game.actions[type].run(state, args, ctx));
    });
    if (game.turnBased && rejected.length === actions.length) return { world, events: [], applied, rejected };
    for (const system of game.systems ?? []) {
      resolve(`System "${system.id}"`, { system: system.id }, () => system.run(state, ctx));
    }
  } catch (error) {
    throw new Error(`${running} failed: ${explain(error)}`, { cause: error });
  } finally {
    _ruleScope.active = nested;
  }
  const next = Object.freeze({ tick: world.tick + 1, rng: rng.snapshot(), state });
  return { world: next, events: events as unknown as EventOf<G>[], applied, rejected };
}
