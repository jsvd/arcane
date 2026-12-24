// Arcane Engine — State Module Declarations
// Generated from runtime source. Do not edit manually.
// Regenerate with: ./scripts/generate-declarations.sh
//
// Import from: @arcane/runtime/state

declare module "@arcane/runtime/state" {
  /**
   * Branded string type for entity identification.
   * Uses TypeScript's structural branding to prevent plain strings from being
   * used where an EntityId is expected. Create via {@link entityId} or {@link generateId}.
   */
  export type EntityId = string & {
      readonly __entityId: true;
  };
  /**
   * Create an EntityId from a known string value.
   * Use this for deterministic IDs (e.g., "player", "enemy_1").
   * For random unique IDs, use {@link generateId} instead.
   *
   * @param id - The string to brand as an EntityId.
   * @returns A branded EntityId.
   */
  export declare function entityId(id: string): EntityId;
  /**
   * Generate a unique EntityId using crypto.randomUUID().
   * Each call produces a new UUID v4 string branded as EntityId.
   * Use {@link entityId} instead when you need a deterministic, human-readable ID.
   *
   * @returns A new unique EntityId.
   */
  export declare function generateId(): EntityId;
  /**
   * Immutable 2D vector. Used for positions, velocities, and directions.
   *
   * - `x` - Horizontal component (positive = right).
   * - `y` - Vertical component (positive = down in screen coordinates).
   */
  export type Vec2 = Readonly<{
      x: number;
      y: number;
  }>;
  type Primitive = string | number | boolean | null | undefined;
  /**
   * Deep recursive readonly utility type. Enforces immutability at the type level
   * by recursively wrapping all properties, arrays, Maps, and Sets as readonly.
   */
  export type DeepReadonly<T> = T extends Primitive ? T : T extends (infer U)[] ? ReadonlyArray<DeepReadonly<U>> : T extends Map<infer K, infer V> ? ReadonlyMap<DeepReadonly<K>, DeepReadonly<V>> : T extends Set<infer U> ? ReadonlySet<DeepReadonly<U>> : T extends object ? {
      readonly [K in keyof T]: DeepReadonly<T[K]>;
  } : T;
  export {};

  /**
   * A single change entry in a diff, representing one value that changed.
   *
   * - `path` - Dot-separated path to the changed value (e.g., "player.hp").
   * - `from` - The previous value (undefined if the key was added).
   * - `to` - The new value (undefined if the key was removed).
   */
  export type DiffEntry = Readonly<{
      path: string;
      from: unknown;
      to: unknown;
  }>;
  /**
   * All changes between two states, as a list of individual DiffEntry items.
   * Empty entries array means no changes occurred.
   *
   * - `entries` - Ordered list of individual value changes.
   */
  export type Diff = Readonly<{
      entries: readonly DiffEntry[];
  }>;
  /**
   * Compute the diff between two state trees by recursively comparing all values.
   * Pure function — does not modify either state tree.
   * RNG handles are compared by their cursor.
   *
   * @param before - The state before changes.
   * @param after - The state after changes.
   * @returns A Diff containing all individual value changes.
   */
  export declare function computeDiff<S>(before: S, after: S): Diff;

  /**
   * Structured error type for the Arcane engine.
   * Provides machine-readable codes, human-readable messages, and actionable context.
   * Follows the error design in docs/api-design.md.
   *
   * - `code` - Machine-readable error code (e.g., "INVALID_PATH").
   * - `message` - Human-readable error description.
   * - `context.action` - What operation was being attempted.
   * - `context.reason` - Why the operation failed.
   * - `context.state` - Optional snapshot of relevant state at failure time.
   * - `context.suggestion` - Optional suggestion for how to fix the error.
   */
  export type ArcaneError = Readonly<{
      code: string;
      message: string;
      context: Readonly<{
          action: string;
          reason: string;
          state?: Readonly<Record<string, unknown>>;
          suggestion?: string;
      }>;
  }>;
  /**
   * Create an ArcaneError with structured context.
   * Pure function — returns a new frozen error object.
   *
   * @param code - Machine-readable error code (e.g., "INVALID_PATH").
   * @param message - Human-readable error description.
   * @param context - Structured context with action, reason, and optional suggestion.
   * @returns A new ArcaneError object.
   */
  export declare function createError(code: string, message: string, context: ArcaneError["context"]): ArcaneError;

