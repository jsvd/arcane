// Arcane Engine — Simulation Module Declarations
// Generated from runtime source. Do not edit manually.
// Regenerate with: ./scripts/generate-declarations.sh
//
// Import from: @arcane/runtime/sim

declare module "@arcane/runtime/sim" {
  import type { PRNGState } from "@arcane/runtime/state";
  import type { Rng } from "@arcane/runtime/state";
  /** What an action argument or event field holds. A list names the allowed strings. */
  export type Field = "int" | "number" | "string" | "boolean" | readonly string[];
  /** Named fields, for example `{ target: ["hero", "goblin"], amount: "int" }`. */
  export type Fields = {
      readonly [name: string]: Field;
  };
  type ValueOf<F> = F extends readonly (infer V)[] ? V : F extends "int" | "number" ? number : F extends "string" ? string : F extends "boolean" ? boolean : never;
  /** The values described by {@link Fields}. */
  export type ValuesOf<F> = {
      readonly [N in keyof F]: ValueOf<F[N]>;
  };
  /**
   * What a rule can use besides the state. It is only valid while the rule runs.
   *
   * @typeParam E - The game's events. In a function outside `defineGame`, write `RuleContext<typeof events>`.
   */
  export type RuleContext<E> = Readonly<{
      /** Random draws. The step stores the cursor in the world. */
      rng: Pick<Rng, "int" | "float" | "pick" | "shuffle" | "roll">;
      /** Report something that happened. Reactions to it run after the current rule returns. */
      emit<K extends keyof E>(type: K, ...values: {} extends ValuesOf<E[K]> ? [] : [ValuesOf<E[K]>]): void;
  }>;
  /** Something a player or agent can ask for. */
  export interface ActionRule<S, F, E> {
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
      run(state: S, args: ValuesOf<F>, ctx: RuleContext<E>): S;
  }
  /** A rule that runs once per tick, after the actions. */
  export interface SystemRule<S, E> {
      id: string;
      /** IDs of systems that run earlier. IDs decide where nothing is declared. */
      after?: readonly string[];
      run(state: S, ctx: RuleContext<E>): S;
  }
  /** A rule that runs for each event of one type. */
  export type ReactionRule<S, E> = {
      [K in keyof E]: {
          id: string;
          on: K;
          /** IDs of reactions to the same event that run earlier. IDs decide where nothing is declared. */
          after?: readonly string[];
          run(state: S, event: GameEvent<E, K>, ctx: RuleContext<E>): S;
      };
  }[keyof E];
  /** One step, as an invariant sees it. */
  export type Transition<S, A, E> = Readonly<{
      before: S;
      /** Every action given to the step, refused ones included. */
      actions: readonly ActionValue<A>[];
      after: S;
      events: readonly GameEvent<E>[];
      /** Actions that did not run. `index` is a position in `actions`. */
      rejected: readonly Readonly<{
          index: number;
          action: ActionValue<A>;
          reason: string;
      }>[];
  }>;
  /**
   * Something that must always hold. `state` looks at one state, `step` at what a step did.
   * Return true, or the reason why it does not hold. `step()` runs these only in a `checked` game.
   */
  export type Invariant<S, A, E> = Readonly<{
      /** Stable name. Reports and saved failures refer to it. */
      id: string;
      /** Raise it when the meaning changes, so that older results are not taken for this one. */
      revision: number;
      /** The promise, in one sentence. */
      description: string;
  }> & (Readonly<{
      state(state: S): true | string;
      /** Where the promise applies. Default: everywhere. A check that never applies is not a pass. */
      when?(state: S): boolean;
      step?: undefined;
  }> | Readonly<{
      step(step: Transition<S, A, E>): true | string;
      /** Where the promise applies. Default: everywhere. A check that never applies is not a pass. */
      when?(step: Transition<S, A, E>): boolean;
      state?: undefined;
  }>);
  /**
   * A game: its first state and every rule that can change it. Create one with `defineGame`.
   *
   * @typeParam S - The state, taken from `setup`.
   * @typeParam A - Argument fields by action name.
   * @typeParam E - Fields by event type.
   */
  export type SimGame<S, A, E> = Readonly<{
      id: string;
      /** Raise it when a rule change makes old recordings play differently. */
      revision: number;
      /** Events the rules can emit, with their fields. */
      events?: E;
      /** Return the first state. Write it above the rules, because their state type comes from here. */
      setup(rng: RuleContext<E>["rng"]): S;
      /** Actions by name. */
      actions: {
          readonly [K in keyof A]: ActionRule<NoInfer<S>, A[K], E>;
      };
      systems?: readonly SystemRule<NoInfer<S>, E>[];
      reactions?: readonly ReactionRule<NoInfer<S>, E>[];
      /** What must always hold. Tests check them, and so does every step of a `checked` game. */
      invariants?: readonly Invariant<NoInfer<S>, NoInfer<A>, NoInfer<E>>[];
      /** Time passes only when an action applies. A step without one returns the same world. */
      turnBased?: boolean;
      /** Events allowed in one step. More than this makes the step throw. Default: 1000. */
      maxEvents?: number;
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
  export type Cause = Readonly<{
      action: string;
      index: number;
  }> | Readonly<{
      system: string;
  }> | Readonly<{
      reaction: string;
      event: number;
  }>;
  type GameEvent<E, K extends keyof E = keyof E> = {
      [T in K]: Readonly<{
          type: T;
          cause: Cause;
      }> & ValuesOf<E[T]>;
  }[K];
  type ActionValue<A> = {
      [K in keyof A]: Readonly<{
          type: K;
      }> & ValuesOf<A[K]>;
  }[keyof A];
  export type AnyGame = SimGame<any, any, any>;
  /** The state of a game: `StateOf<typeof game>`. */
  export type StateOf<G> = G extends SimGame<infer S, any, any> ? S : never;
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
      /** Actions that did not run. */
      rejected: readonly Rejection<G>[];
  }>;
  export {};

