// Questions about a manifest: what a game consists of, who writes a field, and what a change can reach.
// Everything here is a pure function of plain data. `ask.ts` finds the data, and the CLI and MCP only pass
// the answers on.
import { _fieldPath, _isObject } from "../sim/compare.ts";
import type { GameManifest } from "../sim/manifest.ts";
import { _parsePath } from "../sim/trace.ts";
import type { Path } from "../sim/trace.ts";
import { _idsOf } from "./view.ts";

/** How much to answer. */
export type QueryOptions = Readonly<{
  /** Only these fields and what is in them. Default: all. */
  paths?: readonly string[];
  /** Entries per list. `more` counts the rest. */
  limit: number;
}>;

/** How many entries each list lacks, if any. */
type More = Readonly<{ more?: Readonly<Record<string, number>> }>;
type Unknown = GameManifest["unknown"];
type Head<F extends string> = Readonly<{ format: F; version: 1; game: string; revision: number }>;

/** Something that a question can be about. A rule, view or event has a ref as in the manifest. */
export type Target = Readonly<{ field: string } | { ref: string }>;

/** What a game consists of, without the details of the manifest. */
export type Overview = Head<"arcane.overview"> & More & Readonly<{
  turnBased: boolean;
  tickRate: number | null;
  source: string | null;
  actions: readonly Readonly<{ id: string; description: string; args: GameManifest["actions"][number]["args"]; source: string | null; guard: string | null }>[];
  /** In the order in which they run. So are the reactions of each event. */
  systems: readonly Readonly<{ id: string; source: string | null }>[];
  events: readonly Readonly<{ id: string; emitters: readonly string[]; reactions: readonly Readonly<{ id: string; source: string | null }>[] }>[];
  /** Values that modifiers change, in the order in which they run, and the rules that ask for them. */
  modifiable: readonly Readonly<{ id: string; askers: readonly string[]; modifiers: readonly Readonly<{ id: string; source: string | null }>[] }>[];
  invariants: readonly Readonly<{ id: string; description: string; source: string | null }>[];
  views: readonly Readonly<{ id: string; source: string | null }>[];
  /** Who was seen to use each field. Those that only took it with everything around it are left out. */
  fields: readonly Readonly<{ path: string; writers: readonly string[]; readers: readonly string[] }>[];
  /** The recordings that all this was seen in. */
  runs: readonly Readonly<{ id: string; ticks: number; test: string | null }>[];
  problems: readonly string[];
  unknown: Unknown;
}>;

/** Which rules were seen to change a field, in the recorded runs. */
export type Writers = Head<"arcane.writers"> & More & Readonly<{
  field: string;
  writers: readonly (More & Readonly<{
    by: string;
    source: string | null;
    runs: readonly string[];
    tests: readonly string[];
    /**
     * What it read while it ran, for this field or for others. `at` is the first line that did. `whole` means
     * that it took the object with everything in it, so anything in there may matter.
     */
    reads: readonly Readonly<{ path: string; at: string | null; whole?: true }>[];
  }>)[];
  unknown: Unknown;
}>;

/** "observed" in a run, "inferred" from the text of a rule, "declared" by hand, or "registered" in `defineGame`. */
type Basis = "observed" | "inferred" | "declared" | "registered";

/** Something that a change can reach. */
type Reached = Readonly<{
  /** How many rules it goes through. What uses the target itself has distance 1. */
  distance: number;
  /** The field, event or guard over which it was reached. One of the shortest ways. */
  via: string;
}>;

