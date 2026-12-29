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
   * A value that a rule lets others change before it uses it, for example the damage of a hit:
   * `{ value: "int", about: { target: ["hero", "goblin"] } }`. `about` says which one it is.
   */
  export type Modifiable = Readonly<{
      value: Field;
      about?: Fields;
  }>;
  type ModifiedValue<D> = 0 extends 1 & D ? any : D extends {
      readonly value: infer F;
  } ? ValueOf<F> : never;
  type AboutOf<D> = 0 extends 1 & D ? any : D extends {
      readonly about: infer F;
  } ? ValuesOf<F> : {};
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
      modify<K extends keyof V>(name: K, value: ModifiedValue<V[K]>, ...about: {} extends AboutOf<V[K]> ? [] : [AboutOf<V[K]>]): ModifiedValue<V[K]>;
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
      rejected: readonly Readonly<{
          index: number;
          action: ActionValue<A>;
          reason: string;
      }>[];
  }>;
  /**
   * Why an invariant does not hold, when the reason has values in it. The `code` names the kind of
   * failure, such as `"player-below-zero"`. Shortened games and saved failures must keep it.
   */
  export type Broken = Readonly<{
      code: string;
      reason: string;
  }>;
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
  }> & (Readonly<{
      state(state: S): true | string | Broken;
      /** Where the promise applies. Default: everywhere. A check that never applies is not a pass. */
      when?(state: S): boolean;
      step?: undefined;
  }> | Readonly<{
      step(step: Transition<S, A, E>): true | string | Broken;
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
      actions: {
          readonly [K in keyof A]: ActionRule<NoInfer<S>, A[K], E, V>;
      };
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
  export type NewWorld<G> = Readonly<{
      seed: number;
  } & (undefined extends OptionsOf<G> ? {
      options?: OptionsOf<G>;
  } : {
      options: OptionsOf<G>;
  })>;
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
  export {};

  type Values = Readonly<Record<string, unknown>>;
  type Candidate = Readonly<{
      action: Values & Readonly<{
          type: string;
      }>;
      legal: boolean;
  }>;
  /**
   * Every action that the rules allow in a state, for a policy to choose from. Lists and booleans give
   * all their values. Other arguments come from the action's `choices`.
   *
   * @throws Error if an action needs `choices` and has none.
   *
   * @example
   * const [first] = legalActions(skirmish, world.state); // { type: "equip", item: "sword" }
   */
  export declare function legalActions<G extends AnyGame>(game: G, state: StateOf<G>): readonly ActionOf<G>[];
  export {};

  /** Where two values first differ. A missing field reads as `undefined`. */
  export type Difference = Readonly<{
      /** For example `state.units[0].hp`. */
      path: string;
      expected: unknown;
      actual: unknown;
  }>;
  type Values = Readonly<Record<string, unknown>>;
  /** Return the first difference between two worlds, or null. The state comes before the random cursor. */
  /** A short name for a text. */
  /** A short name for everything in a world. Equal worlds have equal hashes in every host. */
  export {};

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
  export declare function defineGame<S, const A, const E extends {
      readonly [type: string]: Fields;
  } = {}, O = undefined, const V extends {
      readonly [name: string]: Modifiable;
  } = {}>(game: SimGame<S, A, E, O, V>): SimGame<S, A, E, O, V>;
  /**
   * Create the first world of a game. It is plain data. The same seed and options give the same world.
   * To start from a state that `setup` cannot make, write `{ ...createWorld(game, { seed }), state }`.
   *
   * @example
   * let world = createWorld(sokoban, { seed: 1, options: { level: "#@$.#" } });
   */
  export declare function createWorld<G extends AnyGame>(game: G, start: NewWorld<G>): World<StateOf<G>>;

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
      /** True, why it does not hold, or null where it does not apply. */
      run(game: AnyGame, moment: Moment): true | string | Broken | null;
  }>;
  /**
   * Throw if a state breaks one of the game's `state` invariants. Promises about steps are not checked.
   * Use it to refuse a save that the rules could not have made. A store then also refuses to write one.
   *
   * @example
   * createSaveStore<State>({ version: 1, validate: (state) => assertState(game, state) });
   * createSaveStore<World<State>>({ version: 1, validate: ({ state }) => assertState(game, state) });
   */
  export declare function assertState<G extends AnyGame>(game: G, state: StateOf<G>): void;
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

  type Described = Omit<GameManifest, "problems" | "unknown">;
  /** A path that a view is declared to read. */
  type DeclaredRead = Readonly<{
      by: string;
      path: string;
  }>;
  export {};

  /**
   * Read a manifest from JSON text, for example in a tool or a CI job.
   *
   * @throws Error if the text has another format or version, a field that does not fit, or a name that
   *   nothing in it defines.
   */
  export declare function parseManifest(json: string): GameManifest;

  /**
   * Where a rule is written, as "file:line" from the project folder, the one that holds `runtime/`.
   * The line is the first one in the rule that uses its input. Null means that it could not be found.
   */
  type Place = string | null;
  /**
   * What something is and its ID: "action:move", "guard:move", "system:enemies", "reaction:loot", "modifier:absorb",
   * "view:hud" or "invariant:hp". In `about` also "event:damage", "modifiable:damage", "run:escape" or "game:dungeon".
   */
  type Ref = string;
  /** How often something ran in each run. Empty means never, so nothing is known about what it does. */
  type Calls = Readonly<Record<string, number>>;
  /** Something that reads a field. */
  type Reader = Readonly<{
      by: Ref;
      /** "observed" means seen in the listed runs. "declared" means that someone wrote it down. */
      basis: "observed" | "declared";
      /** The object was copied or passed on as a whole. Which of its fields matter is unknown. */
      whole?: true;
      /** The first line that read it. */
      at: Place;
      /** The runs in which it was seen. */
      runs?: readonly string[];
  }>;
  /** Something that changed a field. */
  type Writer = Readonly<{
      by: Ref;
      basis: "observed";
      runs: readonly string[];
  }>;
  /** "inferred" means that the rule's own text names the event or value. It may use it under conditions that no run met. */
  type Emitter = Readonly<{
      by: Ref;
      basis: "observed" | "inferred";
      runs?: readonly string[];
  }>;
  type Problem = Readonly<{
      kind: "undeclared-order" | "event-cycle" | "unresolved-path";
      message: string;
      /** What it is about, and where each of them is. */
      about: readonly Ref[];
      at: readonly Place[];
      /** The fields or events involved. */
      names: readonly string[];
  }>;
  /**
   * What a game consists of and what its rules were seen to do. It is plain data for tools, and the same
   * game and runs always give the same text. Observed entries are never complete: they cover the listed runs only.
   */
  export type GameManifest = Readonly<{
      format: "arcane.manifest";
      version: 1;
      game: string;
      revision: number;
      turnBased: boolean;
      /** Ticks per second, or null for a game without fixed ticks. */
      tickRate: number | null;
      /** Where `defineGame` is called. */
      source: Place;
      /** By name. */
      actions: readonly Readonly<{
          id: string;
          description: string;
          args: Fields;
          source: Place;
          calls: Calls;
          /** `available`, or null if the action can always be used. */
          guard: Readonly<{
              source: Place;
              calls: Calls;
          }> | null;
      }>[];
      /** In the order in which they run. */
      systems: readonly Readonly<{
          id: string;
          after: readonly string[];
          source: Place;
          calls: Calls;
      }>[];
      /** In the order in which they run. Only the order within one event matters. */
      reactions: readonly Readonly<{
          id: string;
          on: string;
          after: readonly string[];
          source: Place;
          calls: Calls;
      }>[];
      /** In the order in which they run. Only the order within one value matters. */
      modifiers: readonly Readonly<{
          id: string;
          of: string;
          after: readonly string[];
          source: Place;
          calls: Calls;
      }>[];
      /** By name. The rules that ask for each value, and its modifiers in the order in which they run. */
      modifiable: readonly Readonly<{
          id: string;
          value: Field;
          about: Fields;
          askers: readonly Emitter[];
          modifiers: readonly string[];
      }>[];
      /** By name. `reactions` is in the order in which they run. */
      events: readonly Readonly<{
          id: string;
          fields: Fields;
          emitters: readonly Emitter[];
          reactions: readonly string[];
      }>[];
      /** By ID. What an invariant reads is what it protects. */
      invariants: readonly Readonly<{
          id: string;
          revision: number;
          description: string;
          source: Place;
          calls: Calls;
      }>[];
      /** Code outside the game that looks at its state. */
      views: readonly Readonly<{
          id: string;
          source: Place;
          calls: Calls;
      }>[];
      /** Fields with a known reader or writer. "[*]" is any entry of a list. */
      paths: readonly Readonly<{
          path: string;
          readers: readonly Reader[];
          writers: readonly Writer[];
      }>[];
      /** What was played to observe the rules. */
      runs: readonly Readonly<{
          id: string;
          ticks: number;
          actions: Calls;
          test: string | null;
      }>[];
      /** Things that are probably mistakes. */
      problems: readonly Problem[];
      /** What the manifest cannot tell. It is never empty. */
      unknown: readonly Readonly<{
          about: Ref;
          reason: string;
      }>[];
  }>;
  export type ManifestOptions<G extends AnyGame> = Readonly<{
      /**
       * Recordings to play, by name. Their steps show which fields each rule reads and writes. `test` names a test
       * file that plays the same run, as `arcane test` takes it. It is copied, not checked.
       */
      runs?: Readonly<Record<string, Readonly<{
          recording: Recording<G>;
          test?: string;
      }>>>;
      /**
       * Code outside the game that looks at the state, by name. Give the function that the screen calls, and
       * it is called with every world of the runs to see what it reads. If there is none, list the paths.
       */
      views?: Readonly<Record<string, ((state: StateOf<G>) => unknown) | readonly string[]>>;
  }>;
  /**
   * Describe a game: its actions, its rules in the order they run, its events, and who reads and writes each field.
   *
   * Without options nothing is played. Each rule is only called with an input that throws on first use, to
   * find its line. Give `runs` to see what the rules do, and `views` to include the screen.
   *
   * @throws Error if a recording does not play the same with these rules.
   *
   * @example
   * const manifest = describeGame(encounter, {
   *   runs: { damage: { recording, test: "src/encounter.test.ts" } },
   *   views: { status: statusText },
   * });
   * const hp = manifest.paths.find(({ path }) => path === "state.game.player.hp");
   * hp.writers; // [{ by: "system:enemies", basis: "observed", runs: ["damage"] }]
   */
  export declare function describeGame<G extends AnyGame>(game: G, options?: ManifestOptions<G>): GameManifest;
  export {};

  type Id = string | number;
  /** The names of the fields that hold a number. */
  type NumberField<T> = {
      [K in keyof T]-?: T[K] extends number ? K : never;
  }[keyof T] & string;
  /**
   * Where things are between two ticks, for drawing them on a screen that shows more pictures than there are ticks.
   *
   * Returns what is there `now`, in the same order, with `x` and `y` on the way from `before`. Everything else
   * comes from `now`: which drawing of an animation somebody shows cannot be mixed. Things that are new stand where
   * they are, and things that are gone are not in the list. Neither list is changed.
   *
   * @param before - The same things one tick earlier, found by their `id`. If your rules change things in place,
   *   copy the places at the start of each tick, or both lists are the same.
   * @param now - The things after the last tick.
   * @param fraction - How far to go, from 0 for `before` to 1 for `now`. Take `fraction` of the ticker.
   * @param options.jump - Whoever moved further than this in one tick went to another place, and does not slide
   *   there. Default: no limit.
   * @param options.also - More fields with numbers to mix, such as `["z"]`. Not for angles, which would turn the
   *   long way round at 360 degrees.
   *
   * @example
   * let before: { id: number; x: number; y: number }[] = [];
   * ticker.advance(dt, () => {
   *   before = birds.map(({ id, x, y }) => ({ id, x, y }));
   *   moveBirds(birds);
   * });
   * for (const bird of mixPlaces(before, birds, ticker.fraction, { jump: 100 })) drawBird(bird);
   */
  export declare function mixPlaces<T extends Readonly<{
      id: Id;
      x: number;
      y: number;
  }>, F extends NumberField<T> = never>(before: readonly Readonly<Pick<T, "id" | "x" | "y" | F>>[], now: readonly T[], fraction: number, options?: Readonly<{
      jump?: number;
      also?: readonly F[];
  }>): T[];
  export {};

  type Reads<S> = Readonly<Record<string, (state: S) => unknown>>;
  /** What the rules of a module get: its own part under its ID, and what it declared to read. */
  type View<Id extends string, P, R> = Readonly<Record<Id, P>> & {
      readonly [N in keyof R]: R[N] extends (state: any) => infer V ? V : never;
  };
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
      actions?: {
          readonly [K in keyof A]: ActionRule<View<Id, NoInfer<P>, NoInfer<R>>, A[K], H & NoInfer<E>, V, NoInfer<P>>;
      };
      systems?: readonly SystemRule<View<Id, NoInfer<P>, NoInfer<R>>, H & NoInfer<E>, V, NoInfer<P>>[];
      /** Reactions to its own events and to those of the game. */
      reactions?: readonly ReactionRule<View<Id, NoInfer<P>, NoInfer<R>>, H & NoInfer<E>, V, NoInfer<P>>[];
      /** Changes to values that the game declares as `modifiable`. */
      modifiers?: readonly ModifierRule<View<Id, NoInfer<P>, NoInfer<R>>, V>[];
      invariants?: readonly Invariant<View<Id, NoInfer<P>, NoInfer<R>>, NoInfer<A>, H & NoInfer<E>>[];
  }>;
  /** What a module needs of the game that it joins. */
  type Host<G> = Readonly<{
      state: StateOf<G>;
      events: EventsOf<G>;
      modifiable: ModifiableOf<G>;
  }>;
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
      _types?: Readonly<{
          part: P;
          actions: A;
          events: E;
          needs: (host: H) => void;
      }>;
  }>;
  type Union<T> = (T extends unknown ? (value: T) => void : never) extends (value: infer I) => void ? I : never;
  type TypesOf<M> = M extends {
      readonly _types?: infer T;
  } ? NonNullable<T> : never;
  type PartsOf<M> = {
      readonly [X in M as X extends {
          id: infer Id extends string;
      } ? Id : never]: TypesOf<X> extends {
          part: infer P;
      } ? P : never;
  };
  type Added<M, K extends "actions" | "events"> = Union<M extends unknown ? TypesOf<M>[K & keyof TypesOf<M>] : never>;
  /** A game with modules, as an ordinary game. */
  type Combined<G, M> = G extends SimGame<infer S, infer A, infer E, any, infer V> ? SimGame<S & PartsOf<M>, A & Added<M, "actions">, E & Added<M, "events">, OptionsOf<G>, V> : never;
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
  export declare function defineModule<G extends AnyGame, const Id extends string, P, const R = {}, const A = {}, const E = {}>(game: G, head: ModuleHead<StateOf<G>, Id, P, R, E>, rules: ModuleRules<EventsOf<G>, ModifiableOf<G>, Id, P, R, A, E>): GameModule<Id, P, A, E, Host<G>>;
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
  export declare function combine<G extends AnyGame, const M extends readonly GameModule<string, any, any, any, Host<G>>[]>(game: G, modules: M, { after }?: Readonly<{
      after?: Readonly<Record<string, readonly string[]>>;
  }>): Combined<G, M[number]>;
  export {};

  /** Something seen of one rule, guard, view or invariant, in the named runs. */
  type Seen<T> = T & {
      by: string;
      runs: Set<string>;
  };
  type SeenRead = Seen<{
      path: string;
      whole: boolean;
      at: string | null;
  }>;
  type Observer = Readonly<{
      /** Name the run that the next calls belong to. */
      begin(name: string): void;
      /** The same game, with every rule watched. */
      watched<G extends AnyGame>(game: G): G;
      /** Call something that only looks at states, such as a view. */
      look(by: string, view: (track: (state: unknown) => unknown) => unknown): void;
      /** Fields that were read, one entry per rule and field. `at` is the first line that read it. */
      reads(): readonly SeenRead[];
      writes(): readonly Seen<{
          path: string;
      }>[];
      emits(): readonly Seen<{
          event: string;
      }>[];
      /** Which rules asked for which modifiable values. */
      asks(): readonly Seen<{
          value: string;
      }>[];
      /** How often each rule ran, by run. */
      calls: ReadonlyMap<string, Readonly<Record<string, number>>>;
      /** Rules whose reads could not be followed, with the reason. */
      untracked: ReadonlyMap<string, string>;
  }>;
  export {};

  /** The forks that led to a branch, the oldest first. The parent of the first one is the original run. */
  export type Lineage = readonly Readonly<{
      name: string;
      /** The tick where it left its parent. */
      tick: number;
      /** The hash of the world there. A parent recorded with hashes has the same one for that tick. */
      world: string;
  }>[];
  /** How a run starts: a new world, or an existing one such as a loaded save or a `fork`. */
  export type StartOf<G> = NewWorld<G> | Readonly<{
      world: World<StateOf<G>>;
      lineage?: Lineage;
  }>;
  /**
   * A run of a game as plain data: how it started and which actions ran in each tick.
   * It plays the same only with the rules that made it, so it names them.
   */
  export type Recording<G extends AnyGame = AnyGame> = Readonly<{
      format: "arcane.recording";
      version: 1;
      /** The game's ID. */
      game: string;
      /** The game's revision. */
      revision: number;
      /** Ticks per second, for a real-time game. */
      tickRate?: number;
      start: StartOf<G>;
      /**
       * The first and last tick that were played before `start` and that the recorder no longer had, counted
       * from its own start. Left out when nothing is missing.
       */
      missing?: Readonly<{
          from: number;
          to: number;
      }>;
      /** The actions of each tick, in order. Refused actions are left out, because they change nothing. */
      ticks: readonly (readonly ActionOf<G>[])[];
      /** A hash of the first world, then of the world after each tick. It tells which tick differs, but not where. */
      hashes?: readonly string[];
      /** Whole worlds along the way. A replay can name the field that differs at these ticks. */
      checkpoints?: readonly World<StateOf<G>>[];
  }>;
  /** What a recorder keeps, and for how long. */
  export type RecorderOptions = Readonly<{
      /**
       * How many of the last ticks to keep, or `"all"`. Older ones are dropped with their hashes and
       * checkpoints, in blocks, so up to a tenth more are held, or up to one `checkpointEvery`. The recording
       * then starts from a later world and lists what is `missing`. Default: 36,000, ten minutes at 60 per second.
       */
      keep?: number | "all";
      /** Keep a hash of each tick. Default: true. */
      hashes?: boolean;
      /** Keep the world at every tick divisible by this. Use 1 to find the exact field that differs. Default: none. */
      checkpointEvery?: number;
  }>;
  /** Collects the steps of a run. */
  export type Recorder<G extends AnyGame> = Readonly<{
      /** The latest world. */
      world: World<StateOf<G>>;
      /** The tick where `recording()` starts now. Later than the first tick once ticks were dropped. */
      first: number;
      /**
       * Add one step. Call it from the game's `commit`, so that keys and agents are both recorded.
       * A world that was recorded before, as from an agent's rewind, is gone back to.
       *
       * @throws Error if the step does not follow the latest world.
       */
      record(result: StepResult<G>): void;
      /**
       * Go back to a world that was recorded, for example after an undo. The recording then has only the
       * ticks that led to it and were not dropped. It must be the same object, not a copy.
       */
      rewind(world: World<StateOf<G>>): void;
      /** Drop every tick up to the latest world, and go on from there. */
      clear(): void;
      /** The ticks from `first` to the latest world. Later steps do not change what it returned. */
      recording(): Recording<G>;
  }>;
  /** The first tick of a replay that did not match its recording. */
  export type Divergence<G extends AnyGame = AnyGame> = Readonly<{
      /** `world.tick` after the step that differs. The start is the tick before the first step. */
      tick: number;
      /** The last tick known to match, or null. Between the two, the recording has nothing to compare. */
      lastMatch: number | null;
      /** The recorded actions of that tick. */
      actions: readonly ActionOf<G>[];
      /** The first field that differs, or null when the recording has no world to compare with. */
      difference: Difference | null;
      /** All of the above in one sentence. */
      message: string;
  }>;
  /** What a replay did. */
  export type ReplayResult<G extends AnyGame = AnyGame> = Readonly<{
      /** The last world played. */
      world: World<StateOf<G>>;
      /** Worlds compared with the recording, the first one included. 0 means that the replay proves nothing. */
      checked: number;
      /** Where the run left the recording, or null. The replay stops there. */
      divergence: Divergence<G> | null;
  }>;
  /**
   * Record a run. Give it every step result, from the same `commit` that updates the live world.
   *
   * @example
   * const recorder = createRecorder(sokoban, { seed: 1, options: { level } });
   * let world = recorder.world;
   * function commit(result: StepResult<typeof sokoban>) {
   *   world = result.world;
   *   recorder.record(result);
   * }
   * // Later, for example in a bug report:
   * const json = encodeRecording(recorder.recording());
   */
  export declare function createRecorder<G extends AnyGame>(game: G, start: StartOf<G>, options?: RecorderOptions): Recorder<G>;
  /** Write a recording as text. Worlds in it share what did not change between them, so checkpoints stay small. */
  export declare function encodeRecording<G extends AnyGame>(recording: Recording<G>): string;
  /**
   * Read a recording. Its actions and worlds are checked when `replay` runs them.
   *
   * @throws Error if the text is damaged or has another format or version.
   */
  export declare function decodeRecording<G extends AnyGame>(json: string): Recording<G>;
  /**
   * Play a recording through `step` and compare each tick with what was recorded.
   *
   * The replay stops at the first tick that differs. It then reports the actions of that tick, and
   * the field and both values if the recording has a checkpoint there. An action that the rules now
   * refuse also counts, because a recording only has actions that ran.
   *
   * @param options.to - Stop at this tick, for example to look at the world there.
   * @throws Error if the recording is from another game, revision or tick rate, if `to` is outside it,
   *   or if a rule throws.
   *
   * @example
   * const { world, divergence } = replay(sokoban, decodeRecording(json));
   * assert.equal(divergence?.message, undefined);
   */
  export declare function replay<G extends AnyGame>(game: G, recording: Recording<G>, options?: Readonly<{
      to?: number;
  }>): ReplayResult<G>;

  type RuleScope = {
      active: boolean;
  };
  export {};

  /**
   * The world at a tick of a recording, played from the nearest checkpoint before it. Nothing else happens:
   * no events are returned, and the recording and its recorder stay as they are. The world is compared with
   * the hash that the recording has for it.
   *
   * To go on from there, `fork`. To see what the next step did, play `recording.ticks` from there with `step`.
   *
   * @throws Error if the recording is from other rules or does not play the same any more, if it does not
   *   have the tick.
   *
   * @example
   * const recording = recorder.recording();       // made with { checkpointEvery: 60 }
   * const before = seek(encounter, recording, 2);
   */
  export declare function seek<G extends AnyGame>(game: G, recording: Recording<G>, tick: number): World<StateOf<G>>;
  /**
   * Start a branch at a tick of a recording. Give the result to `createRecorder` or `createTASSession`, and
   * play on with that. The recording does not change, so its run can go on too.
   *
   * A recording of the branch starts with its own copy of the world, so it needs neither the parent nor its file.
   *
   * @throws Error in the same cases as `seek`, before anything is created.
   *
   * @example
   * const recording = recorder.recording();
   * const wait = createRecorder(encounter, fork(encounter, recording, 2, "wait"));
   * const flee = createRecorder(encounter, fork(encounter, recording, 2, "flee"));
   * wait.recording().start; // { world, lineage: [{ name: "wait", tick: 2, world: "0a…" }] }
   */
  export declare function fork<G extends AnyGame>(game: G, recording: Recording<G>, tick: number, name: string): Readonly<{
      world: World<StateOf<G>>;
      lineage: Lineage;
  }>;

  type Frame = Readonly<{
      url: string;
      line: number;
  }>;
  /** Finds places in one game. Null means unknown. */
  type Finder = Readonly<{
      /** Where the game is defined. */
      source: string | null;
      /** Where a rule starts. */
      of(rule: unknown): string | null;
      /** The innermost line of the game that is running now. */
      reading(): string | null;
  }>;
  export {};

  type Values = Readonly<Record<string, unknown>>;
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
  export declare function step<G extends AnyGame>(game: G, world: World<StateOf<G>>, actions: readonly ActionOf<G>[]): StepResult<G>;
  /** What one modifier did to a value. */
  export type Modified = Readonly<{
      id: string;
      of: string;
      about: Values;
      before: unknown;
      after: unknown;
  }>;
  type Watch = Readonly<{
      /** Called with the state before each rule, without a cause, and after it, with the rule as the cause. */
      state(state: unknown, cause: Cause | null): void;
      /** Called after each modifier that the current rule asked. */
      modified(by: Modified): void;
  }>;
  export {};

  /**
   * What a ticker needs to know of a game whose rules are plain functions, without `defineGame`: how often
   * they run, and the names of what the player does once, such as `["jump", "strike"]`.
   */
  export type TickRules = Readonly<{
      tickRate: number;
      actions?: readonly string[];
  }>;
  /** What waits for the next tick: an action of the game, or one of the names in `actions`. */
  export type QueuedAction<G> = G extends AnyGame ? ActionOf<G> : G extends {
      readonly actions: readonly (infer Name)[];
  } ? Name : never;
  /** Turns measured frame time into whole ticks. */
  export type Ticker<G extends AnyGame | TickRules> = Readonly<{
      /**
       * Add the time of one frame, in seconds, and call `tick` once for each whole tick that is due.
       * `once` holds the actions queued since the last tick. Put them into the step with the held keys.
       * Returns the number of ticks that ran, which is often 0 on a fast screen. Then the picture shows no new
       * tick, so do not start effects, or 120 pictures a second have twice as many of them as 60.
       */
      advance(dt: number, tick: (once: QueuedAction<G>[]) => void): number;
      /** Do something once, on the next tick. Use it for key presses, which last one frame. Ignored while paused. */
      queue(action: QueuedAction<G>): void;
      /** Stop time, also in the middle of a frame that has more ticks to run. */
      pause(): void;
      /** Continue. Time spent paused is not made up. */
      resume(): void;
      paused: boolean;
      /**
       * How far the current time is past the last tick, from 0 up to 1. To move smoothly on a fast screen,
       * draw at `previous + (current - previous) * fraction`. {@link mixPlaces} does so for a list.
       */
      fraction: number;
  }>;
  /**
   * Run a real-time game at its `tickRate`, whatever the frame rate. The rules never see frame time,
   * so the same actions in the same ticks give the same worlds on every machine.
   *
   * If frames take too long, at most `maxCatchUp` ticks run per frame and the rest of the time is
   * dropped. The game then slows down instead of falling further behind.
   *
   * @param game - A game with a `tickRate`. If your rules are plain functions, only the rate and the names of
   *   what the player does once.
   * @param options.maxCatchUp - Most ticks in one frame. Default: 5.
   *
   * @example
   * const ticker = createTicker(breakout);
   * app.onFrame(({ dt }) => {
   *   if (isKeyPressed("Space")) ticker.queue({ type: "launch" });
   *   ticker.advance(dt, (once) => {
   *     const held = isKeyDown("ArrowLeft") ? [{ type: "move", direction: "left" } as const] : [];
   *     commit(step(breakout, world, [...held, ...once]));
   *   });
   *   draw(previous, world, ticker.fraction);
   * });
   *
   * @example
   * // Rules in plain functions, without defineGame
   * const ticker = createTicker({ tickRate: 60, actions: ["jump"] });
   * app.onFrame(({ dt }) => {
   *   if (isKeyPressed("Space")) ticker.queue("jump");
   *   ticker.advance(dt, (once) => tick(state, { right: isKeyDown("ArrowRight"), once }));
   * });
   */
  export declare function createTicker<const G extends AnyGame | TickRules>(game: G, options?: Readonly<{
      maxCatchUp?: number;
  }>): Ticker<G>;

  /** A field that a rule looked at before it wrote. This is not proof that it made a difference. */
  type FieldRead = Readonly<{
      /** As in the manifest: `[*]` is any entry of a list. */
      path: string;
      /** Its value then. Left out for an object that was taken whole and for entries of a list. */
      value?: unknown;
      /** The object was copied or passed on as a whole. Which of its fields matter is unknown. */
      whole?: true;
      /** The first line that read it, or null if unknown. */
      at: string | null;
  }>;
  /** One rule that ran, and what for. */
  type RuleRun = Readonly<{
      /** The rule, named as in the manifest: "action:strike", "system:heal" or "reaction:wound". */
      by: string;
      /** Where it is written, as "file:line". Null means unknown. */
      source: string | null;
      /** A hash of the rule's own text, for `staleRules`. Hosts keep the text differently, so it only fits one of them. */
      code: string;
      /** For an action: what was asked for. */
      action?: Readonly<{
          type: string;
          [argument: string]: unknown;
      }>;
      /** For a reaction: the event it answered. `index` is its position in the events of the step. */
      event?: Readonly<{
          index: number;
          type: string;
          values: Readonly<Record<string, unknown>>;
      }>;
  }>;
  /** What one modifier did to a value that the writer asked for. */
  type ModifierRun = Pick<RuleRun, "source" | "code"> & Readonly<{
      /** The modifier, as in "modifier:absorb". */
      by: string;
      /** The value, and which one it was about. */
      of: string;
      about: Readonly<Record<string, unknown>>;
      before: unknown;
      after: unknown;
  }>;
  /** One change of the field. */
  type FieldWrite = Readonly<{
      /** The rule that ran while the field changed, or null when it changed outside every rule. */
      by: string | null;
      before: unknown;
      after: unknown;
      /** From the action or system that began it to the rule that wrote. Empty when `by` is null. */
      causes: readonly RuleRun[];
      /** The modifiers that the writer asked, in order, for this field or for others. Left out when it asked none. */
      modified?: readonly ModifierRun[];
      /** What the writer looked at. Only `explainChange` finds out. Left out when it is not known. */
      reads?: readonly FieldRead[];
  }>;
  /** Why a field has its value after one tick. Plain data. */
  export type Explanation = Readonly<{
      game: string;
      revision: number;
      field: string;
      /** The tick of the world that the values are from, or null when there is no such tick. */
      tick: number | null;
      /**
       * "complete": every change has its rule. No change at all counts too.
       * "incomplete": some of it is known. "unknown": none of it is, and `writes` names no rule.
       */
      attribution: "complete" | "incomplete" | "unknown";
      /** The value after the tick before, and after this one. Both `undefined` when they are not known. */
      from: unknown;
      to: unknown;
      /** Every change within the tick, in order. Each begins with the value that the one before it left. */
      writes: readonly FieldWrite[];
      /** What is not known, and why. */
      unknown: readonly string[];
  }>;
  export type TracerOptions = Readonly<{
      /**
       * Fields to trace, with everything in them. `[*]` is any entry of a list, as in `state.units[*].hp`.
       * Default: the whole state, which also keeps old versions of everything that changed.
       */
      fields?: readonly string[];
      /** How many writes, modified values and events to hold, or `"all"`. Whole ticks are dropped, the oldest first. Default: 10,000. */
      keep?: number | "all";
  }>;
  /** Steps a game and remembers which rule changed what. */
  export type Tracer<G extends AnyGame> = Readonly<{
      /** The first and last tick that can be explained, or null before the first step. After a drop, `first` can be later than `last`. */
      first: number | null;
      last: number | null;
      /** Writes, modified values and events held now. Never more than `keep`. */
      held: number;
      /**
       * The same as `step(game, world, actions)`, with the same result. Use it where the live world is stepped,
       * and plain `step` for previews. A world from another run or from before a rewind starts the trace over.
       */
      step(world: World<StateOf<G>>, actions: readonly ActionOf<G>[]): StepResult<G>;
      /**
       * Explain a field at a tick, or its latest change if no tick is given. What the trace cannot
       * tell is reported as unknown.
       *
       * @throws Error if the path cannot be read, or has a `[*]`.
       */
      explain(field: string, tick?: number): Explanation;
  }>;
  /** Keys from the state inwards. Null stands for `[*]`. */
  export type Path = readonly (string | null)[];
  /**
   * Trace a game: step it, and later ask which rules changed a field, from the action or system that began it
   * to the write. A game that is stepped with plain `step` is not traced and pays nothing.
   *
   * Only what was seen is reported. A change that no rule made, such as an edited world, has no writer.
   *
   * @example
   * const tracer = createTracer(skirmish, { fields: ["state.goblin.hp"] });
   * world = tracer.step(world, [{ type: "hit" }]).world;
   * const { writes, from, to } = tracer.explain("state.goblin.hp");
   * writes[0].by;                             // "reaction:hurt"
   * writes[0].causes.map(({ by }) => by);     // ["action:hit", "reaction:hurt"]
   */
  export declare function createTracer<G extends AnyGame>(game: G, options?: TracerOptions): Tracer<G>;
  /**
   * Explain a field at a tick of a recording. The tick is played again with these rules and compared with the
   * recording. The result is what a tracer said in the live game, and also what each writer looked at.
   *
   * @throws Error if the recording is from another game or revision, if these rules play it differently, if the
   *   path cannot be read.
   *
   * @example
   * const { writes } = explainChange(skirmish, decodeRecording(json), "state.goblin.hp", 12);
   * writes[0].reads; // [{ path: "state.goblin.armor", value: 2, at: "src/rules.ts:14" }, …]
   */
  export declare function explainChange<G extends AnyGame>(game: G, recording: Recording<G>, field: string, tick: number): Explanation;
  /** A rule of an explanation that is not the same any more. */
  type StaleRule = Readonly<{
      /** The rule, or "game:duel" when the game or its revision is another one. Nothing in the explanation can be trusted then. */
      by: string;
      /** "moved": the same text on another line. "changed": other text, or text from another host. */
      reason: "moved" | "changed" | "gone" | "revision";
      /** Its line in the explanation, and now. */
      was: string | null;
      now: string | null;
  }>;
  /**
   * Compare an explanation with the rules as they are now, for example after a reload. An empty list means that
   * each rule in it has the same text and line. It does not cover functions that the rules call: a replay
   * of the recording shows whether those still give the same result.
   */
  export declare function staleRules(game: AnyGame, explanation: Explanation): readonly StaleRule[];
  export {};

  /**
   * Sine of an angle in radians, the same in every host. Use it in rules instead of `Math.sin`, whose
   * last digit sometimes differs between Node and `arcane dev`. The error is at most two units in the
   * last place up to a million radians, and grows beyond.
   */
  export declare function sin(x: number): number;
  /** Cosine of an angle in radians, the same in every host. Use it in rules instead of `Math.cos`. See {@link sin}. */
  export declare function cos(x: number): number;


}