  /**
   * Opaque PRNG state using the xoshiro128** algorithm.
   * Serializable and deterministic — the same seed always produces the same sequence.
   * All PRNG functions are pure: they take a PRNGState and return a new PRNGState.
   * Create via {@link seed}.
   *
   * - `__brand` - Type brand, always "PRNGState".
   * - `seed` - The original seed value used to initialize this state.
   * - `s0`, `s1`, `s2`, `s3` - Internal 32-bit state words. Do not modify directly.
   */
  export type PRNGState = Readonly<{
      readonly __brand: "PRNGState";
      seed: number;
      s0: number;
      s1: number;
      s2: number;
      s3: number;
  }>;
  /**
   * Create a seeded PRNG state. The same seed always produces the same random sequence.
   * Uses splitmix32 to initialize the xoshiro128** internal state.
   *
   * @param n - The seed value. Truncated to a 32-bit integer.
   * @returns A new PRNGState ready for use with {@link rollDice}, {@link randomInt}, etc.
   *
   * @example
   * const rng = seed(42);
   * const [value, rng2] = randomInt(rng, 1, 6);
   * // value is deterministic for seed 42
   */
  export declare function seed(n: number): PRNGState;
  /**
   * Branded string type for dice notation (e.g., "2d6+3", "1d20", "3d8-1").
   * Format: `NdS` or `NdS+M` / `NdS-M` where N=count, S=sides, M=modifier.
   */
  export type DiceNotation = string & {
      readonly __dice: true;
  };
  /**
   * Parsed dice specification. Created by {@link parseDice} or passed directly to {@link rollDice}.
   *
   * - `count` - Number of dice to roll (the N in NdS). Must be >= 1.
   * - `sides` - Number of sides per die (the S in NdS). Must be >= 1.
   * - `modifier` - Added to the total after all dice are summed. Can be negative.
   */
  export type DiceSpec = Readonly<{
      count: number;
      sides: number;
      modifier: number;
  }>;
  /**
   * Parse a dice notation string into a DiceSpec.
   * Pure function. Throws if the notation is invalid.
   *
   * @param notation - Dice notation string (e.g., "2d6+3", "1d20", "3d8-1").
   * @returns Parsed DiceSpec with count, sides, and modifier.
   * @throws Error if notation doesn't match the `NdS` or `NdS+M` / `NdS-M` format.
   */
  export declare function parseDice(notation: string): DiceSpec;
  /**
   * Roll dice deterministically using the PRNG. Pure function — returns the result
   * and a new PRNGState without modifying the original.
   *
   * Accepts either a DiceSpec object or a dice notation string (e.g., "2d6+3").
   * Each die is rolled individually using {@link randomInt}, then summed with the modifier.
   *
   * @param rng - Current PRNG state.
   * @param spec - A DiceSpec or dice notation string (e.g., "1d20", "2d6+3").
   * @returns A tuple of [total roll result, new PRNGState].
   *
   * @example
   * const rng = seed(42);
   * const [damage, rng2] = rollDice(rng, "2d6+3");
   * const [toHit, rng3] = rollDice(rng2, "1d20");
   */
  export declare function rollDice(rng: PRNGState, spec: DiceSpec | string): [number, PRNGState];
  /**
   * Generate a random integer in the range [min, max] (inclusive on both ends).
   * Pure function — returns the value and a new PRNGState.
   *
   * @param rng - Current PRNG state.
   * @param min - Minimum value (inclusive).
   * @param max - Maximum value (inclusive). Must be >= min.
   * @returns A tuple of [random integer, new PRNGState].
   */
  export declare function randomInt(rng: PRNGState, min: number, max: number): [number, PRNGState];
  /**
   * Generate a random float in the range [0, 1) (inclusive of 0, exclusive of 1).
   * Pure function — returns the value and a new PRNGState.
   *
   * @param rng - Current PRNG state.
   * @returns A tuple of [random float in [0,1), new PRNGState].
   */
  export declare function randomFloat(rng: PRNGState): [number, PRNGState];
  /**
   * Pick one random element from an array. Pure function — does not modify the array.
   *
   * @param rng - Current PRNG state.
   * @param items - Non-empty array to pick from.
   * @returns A tuple of [randomly selected item, new PRNGState].
   */
  export declare function randomPick<T>(rng: PRNGState, items: readonly T[]): [T, PRNGState];
  /**
   * Shuffle an array using Fisher-Yates algorithm. Pure function — returns a new
   * shuffled array without modifying the original.
   *
   * @param rng - Current PRNG state.
   * @param items - Array to shuffle.
   * @returns A tuple of [new shuffled array, new PRNGState].
   */
  export declare function shuffle<T>(rng: PRNGState, items: readonly T[]): [readonly T[], PRNGState];

