// Puts games together from parts. A combined game is an ordinary game: `step` and the tools know nothing of modules.
import { _define } from "./game.ts";
import { _original } from "./observe.ts";
import { _callerFrame, _writtenAs } from "./source.ts";
import type {
  ActionRule, AnyGame, EventsOf, Fields, Invariant, ModifiableOf, ModifierRule, OptionsOf, ReactionRule, SimGame, StateOf, SystemRule,
} from "./types.ts";

type Reads<S> = Readonly<Record<string, (state: S) => unknown>>;

/** What the rules of a module get: its own part under its ID, and what it declared to read. */
type View<Id extends string, P, R> = Readonly<Record<Id, P>> & { readonly [N in keyof R]: R[N] extends (state: any) => infer V ? V : never };

/** What a module is and what it sees. `S` is the state of the game. */
type ModuleHead<S, Id extends string, P, R, E> = Readonly<{
  /** The name of its part of the state, so `state.armor` for "armor". */
  id: Id;
  /** Raise it when a rule change makes old recordings play differently. */
  revision: number;
  /** All that it sees of the game, by name. Each is worked out when a rule looks at it. */
  reads?: R & Reads<S>;
  /** Return its part of the first state. */
  setup(): P;
  /** Events that it adds. Its rules may emit these and those of the game. */
  events?: E & Readonly<Record<string, Fields>>;
}>;

/**
 * What a module does. `H` and `V` are the events and modifiable values of the game. This is an argument of its own,
 * because TypeScript knows the types of an earlier argument in all of the rules, and those of an earlier field only in some.
 */
type ModuleRules<H, V, Id extends string, P, R, A, E> = Readonly<{
  /** Actions that it adds. Like every rule here, they return the module's own part. */
  actions?: { readonly [K in keyof A]: ActionRule<View<Id, NoInfer<P>, NoInfer<R>>, A[K], H & NoInfer<E>, V, NoInfer<P>> };
  systems?: readonly SystemRule<View<Id, NoInfer<P>, NoInfer<R>>, H & NoInfer<E>, V, NoInfer<P>>[];
  /** Reactions to its own events and to those of the game. */
  reactions?: readonly ReactionRule<View<Id, NoInfer<P>, NoInfer<R>>, H & NoInfer<E>, V, NoInfer<P>>[];
  /** Changes to values that the game declares as `modifiable`. */
  modifiers?: readonly ModifierRule<View<Id, NoInfer<P>, NoInfer<R>>, V>[];
  invariants?: readonly Invariant<View<Id, NoInfer<P>, NoInfer<R>>, NoInfer<A>, H & NoInfer<E>>[];
}>;

/** What a module needs of the game that it joins. */
type Host<G> = Readonly<{ state: StateOf<G>; events: EventsOf<G>; modifiable: ModifiableOf<G> }>;

/**
 * A feature with its own part of the state and its own rules, for games that have what it needs. Create one with
 * `defineModule` and add it with `combine`.
 *
 * @typeParam P - Its part of the state.
 * @typeParam H - What it needs of a game.
 */
export type GameModule<Id extends string = string, P = any, A = any, E = any, H = any> = Readonly<{
  id: Id;
  revision: number;
  /** Return its part of the first state. */
  setup(): P;
  /** Only for types. */
  _types?: Readonly<{ part: P; actions: A; events: E; needs: (host: H) => void }>;
}>;

type AnyModule = ModuleHead<any, string, any, Reads<any>, any> & ModuleRules<any, any, string, any, Reads<any>, any, any>;
type AnyRule = Readonly<{ id: string; after?: readonly string[]; run(...given: any[]): unknown }>;
type Union<T> = (T extends unknown ? (value: T) => void : never) extends (value: infer I) => void ? I : never;
type TypesOf<M> = M extends { readonly _types?: infer T } ? NonNullable<T> : never;
type PartsOf<M> = { readonly [X in M as X extends { id: infer Id extends string } ? Id : never]: TypesOf<X> extends { part: infer P } ? P : never };
type Added<M, K extends "actions" | "events"> = Union<M extends unknown ? TypesOf<M>[K & keyof TypesOf<M>] : never>;

