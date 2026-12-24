import { _isObject } from "../sim/compare.ts";
import { isRng, _getRngSnapshot } from "../state/rng.ts";
import type { StateChange } from "./types.ts";

type Entries = ReadonlyMap<string, unknown>;

/**
 * The ID of each entry, or null if they cannot stand for the entries in a path. An ID that is a number
 * could be taken for an index, and one with a dot for two keys.
 */
export function _idsOf(list: readonly unknown[]): readonly string[] | null {
  const ids = list.map((entry) => _isObject(entry) ? entry.id : undefined);
  const usable = ids.every((id): id is string => typeof id === "string" && !/^\d*$|[.*]/.test(id));
  return usable && new Set(ids).size === ids.length ? ids : null;
}

// The value at a path such as "enemies.goblin.hp" or "enemies.0.hp", or undefined. `*` is every entry of a list.
export function _valueAt(state: unknown, path: string): unknown {
  return follow(state, path.split("."));
}

function follow(value: unknown, [key, ...rest]: readonly string[]): unknown {
  if (key === undefined) return value;
  if (!_isObject(value)) return undefined;
  if (Array.isArray(value)) {
    if (key === "*") return value.map((entry) => follow(entry, rest)).filter((found) => found !== undefined);
    const index = _idsOf(value)?.indexOf(key) ?? -1;
    if (index >= 0) return follow(value[index], rest);
  }
  return Object.hasOwn(value, key) ? follow(value[key], rest) : undefined;
}

/** The fields of an object, or the entries of a list by ID or else by index. */
function entriesOf(value: Readonly<Record<string, unknown>>, byId: boolean): Entries {
  if (byId) return new Map(_idsOf(value as unknown as readonly unknown[])!.map((id, i) => [id, value[i]]));
  return new Map(Object.entries(value).filter(([, field]) => typeof field !== "function"));
}

function collect(before: unknown, after: unknown, path: string, changes: StateChange[]): void {
  if (Object.is(before, after)) return;
  if (isRng(before) && isRng(after)) return collect(_getRngSnapshot(before), _getRngSnapshot(after), path, changes);
  if (!_isObject(before) || !_isObject(after) || Array.isArray(before) !== Array.isArray(after)) {
    changes.push({ path, ...(before === undefined ? {} : { before }), ...(after === undefined ? {} : { after }) });
    return;
  }
  // By index, removing the first of ten enemies would look like ten changed enemies.
  const byId = Array.isArray(before) && Array.isArray(after) && _idsOf(before) !== null && _idsOf(after) !== null;
  const [old, next] = [entriesOf(before, byId), entriesOf(after, byId)];
  for (const key of new Set([...old.keys(), ...next.keys()])) {
    collect(old.get(key), next.get(key), path === "" ? key : `${path}.${key}`, changes);
  }
}

// Every field that differs between two states, only below `paths` if there are any.
export function _changes(before: unknown, after: unknown, paths: readonly string[] = []): StateChange[] {
  const changes: StateChange[] = [];
  if (paths.length === 0) collect(before, after, "", changes);
  // `*` stands for entries that may come and go, so compare the whole list. Skip what another path covers.
  const roots = [...new Set(paths.map((path) => path.split(".*")[0]))];
  for (const path of roots) {
    if (roots.some((other) => path.startsWith(`${other}.`))) continue;
    collect(_valueAt(before, path), _valueAt(after, path), path, changes);
  }
  return changes;
}
