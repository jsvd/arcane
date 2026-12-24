import { isRng, _sameRngState } from "./rng.ts";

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
export function computeDiff<S>(before: S, after: S): Diff {
  const entries: DiffEntry[] = [];
  diffRecursive(before, after, "", entries);
  return { entries };
}

// --- Internal helpers ---

function diffRecursive(
  before: unknown,
  after: unknown,
  path: string,
  entries: DiffEntry[],
): void {
  if (before === after) return;

  // A restored RNG has fresh methods. Compare the stream position as one logical value.
  if (isRng(before) && isRng(after)) {
    if (!_sameRngState(before, after)) {
      entries.push({ path: path || "root", from: before, to: after });
    }
    return;
  }

  if (
    typeof before !== "object" ||
    typeof after !== "object" ||
    before === null ||
    after === null ||
    Array.isArray(before) !== Array.isArray(after)
  ) {
    entries.push({ path: path || "root", from: before, to: after });
    return;
  }

  if (Array.isArray(before) && Array.isArray(after)) {
    const maxLen = Math.max(before.length, after.length);
    for (let i = 0; i < maxLen; i++) {
      const childPath = path ? `${path}.${i}` : `${i}`;
      if (i >= before.length) {
        entries.push({ path: childPath, from: undefined, to: after[i] });
      } else if (i >= after.length) {
        entries.push({ path: childPath, from: before[i], to: undefined });
      } else {
        diffRecursive(before[i], after[i], childPath, entries);
      }
    }
    if (before.length !== after.length) {
      const lengthPath = path ? `${path}.length` : "length";
      entries.push({ path: lengthPath, from: before.length, to: after.length });
    }
    return;
  }

  const beforeObj = before as Record<string, unknown>;
  const afterObj = after as Record<string, unknown>;
  const allKeys = new Set([
    ...Object.keys(beforeObj),
    ...Object.keys(afterObj),
  ]);

  for (const key of allKeys) {
    const childPath = path ? `${path}.${key}` : key;
    if (!(key in beforeObj)) {
      entries.push({ path: childPath, from: undefined, to: afterObj[key] });
    } else if (!(key in afterObj)) {
      entries.push({ path: childPath, from: beforeObj[key], to: undefined });
    } else {
      diffRecursive(beforeObj[key], afterObj[key], childPath, entries);
    }
  }
}