/** A game with modules, as an ordinary game. */
type Combined<G, M> = G extends SimGame<infer S, infer A, infer E, any, infer V>
  ? SimGame<S & PartsOf<M>, A & Added<M, "actions">, E & Added<M, "events">, OptionsOf<G>, V> : never;

/**
 * Write a feature apart from the game. The types of its rules come from the game and from `head`.
 *
 * Its rules get their own part of the state and what `reads` lists, and return their own part. They cannot
 * change anything else. To have an effect on the game, a module changes a `modifiable` value or emits an event
 * that the game reacts to.
 *
 * @param game - A game that has what the module needs. It is only used for its types.
 * @param head - Its ID, its part of the state, what it reads and its events.
 * @param rules - Actions, systems, reactions, modifiers and invariants.
 *
 * @example
 * const armor = defineModule(skirmish, {
 *   id: "armor",
 *   revision: 1,
 *   setup: () => ({ hero: 2 }),
 * }, {
 *   modifiers: [{
 *     id: "absorb",
 *     of: "damage",
 *     run: ({ armor }, amount, { target }) => target === "hero" ? Math.max(0, amount - armor.hero) : amount,
 *   }],
 * });
 */
export function defineModule<
  G extends AnyGame, const Id extends string, P, const R = {}, const A = {}, const E = {},
>(
  game: G, head: ModuleHead<StateOf<G>, Id, P, R, E>, rules: ModuleRules<EventsOf<G>, ModifiableOf<G>, Id, P, R, A, E>,
): GameModule<Id, P, A, E, Host<G>> {
  return Object.freeze({ ...head, ...rules });
}

/**
 * Add modules to a game. The result is an ordinary game with the parts of the modules beside the fields of its
 * own state. Its ID names the modules and their revisions, so a recording fits one combination.
 *
 * The order of the list has no effect. Where the order of rules from different modules matters, say so with `after`.
 *
 * @param options.after - More `after` for rules by ID, as in `{ after: { frail: ["absorb"] } }`.
 * @throws Error listing every name that is used twice, and every problem that `defineGame` finds.
 *
 * @example
 * const game = combine(skirmish, [armor, poison]);
 * createWorld(game, { seed: 7 }).state.armor.hero; // 2
 */
export function combine<G extends AnyGame, const M extends readonly GameModule<string, any, any, any, Host<G>>[]>(
  game: G, modules: M, { after = {} }: Readonly<{ after?: Readonly<Record<string, readonly string[]>> }> = {},
): Combined<G, M[number]> {
  const problems: string[] = [];
  const sorted = ([...modules] as unknown as AnyModule[]).sort((a, b) => (a.id < b.id ? -1 : 1));
  const parts = sorted.map(bind);
  const own: AnyGame = game;

  /** Join the names that the game and the modules define. */
  function join(kind: "actions" | "events"): Readonly<Record<string, any>> {
    const joined: Record<string, unknown> = { ...own[kind] };
    const owners = new Map<string, string>();
    for (const part of parts) {
      for (const [name, value] of Object.entries(part[kind])) {
        if (Object.hasOwn(joined, name)) {
          const owner = owners.get(name);
          problems.push(`${kind === "actions" ? "Action" : "Event"} "${name}" of module "${part.id}" ` +
            `is also in ${owner ? `module "${owner}"` : `"${own.id}"`}. Rename one`);
        }
        joined[name] = value;
        owners.set(name, part.id);
      }
    }
    return joined;
  }
  const [events, actions] = [join("events"), join("actions")];
  for (const [i, { id, reads = {} }] of sorted.entries()) {
    if (sorted[i - 1]?.id === id) problems.push(`Two modules have the ID "${id}". Rename one`);
    if (Object.hasOwn(reads, id)) problems.push(`Module "${id}" has its own ID under \`reads\`. Rename that entry`);
  }

  const used = new Set<string>();
  function rules(kind: "systems" | "reactions" | "modifiers"): readonly any[] {
    const all: readonly AnyRule[] = [...own[kind] ?? [], ...parts.flatMap((part) => part[kind])];
    return all.map((rule) => {
      if (!Object.hasOwn(after, rule.id)) return rule;
      used.add(rule.id);
      return { ...rule, after: [...rule.after ?? [], ...after[rule.id]] };
    });
  }
  const [systems, reactions, modifiers] = [rules("systems"), rules("reactions"), rules("modifiers")];
  for (const id of Object.keys(after)) if (!used.has(id)) problems.push(`\`after\` names "${id}", but no system, reaction or modifier has this ID`);

  const combined: AnyGame = {
    ...own,
    id: [own.id, ...sorted.map(({ id, revision }) => `${id}@${revision}`)].join("+"),
    base: own.base ?? own.id,
    events,
    setup(rng, options) {
      const state = own.setup(rng, options);
      for (const { id } of sorted) {
        if (Object.hasOwn(state, id)) throw new Error(`Module "${id}" has the name of a field in the state of "${own.id}". Rename the module`);
      }
      return { ...state, ...Object.fromEntries(sorted.map(({ id, setup }) => [id, setup()])) };
    },
    actions, systems, reactions, modifiers,
    invariants: [...own.invariants ?? [], ...parts.flatMap(({ invariants }) => invariants)],
  };
  return _define(combined, _callerFrame(), problems) as Combined<G, M[number]>;
}

