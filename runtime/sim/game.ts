import { seed as seedCursor } from "../state/prng.ts";
import { createRng } from "../state/rng.ts";
import { _ruleScope } from "./rule-scope.ts";
import { _callerFrame, _DEFINED_AT, _placesOf } from "./source.ts";
import type { AnyGame, Fields, Modifiable, NewWorld, SimGame, StateOf, World } from "./types.ts";
import { _seal, _show } from "./values.ts";

type Ordered = Readonly<{ id: string; after?: readonly string[]; on?: PropertyKey; of?: PropertyKey; run: unknown }>;
/** Say where rules are, as the end of a message. */
type See = (...rules: readonly Readonly<{ run: unknown }>[]) => string;

const list = (names: readonly string[]): string => names.length ? names.join(", ") : "none";

/** Follow `after` from a rule that cannot be placed until an ID repeats. The first ID is also the last. */
function findCycle(stuck: readonly Ordered[]): string[] {
  const path: string[] = [];
  let id = stuck[0].id;
  while (!path.includes(id)) {
    path.push(id);
    id = stuck.find((rule) => rule.id === id)!.after!.find((before) => stuck.some((rule) => rule.id === before))!;
  }
  return [...path.slice(path.indexOf(id)), id];
}

/** Sort by `after`, then by ID, so the order of the list has no effect. */
function order<R extends Ordered>(
  kind: "System" | "Reaction" | "Modifier", rules: readonly R[], problems: string[], see: See,
): readonly R[] {
  const byId = new Map<string, R>();
  for (const rule of rules) {
    const other = byId.get(rule.id);
    if (other) problems.push(`${kind} ID "${rule.id}" is used twice. Rename one${see(other, rule)}`);
    byId.set(rule.id, rule);
  }
  const before = problems.length;
  for (const rule of rules) {
    const { id, after = [], on, of } = rule;
    for (const name of after) {
      const other = byId.get(name);
      if (!other) {
        problems.push(`${kind} "${id}" is after "${name}", which does not exist. ` +
          `Known: ${list([...byId.keys()].sort())}${see(rule)}`);
      } else if (other.on !== on) {
        problems.push(`Reaction "${id}" is after "${name}", but they react to different events ` +
          `("${String(on)}" and "${String(other.on)}"). Remove it: order only matters within one event${see(rule, other)}`);
      } else if (other.of !== of) {
        problems.push(`Modifier "${id}" is after "${name}", but they change different values ` +
          `("${String(of)}" and "${String(other.of)}"). Remove it: order only matters within one value${see(rule, other)}`);
      }
    }
  }
  if (problems.length > before) return rules;

  const pending = [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  const ordered: R[] = [];
  const placed = new Set<string>();
  while (pending.length > 0) {
    const next = pending.findIndex(({ after = [] }) => after.every((id) => placed.has(id)));
    if (next < 0) {
      const cycle = findCycle(pending);
      problems.push(`${kind} order has a cycle: ${cycle.map(_show).join(" after ")}. ` +
        `Remove one "after"${see(...cycle.slice(1).map((id) => byId.get(id)!))}`);
      return rules;
    }
    const [rule] = pending.splice(next, 1);
    ordered.push(rule);
    placed.add(rule.id);
  }
  return ordered;
}

function checkFields(owner: string, fields: Fields, reserved: readonly string[], problems: string[]): void {
  for (const [name, field] of Object.entries(fields)) {
    if (reserved.includes(name)) problems.push(`${owner} cannot have a field named "${name}". Rename it`);
    if (Array.isArray(field) ? field.length === 0 : !["int", "number", "string", "boolean"].includes(field as string)) {
      problems.push(`${owner} field "${name}" is ${_show(field)}. ` +
        `Use "int", "number", "string", "boolean" or a list of strings`);
    }
  }
}

/**
 * Check a game and put its rules in order. Types are inferred, so no generics are needed.
 * Systems, reactions and modifiers run in the order given by `after`, then by ID. The order of the
 * lists has no effect.
 *
 * @throws Error listing every duplicate ID, unknown reference, order cycle and bad field, with the lines of the rules.
 *
 * @example
 * const skirmish = defineGame({
 *   id: "skirmish",
 *   turnBased: true,
 *   events: { damage: { target: ["hero", "goblin"], amount: "int" } },
 *   setup: () => ({ hero: { hp: 10 }, goblin: { hp: 6 } }),
 *   actions: {
 *     hit: {
 *       description: "Attack the goblin",
 *       available: (s) => s.goblin.hp > 0 || "The goblin is already dead",
 *       run(s, _args, ctx) {
 *         const amount = ctx.rng.int(1, 3);
 *         ctx.emit("damage", { target: "goblin", amount });
 *         return { ...s, goblin: { hp: s.goblin.hp - amount } };
 *       },
 *     },
 *   },
 * });
 */
export function defineGame<
  S, const A, const E extends { readonly [type: string]: Fields } = {}, O = undefined,
  const V extends { readonly [name: string]: Modifiable } = {},
>(game: SimGame<S, A, E, O, V>): SimGame<S, A, E, O, V> {
  return _define(game, _callerFrame(), []);
}

// `defineGame` for a game that is called from `definedAt`. `problems` are those that were found before.
export function _define<S, A, E, O, V>(
  game: SimGame<S, A, E, O, V>, definedAt: ReturnType<typeof _callerFrame>, problems: string[],
): SimGame<S, A, E, O, V> {
  const see: See = (...rules) => {
    const places = rules.map(({ run }) => _placesOf({ [_DEFINED_AT]: definedAt }).of(run)).filter((place) => place !== null);
    return places.length ? `. See ${[...new Set(places)].join(", ")}` : "";
  };
  const events: Readonly<Record<string, Fields>> = game.events ?? {};
  for (const [name, { args = {} }] of Object.entries<{ args?: Fields }>(game.actions)) {
    checkFields(`Action "${name}"`, args, ["type"], problems);
  }
  for (const [type, fields] of Object.entries(events)) {
    checkFields(`Event "${type}"`, fields, ["type", "cause"], problems);
  }
  const modifiable: Readonly<Record<string, Modifiable>> = game.modifiable ?? {};
  for (const [name, { value, about = {} }] of Object.entries(modifiable)) {
    checkFields(`Modifiable "${name}"`, { value, ...about }, [], problems);
    if (Object.hasOwn(about, "value")) problems.push(`Modifiable "${name}" cannot be about a field named "value". Rename it`);
  }
  for (const rule of game.modifiers ?? []) {
    if (!Object.hasOwn(modifiable, rule.of)) {
      problems.push(`Modifier "${rule.id}" is of "${String(rule.of)}", which is not a modifiable value. ` +
        `Known: ${list(Object.keys(modifiable))}${see(rule)}`);
    }
  }
  for (const rule of game.reactions ?? []) {
    if (!Object.hasOwn(events, rule.on)) {
      problems.push(`Reaction "${rule.id}" is on "${String(rule.on)}", which is not an event. ` +
        `Known: ${list(Object.keys(events))}${see(rule)}`);
    }
  }
  const invariants = new Set<string>();
  for (const { id } of game.invariants ?? []) {
    if (invariants.has(id)) problems.push(`Invariant ID "${id}" is used twice. Rename one`);
    if (id.startsWith("engine.")) problems.push(`Invariant "${id}" uses the engine's prefix. Rename it`);
    invariants.add(id);
  }
  if (game.tickRate !== undefined) {
    if (!(game.tickRate > 0 && game.tickRate < Infinity)) {
      problems.push(`tickRate is ${_show(game.tickRate)}. Use a number of ticks per second, such as 60`);
    }
    if (game.turnBased) problems.push("A game cannot have both turnBased and tickRate. Remove one");
  }
  const systems = order("System", game.systems ?? [], problems, see);
  const reactions = order("Reaction", game.reactions ?? [], problems, see);
  const modifiers = order("Modifier", game.modifiers ?? [], problems, see);
  if (problems.length > 0) throw new Error(`Game "${game.id}" has problems:\n- ${problems.join("\n- ")}`);
  return Object.freeze({ ...game, revision: game.revision ?? 1, systems, reactions, modifiers, [_DEFINED_AT]: definedAt });
}

/**
 * Create the first world of a game. It is plain data. The same seed and options give the same world.
 * To start from a state that `setup` cannot make, write `{ ...createWorld(game, { seed }), state }`.
 *
 * @example
 * let world = createWorld(sokoban, { seed: 1, options: { level: "#@$.#" } });
 */
export function createWorld<G extends AnyGame>(game: G, start: NewWorld<G>): World<StateOf<G>> {
  const rng = createRng(seedCursor(start.seed));
  const options = _seal(start.options, "options");
  const nested = _ruleScope.active;
  _ruleScope.active = true;
  let state: StateOf<G>;
  try {
    state = _seal(game.setup(rng, options));
  } finally {
    _ruleScope.active = nested;
  }
  return Object.freeze({ tick: 0, rng: rng.snapshot(), state });
}
