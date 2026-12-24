import { frameCount, frameInput, lastHeldKeys } from "../host/frame.ts";
import { IDLE_INPUT } from "../host/headless.ts";
import { host } from "../host/index.ts";
import type { FrameInput } from "../host/types.ts";
import { cloneSnapshot } from "../state/snapshot-codec.ts";
import { _isObject } from "../sim/compare.ts";
import { _errorMessage } from "../sim/values.ts";
import { defaultDescribe } from "./describe.ts";
import { _answer, _probeProblem } from "./request.ts";
import type { Question, Reply } from "./ask.ts";
import type { BranchParams } from "./branches.ts";
import type {
  ActionInfo, ActionResult, AgentProtocol, StateChange, DescribeFn, Expected, Observation, ObserveOptions,
  PlayedFrame, PlayResult, PlayStep, Probes, RejectionCode,
} from "./types.ts";
import { _changes, _valueAt } from "./view.ts";

/** An action that ran on the side, or why it did not. */
export type Attempt<S> =
  | Readonly<{
    state: S;
    events: readonly unknown[];
    /** Make its state the live one. */
    commit(): void;
    /** Whether that has happened, after `commit` threw. */
    isLive(): boolean;
  }>
  | Readonly<{ code: RejectionCode; error: string }>;

/** What a game on `step` and a game with only probes do differently. The rest of the protocol is the same for both. */
export type Adapter<S> = Readonly<{
  name: string;
  getState(): S;
  /** The state now, as a value that later frames and actions do not change. */
  keepState(): S;
  tick(): number;
  world?(): string;
  listActions(): readonly ActionInfo[];
  /** Run an action without touching the live game. A throw rejects it. */
  attempt(name: string, args: Record<string, unknown>): Attempt<S>;
  rewind(): S;
  /** Only for games on `step`. */
  reload?: ReloadHandler;
  /** Answer `understand`, `explain` or `impact`. Only for games on `step`. */
  ask?(method: string, question: Question): Reply;
  /** Answer `compare_branches`, `resume_branch` or `discard_branches`. Only for games with `branches`. */
  branch?(method: string, params: BranchParams): Reply;
}>;

/** The running game must not be replaced now. Any other error of `keep` means that a new game starts. */
export class BusyError extends Error {}

/** Both throw with the reason if they cannot. */
export type ReloadHandler = Readonly<{
  /** The live world as text. */
  keep(): string;
  /** Make a world that other code kept the live one. */
  restore(kept: string): void;
}>;

/** Seconds of game time per played frame, for the same run on every machine. */
const FRAME_TIME = 1 / 60;
/** Changes listed per action or frame. */
const MAX_CHANGES = 100;
/** Changed cells of one list that are named one by one. */
const MAX_CELLS = 3;

function parseArgs(argsJson: string | undefined): Record<string, unknown> {
  const args: unknown = argsJson ? JSON.parse(argsJson) : {};
  if (typeof args !== "object" || args === null || Array.isArray(args)) throw new Error("expected an object");
  if (Object.hasOwn(args, "type")) throw new Error('"type" is the action name, not an argument');
  return args as Record<string, unknown>;
}

/** Tiles that come into sight would bury the change that matters. So lists of numbers, texts and flags only say how many entries changed. */
function countCells(changes: readonly StateChange[], paths: readonly string[] = []): readonly StateChange[] {
  const groups = new Map<string, StateChange[]>();
  for (const change of changes) {
    const { path, before, after } = change;
    const list = path.replace(/(\.\d+)+$/, "");
    const asked = paths.some((wanted) => wanted === list || wanted.startsWith(`${list}.`));
    const key = asked || _isObject(before) || _isObject(after) ? path : list;
    const cells = groups.get(key);
    if (cells) cells.push(change); else groups.set(key, [change]);
  }
  return [...groups].flatMap(([path, cells]) => cells.length > MAX_CELLS ? [{ path, count: cells.length }] : cells);
}

