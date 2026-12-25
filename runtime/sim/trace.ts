import { _difference, _hashText, _isObject, _worldDifference } from "./compare.ts";
import { _createObserver } from "./observe.ts";
import { _checkRules, _coverage } from "./recording.ts";
import type { Recording } from "./recording.ts";
import { seek } from "./seek.ts";
import { _placesOf, _written } from "./source.ts";
import { _watchedStep } from "./step.ts";
import type { Modified } from "./step.ts";
import type { ActionOf, AnyGame, Cause, StateOf, StepResult, World } from "./types.ts";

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
  action?: Readonly<{ type: string; [argument: string]: unknown }>;
  /** For a reaction: the event it answered. `index` is its position in the events of the step. */
  event?: Readonly<{ index: number; type: string; values: Readonly<Record<string, unknown>> }>;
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
/** One value for each traced field. */
type Values = readonly unknown[];
type Write = Readonly<{ cause: Cause | null; before: Values; after: Values; modified: readonly Modified[]; run: string; state: unknown }>;
type TracedTick = Readonly<{
  tick: number;
  writes: readonly Write[];
  events: StepResult["events"];
  applied: StepResult["applied"];
  /** Positions of refused actions. A cause counts them, `applied` does not. */
  refused: readonly number[];
}>;

export function _parsePath(text: string): Path {
  const rest = text.startsWith("state") ? text.slice("state".length) : null;
  if (rest === null) throw new Error(`Field ${JSON.stringify(text)} must start with "state", as in state.hero.hp`);
  const keys: (string | null)[] = [];
  const key = /\.([A-Za-z_$][\w$]*)|\[(?:(\d+)|(\*)|("(?:[^"\\]|\\.)*"))\]/y;
  while (key.lastIndex < rest.length) {
    const at = key.lastIndex;
    const match = key.exec(rest);
    if (!match) throw new Error(`Field ${JSON.stringify(text)} cannot be read from ${JSON.stringify(rest.slice(at))}. Write it like state.units[0].hp`);
    const [, name, index, any, quoted] = match;
    keys.push(any ? null : name ?? index ?? JSON.parse(quoted));
  }
  return keys;
}

/** The value at a path. With `[*]`, a list of the values in each entry. Undefined if there is none. */
function valueAt(value: unknown, path: Path): unknown {
  let at = value;
  for (const [i, key] of path.entries()) {
    if (key === null) return Array.isArray(at) ? at.map((entry) => valueAt(entry, path.slice(i + 1))) : undefined;
    if (!_isObject(at) || !Object.hasOwn(at, key)) return undefined;
    at = at[key];
  }
  return at;
}

const covers = (field: Path, path: Path): boolean => field.length <= path.length &&
  field.every((key, i) => key === path[i] || (key === null && /^\d+$/.test(path[i] ?? "")));

const settled = new WeakSet<object>();

// A value that can no longer change: the same one where everything in it is frozen, or else a copy.
// A frozen object can hold one that is not, and an edit in there would otherwise not be noticed.
function keep(value: unknown): unknown {
  if (!_isObject(value) || settled.has(value)) return value;
  const keys = Object.keys(value);
  const parts = keys.map((key) => keep(value[key]));
  const same = Object.isFrozen(value) && parts.every((part, i) => part === value[keys[i]]);
  const kept = same ? value : Object.freeze(Array.isArray(value) ? parts : Object.fromEntries(keys.map((key, i) => [key, parts[i]])));
  settled.add(kept);
  return kept;
}

function refOf(cause: Cause): string {
  return "action" in cause ? `action:${cause.action}` : "system" in cause ? `system:${cause.system}` : `reaction:${cause.reaction}`;
}

/** Finds a rule's line and text. Finding a line calls the rule, so it is done once and only when asked. */
function createLookup(game: AnyGame): (by: string) => Pick<RuleRun, "source" | "code"> | null {
  const places = _placesOf(game);
  const rules = new Map<string, unknown>([
    ...Object.entries<AnyGame["actions"][string]>(game.actions).map(([id, { run }]): [string, unknown] => [`action:${id}`, run]),
    ...(game.systems ?? []).map(({ id, run }): [string, unknown] => [`system:${id}`, run]),
    ...(game.reactions ?? []).map(({ id, run }): [string, unknown] => [`reaction:${id}`, run]),
    ...(game.modifiers ?? []).map(({ id, run }): [string, unknown] => [`modifier:${id}`, run]),
  ]);
  const found = new Map<string, Pick<RuleRun, "source" | "code">>();
  return (by) => {
    if (!rules.has(by)) return null;
    if (!found.has(by)) found.set(by, { source: places.of(rules.get(by)), code: _hashText(String(_written(rules.get(by)))) });
    return found.get(by)!;
  };
}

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
export function createTracer<G extends AnyGame>(game: G, options: TracerOptions = {}): Tracer<G> {
  return trace(game, options);
}

type Observer = ReturnType<typeof _createObserver>;

function trace<G extends AnyGame>(game: G, { fields = ["state"], keep: limit = 10_000 }: TracerOptions, observer?: Observer): Tracer<G> {
  if (limit !== "all" && !(Number.isInteger(limit) && limit > 0)) {
    throw new Error(`keep must be "all" or a whole number of writes and events from 1, not ${limit}`);
  }
  const traced = fields.map(_parsePath);
  const played = observer?.watched(game) ?? game;
  const lookup = createLookup(game);
  const known = new WeakSet<object>();
  let ticks: TracedTick[] = [];
  let held = 0;
  let first: number | null = null;
  let latest: World<StateOf<G>> | null = null;
  let seen: Values = [];
  let runs = 0;

  const look = (state: unknown): Values => traced.map((path) => keep(valueAt(state, path)));
  const differ = (a: Values, b: Values): boolean => a.some((value, i) => _difference(value, b[i], "") !== null);

  function startOver(world: World<StateOf<G>>): void {
    ticks = [];
    held = 0;
    first = world.tick + 1;
    latest = world;
    known.add(world);
    seen = look(world.state);
  }

  const sizeOf = ({ writes, events }: TracedTick): number =>
    writes.reduce((sum, { modified }) => sum + 1 + modified.length, events.length);

  function add(tick: TracedTick): void {
    ticks.push(tick);
    held += sizeOf(tick);
    while (limit !== "all" && held > limit) {
      const dropped = ticks.shift()!;
      held -= sizeOf(dropped);
      first = dropped.tick + 1;
    }
  }

  function explain(field: string, tick?: number): Explanation {
    const path = _parsePath(field);
    if (path.includes(null)) throw new Error(`${field} is many fields. Name one entry, as in ${field.replace("[*]", "[0]")}`);
    const about = { game: game.id, revision: game.revision ?? 1, field };
    const nothing = (reason: string, at: number | null = tick ?? null): Explanation =>
      ({ ...about, tick: at, attribution: "unknown", from: undefined, to: undefined, writes: [], unknown: [reason] });

    if (!latest || first === null) return nothing("No step was traced yet");
    const index = traced.findIndex((candidate) => covers(candidate, path));
    if (index < 0) return nothing(`${field} is not traced. This trace has ${fields.join(", ")}`);
    const covered = first > latest.tick ? "no tick now" : `ticks ${first} to ${latest.tick}`;
    if (tick !== undefined && !(Number.isInteger(tick) && tick >= first && tick <= latest.tick)) {
      return nothing(`Tick ${tick} is not in this trace. It covers ${covered}. ` +
        `Older ones are dropped to hold at most ${limit} writes and events, and a rewind starts over`);
    }
    // What is left of the path inside the values that the trace holds.
    const inside = path.filter((_, i) => i >= traced[index].length || traced[index][i] === null);
    const pick = (values: Values): unknown => valueAt(values[index], inside);
    const changesOf = ({ writes }: TracedTick) => writes.filter(({ before, after }) => _difference(pick(before), pick(after), "") !== null);

    const at = tick === undefined ? [...ticks].reverse().find((entry) => changesOf(entry).length > 0) : ticks.find((entry) => entry.tick === tick);
    if (tick === undefined && !at) return nothing(`No change was seen in ${covered}`);
    const changes = at ? changesOf(at) : [];
    const asked = tick ?? at!.tick;
    // Without a change here, the value is the one that the next change found, or the latest one.
    const later = ticks.find((entry) => entry.tick > asked && changesOf(entry).length > 0);
    const to = changes.length ? pick(changes.at(-1)!.after) : pick(later ? changesOf(later)[0].before : seen);
    if (changes.length === 0 && to === undefined) return nothing(`There is no ${field} at tick ${asked}`);

    const outside = changes.filter(({ cause }) => cause === null).length;
    const unknown = outside === 0 ? [] : [`${field} changed outside the rules of a traced step. ` +
      "The world was edited, or came from a step that was not traced. What did it is not known"];
    const writes = changes.map(({ cause, before, after, modified, run, state }): FieldWrite => {
      const write = {
        by: cause && refOf(cause), before: pick(before), after: pick(after), causes: cause ? causesOf(cause, at!) : [],
        ...(modified.length > 0 ? { modified: modified.map(({ id, ...rest }) => ({ by: `modifier:${id}`, ...lookup(`modifier:${id}`)!, ...rest })) } : {}),
      };
      if (!observer || !cause) return write;
      const untracked = observer.untracked.get(write.by!);
      if (untracked === undefined) return { ...write, reads: readsOf(observer, write.by!, run, state) };
      unknown.push(`What ${write.by} reads could not be followed. ${untracked}`);
      return write;
    });
    return {
      ...about, tick: asked, attribution: outside === 0 ? "complete" : outside < changes.length ? "incomplete" : "unknown",
      from: changes.length ? writes[0].before : to, to, writes, unknown,
    };
  }

  /** Follow the events back to the action or system that began it. */
  function causesOf(writer: Cause, { events, applied, refused }: TracedTick): RuleRun[] {
    const chain: RuleRun[] = [];
    for (let cause: Cause | null = writer; cause;) {
      const by = refOf(cause);
      const rule = { by, ...lookup(by)! };
      if ("reaction" in cause) {
        const { type, cause: before, ...values } = events[cause.event] as { type: string; cause: Cause };
        chain.unshift({ ...rule, event: { index: cause.event, type, values } });
        cause = before;
        continue;
      }
      if ("action" in cause) {
        const { index } = cause;
        chain.unshift({ ...rule, action: applied[index - refused.filter((other) => other < index).length] });
      } else chain.unshift(rule);
      cause = null;
    }
    return chain;
  }

  return {
    get first() {
      return first;
    },
    get last() {
      return latest && latest.tick;
    },
    get held() {
      return held;
    },
    step(world, actions) {
      // An edited copy of the latest world has its tick. Any other world is from another run or an earlier moment.
      if (!latest || (world !== latest && (known.has(world) || world.tick !== latest.tick))) startOver(world);
      const writes: Write[] = [];
      let now = seen;
      let state: unknown = world.state;
      let modified: Modified[] = [];
      const result = _watchedStep(played, world, actions, { state: watch, modified: (by) => modified.push(by) });
      if (result.world === world) return result;
      watch(result.world.state, null);

      function watch(next: unknown, cause: Cause | null): void {
        const values = look(next);
        if (differ(now, values)) writes.push({ cause, before: now, after: values, modified, run: String(runs), state: observer && state });
        now = values;
        if (cause) return;
        state = next;
        modified = [];
        observer?.begin(String(++runs));
      }

      latest = result.world;
      known.add(latest);
      seen = now;
      if (writes.length > 0) {
        add({ tick: latest.tick, writes, events: result.events, applied: result.applied, refused: result.rejected.map(({ index }) => index) });
      }
      return result;
    },
    explain,
  };
}

function readsOf(observer: Observer, by: string, run: string, state: unknown): FieldRead[] {
  return observer.reads().filter((read) => read.by === by && read.runs.has(run))
    .map(({ path, whole, at }): FieldRead => whole ? { path, whole, at }
      : path.includes("[*]") ? { path, at } : { path, value: valueAt(state, _parsePath(path)), at })
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/**
 * Explain a field at a tick of a recording. The tick is played again with these rules and compared with the
 * recording. The result is what a tracer said in the live game, and also what each writer looked at.
 *
 * @throws Error if the recording is from another game or revision, if these rules play it differently, if the
 *   path cannot be read, or if a native physics world exists.
 *
 * @example
 * const { writes } = explainChange(skirmish, decodeRecording(json), "state.goblin.hp", 12);
 * writes[0].reads; // [{ path: "state.goblin.armor", value: 2, at: "src/rules.ts:14" }, …]
 */
export function explainChange<G extends AnyGame>(game: G, recording: Recording<G>, field: string, tick: number): Explanation {
  _checkRules(game, recording);
  const observer = _createObserver(_placesOf(game).reading);
  const tracer = trace(game, { fields: [field], keep: "all" }, observer);
  const { start, ticks, hashes, checkpoints = [] } = recording;
  const first = "world" in start ? start.world.tick : 0;
  if (!(Number.isInteger(tick) && tick > first && tick <= first + ticks.length)) {
    const reason = tick === first ? `This recording starts at tick ${tick}, so what led to it is not in there` : `Tick ${tick} is missing`;
    return { ...tracer.explain(field, tick), unknown: [`${reason}. ${_coverage(recording)}`] };
  }
  const { world } = tracer.step(seek(game, recording, tick - 1), ticks[tick - first - 1]);
  const difference = _worldDifference(seek(game, recording, tick), world);
  if (difference) {
    throw new Error(`Cannot explain tick ${tick}: these rules no longer play the recording the same. ${difference.path} differs`);
  }
  const explanation = tracer.explain(field, tick);
  if (hashes || checkpoints.some((checkpoint) => checkpoint.tick === tick)) return explanation;
  return {
    ...explanation, attribution: explanation.attribution === "complete" ? "incomplete" : explanation.attribution,
    unknown: [...explanation.unknown, "The recording has no hash or world of this tick, so nothing shows that it went the same way then"],
  };
}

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
export function staleRules(game: AnyGame, explanation: Explanation): readonly StaleRule[] {
  const other = (reason: "gone" | "revision"): StaleRule[] => [{ by: `game:${explanation.game}`, reason, was: null, now: null }];
  if (explanation.game !== game.id) return other("gone");
  if (explanation.revision !== game.revision) return other("revision");
  const lookup = createLookup(game);
  const rules = new Map(explanation.writes.flatMap(({ causes, modified = [] }) => [...causes, ...modified])
    .map(({ by, source, code }) => [by, { by, source, code }]));
  return [...rules.values()].flatMap(({ by, source: was, code }): StaleRule[] => {
    const found = lookup(by);
    if (!found) return [{ by, reason: "gone", was, now: null }];
    const { source: now } = found;
    return found.code !== code ? [{ by, reason: "changed", was, now }] : was !== now ? [{ by, reason: "moved", was, now }] : [];
  });
}