/** What a change of something can reach, nearest first. */
export type Impact = Head<"arcane.impact"> & More & Readonly<{
  target: string;
  source: string | null;
  /** The rules that make it: those that write the field or emit the event, and the modifiers of a value. */
  producers: readonly Readonly<{ by: string; basis: Basis; source: string | null }>[];
  /** Rules, guards and views that use it, directly or through others. */
  consumers: readonly (Reached & Readonly<{ by: string; basis: Basis; source: string | null }>)[];
  invariants: readonly (Reached & Readonly<{ by: string; source: string | null }>)[];
  /** Events and fields that the target or its consumers were seen to emit and write. */
  events: readonly Readonly<{ id: string; distance: number; by: string; basis: Basis }>[];
  fields: readonly Readonly<{ path: string; distance: number; by: string }>[];
  /** Took an affected field with everything around it. Whether they use it is unknown, so nothing behind them is followed. */
  possible: readonly (Reached & Readonly<{ by: string; source: string | null }>)[];
  /** Loops of events that this gets into. */
  cycles: readonly string[];
  tests: Readonly<{
    /** Always. Only tests that a recorded run names are known here. */
    selection: "approximate";
    note: string;
    candidates: readonly Readonly<{ test: string; runs: readonly string[]; distance: number; because: string }>[];
  }>;
  unknown: Unknown;
}>;

const TEST_NOTE = "Only tests that a recorded run names are known. A test that is not listed can fail too, so run all of them before you finish";

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const byRef = <T extends { by: string }>(items: readonly T[]): T[] => [...items].sort((a, b) => compare(a.by, b.by));

/** Cuts lists and counts what it left out. */
function cutter(limit: number) {
  const more: Record<string, number> = {};
  return {
    cut<T>(name: string, list: readonly T[]): readonly T[] {
      if (list.length > limit) more[name] = list.length - limit;
      return list.slice(0, limit);
    },
    more: (): More => Object.keys(more).length > 0 ? { more } : {},
  };
}

const headOf = <F extends string>(format: F, { game, revision }: GameManifest): Head<F> => ({ format, version: 1, game, revision });

/** Where everything with a ref is written. Events and modifiable values have no line of their own. */
function sourcesOf(manifest: GameManifest): ReadonlyMap<string, string | null> {
  return new Map([
    ...manifest.actions.flatMap(({ id, source, guard }): [string, string | null][] =>
      [[`action:${id}`, source], ...(guard ? [[`guard:${id}`, guard.source] as [string, string | null]] : [])]),
    ...(["systems", "reactions", "modifiers", "invariants", "views"] as const).flatMap((kind) =>
      manifest[kind].map(({ id, source }): [string, string | null] => [`${kind.slice(0, -1)}:${id}`, source])),
    ...manifest.events.map(({ id }): [string, string | null] => [`event:${id}`, null]),
    ...manifest.modifiable.map(({ id }): [string, string | null] => [`modifiable:${id}`, null]),
  ]);
}

/** In which runs everything ran. */
function runsOf(manifest: GameManifest): ReadonlyMap<string, readonly string[]> {
  return new Map([
    ...manifest.actions.flatMap(({ id, calls, guard }): [string, string[]][] =>
      [[`action:${id}`, Object.keys(calls)], [`guard:${id}`, Object.keys(guard?.calls ?? {})]]),
    ...(["systems", "reactions", "modifiers", "invariants", "views"] as const).flatMap((kind) =>
      manifest[kind].map(({ id, calls }): [string, string[]] => [`${kind.slice(0, -1)}:${id}`, Object.keys(calls)])),
  ]);
}

const sameKey = (a: string | null, b: string | null): boolean =>
  a === b || (a === null && /^\d+$/.test(b!)) || (b === null && /^\d+$/.test(a!));

/** Whether one of two fields is the other or is in it. An entry of a list matches `[*]`. */
const related = (a: Path, b: Path): boolean => a.slice(0, b.length).every((key, i) => sameKey(key, b[i]));