// The changes between two states, cut to a length that an agent can read.
export function _listChanges(
  before: unknown, after: unknown, paths?: readonly string[],
): Readonly<{ changes: readonly StateChange[]; moreChanges?: number }> {
  const changes = countCells(_changes(before, after, paths), paths);
  if (changes.length <= MAX_CHANGES) return { changes };
  return { changes: changes.slice(0, MAX_CHANGES), moreChanges: changes.length - MAX_CHANGES };
}

// The parts of a state at some paths, and the paths that are not there.
export function _view(state: unknown, paths: readonly string[] | undefined): Pick<Observation, "view" | "missing"> {
  if (!paths) return {};
  const found = paths.map((path) => [path, _valueAt(state, path)] as const);
  const missing = paths.filter((_, i) => found[i][1] === undefined);
  return {
    view: Object.fromEntries(found.filter(([, value]) => value !== undefined)),
    ...(missing.length > 0 ? { missing } : {}),
  };
}

/** What some probes measure now. A copy, because a game may hand out an object that it goes on changing. */
export function _measure(probes: Probes, names: readonly string[] = Object.keys(probes)): Record<string, unknown> {
  return Object.fromEntries(names.map((name) => {
    try {
      const json = JSON.stringify(probes[name]());
      return [name, json === undefined ? null : JSON.parse(json)];
    } catch (error) {
      return [name, { error: _errorMessage(error) }];
    }
  }));
}

