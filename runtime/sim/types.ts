import type { PRNGState } from "../state/prng.ts";
import type { Rng } from "../state/rng.ts";

/** What an action argument or event field holds. A list names the allowed strings. */
export type Field = "int" | "number" | "string" | "boolean" | readonly string[];

/** Named fields, for example `{ target: ["hero", "goblin"], amount: "int" }`. */
export type Fields = { readonly [name: string]: Field };

type ValueOf<F> = F extends readonly (infer V)[] ? V
  : F extends "int" | "number" ? number
  : F extends "string" ? string
  : F extends "boolean" ? boolean
  : never;

/** The values described by {@link Fields}. */
export type ValuesOf<F> = { readonly [N in keyof F]: ValueOf<F[N]> };

/**
 * A value that a rule lets others change before it uses it, for example the damage of a hit:
 * `{ value: "int", about: { target: ["hero", "goblin"] } }`. `about` says which one it is.
 */
export type Modifiable = Readonly<{ value: Field; about?: Fields }>;

// `0 extends 1 & D` is true for `any` only, which `AnyGame` has here.
type ModifiedValue<D> = 0 extends 1 & D ? any : D extends { readonly value: infer F } ? ValueOf<F> : never;
type AboutOf<D> = 0 extends 1 & D ? any : D extends { readonly about: infer F } ? ValuesOf<F> : {};

/**
 * What a rule can use besides the state. It is only valid while the rule runs.
 *
 * @typeParam E - The game's events. In a function outside `defineGame`, write `RuleContext<typeof events>`.
 * @typeParam V - The game's modifiable values, for a function that calls `modify`.
 */
export type RuleContext<E, V = {}> = Readonly<{
  /** Random draws. The step stores the cursor in the world. */
  rng: Pick<Rng, "int" | "float" | "pick" | "shuffle" | "roll">;
  /** Report something that happened. Reactions to it run after the current rule returns. */
  emit<K extends keyof E>(type: K, ...values: {} extends ValuesOf<E[K]> ? [] : [ValuesOf<E[K]>]): void;
  /**
   * Give a value to its modifiers, in order, and return what they make of it. They see the state from
   * before the current rule. Without modifiers it is the same value.
   */
  modify<K extends keyof V>(
    name: K, value: ModifiedValue<V[K]>, ...about: {} extends AboutOf<V[K]> ? [] : [AboutOf<V[K]>]
  ): ModifiedValue<V[K]>;
}>;

/**
 * Something a player or agent can ask for.
 *
 * @typeParam N - What `run` returns. The state, or in a module its own part.
 */
export interface ActionRule<S, F, E, V = {}, N = S> {
  /** What the action does, for agents and tools. */
  description: string;
  /** Arguments. They are checked before `available` runs. */
  args?: F & Fields;
  /**
   * Arguments worth trying in a state, legal or not. Random play needs them for `"int"`, `"number"`
   * and `"string"` fields. For lists and booleans it tries every value.
   */
  choices?(state: S): readonly ValuesOf<F>[];
  /** Return true, or the reason why the action cannot be used now. */
  available?(state: S, args: ValuesOf<F>): true | string;
  /**
   * Return the next state. Do not edit the given one. With a named state type, write
   * `run(state, args, ctx): State`, so that TypeScript catches a misspelled field.
   */
  run(state: S, args: ValuesOf<F>, ctx: RuleContext<E, V>): N;
}

/** A rule that runs once per tick, after the actions. */
export interface SystemRule<S, E, V = {}, N = S> {
  id: string;
  /** IDs of systems that run earlier. IDs decide where nothing is declared. */
  after?: readonly string[];
  run(state: S, ctx: RuleContext<E, V>): N;
}

/** A rule that runs for each event of one type. */
export type ReactionRule<S, E, V = {}, N = S> = {
  [K in keyof E]: {
    id: string;
    on: K;
    /** IDs of reactions to the same event that run earlier. IDs decide where nothing is declared. */
    after?: readonly string[];
    run(state: S, event: GameEvent<E, K>, ctx: RuleContext<E, V>): N;
  };
}[keyof E];

/**
 * Changes a modifiable value when a rule asks for it. It gets no random numbers and cannot emit, so the
 * same state and value always give the same result.
 */
export type ModifierRule<S, V> = {
  [K in keyof V]: {
    id: string;
    /** The value that it changes. */
    of: K;
    /** IDs of modifiers of the same value that run earlier. IDs decide where nothing is declared. */
    after?: readonly string[];
    run(state: S, value: ModifiedValue<V[K]>, about: AboutOf<V[K]>): ModifiedValue<V[K]>;
  };
}[keyof V];

/** One step, as an invariant sees it. */
export type Transition<S, A, E> = Readonly<{
  before: S;
  /** Every action given to the step, refused ones included. */
  actions: readonly ActionValue<A>[];
  after: S;
  events: readonly GameEvent<E>[];
  /** Actions that ran, in order. */
  applied: readonly ActionValue<A>[];
  /** Actions that did not run. `index` is a position in `actions`. */
  rejected: readonly Readonly<{ index: number; action: ActionValue<A>; reason: string }>[];
}>;

/**
 * Why an invariant does not hold, when the reason has values in it. The `code` names the kind of
 * failure, such as `"player-below-zero"`. Shortened games and saved failures must keep it.
 */
export type Broken = Readonly<{ code: string; reason: string }>;

/**
 * Something that must always hold. `state` looks at one state, `step` at what a step did.
 * Return true, or the reason why it does not hold, alone or with a code. `step()` runs these only
 * in a `checked` game.
 */
