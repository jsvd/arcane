import type { FrameInput } from "../host/types.ts";
import type { BranchSession } from "./branches.ts";
import type { SaveRules } from "./reload.ts";
import type { ManifestOptions } from "../sim/manifest.ts";
import type { Recording } from "../sim/recording.ts";
import type { SimGame, StateOf, StepResult, World } from "../sim/types.ts";

/**
 * Verbosity levels for the describe() output.
 * - `"minimal"` — one-line summary (e.g., for logs).
 * - `"normal"` — standard detail (default).
 * - `"detailed"` — full state dump for debugging.
 */
export type Verbosity = "minimal" | "normal" | "detailed";

/**
 * Options passed to the agent's describe function.
 */
export type DescribeOptions = Readonly<{
  /** Detail level for the description. Default: "normal". */
  verbosity?: Verbosity;
  /** Optional dot-path to focus description on a sub-tree of state (e.g., "player.inventory"). */
  path?: string;
}>;

/**
 * What an agent can do and whether it can do it now. Returned by `listActions()`.
 */
export type ActionInfo = Readonly<{
  /** Action name used to invoke via executeAction(). */
  name: string;
  /** Human-readable description of what the action does. */
  description: string;
  /** Optional argument schema for the action. */
  args?: readonly ArgInfo[];
  /**
   * Whether the action can run now. `"unavailable"` means with no arguments at all. `"unknown"` means that
   * not every argument was tried, or that the game gives no answer. Simulate the action to find out.
   */
  availability: "available" | "unavailable" | "unknown";
  /** Why it is unavailable or unknown. Each choice has its own reason. */
  reason?: string;
  /** Arguments worth trying in this state, the legal ones first. For an action with arguments. */
  choices?: readonly ActionChoice[];
  /** How many choices were left out, if there are too many. */
  moreChoices?: number;
}>;

/** One way to call an action, checked in the current state by the rules that check a player's input. */
export type ActionChoice = Readonly<{
  args: Readonly<Record<string, unknown>>;
  available: boolean;
  /** Why it would be rejected. */
  reason?: string;
}>;

/**
 * Describes a single argument accepted by an agent action.
 */
export type ArgInfo = Readonly<{
  /** Argument name (used as key in the args JSON object). */
  name: string;
  /** Type hint (e.g., "string", "number", "EntityId"). */
  type: string;
  /** Optional description of the argument's purpose and valid values. */
  description?: string;
}>;

/**
 * Why an action was rejected.
 * - `"stale"` — it was meant for another tick. Observe again.
 * - `"unknown-action"`, `"invalid-arguments"` — it can never run like this.
 * - `"unavailable"` — the game does not allow it now.
 * - `"error"` — a rule, handler or `commit` threw.
 */
export type RejectionCode = "stale" | "unknown-action" | "invalid-arguments" | "unavailable" | "error";

/**
 * The game an action was decided for. The action is rejected as stale if the live game is another one.
 * Copy both values from an {@link Observation}.
 */
export type Expected = Readonly<{
  tick?: number;
  /** Also catches an undo or rewind that came back to the same tick another way. Only for games on `step`. */
  world?: string;
}>;

/**
 * What became of an action, executed or simulated.
 * @typeParam S - The game state type.
 */
export type ActionResult<S> = Readonly<{
  /** `"committed"`: the live game changed. `"simulated"`: it did not, and `state` is hypothetical. */
  status: "committed" | "simulated" | "rejected";
  /** True unless the action was rejected. */
  ok: boolean;
  /** The tick of the live game after the call. A simulation or rejection leaves it as it was. */
  tick: number;
  /** The live state, or the hypothetical one of a simulation. */
  state: S;
  /** What happened, if the game runs on `step`. */
  events?: readonly unknown[];
  /** Why the action was rejected. */
  code?: RejectionCode;
  /** The same in words. When ok is true, `commit` threw after the world changed: do not retry. */
  error?: string;
}>;

/** One field that differs. A side that has no such field leaves it out. */
export type StateChange = Readonly<{
  /** For `inspect` and `paths`. A list whose entries have an `id` uses it: `enemies.goblin.hp`. */
  path: string;
  before?: unknown;
  after?: unknown;
}>;

/** Named functions that measure something each time an agent looks, such as the camera position. */
export type Probes = Readonly<Record<string, () => unknown>>;

/** What to include when an agent looks at the game. */
export type ObserveOptions = Readonly<{
  /** Paths of the parts of the state to return, as in `inspect`. Default: none. */
  paths?: readonly string[];
  /** Names of the probes to read. Default: all. */
  probes?: readonly string[];
}>;