export function _createProtocol<S>(
  adapter: Adapter<S>, { describe = defaultDescribe, probes = {} }: { describe?: DescribeFn<S>; probes?: Probes },
): AgentProtocol<S> {
  const { getState, tick } = adapter;
  const world = () => adapter.world ? { world: adapter.world() } : {};

  /** Why an action or run meant for another tick must not happen now, or null. */
  function staleness({ tick: wanted, world: wantedWorld }: Expected): string | null {
    const now = tick();
    if (wanted !== undefined && wanted !== now) {
      return `Stale: this was meant for tick ${wanted}, but the game is at tick ${now}. Nothing was done. Observe again`;
    }
    if (wantedWorld !== undefined && wantedWorld !== adapter.world?.()) {
      return `Stale: the game is at tick ${now}, but not in the world this was meant for. Nothing was done. Observe again`;
    }
    return null;
  }

  function reject(code: RejectionCode, error: string): ActionResult<S> {
    return { status: "rejected", ok: false, tick: tick(), state: getState(), code, error };
  }

  function run(
    status: "committed" | "simulated", name: string, argsJson: string | undefined, expected: Expected,
  ): ActionResult<S> {
    const stale = staleness(expected);
    if (stale) return reject("stale", stale);
    let args: Record<string, unknown>;
    try {
      args = parseArgs(argsJson);
    } catch (error) {
      return reject("invalid-arguments", `Invalid JSON args: ${_errorMessage(error)}`);
    }
    let attempt: Attempt<S>;
    try {
      attempt = adapter.attempt(name, args);
    } catch (error) {
      return reject("error", _errorMessage(error));
    }
    if ("code" in attempt) return reject(attempt.code, attempt.error);
    const { state, events } = attempt;
    const done = () => ({ status, ok: true, tick: tick(), state, events });
    if (status === "simulated") return done();
    try {
      attempt.commit();
    } catch (error) {
      // Reporting a failure after the world changed would invite a retry that applies the action twice.
      if (!attempt.isLive()) return reject("error", `Action "${name}" was not committed: ${_errorMessage(error)}`);
      return { ...done(), error: `Action committed, but commit then failed: ${_errorMessage(error)}` };
    }
    return done();
  }

  function checkProbes(names: readonly string[] | undefined): void {
    const problem = _probeProblem(probes, names);
    if (problem) throw new Error(problem);
  }

  /** Everything of an observation that every frame has. */
  function look(names?: readonly string[]): Omit<Observation, "world" | "view" | "missing"> {
    const { keysDown, keysPressed, mouse } = frameInput();
    return {
      frame: frameCount(),
      tick: tick(),
      input: { keysDown, keysPressed, mouse },
      lastHeld: lastHeldKeys(),
      probes: _measure(probes, names),
    };
  }

  function observe({ paths, probes: names }: ObserveOptions = {}): Observation {
    checkProbes(names);
    return { ...look(names), ...world(), ..._view(paths && getState(), paths) };
  }

  const protocol: AgentProtocol<S> = {
    name: adapter.name,
    getState,
    inspect: (path) => _valueAt(getState(), path),
    describe: (options = {}) => describe(getState(), options),
    listActions: adapter.listActions,
    executeAction: (name, argsJson, expected = {}) => run("committed", name, argsJson, expected),
    simulateAction: (name, argsJson, expected = {}) => run("simulated", name, argsJson, expected),
    observe,

    play(steps, options = {}, expected = {}): PlayResult {
      const { paths, probes: names } = options;
      const refused = (code: PlayResult["code"], error: string) => ({ ...observe(options), ok: false, frames: [], code, error });
      checkProbes(names);
      const stale = staleness(expected);
      if (stale) return refused("stale", stale);
      const playFrame: ((input: FrameInput, hidden: boolean) => void) | undefined = (globalThis as any).__frameCallback;
      if (!playFrame) return refused("unsupported", "This game has no frames to play. It never called onFrame()");

      const frames: PlayedFrame[] = [];
      const inputs = scriptInput(steps, host.readFrame().viewport);
      let before = adapter.keepState();
      for (const [i, input] of inputs.entries()) {
        try {
          playFrame(input, i < inputs.length - 1);
          const after = adapter.keepState();
          frames.push({ ...look(names), ..._listChanges(before, after, paths) });
          before = after;
        } catch (error) {
          return { ...observe(options), ok: false, frames, code: "error", error: `Frame ${frameCount()} failed: ${_errorMessage(error)}` };
        }
      }
      return { ...observe(options), ok: true, frames };
    },

    rewind: adapter.rewind,
    keepWorld() {
      if (!adapter.reload) return JSON.stringify({ error: 'it does not run on step. Use registerAgent({ game, world, commit })' });
      try {
        return JSON.stringify({ kept: adapter.reload.keep() });
      } catch (error) {
        if (error instanceof BusyError) return JSON.stringify({ refused: error.message });
        return JSON.stringify({ error: _errorMessage(error) });
      }
    },
    restoreWorld(kept) {
      if (!adapter.reload) {
        return JSON.stringify({ error: "The new code does not run on step, so it cannot go on from the kept world" });
      }
      try {
        adapter.reload.restore(kept);
        return "{}";
      } catch (error) {
        return JSON.stringify({ error: _errorMessage(error) });
      }
    },
    captureSnapshot: () => ({ state: cloneSnapshot(getState()), tick: tick(), timestamp: Date.now() }),
    request: (method, paramsJson) => _answer(protocol, adapter, probes, method, paramsJson),
  };
  return protocol;
}

/** What each frame of a script reads. Nothing real gets in, so a script gives the same run every time. */
function scriptInput(steps: readonly PlayStep[], viewport: FrameInput["viewport"]): FrameInput[] {
  let keysDown: readonly string[] = [];
  let mouse: FrameInput["mouse"] = IDLE_INPUT.mouse;
  return steps.flatMap(({ frames, keys = [], mouse: at }) => {
    const down = at?.buttons ?? [];
    const first: FrameInput = {
      ...IDLE_INPUT, viewport, dt: FRAME_TIME,
      keysDown: keys,
      keysPressed: keys.filter((key) => !keysDown.includes(key)),
      // Without a position the mouse stays where it was
      mouse: { x: at?.x ?? mouse.x, y: at?.y ?? mouse.y, down, pressed: down.filter((button) => !mouse.down.includes(button)) },
    };
    const rest: FrameInput = { ...first, keysPressed: [], mouse: { ...first.mouse, pressed: [] } };
    keysDown = keys;
    mouse = first.mouse;
    return [first, ...Array<FrameInput>(frames - 1).fill(rest)];
  });
}
