// Foundational types
export type { EntityId, Vec2, DeepReadonly } from "./types.ts";
export { entityId, generateId } from "./types.ts";

// Error types
export type { ArcaneError } from "./error.ts";
export { createError } from "./error.ts";

// PRNG
export type { PRNGState, DiceNotation, DiceSpec } from "./prng.ts";
export {
  seed,
  parseDice,
  rollDice,
  randomInt,
  randomFloat,
  randomPick,
  shuffle,
} from "./prng.ts";

// Mutable PRNG wrapper
export type { Rng } from "./rng.ts";
export { createRng, isRng } from "./rng.ts";

// Logical snapshots
export { cloneSnapshot, decodeSnapshot, encodeSnapshot } from "./snapshot-codec.ts";

// Diffs
export type { DiffEntry, Diff } from "./diff.ts";
export { computeDiff } from "./diff.ts";

// Queries
export type { Predicate } from "./query.ts";
export {
  query,
  get,
  has,
  lt,
  gt,
  lte,
  gte,
  eq,
  neq,
  oneOf,
  within,
  allOf,
  anyOf,
  not,
} from "./query.ts";