/** Input, state and measurements that belong together. */
export type Observation = Readonly<{
  /** Frames begun since the game loaded. */
  frame: number;
  /**
   * The tick of the world after that frame. A game without `step` can change in every frame, so there
   * every frame and every action of an agent counts as a tick.
   */
  tick: number;
  /** A short name for the whole world, random cursor included. Only for games on `step`. */
  world?: string;
  /** What the frame read. */
  input: Readonly<{ keysDown: readonly string[]; keysPressed: readonly string[]; mouse: FrameInput["mouse"] }>;
  /** The last frame that had keys held, and those keys. Null before the first key. */
  lastHeld: Readonly<{ frame: number; keys: readonly string[] }> | null;
  /** Values of the probes, as JSON keeps them. One that threw has `{ error }`. */
  probes: Readonly<Record<string, unknown>>;
  /** The requested paths and their values. */
  view?: Readonly<Record<string, unknown>>;
  /** Requested paths that do not exist now. */
  missing?: readonly string[];
}>;

/** Frames with the same keys and mouse. */
export type PlayStep = Readonly<{
  frames: number;
  /** Keys held during all of them. A key counts as pressed in the first one, unless the step before held it. */
  keys?: readonly string[];
  /** Position in viewport pixels, and buttons held: 0 left, 1 right, 2 middle. */
  mouse?: Readonly<{ x: number; y: number; buttons?: readonly number[] }>;
}>;

/** One played frame, with what it changed. */
export type PlayedFrame = Omit<Observation, "world" | "view" | "missing"> & Readonly<{
  /** Fields that changed in this frame. Only below `paths`, if there are any. */
  changes: readonly StateChange[];
  /** How many changes were left out, if there are too many. */
  moreChanges?: number;
}>;

/** What `play()` did. */
export type PlayResult = Observation & Readonly<{
  /** False if the frames were refused or the game threw. */
  ok: boolean;
  /** Every frame that ran, in order. The last one is on the screen. */
  frames: readonly PlayedFrame[];
  code?: "stale" | "unsupported" | "error";
  error?: string;
}>;

/**
 * A captured snapshot of game state at a point in time, used for rewind.
 * @typeParam S - The game state type.
 */
export type SnapshotData<S> = Readonly<{
  /** Deep clone of the game state at capture time. */
  state: S;
  /** The tick it was captured at. */
  tick: number;
  /** Unix timestamp (ms) when the snapshot was captured. */
  timestamp: number;
}>;

/**
 * A pure function that handles an agent action.
 * Takes current state and parsed arguments, returns new state.
 * Must not mutate the input state.
 *
 * @typeParam S - The game state type.
 * @param state - Current game state.
 * @param args - Parsed arguments from the action invocation.
 * @returns New game state.
 */
export type ActionHandler<S> = (state: S, args: Record<string, unknown>) => S;

/**
 * Custom function for generating a text description of the game state.
 * Used by `arcane describe` and the HTTP inspector.
 *
 * @typeParam S - The game state type.
 * @param state - Current game state.
 * @param options - Verbosity and optional path focus.
 * @returns Human-readable text description.
 */
export type DescribeFn<S> = (state: S, options: DescribeOptions) => string;

/**
 * Configuration of {@link registerAgent} for a demo that does not run on `step`: it keeps its
 * state in variables and changes it from the frame callback. A game with rules should use
 * {@link SimAgentConfig}.
 *
 * The engine cannot guarantee much here. A handler that writes outside the state it is given
 * has already done so when it is previewed or refused. Nothing checks that player input does
 * the same as an agent action.
 *
 * @typeParam S - The game state type.
 */
export type AgentConfig<S> = {
  /** Display name for the game/agent (shown in CLI and inspector). */
  name: string;
  /** Return the current state. */
  getState: () => S;
  /** Replace the current state. Called once per executed action and on rewind. */
  setState: (s: S) => void;
  /**
   * Optional map of named actions the agent can execute.
   * Each action has a handler, description, and optional argument schema.
   */
  actions?: Record<string, { handler: ActionHandler<S>; description: string; args?: ArgInfo[] }>;
  /** Optional custom describe function. Falls back to defaultDescribe() if not provided. */
  describe?: DescribeFn<S>;
  /** Measurements that are not in the state, such as `camera: getCamera`. They must not change anything. */
  probes?: Probes;
};

export type AnySimGame = SimGame<any, any, any>;

