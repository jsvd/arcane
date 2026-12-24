import type { ActionOf, AnyGame, Field, Fields, StateOf } from "./types.ts";
import { _valueProblem } from "./values.ts";

type Values = Readonly<Record<string, unknown>>;
type Candidate = Readonly<{ action: Values & Readonly<{ type: string }>; legal: boolean }>;

// Every value of a field, or null when there is no end to them.
export function _valuesOf(field: Field): readonly unknown[] | null {
  if (typeof field !== "string") return field;
  return field === "boolean" ? [false, true] : null;
}

// The actions that cannot be generated, with the reason. An empty list means that `_candidates` covers them all.
export function _ungenerated(game: AnyGame): readonly string[] {
  return Object.entries<{ args?: Fields; choices?: unknown }>(game.actions).flatMap(([type, { args = {}, choices }]) => {
    const open = Object.keys(args).filter((name) => _valuesOf(args[name]) === null);
    return choices || open.length === 0 ? [] : [`${type} was not played: declare \`choices\` for ${open.join(", ")}`];
  });
}

// The arguments of one action worth trying in a state, legal or not.
export function _choicesOf(game: AnyGame, type: string, state: unknown): readonly Values[] {
  const rule: AnyGame["actions"][string] = game.actions[type];
  const fields: Fields = rule.args ?? {};
  if (!rule.choices) {
    let choices: readonly Values[] = [{}];
    for (const [name, field] of Object.entries(fields)) {
      choices = choices.flatMap((args) => (_valuesOf(field) ?? []).map((value) => ({ ...args, [name]: value })));
    }
    return choices;
  }
  const choices = rule.choices(state);
  for (const args of choices) {
    const problem = _valueProblem(fields, args);
    if (problem) throw new Error(`The choices of action "${type}" are wrong: ${problem}`);
  }
  return choices;
}

// Every action worth trying in a state, with whether `available` allows it now.
export function _candidates(game: AnyGame, state: unknown): readonly Candidate[] {
  return Object.entries<AnyGame["actions"][string]>(game.actions).flatMap(([type, rule]) =>
    _choicesOf(game, type, state).map((args) => ({ action: { ...args, type }, legal: isLegal(rule, state, args) })));
}

/**
 * Every action that the rules allow in a state, for a policy to choose from. Lists and booleans give
 * all their values. Other arguments come from the action's `choices`.
 *
 * @throws Error if an action needs `choices` and has none.
 *
 * @example
 * const [first] = legalActions(skirmish, world.state); // { type: "equip", item: "sword" }
 */
export function legalActions<G extends AnyGame>(game: G, state: StateOf<G>): readonly ActionOf<G>[] {
  const [missing] = _ungenerated(game);
  if (missing) throw new Error(`Not every action can be listed. ${missing}`);
  return _candidates(game, state).filter(({ legal }) => legal).map(({ action }) => action as ActionOf<G>);
}

// What a confused agent might send, to test refusals in a game that has nothing else to refuse.
export function _malformed(game: AnyGame): readonly Candidate["action"][] {
  const canRefuse = Object.values<AnyGame["actions"][string]>(game.actions).some(({ available }) => available);
  return canRefuse ? [] : Object.keys(game.actions).map((type) => ({ type, "?": true }));
}

function isLegal(rule: AnyGame["actions"][string], state: unknown, args: Values): boolean {
  try {
    return (rule.available?.(state, args) ?? true) === true;
  } catch {
    // The step will throw the same error and name the rule.
    return true;
  }
}
