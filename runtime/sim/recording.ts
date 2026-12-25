import { decodeSnapshot, encodeSnapshot } from "../state/snapshot-codec.ts";
import { _hashWorld, _worldDifference } from "./compare.ts";
import type { Difference } from "./compare.ts";
import { createWorld } from "./game.ts";
import { step } from "./step.ts";
import type { ActionOf, AnyGame, NewWorld, StateOf, StepResult, World } from "./types.ts";
import { _seal } from "./values.ts";

const FORMAT = "arcane.recording";
const VERSION = 1;
const NO_ACTIONS: readonly never[] = Object.freeze([]);

/** The forks that led to a branch, the oldest first. The parent of the first one is the original run. */
export type Lineage = readonly Readonly<{
  name: string;
  /** The tick where it left its parent. */
  tick: number;
  /** The hash of the world there. A parent recorded with hashes has the same one for that tick. */
  world: string;
}>[];

/** How a run starts: a new world, or an existing one such as a loaded save or a `fork`. */
export type StartOf<G> = NewWorld<G> | Readonly<{ world: World<StateOf<G>>; lineage?: Lineage }>;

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
  missing?: Readonly<{ from: number; to: number }>;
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

export function _startWorld<G extends AnyGame>(game: G, start: StartOf<G>): World<StateOf<G>> {
  if (!("world" in start)) return createWorld(game, start);
  _seal(start.world, "world");
  return start.world;
}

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
export function createRecorder<G extends AnyGame>(
  game: G, start: StartOf<G>, options: RecorderOptions = {},
): Recorder<G> {
  type State = StateOf<G>;
  const { hashes: keepHashes = true, checkpointEvery, keep = 36_000 } = options;
  if (checkpointEvery !== undefined && !(Number.isInteger(checkpointEvery) && checkpointEvery > 0)) {
    throw new Error(`checkpointEvery must be a whole number from 1, not ${checkpointEvery}`);
  }
  if (keep !== "all" && !(Number.isInteger(keep) && keep > 0)) {
    throw new Error(`keep must be "all" or a whole number of ticks from 1, not ${keep}`);
  }
  const tenth = keep === "all" ? Infinity : Math.ceil(keep / 10);
  // A recording can only start where its world is known, so a bounded recorder keeps a world now and then.
  const worldEvery = checkpointEvery ?? tenth;
  const block = Math.max(worldEvery, tenth);

  // Each tick points at the one before it, so going back and playing on keeps every branch apart.
  // `kept` skips to the nearest earlier one with a world. The first one always has a world.
  type Tick = { actions: readonly ActionOf<G>[]; hash?: string; previous?: Tick; kept?: Tick; world?: World<State> };
  const known = new WeakMap<World<State>, Tick>();
  const begin = Object.freeze({ ...start });
  let world = _startWorld(game, begin);
  const startTick = world.tick;
  let first = startTick;
  let latest = add([]);

  function add(actions: readonly ActionOf<G>[], previous?: Tick): Tick {
    const tick: Tick = {
      actions: actions.length === 0 ? NO_ACTIONS : Object.freeze([...actions]),
      previous,
      kept: previous?.world ? previous : previous?.kept,
      ...(keepHashes ? { hash: _hashWorld(world) } : {}),
      ...(!previous || world.tick % worldEvery === 0 ? { world } : {}),
    };
    known.set(world, tick);
    return tick;
  }

  /** The tick to start from: the last one with a world at or before `limit`, or else the first one held. */
  function earliest(tick: Tick, limit = -Infinity): Tick {
    let at = tick.world ? tick : tick.kept!;
    while (at.kept && at.world!.tick > limit) at = at.kept;
    return at;
  }

  function startAt(tick: Tick): void {
    tick.previous = tick.kept = undefined;
    first = tick.world!.tick;
  }

  /** Cut the way to the latest world where it is longer than needed. The rest can then be collected. */
  function drop(): void {
    if (keep === "all" || world.tick - first < keep + block) return;
    startAt(earliest(latest, world.tick - keep));
  }

  function rewind(to: World<State>): void {
    const tick = known.get(to);
    if (!tick) {
      throw new Error(`The world at tick ${to.tick} is not in this recording. ` +
        "Start a new recorder with { world } to go on from it");
    }
    world = to;
    latest = tick;
    first = earliest(tick).world!.tick;
  }

  return {
    get world() {
      return world;
    },
    get first() {
      return first;
    },
    record({ world: next, applied }) {
      if (known.has(next)) return rewind(next);
      if (next.tick !== world.tick + 1) {
        throw new Error(`The recording is at tick ${world.tick}, but this step ended at tick ${next.tick}. ` +
          "Call rewind(world) after an undo, or start a new recorder after loading another world");
      }
      world = next;
      latest = add(applied, latest);
      drop();
    },
    rewind,
    clear() {
      latest.world = world;
      startAt(latest);
    },
    recording() {
      const path: Tick[] = [];
      for (let tick: Tick | undefined = latest; tick; tick = tick.previous) path.push(tick);
      path.reverse();
      const partial = first > startTick;
      return {
        format: FORMAT,
        version: VERSION,
        game: game.id,
        revision: game.revision ?? 1,
        ...(game.tickRate === undefined ? {} : { tickRate: game.tickRate }),
        start: partial
          ? { world: path[0].world!, ...("lineage" in begin ? { lineage: begin.lineage } : {}) }
          : begin,
        ...(partial ? { missing: { from: startTick + 1, to: first } } : {}),
        ticks: path.slice(1).map(({ actions }) => actions),
        ...(keepHashes ? { hashes: path.map(({ hash }) => hash!) } : {}),
        ...(checkpointEvery === undefined ? {}
          : { checkpoints: path.flatMap(({ world: at }) => at && at.tick % checkpointEvery === 0 ? [at] : []) }),
      };
    },
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function check(ok: boolean, problem: string): asserts ok {
  if (!ok) throw new Error(`Invalid recording: ${problem}`);
}

/** @internal */
export const _isWorld = (value: unknown): value is World<unknown> =>
  isRecord(value) && Number.isInteger(value.tick) && isRecord(value.rng) && Object.hasOwn(value, "state");

function checkWorld(world: unknown, name: string): asserts world is World<unknown> {
  check(_isWorld(world), `${name} is not a world with tick, rng and state`);
}

function checkRecording(value: unknown): asserts value is Recording {
  check(isRecord(value) && value.format === FORMAT, `"format" must be "${FORMAT}"`);
  const { version, game, revision, start, missing, ticks, hashes, checkpoints = [] } = value;
  check(version === VERSION, `"version" is ${version}. This engine reads version ${VERSION}`);
  check(typeof game === "string" && typeof revision === "number", '"game" and "revision" must name the rules');
  check(isRecord(start), '"start" must be a seed or a world');
  if (Object.hasOwn(start, "world")) checkWorld(start.world, "start.world");
  else check(Number.isFinite(start.seed), "start.seed must be a number");
  check(Array.isArray(ticks), '"ticks" must be a list');
  ticks.forEach((actions: unknown, i) => {
    check(Array.isArray(actions) && actions.every((action) => isRecord(action) && typeof action.type === "string"),
      `ticks[${i}] must be a list of actions`);
  });
  check(hashes === undefined || (Array.isArray(hashes) && hashes.length === ticks.length + 1),
    `"hashes" must have ${ticks.length + 1} entries, for the start and each tick`);
  check(Array.isArray(checkpoints), '"checkpoints" must be a list');
  const { lineage } = start;
  const from = isRecord(start.world) ? start.world.tick as number : 0;
  check(lineage === undefined || (Array.isArray(lineage) && lineage.every((entry) => isRecord(entry) &&
    typeof entry.name === "string" && typeof entry.world === "string" && Number.isInteger(entry.tick) && entry.tick as number <= from)),
    `start.lineage must list the name, tick and world of each fork, up to tick ${from}`);
  if (missing !== undefined) {
    check(isRecord(missing) && Number.isInteger(missing.from) && Number.isInteger(missing.to) &&
      (missing.from as number) <= (missing.to as number), '"missing" must be a range of ticks, with from and to');
    check(missing.to === from, `"missing" must end at tick ${from}, where the recording starts`);
  }
  checkpoints.forEach((world: unknown, i) => {
    checkWorld(world, `checkpoints[${i}]`);
    check(world.tick >= from && world.tick <= from + ticks.length,
      `checkpoints[${i}] is at tick ${world.tick}, but the recording covers ticks ${from} to ${from + ticks.length}`);
  });
}

// Refuse a recording that was made with other rules than these.
export function _checkRules(game: AnyGame, recording: Recording): void {
  const made = `This recording is from "${recording.game}" revision ${recording.revision}`;
  if (recording.game !== game.id) throw new Error(`${made}, not from "${game.id}"`);
  if (recording.revision !== game.revision) {
    throw new Error(`${made}, but the game is at revision ${game.revision}, so it would play differently. ` +
      `Replay it with revision ${recording.revision}, or record again`);
  }
  if (recording.tickRate !== game.tickRate) {
    throw new Error(`${made} at tickRate ${recording.tickRate}, but the game now has tickRate ${game.tickRate}. ` +
      "Raise the revision when the rate changes");
  }
}

// The ticks of a recording in words, for a message about one that is not there.
export function _coverage({ start, ticks, missing }: Recording): string {
  const first = "world" in start ? start.world.tick : 0;
  return `This recording covers ticks ${first} to ${first + ticks.length}` +
    (missing ? `. Ticks ${missing.from} to ${missing.to} were dropped. Record with keep: "all" to have every tick` : "");
}

/** Write a recording as text. Worlds in it share what did not change between them, so checkpoints stay small. */
export function encodeRecording<G extends AnyGame>(recording: Recording<G>): string {
  checkRecording(recording);
  return encodeSnapshot(recording);
}

/**
 * Read a recording. Its actions and worlds are checked when `replay` runs them.
 *
 * @throws Error if the text is damaged or has another format or version.
 */
export function decodeRecording<G extends AnyGame>(json: string): Recording<G> {
  const recording = decodeSnapshot<unknown>(json);
  checkRecording(recording);
  return recording as Recording<G>;
}

const text = (value: unknown): string => {
  const json = JSON.stringify(value) ?? "undefined";
  const shown = Object.is(value, -0) ? "-0" : json;
  return shown.length > 200 ? `${shown.slice(0, 200)}…` : shown;
};

const ROUNDING = "Only the last digits differ. If the recording is from another host, look for Math.sin " +
  "and Math.cos in the rules, and use sin and cos from runtime/sim";
const isRounding = (a: unknown, b: unknown): boolean =>
  typeof a === "number" && typeof b === "number" && a !== b && Math.abs(a - b) <= 1e-12 * Math.max(Math.abs(a), Math.abs(b));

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
export function replay<G extends AnyGame>(
  game: G, recording: Recording<G>, options: Readonly<{ to?: number }> = {},
): ReplayResult<G> {
  checkRecording(recording);
  _checkRules(game, recording);
  let world = _startWorld(game, recording.start);
  const first = world.tick;
  const last = first + recording.ticks.length;
  const { to = last } = options;
  if (!(Number.isInteger(to) && to >= first && to <= last)) {
    throw new Error(`Cannot stop at tick ${to}. ${_coverage(recording)}`);
  }
  const checkpoints = new Map((recording.checkpoints ?? []).map((checkpoint) => [checkpoint.tick, checkpoint]));
  let checked = 0;
  let lastMatch: number | null = null;

  function diverge(
    tick: number, actions: readonly ActionOf<G>[], problem: string, difference: Difference | null = null,
  ): ReplayResult<G> {
    const message = `Tick ${tick}: ${problem}. Actions of this tick: ${text(actions)}` +
      (tick === first || lastMatch === tick - 1 ? ""
        : `. The recording cannot check tick ${tick - 1}, so the cause may be earlier`);
    return { world, checked, divergence: { tick, lastMatch, actions, difference, message } };
  }

  /** Compare the current world with what was recorded for its tick. */
  function compare(actions: readonly ActionOf<G>[]): ReplayResult<G> | null {
    const { tick } = world;
    const expected = checkpoints.get(tick);
    const hash = recording.hashes?.[tick - first];
    if (!expected && hash === undefined) return null;
    checked++;
    const difference = expected ? _worldDifference(expected, world) : null;
    if (difference) {
      const { path, expected: was, actual } = difference;
      const problem = `${path} is ${text(actual)}, but the recording has ${text(was)}`;
      return diverge(tick, actions, isRounding(was, actual) ? `${problem}. ${ROUNDING}` : problem, difference);
    }
    if (!expected && hash !== _hashWorld(world)) {
      return diverge(tick, actions, "the world differs. The recording only has a hash of it. " +
        "Record with checkpointEvery: 1 to see the field");
    }
    lastMatch = tick;
    return null;
  }

  const wrongStart = compare([]);
  if (wrongStart) return wrongStart;
  for (const actions of recording.ticks.slice(0, to - first)) {
    const tick = world.tick + 1;
    let result: StepResult<G>;
    try {
      result = step(game, world, actions);
    } catch (error) {
      throw new Error(`Tick ${tick}: ${(error as Error).message}`, { cause: error });
    }
    if (result.rejected.length > 0) {
      const [{ action, reason }] = result.rejected;
      return diverge(tick, actions, `${text(action)} was refused: ${reason}`);
    }
    if (result.world === world) {
      throw new Error(`Invalid recording: tick ${tick} has no actions, but time only passes on an action in "${game.id}"`);
    }
    world = result.world;
    const divergence = compare(actions);
    if (divergence) return divergence;
  }
  return { world, checked, divergence: null };
}