  /**
   * A predicate function for filtering state queries.
   * Returns true if the item matches the filter criteria.
   * Build predicates using combinators: {@link lt}, {@link gt}, {@link eq}, {@link oneOf}, etc.
   */
  export type Predicate<T> = (item: T) => boolean;
  /**
   * Query state at a dot-separated path, with optional filtering.
   * Pure function — does not modify the state.
   *
   * If the value at the path is an array, returns matching elements.
   * If the value is a single value, wraps it in an array.
   * If the path doesn't exist, returns an empty array.
   *
   * The filter can be a predicate function, or an object where each key-value pair
   * must match (values can be predicates or literal values).
   * Supports `*` wildcards in paths to query across array elements.
   *
   * @param state - The state to query.
   * @param path - Dot-separated path (e.g., "enemies", "player.inventory"). Use `*` for wildcards.
   * @param filter - Optional predicate function or property-matching object.
   * @returns Readonly array of matching results.
   *
   * @example
   * const alive = query(state, "enemies", { alive: true });
   * const nearby = query(state, "enemies", within({ x: 5, y: 5 }, 3));
   * const names = query(state, "enemies.*.name");
   */
  export declare function query<S, R = unknown>(state: S, path: string, filter?: Predicate<R> | Record<string, unknown>): readonly R[];
  /**
   * Get a single value at a dot-separated path. Pure function.
   * Returns undefined if the path doesn't exist.
   *
   * @param state - The state to read from.
   * @param path - Dot-separated path (e.g., "player.hp", "config.difficulty").
   * @returns The value at the path, or undefined if not found.
   *
   * @example
   * const hp = get(state, "player.hp"); // number | undefined
   */
  export declare function get<S, R = unknown>(state: S, path: string): R | undefined;
  /**
   * Check if a value exists at a path, optionally testing it with a predicate.
   * Pure function. Returns false if the path doesn't exist or if the predicate fails.
   *
   * @param state - The state to check.
   * @param path - Dot-separated path (e.g., "player.weapon").
   * @param predicate - Optional predicate to test the value against.
   * @returns True if the value exists (and passes the predicate, if provided).
   */
  export declare function has<S>(state: S, path: string, predicate?: Predicate<unknown>): boolean;
  /**
   * Create a predicate that tests if a number is less than the given value.
   *
   * @param value - The threshold to compare against.
   * @returns A predicate returning true if item < value.
   */
  export declare function lt(value: number): Predicate<number>;
  /**
   * Create a predicate that tests if a number is greater than the given value.
   *
   * @param value - The threshold to compare against.
   * @returns A predicate returning true if item > value.
   */
  export declare function gt(value: number): Predicate<number>;
  /**
   * Create a predicate that tests if a number is less than or equal to the given value.
   *
   * @param value - The threshold to compare against.
   * @returns A predicate returning true if item <= value.
   */
  export declare function lte(value: number): Predicate<number>;
  /**
   * Create a predicate that tests if a number is greater than or equal to the given value.
   *
   * @param value - The threshold to compare against.
   * @returns A predicate returning true if item >= value.
   */
  export declare function gte(value: number): Predicate<number>;
  /**
   * Create a predicate that tests for strict equality (===) with the given value.
   *
   * @param value - The value to compare against.
   * @returns A predicate returning true if item === value.
   */
  export declare function eq<T>(value: T): Predicate<T>;
  /**
   * Create a predicate that tests for strict inequality (!==) with the given value.
   *
   * @param value - The value to compare against.
   * @returns A predicate returning true if item !== value.
   */
  export declare function neq<T>(value: T): Predicate<T>;
  /**
   * Create a predicate that tests if a value is one of the given options (using Array.includes).
   *
   * @param values - The allowed values to match against.
   * @returns A predicate returning true if item is in the values list.
   */
  export declare function oneOf<T>(...values: T[]): Predicate<T>;
  /**
   * Create a predicate that tests if a Vec2 position is within a circular radius
   * of a center point. Uses squared distance for efficiency (no sqrt).
   *
   * @param center - Center point of the circle.
   * @param radius - Radius of the circle. Must be >= 0.
   * @returns A predicate returning true if the position is within the circle (inclusive).
   */
  export declare function within(center: Vec2, radius: number): Predicate<Vec2>;
  /**
   * Combine multiple predicates with logical AND. All predicates must pass.
   *
   * @param predicates - Predicates to combine.
   * @returns A predicate returning true only if every predicate passes.
   */
  export declare function allOf<T>(...predicates: Predicate<T>[]): Predicate<T>;
  /**
   * Combine multiple predicates with logical OR. At least one predicate must pass.
   *
   * @param predicates - Predicates to combine.
   * @returns A predicate returning true if any predicate passes.
   */
  export declare function anyOf<T>(...predicates: Predicate<T>[]): Predicate<T>;
  /**
   * Negate a predicate. Returns the logical NOT of the original predicate.
   *
   * @param predicate - The predicate to negate.
   * @returns A predicate returning true when the original returns false, and vice versa.
   */
  export declare function not<T>(predicate: Predicate<T>): Predicate<T>;

