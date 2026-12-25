import { _worldDifference } from "./compare.ts";
import { _problemsOf, _resolves } from "./manifest-problems.ts";
import { _createObserver } from "./observe.ts";
import { _startWorld, replay } from "./recording.ts";
import type { Recording } from "./recording.ts";
import { _placesOf, _written } from "./source.ts";
import { step } from "./step.ts";
import type { AnyGame, Field, Fields, StateOf, Invariant, Modifiable } from "./types.ts";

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
type Writer = Readonly<{ by: Ref; basis: "observed"; runs: readonly string[] }>;

/** "inferred" means that the rule's own text names the event or value. It may use it under conditions that no run met. */
type Emitter = Readonly<{ by: Ref; basis: "observed" | "inferred"; runs?: readonly string[] }>;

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
    id: string; description: string; args: Fields; source: Place; calls: Calls;
    /** `available`, or null if the action can always be used. */
    guard: Readonly<{ source: Place; calls: Calls }> | null;
  }>[];
  /** In the order in which they run. */
  systems: readonly Readonly<{ id: string; after: readonly string[]; source: Place; calls: Calls }>[];
  /** In the order in which they run. Only the order within one event matters. */
  reactions: readonly Readonly<{ id: string; on: string; after: readonly string[]; source: Place; calls: Calls }>[];
  /** In the order in which they run. Only the order within one value matters. */
  modifiers: readonly Readonly<{ id: string; of: string; after: readonly string[]; source: Place; calls: Calls }>[];
  /** By name. The rules that ask for each value, and its modifiers in the order in which they run. */
  modifiable: readonly Readonly<{ id: string; value: Field; about: Fields; askers: readonly Emitter[]; modifiers: readonly string[] }>[];
  /** By name. `reactions` is in the order in which they run. */
  events: readonly Readonly<{ id: string; fields: Fields; emitters: readonly Emitter[]; reactions: readonly string[] }>[];
  /** By ID. What an invariant reads is what it protects. */
  invariants: readonly Readonly<{ id: string; revision: number; description: string; source: Place; calls: Calls }>[];
  /** Code outside the game that looks at its state. */
  views: readonly Readonly<{ id: string; source: Place; calls: Calls }>[];
  /** Fields with a known reader or writer. "[*]" is any entry of a list. */
  paths: readonly Readonly<{ path: string; readers: readonly Reader[]; writers: readonly Writer[] }>[];
  /** What was played to observe the rules. */
  runs: readonly Readonly<{ id: string; ticks: number; actions: Calls; test: string | null }>[];
  /** Things that are probably mistakes. */
  problems: readonly Problem[];
  /** What the manifest cannot tell. It is never empty. */
  unknown: readonly Readonly<{ about: Ref; reason: string }>[];
}>;

