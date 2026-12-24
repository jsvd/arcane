import { createRng } from "../state/rng.ts";

/** What came of generating a level again until it was good. */
export type Regenerated<L> = Readonly<{
  /** The first level without a problem, with the seed that made it. Null when every attempt had one. */
  found: Readonly<{ seed: number; level: L }> | null;
  /** Levels that were thrown away, with the reason. The first is always the original seed. */
  rejected: readonly Readonly<{ seed: number; reason: string }>[];
}>;

/**
 * Generate a level, and again with other seeds for as long as it has a problem. The original seed
 * decides all of them, so a level can be made again from it alone.
 *
 * The other seeds are drawn, not counted up. With `seed + 1` the replacement of level 5 would be
 * level 6, and a batch of seeds would hold the same level twice.
 *
 * @param options.attempts - Levels to generate at most, the original one included.
 * @param options.problem - Return why a level is not good enough, or null.
 *
 * @example
 * const { found, rejected } = regenerate(17, {
 *   attempts: 5,
 *   generate: (seed) => createDungeon(seed),
 *   problem: (dungeon) => (hasWayOut(dungeon) ? null : "no way to the stairs"),
 * });
 * if (!found) throw new Error(`Seed 17 has no good level: ${rejected.map(({ reason }) => reason).join(", ")}`);
 */
export function regenerate<L>(seed: number, options: Readonly<{
  attempts: number;
  generate(seed: number): L;
  problem(level: L): string | null;
}>): Regenerated<L> {
  const { attempts, generate, problem } = options;
  if (!(Number.isInteger(attempts) && attempts > 0)) throw new Error(`attempts must be a whole number from 1, got ${attempts}`);
  const seeds = createRng(seed);
  const rejected: { seed: number; reason: string }[] = [];
  for (let next = seed; rejected.length < attempts; next = seeds.int(0, 2 ** 31 - 1)) {
    const level = generate(next);
    const reason = problem(level);
    if (reason === null) return { found: { seed: next, level }, rejected };
    rejected.push({ seed: next, reason });
  }
  return { found: null, rejected };
}
