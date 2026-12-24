// Notes which fields a rule reads and writes while it runs. Nothing here is active in a normal game.
import { _changesBetween, _fieldPath, _isObject, _worldDifference } from "./compare.ts";
import { createRng } from "../state/rng.ts";
import type { Rng } from "../state/rng.ts";
import type { AnyGame, RuleContext } from "./types.ts";

// "field": this value was read. "whole": the object was taken as a whole, for example copied by a spread,
// so any field in it may have been used.
type Read = "field" | "whole";

/** Something seen of one rule, guard, view or invariant, in the named runs. */
type Seen<T> = T & { by: string; runs: Set<string> };
type SeenRead = Seen<{ path: string; whole: boolean; at: string | null }>;

const originals = new WeakMap<object, object>();

// The object that a stand-in is for, or the given one. The engine uses it to copy a state without reading it.
export function _original<T extends object>(value: T): T {
  return (originals.get(value) ?? value) as T;
}

type Observer = Readonly<{
  /** Name the run that the next calls belong to. */
  begin(name: string): void;
  /** The same game, with every rule watched. */
  watched<G extends AnyGame>(game: G): G;
  /** Call something that only looks at states, such as a view. */
  look(by: string, view: (track: (state: unknown) => unknown) => unknown): void;
  /** Fields that were read, one entry per rule and field. `at` is the first line that read it. */
  reads(): readonly SeenRead[];
  writes(): readonly Seen<{ path: string }>[];
  emits(): readonly Seen<{ event: string }>[];
  /** Which rules asked for which modifiable values. */
  asks(): readonly Seen<{ value: string }>[];
  /** How often each rule ran, by run. */
  calls: ReadonlyMap<string, Readonly<Record<string, number>>>;
  /** Rules whose reads could not be followed, with the reason. */
  untracked: ReadonlyMap<string, string>;
}>;

/** The path of a field or, for list entries, of any entry. Which one it was is not kept. */
const pathOf = (path: string, owner: object, key: string): string =>
  Array.isArray(owner) && key !== "length" ? `${path}[*]` : _fieldPath(path, key);