export type ManifestOptions<G extends AnyGame> = Readonly<{
  /**
   * Recordings to play, by name. Their steps show which fields each rule reads and writes. `test` names a test
   * file that plays the same run, as `arcane test` takes it. It is copied, not checked.
   */
  runs?: Readonly<Record<string, Readonly<{ recording: Recording<G>; test?: string }>>>;
  /**
   * Code outside the game that looks at the state, by name. Give the function that the screen calls, and
   * it is called with every world of the runs to see what it reads. If there is none, list the paths.
   */
  views?: Readonly<Record<string, ((state: StateOf<G>) => unknown) | readonly string[]>>;
}>;

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const sorted = <T>(items: Iterable<T>, key: (item: T) => string): T[] => [...items].sort((a, b) => compare(key(a), key(b)));
const entriesOf = <T>(record: Readonly<Record<string, T>> = {}): [string, T][] => sorted(Object.entries(record), ([key]) => key);
const sortKeys = <T>(record?: Readonly<Record<string, T>>): Record<string, T> => Object.fromEntries(entriesOf(record));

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
export function describeGame<G extends AnyGame>(game: G, options: ManifestOptions<G> = {}): GameManifest {
  const places = _placesOf(game);
  const observer = _createObserver(places.reading);
  const watched = observer.watched(game);
  const views = entriesOf(options.views);
  const invariants = sorted((game.invariants ?? []) as readonly Invariant<any, any, any>[], ({ id }) => id);
  const declared = views.flatMap(([id, view]) => typeof view === "function" ? [] : view.map((path) => ({ by: `view:${id}`, path })));
  const unresolved = new Set(declared);
  const impure = new Set<string>();

  function look(state: StateOf<G>): void {
    for (const [id, view] of views) {
      if (typeof view === "function") observer.look(`view:${id}`, (track) => view(track(state) as StateOf<G>));
    }
    for (const { id, when, state: holds } of invariants) {
      if (holds) observer.look(`invariant:${id}`, (track) => (when?.(track(state)) ?? true) && holds(track(state)));
    }
    for (const entry of unresolved) if (_resolves(state, entry.path)) unresolved.delete(entry);
  }

  const runs = entriesOf(options.runs).map(([id, { recording, test = null }]) => {
    const { divergence, world: end } = replay(game, recording);
    if (divergence) throw new Error(`Run "${id}" does not play the same with these rules. ${divergence.message}`);
    observer.begin(id);
    const actions: Record<string, number> = {};
    let world = _startWorld(game, recording.start);
    look(world.state);
    for (const list of recording.ticks) {
      const before = world.state;
      const { events, applied, rejected, ...result } = step(watched, world, list);
      world = result.world;
      look(world.state);
      for (const { type } of applied) actions[type] = (actions[type] ?? 0) + 1;
      for (const { id, when, step: holds } of invariants) {
        if (holds) observer.look(`invariant:${id}`, (track) => {
          const subject = { before: track(before), actions: list, after: track(world.state), events, applied, rejected };
          return (when?.(subject) ?? true) && holds(subject);
        });
      }
    }
    if (_worldDifference(end, world)) impure.add(id);
    return { id, ticks: recording.ticks.length, actions: sortKeys(actions), test };
  });

  const [reads, writes, emits, asks] = [observer.reads(), observer.writes(), observer.emits(), observer.asks()];
  const { calls, untracked } = observer;
  const { systems = [], reactions = [], modifiers = [] } = game;
  // Everything that is called, by its ref. The rest of the manifest looks up places and calls here.
  const functions = new Map<Ref, unknown>([
    ...entriesOf<AnyGame["actions"][string]>(game.actions).flatMap(([id, { run, available }]): [Ref, unknown][] =>
      [[`action:${id}`, run], ...(available ? [[`guard:${id}`, available] as [Ref, unknown]] : [])]),
    ...systems.map(({ id, run }): [Ref, unknown] => [`system:${id}`, run]),
    ...reactions.map(({ id, run }): [Ref, unknown] => [`reaction:${id}`, run]),
    ...modifiers.map(({ id, run }): [Ref, unknown] => [`modifier:${id}`, run]),
    ...invariants.map(({ id, state, step }): [Ref, unknown] => [`invariant:${id}`, state ?? step]),
    ...views.flatMap(([id, view]): [Ref, unknown][] => typeof view === "function" ? [[`view:${id}`, view]] : []),
  ]);
  const sources = new Map([...functions].map(([by, rule]) => [by, places.of(rule)]));
  const called = (by: Ref) => ({ source: sources.get(by) ?? null, calls: sortKeys(calls.get(by)) });
  /** Rules that call `emit` or `modify` with a name, from their text and from the runs. */
  const callers = (call: string, name: string, seen: readonly { by: string; runs: ReadonlySet<string> }[]): readonly Emitter[] => sorted<Emitter>([
    ...[...functions].filter(([, rule]) => names(rule, call, name)).map(([by]) => ({ by, basis: "inferred" }) as const),
    ...seen.map(({ by, runs }) => ({ by, basis: "observed", runs: [...runs] }) as const),
  ], ({ by, basis }) => `${by} ${basis}`);
  const afterOf = ({ after = [] }: { after?: readonly string[] }): string[] => [...after].sort(compare);

  const manifest = {
    format: "arcane.manifest",
    version: 1,
    game: game.id,
    revision: game.revision ?? 1,
    turnBased: game.turnBased ?? false,
    tickRate: game.tickRate ?? null,
    source: places.source,
    actions: entriesOf<AnyGame["actions"][string]>(game.actions).map(([id, { description, args, available }]) => ({
      id, description, args: sortKeys<Field>(args), ...called(`action:${id}`), guard: available ? called(`guard:${id}`) : null,
    })),
    systems: systems.map((rule) => ({ id: rule.id, after: afterOf(rule), ...called(`system:${rule.id}`) })),
    reactions: reactions.map((rule) =>
      ({ id: rule.id, on: String(rule.on), after: afterOf(rule), ...called(`reaction:${rule.id}`) })),
    modifiers: modifiers.map((rule) =>
      ({ id: rule.id, of: String(rule.of), after: afterOf(rule), ...called(`modifier:${rule.id}`) })),
    modifiable: entriesOf<Modifiable>(game.modifiable).map(([id, { value, about }]) => ({
      id, value, about: sortKeys<Field>(about),
      askers: callers("modify", id, asks.filter((ask) => ask.value === id)),
      modifiers: modifiers.filter(({ of }) => of === id).map((rule) => rule.id),
    })),
    events: entriesOf<Fields>(game.events).map(([id, fields]) => ({
      id,
      fields: sortKeys<Field>(fields),
      emitters: callers("emit", id, emits.filter(({ event }) => event === id)),
      reactions: reactions.filter(({ on }) => on === id).map((rule) => rule.id),
    })),
    invariants: invariants.map(({ id, revision = 1, description }) => ({ id, revision, description, ...called(`invariant:${id}`) })),
    views: views.map(([id]) => ({ id, ...called(`view:${id}`) })),
    paths: sorted(new Set([...reads, ...writes, ...declared].map(({ path }) => path)), (path) => path).map((path) => ({
      path,
      readers: sorted<Reader>([
        ...reads.filter((read) => read.path === path).map(({ by, whole, at, runs }) =>
          ({ by, basis: "observed", ...(whole ? { whole } : {}), at, runs: [...runs] }) as const),
        ...declared.filter((read) => read.path === path).map(({ by }) => ({ by, basis: "declared", at: null }) as const),
      ], ({ by, whole }) => `${by} ${whole ?? ""}`),
      writers: sorted(writes.filter((write) => write.path === path), ({ by }) => by)
        .map(({ by, runs }) => ({ by, basis: "observed", runs: [...runs] }) as const),
    })),
    runs,
  } as const;

  const unknown = [
    { about: `game:${game.id}`, reason: runs.length
      ? "The rules were only seen in the listed runs. They may read, write and emit more"
      : "Nothing was played, so what the rules read and write is unknown" },
    ...[...functions.keys()].filter((by) => !calls.has(by))
      .map((about) => ({ about, reason: runs.length ? "It did not run in any of the runs" : "There are no runs" })),
    ...[...untracked].map(([about, reason]) => ({ about, reason: `Its reads could not be followed. ${reason}` })),
    ...[...impure].map((id) => ({ about: `run:${id}`, reason:
      "It ended differently when it was played again, so a rule depends on something outside the state" })),
    ...entriesOf(options.runs).flatMap(([id, { recording: { missing } }]) => missing ? [{ about: `run:${id}`, reason:
      `Its recording lacks ticks ${missing.from} to ${missing.to}, so what the rules did there was not seen` }] : []),
    ...(runs.length ? [] : declared).map(({ by, path }) => ({ about: by, reason: `There are no runs to check ${path} against` })),
    ...manifest.events.filter(({ emitters }) => emitters.length === 0)
      .map(({ id }) => ({ about: `event:${id}`, reason: "No rule was found to emit it" })),
    ...manifest.modifiable.filter(({ askers }) => askers.length === 0)
      .map(({ id }) => ({ about: `modifiable:${id}`, reason: "No rule was found to ask for it" })),
  ];
  return {
    ...manifest,
    problems: _problemsOf(manifest, runs.length ? [...unresolved] : [], (by) => sources.get(by) ?? null),
    unknown: sorted(unknown, ({ about, reason }) => `${about} ${reason}`),
  };
}

/** Whether the text of a rule names an event or value in a call of `emit` or `modify`. */
function names(rule: unknown, call: string, name: string): boolean {
  return [...String(_written(rule)).matchAll(/\b(emit|modify)\(\s*(["'`])(.*?)\2/g)].some(([, called, , named]) => called === call && named === name);
}