/** Turn the rules of a module into rules of the whole state. */
function bind({ id, reads = {}, events = {}, actions = {}, systems = [], reactions = [], modifiers = [], invariants = [] }: AnyModule) {
  /** What the rules see. The state is private, so that nothing undeclared can be read. */
  class Seen {
    #state: any;
    constructor(state: any) {
      if (!Object.hasOwn(state, id)) {
        throw new Error(`the state has no "${id}", the part of that module. A save from before the module was added needs ` +
          "a migration. Otherwise a rule of the game returned a new state without `...state`");
      }
      this.#state = state;
    }
    static {
      const define = (name: string, get: (state: any) => unknown): void => {
        Object.defineProperty(Seen.prototype, name, { configurable: true, get(this: Seen) { return get(this.#state); } });
      };
      for (const [name, read] of Object.entries(reads)) define(name, read);
      define(id, (state) => state[id]);
    }
  }
  /** For what returns an answer. */
  const looks = <F extends ((...given: any[]) => any) | undefined>(rule: F): F =>
    rule && _writtenAs((state: any, ...rest: any[]) => rule(new Seen(state), ...rest), rule) as F;
  /** For what returns the module's next part. */
  const writes = (rule: (...given: any[]) => any) => _writtenAs((state: any, ...rest: any[]) => {
    const part = rule(new Seen(state), ...rest);
    if (part === undefined || part === _original(state)[id]) return part && state;
    return { ..._original(state), [id]: part };
  }, rule);
  const overStep = (rule: ((step: any) => any) | undefined) =>
    rule && _writtenAs((step: any) => rule({ ...step, before: new Seen(step.before), after: new Seen(step.after) }), rule);

  return {
    id, events,
    actions: Object.fromEntries(Object.entries<any>(actions).map(([name, { choices, available, run, ...rest }]) => [name, {
      ...rest, ...(choices ? { choices: looks(choices) } : {}), ...(available ? { available: looks(available) } : {}), run: writes(run),
    }])),
    systems: systems.map((rule) => ({ ...rule, run: writes(rule.run) })),
    reactions: reactions.map((rule: any) => ({ ...rule, run: writes(rule.run) })),
    modifiers: modifiers.map((rule: any) => ({ ...rule, run: looks(rule.run) })),
    invariants: invariants.map(({ when, state, step, ...rest }: any) => state
      ? { ...rest, when: looks(when), state: looks(state) } : { ...rest, when: overStep(when), step: overStep(step) }),
  };
}