/**
 * Configuration of {@link registerAgent} for a game that runs on `step`. The agent gets the
 * game's actions, with their arguments, availability and descriptions.
 *
 * @typeParam G - The game, inferred from `game`.
 */
export type SimAgentConfig<G extends AnySimGame> = {
  /** Display name. Default: the game's ID. */
  name?: string;
  /** The game made by `defineGame`. */
  game: G;
  /** Return the live world. */
  world: () => World<StateOf<G>>;
  /** Make a step's world the live one and show its events. Use the same function for player input. */
  commit: (result: StepResult<G>) => void;
  /**
   * How `arcane dev` reads the world again after the code changed: the save version, migrations and checks,
   * the same ones as for `createSaveStore`. Default: version 1. A state with another shape needs a new version.
   */
  saves?: SaveRules<StateOf<G>>;
  /**
   * Go on from a world that was kept over a reload. Default: `commit` it, without events. Needed when the
   * game has more to set than the world, such as a new recorder: `createRecorder(game, { world })`.
   */
  restore?: (world: World<StateOf<G>>) => void;
  /** The live game so far, such as `() => recorder.recording()`. Without it, `explain` knows nothing about the live game. */
  recording?: () => Recording<G>;
  /**
   * Recorded runs and views that show what the rules do, as for `describeGame`. `understand`, `impact` and
   * `explain` answer from them. Called once, at the first question. Without it, who reads and writes what is unknown.
   */
  evidence?: () => ManifestOptions<G>;
  /** Other rules to compare the live game with. Create it once with `createBranchSession`, and give the same one each time. */
  branches?: BranchSession<G>;
  /** Optional custom describe function. */
  describe?: DescribeFn<StateOf<G>>;
  /** Measurements that are not in the state, such as `camera: getCamera`. They must not change anything. */
  probes?: Probes;
};

/**
 * The agent protocol object installed on `globalThis.__arcaneAgent`.
 *
 * Provides the interface that Rust CLI commands (`describe`, `inspect`, `dev --inspector`)
 * use to interact with the game. Created by {@link registerAgent}.
 *
 * @typeParam S - The game state type.
 */
export type AgentProtocol<S> = Readonly<{
  /** Game/agent display name. */
  name: string;
  /** Get a deep reference to the current game state. */
  getState: () => S;
  /**
   * Query a value at a dot-separated path in the state tree. List entries go by index or by their `id`,
   * as in `enemies.0.hp` or `enemies.goblin.hp`.
   */
  inspect: (path: string) => unknown;
  /** Generate a text description of the current state. */
  describe: (options?: DescribeOptions) => string;
  /** List all actions, and whether each can run now. */
  listActions: () => readonly ActionInfo[];
  /**
   * Execute a named action with optional JSON arguments. An unknown, refused or failing action
   * is `"rejected"` and commits nothing. So is one that expects another tick than the live one.
   */
  executeAction: (name: string, argsJson?: string, expected?: Expected) => ActionResult<S>;
  /** Simulate a named action without committing. Returns the hypothetical state. */
  simulateAction: (name: string, argsJson?: string, expected?: Expected) => ActionResult<S>;
  /** Look at the last frame: its tick, input and probes, and the parts of the state you name. */
  observe: (options?: ObserveOptions) => Observation;
  /**
   * Run frames of the game now, at 60 per second of game time, with the given keys and mouse instead of
   * the real ones. Returns every frame with its tick, input, changes and probes.
   */
  play: (steps: readonly PlayStep[], options?: ObserveOptions, expected?: Expected) => PlayResult;
  /**
   * Answer a request of a tool such as MCP: `list_actions`, `execute_action`, `simulate_action`, `observe`,
   * `play_frames`, `understand`, `explain`, `impact`, `compare_branches`, `resume_branch` or `discard_branches`, with its
   * parameters as JSON. Returns an HTTP status of three digits, then JSON.
   */
  request: (method: string, paramsJson: string) => string;
  /** Restore the state captured at registerAgent() time. */
  rewind: () => S;
  /**
   * For `arcane dev`: the live world as JSON for the next code, `{ kept }`. Or `{ error }` if there is none to go on
   * from, and `{ refused }` if new code must not run now.
   */
  keepWorld: () => string;
  /** For `arcane dev`: go on from what `keepWorld` kept. Returns `{}` or `{ error }` as JSON. */
  restoreWorld: (kept: string) => string;
  /** Capture a deep clone of the current state as a snapshot. */
  captureSnapshot: () => SnapshotData<S>;
}>;