  /**
   * Mutable PRNG wrapper for ergonomic random number generation.
   *
   * Wraps the pure PRNG functions from prng.ts with a closure that
   * holds and auto-advances the internal PRNGState. Same deterministic
   * sequences — less boilerplate.
   *
   * @example
   * ```ts
   * import { createRng } from "@arcane/runtime/state";
   *
   * const rng = createRng(42);
   * const damage = rng.roll("2d6+3");
   * const enemy = rng.pick(["goblin", "orc", "troll"]);
   * const shuffled = rng.shuffle([1, 2, 3, 4, 5]);
   * ```
   */
  /** Mutable PRNG handle. Same deterministic output as the pure functions, less boilerplate. */
  export interface Rng {
      /** Random integer in [min, max] inclusive. */
      int(min: number, max: number): number;
      /** Random float in [0, 1). */
      float(): number;
      /** Pick one random element from a non-empty array. */
      pick<T>(items: readonly T[]): T;
      /** Return a new shuffled copy of the array (Fisher-Yates). */
      shuffle<T>(items: readonly T[]): readonly T[];
      /** Roll dice from a DiceSpec or notation string (e.g., "2d6+3"). */
      roll(spec: DiceSpec | string): number;
      /** Snapshot the current internal state (for save/restore). */
      snapshot(): PRNGState;
      /** Restore from a previously captured snapshot. */
      restore(state: PRNGState): void;
      /** Fork: create an independent child Rng seeded from this one's current state. */
      fork(): Rng;
  }
  /** Identify handles created by this module. */
  export declare function isRng(value: unknown): value is Rng;
  /**
   * Create a mutable PRNG wrapper.
   *
   * @param seedOrState - A numeric seed or an existing PRNGState to resume from.
   * @returns A mutable Rng handle.
   */
  export declare function createRng(seedOrState: number | PRNGState): Rng;

  /** Encode logical state and Arcane RNG handles for deterministic restoration. */
  export declare function encodeSnapshot(value: unknown): string;
  /** Read a versioned snapshot and reconstruct independent logical state. */
  export declare function decodeSnapshot<T>(json: string): T;
  /** Copy logical state with the same validation and RNG semantics as a saved snapshot. */
  export declare function cloneSnapshot<T>(value: T): T;

}