  type Values = Readonly<Record<string, unknown>>;
  type Candidate = Readonly<{
      action: Values & Readonly<{
          type: string;
      }>;
      legal: boolean;
  }>;
  export {};

  /**
   * Check a game and put its rules in order. Types are inferred, so no generics are needed.
   * Systems and reactions run in the order given by `after`, then by ID. The order of the
   * lists has no effect.
   *
   * @throws Error listing every duplicate ID, unknown reference, order cycle and bad field.
   *
   * @example
   * const skirmish = defineGame({
   *   id: "skirmish",
   *   revision: 1,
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
  export declare function defineGame<S, const A, const E extends {
      readonly [type: string]: Fields;
  } = {}>(game: SimGame<S, A, E>): SimGame<S, A, E>;
  /**
   * Create the first world of a game. It is plain data, so to start from another state write
   * `{ ...createWorld(game, { seed }), state }`.
   */
  export declare function createWorld<G extends SimGame<any, any, any>>(game: G, options: {
      seed: number;
  }): World<StateOf<G>>;

  /** A world, and the step that led to it. The start of a game has no step. */
  type Moment = Readonly<{
      world: World<any>;
      step?: Readonly<{
          before: World<any>;
          actions: readonly any[];
          result: StepResult;
      }>;
  }>;
  type Check = Readonly<{
      id: string;
      revision: number;
      description: string;
      /** True, the reason why it does not hold, or null where it does not apply. */
      run(game: AnyGame, moment: Moment): true | string | null;
  }>;
  /**
   * The same game, with its invariants checked after every `step`. A step that breaks one throws, so
   * the broken world is never committed. Give it to `step` and `registerAgent` while developing, and
   * the plain game to players, whose steps then cost nothing extra.
   *
   * @example
   * const game = checked(skirmish);
   * step(game, world, [{ type: "hit" }]); // Throws: … broke an invariant: "hp-in-range" (revision 1): the goblin has -2 HP
   */
  export declare function checked<G extends AnyGame>(game: G): G;
  export {};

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
  export declare function step<G extends SimGame<any, any, any>>(game: G, world: World<StateOf<G>>, actions: readonly ActionOf<G>[]): StepResult<G>;


}