// Turn a path as `inspect` takes it, "enemies.goblin.hp", into one of the manifest, "state.enemies[1].hp". One that
// starts with "state" is one already. The state tells which entry has an ID.
export function _toField(text: string, state: unknown): string {
  if (/^state(?=$|[.[])/.test(text) || text.includes("[")) {
    const field = /^state(?=$|[.[])/.test(text) ? text : `state.${text}`;
    _parsePath(field);
    return field;
  }
  let at = state;
  let path = "state";
  for (const key of text.split(".")) {
    if (key === "") throw new Error(`Field ${JSON.stringify(text)} has an empty part. Write it like player.hp`);
    const index = Array.isArray(at) ? _idsOf(at)?.indexOf(key) ?? -1 : -1;
    const entry = index >= 0 ? String(index) : key;
    path = key === "*" ? `${path}[*]` : /^\d+$/.test(entry) ? `${path}[${entry}]` : _fieldPath(path, entry);
    at = _isObject(at) && Object.hasOwn(at, entry) ? at[entry] : Array.isArray(at) && key === "*" ? at[0] : undefined;
  }
  return path;
}

// Whether a value has a field. `[*]` needs one entry that has it.
export function _hasField(value: unknown, [key, ...rest]: Path): boolean {
  if (key === undefined) return true;
  if (key === null) return Array.isArray(value) && value.some((entry) => _hasField(entry, rest));
  return _isObject(value) && Object.hasOwn(value, key) && _hasField(value[key], rest);
}

// Whether the state or the manifest has a field.
export const _isField = (manifest: GameManifest, field: string, state: unknown): boolean => {
  const path = _parsePath(field);
  return _hasField(state, path) || manifest.paths.some((entry) => {
    const other = _parsePath(entry.path);
    return other.length >= path.length && related(other, path);
  });
};

// The field with this name in the entries of a list, as a question. Empty if there is none.
export function _hintAtList(manifest: GameManifest, field: string): string {
  const path = manifest.paths.map((entry) => entry.path).find((other) => other !== field && other.replaceAll("[*]", "") === field);
  return path === undefined ? "" : `. Did you mean ${JSON.stringify(path)}?`;
}

// Everything that a name can stand for. More than one means that it is ambiguous.
export function _targetsOf(manifest: GameManifest, text: string, state: unknown): readonly Target[] {
  const refs = [...sourcesOf(manifest).keys()];
  if (refs.includes(text)) return [{ ref: text }];
  const named = refs.filter((ref) => ref.slice(ref.indexOf(":") + 1) === text).map((ref) => ({ ref }));
  if (/^[a-z]+:/.test(text)) return named;
  const field = _toField(text, state);
  return _isField(manifest, field, state) ? [...named, { field }] : named;
}

/** Fields of a filter, checked and split. No filter lets everything through. */
function filterOf(paths: readonly string[] | undefined): (path: string) => boolean {
  const wanted = paths?.map((path) => _parsePath(path));
  return (path) => !wanted || wanted.some((filter) => {
    const keys = _parsePath(path);
    return keys.length >= filter.length && related(keys, filter);
  });
}

/** Every reader and writer of a manifest that has to do with some fields. */
function usersOf(manifest: GameManifest, wants: (path: string) => boolean): Set<string> {
  return new Set(manifest.paths.filter(({ path }) => wants(path)).flatMap(({ readers, writers }) =>
    [...readers.filter(({ whole }) => !whole), ...writers].map(({ by }) => by)));
}

// Describe a game in a few lines per part. A path filter leaves out the rules that were not seen to use those fields.
export function _understand(manifest: GameManifest, { paths, limit }: QueryOptions): Overview {
  const { cut, more } = cutter(limit);
  const wants = filterOf(paths);
  const users = paths ? usersOf(manifest, wants) : null;
  const keeps = (ref: string): boolean => !users || users.has(ref);
  const line = ({ id, source }: { id: string; source: string | null }) => ({ id, source });
  const actions = manifest.actions.filter(({ id }) => keeps(`action:${id}`) || keeps(`guard:${id}`));
  const reactions = manifest.reactions.filter(({ id }) => keeps(`reaction:${id}`));
  const names = (list: readonly { by: string }[]): string[] => [...new Set(list.map(({ by }) => by))].sort(compare);
  const events = manifest.events.map(({ id, emitters }) => ({
    id, emitters: names(emitters), reactions: reactions.filter(({ on }) => on === id).map(line),
  })).filter(({ emitters, reactions }) => !users || reactions.length > 0 || emitters.some(keeps));
  const modifiers = manifest.modifiers.filter(({ id }) => keeps(`modifier:${id}`));
  const modifiable = manifest.modifiable.map(({ id, askers }) => ({
    id, askers: names(askers), modifiers: modifiers.filter(({ of }) => of === id).map(line),
  })).filter(({ askers, modifiers }) => !users || modifiers.length > 0 || askers.some(keeps));
  const fields = manifest.paths.filter(({ path }) => wants(path)).map(({ path, readers, writers }) =>
    ({ path, writers: names(writers), readers: names(readers.filter(({ whole }) => !whole)) }))
    .filter(({ writers, readers }) => writers.length + readers.length > 0);
  return {
    ...headOf("arcane.overview", manifest),
    turnBased: manifest.turnBased, tickRate: manifest.tickRate, source: manifest.source,
    actions: cut("actions", actions).map(({ id, description, args, source, guard }) =>
      ({ id, description, args, source, guard: guard && guard.source })),
    systems: cut("systems", manifest.systems.filter(({ id }) => keeps(`system:${id}`))).map(line),
    events: cut("events", events),
    modifiable: cut("modifiable", modifiable),
    invariants: cut("invariants", manifest.invariants.filter(({ id }) => keeps(`invariant:${id}`)))
      .map(({ id, description, source }) => ({ id, description, source })),
    views: cut("views", manifest.views.filter(({ id }) => keeps(`view:${id}`))).map(line),
    fields: cut("fields", fields),
    runs: cut("runs", manifest.runs).map(({ id, ticks, test }) => ({ id, ticks, test })),
    problems: cut("problems", manifest.problems).map(({ message }) => message),
    unknown: cut("unknown", generalFirst([
      ...manifest.unknown,
      ...(paths ? [{ about: `game:${manifest.game}`, reason: "Only what was seen to use the chosen fields is listed. Other rules may use them too" }] : []),
    ])),
    ...more(),
  };
}

/** What holds for the whole game must not fall behind a limit. */
const generalFirst = (unknown: Unknown): Unknown =>
  [...unknown].sort((a, b) => Number(b.about.startsWith("game:")) - Number(a.about.startsWith("game:")));

const about = ({ unknown }: GameManifest, refs: ReadonlySet<string>): Unknown =>
  generalFirst(unknown.filter((entry) => entry.about.startsWith("game:") || refs.has(entry.about)));

// List the rules that were seen to change a field, and what they looked at.
export function _writers(manifest: GameManifest, field: string, { paths, limit }: QueryOptions): Writers {
  const { cut, more } = cutter(limit);
  const [path, wants, sources] = [_parsePath(field), filterOf(paths), sourcesOf(manifest)];
  const runs = new Map<string, Set<string>>();
  for (const entry of manifest.paths) {
    if (!related(_parsePath(entry.path), path)) continue;
    for (const writer of entry.writers) runs.set(writer.by, new Set([...runs.get(writer.by) ?? [], ...writer.runs]));
  }
  const writers = [...runs.keys()].sort(compare);
  return {
    ...headOf("arcane.writers", manifest),
    field,
    writers: cut("writers", writers).map((by) => {
      const own = cutter(limit);
      const reads = manifest.paths.filter((entry) => wants(entry.path)).flatMap(({ path, readers }) =>
        readers.filter((reader) => reader.by === by).map(({ at, whole }) => ({ path, at, ...(whole ? { whole } : {}) })));
      const seen = [...runs.get(by)!].sort(compare);
      return { by, source: sources.get(by) ?? null, runs: seen, tests: testsOf(manifest, seen), reads: own.cut("reads", reads), ...own.more() };
    }),
    unknown: cut("unknown", generalFirst([
      ...about(manifest, new Set(writers)),
      ...(writers.length === 0 ? [{ about: field, reason: "No rule was seen to write it. That does not mean that none can" }] : []),
      // Any of them might write it, so the ones that did not run matter here too.
      ...manifest.unknown.filter((entry) => /^(action|system|reaction):/.test(entry.about) && !writers.includes(entry.about)),
    ])),
    ...more(),
  };
}

function testsOf({ runs }: GameManifest, ids: readonly string[]): string[] {
  return [...new Set(runs.flatMap(({ id, test }) => test && ids.includes(id) ? [test] : []))].sort(compare);
}

// Follow a change from its target to everything that was seen to depend on it: from a field to its readers, from
// a rule to what it writes and emits, from an event to its reactions, from a modifier to the rules that ask for its
// value, and from a guard to its action. Each thing is visited once, at its shortest distance, so loops end.
export function _impact(manifest: GameManifest, target: Target, { paths, limit }: QueryOptions): Impact {
  const { cut, more } = cutter(limit);
  const [wants, sources, ran] = [filterOf(paths), sourcesOf(manifest), runsOf(manifest)];
  const entries = manifest.paths.map((entry) => ({ ...entry, keys: _parsePath(entry.path) }));
  const name = "field" in target ? target.field : target.ref;

  type Found = Reached & { by: string; basis: Basis; source: string | null };
  const consumers = new Map<string, Found>();
  const possible = new Map<string, Omit<Found, "basis">>();
  const events = new Map<string, { id: string; distance: number; by: string; basis: Basis }>();
  const fields = new Map<string, { path: string; distance: number; by: string }>();

  /** The fields and events that rules at one distance change. */
  function changedBy(rules: readonly string[], distance: number): { path: Path; via: string }[] {
    const changed: { path: Path; via: string }[] = [];
    for (const by of rules) {
      for (const { path, keys, writers } of entries) {
        if (!wants(path) || path === name || fields.has(path) || !writers.some((writer) => writer.by === by)) continue;
        fields.set(path, { path, distance, by });
        changed.push({ path: keys, via: path });
      }
      for (const { id, emitters } of manifest.events) {
        const own = emitters.filter((emitter) => emitter.by === by);
        if (events.has(id) || own.length === 0 || name === `event:${id}`) continue;
        events.set(id, { id, distance, by, basis: own.some(({ basis }) => basis === "observed") ? "observed" : "inferred" });
      }
    }
    return changed;
  }

  function reach(by: string, basis: Basis, distance: number, via: string, next: string[]): void {
    if (consumers.has(by) || by === name) return;
    consumers.set(by, { by, basis, source: sources.get(by) ?? null, distance, via });
    next.push(by);
  }

  let changed = "field" in target ? [{ path: _parsePath(target.field), via: target.field }] : [];
  let emitted = name.startsWith("event:") ? [name.slice("event:".length)] : [];
  let rules = "ref" in target && emitted.length === 0 ? [name] : [];
  if (rules.length > 0) {
    changed = changedBy(rules, 0);
    emitted = [...events.keys()];
  }
  for (let distance = 1; changed.length + emitted.length + rules.length > 0; distance++) {
    const next: string[] = [];
    for (const by of rules) if (by.startsWith("guard:")) reach(by.replace("guard:", "action:"), "registered", distance, by, next);
    for (const { id, askers, modifiers } of manifest.modifiable) {
      if (!rules.some((by) => by === `modifiable:${id}` || modifiers.some((modifier) => by === `modifier:${modifier}`))) continue;
      // "observed" comes after "inferred" in the list, and says more.
      for (const { by, basis } of [...askers].reverse()) reach(by, basis, distance, `modifiable:${id}`, next);
    }
    for (const { path, via } of changed) {
      for (const { keys, readers } of entries) {
        if (!related(keys, path)) continue;
        for (const { by, basis, whole } of readers) {
          if (!whole) reach(by, basis, distance, via, next);
          else if (!possible.has(by)) possible.set(by, { by, source: sources.get(by) ?? null, distance, via });
        }
      }
    }
    for (const { id, on } of manifest.reactions) if (emitted.includes(on)) reach(`reaction:${id}`, "registered", distance, `event:${on}`, next);
    const known = new Set(events.keys());
    rules = next.sort(compare);
    changed = changedBy(rules, distance);
    emitted = [...events.keys()].filter((id) => !known.has(id));
  }

  const producers = byRef([...("field" in target
    ? entries.filter(({ keys }) => related(keys, _parsePath(target.field))).flatMap(({ writers }) => writers)
    : [
      ...manifest.events.filter(({ id }) => name === `event:${id}`).flatMap(({ emitters }) => emitters),
      ...manifest.modifiable.filter(({ id }) => name === `modifiable:${id}`)
        .flatMap(({ modifiers }) => modifiers.map((id) => ({ by: `modifier:${id}`, basis: "registered" }) as const)),
    ]
    // An observed emitter is named in the text too. Say the stronger of the two.
  )].sort((a, b) => compare(b.basis, a.basis))).filter(({ by }, i, all) => all[i - 1]?.by !== by)
    .map(({ by, basis }) => ({ by, basis, source: sources.get(by) ?? null }));

  const near = [...consumers.values()].sort((a, b) => a.distance - b.distance || compare(a.by, b.by));
  const affected = [
    ...("ref" in target ? [{ by: name, distance: 0 }] : []), ...producers.map(({ by }) => ({ by, distance: 0 })), ...near,
  ];
  const candidates = [...new Set(manifest.runs.flatMap(({ test }) => test ?? []))].flatMap((test) => {
    const runs = manifest.runs.filter((run) => run.test === test).map(({ id }) => id);
    const seen = affected.find(({ by }) => ran.get(by)?.some((run) => runs.includes(run)));
    return seen ? [{ test, runs: runs.filter((run) => ran.get(seen.by)!.includes(run)), distance: seen.distance, because: seen.by }] : [];
  }).sort((a, b) => a.distance - b.distance || compare(a.test, b.test));

  const refs = new Set([name, ...affected.map(({ by }) => by), ...[...events.keys()].map((id) => `event:${id}`)]);
  const loops = manifest.problems.filter(({ kind, about }) => kind === "event-cycle" && about.some((ref) => refs.has(ref)));
  const unseen: Unknown = "field" in target && !near.some(({ distance }) => distance === 1)
    ? [{ about: name, reason: "No rule, view or invariant was seen to read it on its own. That does not mean that none does" }] : [];
  const outside: Unknown = name.startsWith("event:")
    ? [{ about: name, reason: "Code outside the rules may use it too, such as the screen, sounds and tests. Search for its name" }] : [];
  // Random games have no names of their own, and none of them has a test
  const untested = manifest.runs.filter(({ id, test }) => test === null && !/^random-\d+$/.test(id)).map(({ id }) => ({ about: `run:${id}`, reason: "It names no test" }));
  const narrowed = paths ? [{ about: name, reason: `Changes of fields outside ${paths.join(", ")} were not followed` }] : [];
  return {
    ...headOf("arcane.impact", manifest),
    target: name,
    source: sources.get(name) ?? null,
    producers: cut("producers", producers),
    consumers: cut("consumers", near.filter(({ by }) => !by.startsWith("invariant:"))),
    invariants: cut("invariants", near.filter(({ by }) => by.startsWith("invariant:")).map(({ basis: _, ...rest }) => rest)),
    events: cut("events", [...events.values()].sort((a, b) => a.distance - b.distance || compare(a.id, b.id))),
    fields: cut("fields", [...fields.values()].sort((a, b) => a.distance - b.distance || compare(a.path, b.path))),
    possible: cut("possible", [...possible.values()].filter(({ by }) => !consumers.has(by) && by !== name)
      .sort((a, b) => a.distance - b.distance || compare(a.by, b.by))),
    cycles: cut("cycles", loops.map(({ message }) => message)),
    tests: { selection: "approximate", note: TEST_NOTE, candidates: cut("tests", candidates) },
    unknown: cut("unknown", [...narrowed, ...unseen, ...outside, ...about(manifest, refs), ...untested]),
    ...more(),
  };
}