// Hands out stand-ins for objects in the state. They look the same but report what is read from them.
// There is one stand-in per object, so comparing two of them gives the same answer as before.
function createTracker(report: (path: string, read: Read | "reached") => void) {
  const standIns = new Map<object, { proxy: object; paths: Set<string> }>();

  function track(value: unknown, path: string): unknown {
    if (!_isObject(value)) return value;
    const known = standIns.get(value);
    if (known) {
      known.paths.add(path);
      return known.proxy;
    }
    // An object that sits in two places reports both, because a read cannot tell them apart.
    const paths = new Set([path]);
    const each = (read: Read | "reached", key?: string): void => {
      for (const at of paths) report(key === undefined ? at : pathOf(at, value, key), read);
    };
    // A spread lists the keys, then asks for each key's descriptor and value. A plain read only asks for the value.
    let listed = false;
    let copying: PropertyKey | null = null;
    // The state is frozen, and a proxy must return the exact values of a frozen target. So use a copy.
    const copy: object = Array.isArray(value) ? [...value] : { ...value };
    const proxy = new Proxy(copy, {
      ownKeys(target) {
        listed = true;
        each("whole");
        return Reflect.ownKeys(target);
      },
      getOwnPropertyDescriptor(target, key) {
        copying = key;
        if (!listed && typeof key === "string") each("field", key);
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
      has(target, key) {
        // List methods such as `map` ask this for every entry.
        if (typeof key === "string" && !Array.isArray(target)) each("field", key);
        return Reflect.has(target, key);
      },
      get(target, key, receiver) {
        const copied = copying === key;
        copying = null;
        const own = Object.hasOwn(target, key);
        // Methods of lists, and what JSON.stringify asks for, are not state.
        if (typeof key === "symbol" || key === "toJSON" || (!own && key in target)) return Reflect.get(target, key, receiver);
        const field: unknown = Reflect.get(target, key, receiver);
        if (!copied) each(_isObject(field) ? "reached" : "field", key);
        let tracked: unknown;
        for (const at of paths) tracked = track(field, pathOf(at, value, key));
        return tracked;
      },
      set: () => false,
      defineProperty: () => false,
      deleteProperty: () => false,
    });
    standIns.set(value, { proxy, paths });
    originals.set(proxy, value);
    return proxy;
  }

  /** Put the original objects back. */
  function untrack(value: unknown): unknown {
    if (!_isObject(value)) return value;
    const original = originals.get(value);
    if (original) return original;
    if (Array.isArray(value)) return value.map(untrack);
    return Object.fromEntries(Object.entries(value).map(([key, field]) => [key, untrack(field)]));
  }
  return { track, untrack };
}

const messageOf = (error: unknown): string => error instanceof Error ? error.message : String(error);

// Collects what rules do during named runs. `reading` tells which line of the game is reading.
export function _createObserver(reading: () => string | null): Observer {
  const reads = new Map<string, SeenRead>();
  const writes = new Map<string, Seen<{ path: string }>>();
  const emits = new Map<string, Seen<{ event: string }>>();
  const asks = new Map<string, Seen<{ value: string }>>();
  const calls = new Map<string, Record<string, number>>();
  const untracked = new Map<string, string>();
  /** The first line that read something. A stack is slow to make, so later ones are not looked up. */
  const places = new Map<string, string | null>();
  let run = "";

  function note<T extends object>(entries: Map<string, Seen<T>>, by: string, id: string, make: () => T): void {
    const key = `${by} ${id}`;
    let entry = entries.get(key);
    if (!entry) entries.set(key, entry = { by, runs: new Set(), ...make() });
    entry.runs.add(run);
  }

  /** Call `rule` with stand-ins and keep what it reads, unless `accept` finds that its result is wrong. */
  function follow(by: string, rule: (track: (state: unknown) => unknown) => unknown, accept: (result: unknown) => string | null): void {
    const found = new Map<string, { path: string; read: Read | "reached"; at: string | null }>();
    const { track, untrack } = createTracker((path, read) => {
      const key = `${by} ${read} ${path}`;
      if (found.has(key)) return;
      if (!places.has(key)) places.set(key, reading());
      found.set(key, { path, read, at: places.get(key)! });
    });
    let problem: string | null;
    try {
      problem = accept(untrack(rule((state) => track(state, "state"))));
    } catch (error) {
      problem = `It failed on a stand-in for the state: ${messageOf(error)}`;
    }
    if (problem !== null) {
      if (!untracked.has(by)) untracked.set(by, problem);
      return;
    }
    const all = [...found.values()];
    for (const { path, read, at } of all) {
      // An object that was only passed on may be used in any way. One whose fields were read is not news.
      if (read === "reached" && all.some((other) => other.path !== path && _within(other.path, path))) continue;
      const whole = read !== "field";
      note(reads, by, `${whole ? "whole" : "field"} ${path}`, () => ({ path, whole, at }));
    }
  }

  function count(by: string): void {
    const byRun = calls.get(by) ?? {};
    calls.set(by, byRun);
    byRun[run] = (byRun[run] ?? 0) + 1;
  }

  /** Run the rule as usual, then once more on stand-ins. Only the first result is used. */
  function watch(by: string, rule: (state: unknown, ...rest: any[]) => unknown) {
    return (state: unknown, ...rest: unknown[]): unknown => {
      const ctx = rest.pop() as RuleContext<any>;
      const emit = (type: string, values?: unknown): void => {
        note(emits, by, type, () => ({ event: type }));
        (ctx.emit as (type: string, values?: unknown) => void)(type, values);
      };
      // The second run gets the same answers, so that each modifier runs once.
      const answers: unknown[] = [];
      const modify = (value: string, ...given: unknown[]): unknown => {
        note(asks, by, value, () => ({ value }));
        answers.push((ctx.modify as unknown as (value: string, ...given: unknown[]) => unknown)(value, ...given));
        return answers.at(-1);
      };
      const cursor = (ctx.rng as Rng).snapshot();
      const next = rule(state, ...rest, { rng: ctx.rng, emit, modify });
      count(by);
      _changesBetween(state, next, "state", pathOf, (path) => note(writes, by, path, () => ({ path })));

      const rng = createRng(cursor);
      follow(by, (track) => rule(track(state), ...rest, { rng, emit: () => {}, modify: () => answers.shift() }), (result) => {
        const difference = _worldDifference({ state: next, rng: (ctx.rng as Rng).snapshot(), tick: 0 },
          { state: result, rng: rng.snapshot(), tick: 0 });
        return difference && `It gave another ${difference.path} when it ran a second time on a stand-in for the state. ` +
          "It may read something outside the state, or compare an object of the state with another one";
      });
      return next;
    };
  }

  /** For guards and modifiers, which return an answer and not a state. */
  function watchAnswer<T>(by: string, rule: (state: unknown, ...rest: any[]) => T) {
    return (state: unknown, ...rest: unknown[]): T => {
      const answer = rule(state, ...rest);
      count(by);
      follow(by, (track) => rule(track(state), ...rest),
        (second) => second === answer ? null : "It gave another answer when it ran a second time on a stand-in for the state");
      return answer;
    };
  }

  return {
    begin(name) {
      run = name;
    },
    watched(game) {
      const actions = Object.fromEntries(Object.entries<AnyGame["actions"][string]>(game.actions).map(([name, action]) => [name, {
        ...action,
        ...(action.available ? { available: watchAnswer(`guard:${name}`, (state, args) => action.available!(state, args as never)) } : {}),
        run: watch(`action:${name}`, (state, args, ctx) => action.run(state, args, ctx)),
      }]));
      const systems = game.systems?.map((system) => ({ ...system, run: watch(`system:${system.id}`, (state, ctx) => system.run(state, ctx)) }));
      const reactions = game.reactions?.map((reaction) => ({
        ...reaction, run: watch(`reaction:${reaction.id}`, (state, event, ctx) => reaction.run(state, event, ctx)),
      }));
      const modifiers = game.modifiers?.map((modifier) => ({
        ...modifier, run: watchAnswer(`modifier:${modifier.id}`, (state, value, about) => modifier.run(state, value as never, about)),
      }));
      return { ...game, actions, systems, reactions, modifiers };
    },
    look(by, view) {
      count(by);
      follow(by, view, () => null);
    },
    reads: () => [...reads.values()],
    writes: () => [...writes.values()],
    emits: () => [...emits.values()],
    asks: () => [...asks.values()],
    calls,
    untracked,
  };
}

// Whether a path is the other one or something in it.
export function _within(path: string, owner: string): boolean {
  return path.startsWith(owner) && (path.length === owner.length || ".[".includes(path[owner.length]));
}