export type Invariant<S, A, E> = Readonly<{
  /** Stable name. Reports and saved failures refer to it. */
  id: string;
  /** Raise it when the meaning changes and you keep results or failures in files, so that older ones are not taken for this one. Default: 1. */
  revision?: number;
  /** The promise, in one sentence. */
  description: string;
}> & (
  | Readonly<{
    state(state: S): true | string | Broken;
    /** Where the promise applies. Default: everywhere. A check that never applies is not a pass. */
    when?(state: S): boolean;
    step?: undefined;
  }>
  | Readonly<{
    step(step: Transition<S, A, E>): true | string | Broken;
    /** Where the promise applies. Default: everywhere. A check that never applies is not a pass. */
    when?(step: Transition<S, A, E>): boolean;
    state?: undefined;
  }>
);

/**
 * A game: its first state and every rule that can change it. Create one with `defineGame`.
 *
 * @typeParam S - The state, taken from `setup`.
 * @typeParam A - Argument fields by action name.
 * @typeParam E - Fields by event type.
 * @typeParam O - What `setup` needs to know besides the seed, such as a level.
 * @typeParam V - Modifiable values by name.
 */
export type SimGame<S, A, E, O = any, V = any> = Readonly<{
  id: string;
  /**
   * Raise it when a rule change makes old recordings play differently and you keep some in files. They are then refused
   * by name. Default: 1. A recording that plays differently is noticed without it too, by its hashes.
   */
  revision?: number;
  /** Events the rules can emit, with their fields. */
  events?: E;
  /** Values that modifiers can change, for rules that ask with `ctx.modify`. */
  modifiable?: V;
  /**
   * Return the first state. Write it above the rules, because their state type comes from here.
   * Options are plain data, so a recording can start the same game again.
   */
  setup(rng: RuleContext<E>["rng"], options: O): S;
  /** Actions by name. */
  actions: { readonly [K in keyof A]: ActionRule<NoInfer<S>, A[K], E, V> };
  systems?: readonly SystemRule<NoInfer<S>, E, V>[];
  reactions?: readonly ReactionRule<NoInfer<S>, E, V>[];
  modifiers?: readonly ModifierRule<NoInfer<S>, V>[];
  /** What must always hold. Tests check them, and so does every step of a `checked` game. */
  invariants?: readonly Invariant<NoInfer<S>, NoInfer<A>, NoInfer<E>>[];
  /** Time passes only when an action applies. A step without one returns the same world. */
  turnBased?: boolean;
  /** Ticks per second of a real-time game. Rules may rely on it. They never see the real clock. */
  tickRate?: number;
  /** Events allowed in one step. More than this makes the step throw. Default: 1000. */
  maxEvents?: number;
  /** Set by `combine`. The ID without the modules. */
  base?: string;
  /** Set by `checked`. Throws when a step broke an invariant. */
  check?(game: AnyGame, before: World<any>, actions: readonly any[], result: StepResult): void;
}>;

/** Everything needed to continue a game, as plain data. */
export type World<S> = Readonly<{
  /** Steps taken since the start. */
  tick: number;
  /** The random cursor. */
  rng: PRNGState;
  state: S;
}>;

/** The rule that emitted an event. `index` and `event` are positions in the step's actions and events. */
export type Cause =
  | Readonly<{ action: string; index: number }>
  | Readonly<{ system: string }>
  | Readonly<{ reaction: string; event: number }>;

type GameEvent<E, K extends keyof E = keyof E> =
  { [T in K]: Readonly<{ type: T; cause: Cause }> & ValuesOf<E[T]> }[K];

type ActionValue<A> = { [K in keyof A]: Readonly<{ type: K }> & ValuesOf<A[K]> }[keyof A];

/** Any game. For functions that work with all of them. */
export type AnyGame = SimGame<any, any, any>;

/** The state of a game: `StateOf<typeof game>`. */
export type StateOf<G> = G extends SimGame<infer S, any, any> ? S : never;

/** The events of a game with their fields: `EventsOf<typeof game>`. */
export type EventsOf<G> = G extends SimGame<any, any, infer E> ? E : never;

/** The modifiable values of a game: `ModifiableOf<typeof game>`. */
export type ModifiableOf<G> = G extends SimGame<any, any, any, any, infer V> ? V : never;

/** The start options of a game: `OptionsOf<typeof game>`. */
export type OptionsOf<G> = G extends SimGame<any, any, any, infer O> ? O : never;

/** How a new world starts. `options` is required when `setup` needs it. */
export type NewWorld<G> = Readonly<{ seed: number } &
  (undefined extends OptionsOf<G> ? { options?: OptionsOf<G> } : { options: OptionsOf<G> })>;

/** Every action of a game, as `{ type, ...args }`: `ActionOf<typeof game>`. */
export type ActionOf<G> = G extends SimGame<any, infer A, any> ? ActionValue<A> : never;

/** Every event of a game, as `{ type, cause, ...values }`: `EventOf<typeof game>`. */
export type EventOf<G> = G extends SimGame<any, any, infer E> ? GameEvent<E> : never;

/** An action that did not run. */
export type Rejection<G extends AnyGame = AnyGame> = Readonly<{
  /** Position in the actions given to the step. */
  index: number;
  action: ActionOf<G>;
  reason: string;
}>;

/** What one step did. */
export type StepResult<G extends AnyGame = AnyGame> = Readonly<{
  world: World<StateOf<G>>;
  /** What happened, in order. */
  events: readonly EventOf<G>[];
  /** Actions that ran, in order. A recording keeps these. */
  applied: readonly ActionOf<G>[];
  /** Actions that did not run. */
  rejected: readonly Rejection<G>[];
}>;
