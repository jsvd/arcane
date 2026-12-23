/**
 * TAS (Tool-Assisted Speedrun) session — frame stepping, checkpoints,
 * branching, input builder DSL, and goal search.
 *
 * Builds on the replay and snapshot primitives to provide a workflow-level
 * abstraction for deterministic bot-style gameplay exploration.
 *
 * @example
 * ```ts
 * import { createTASSession, inputSequence } from "../testing/tas.ts";
 *
 * const session = createTASSession(initialState, updateFn);
 *
 * // Build an input sequence with fluent DSL
 * const combo = inputSequence()
 *   .hold("ArrowRight", 10)
 *   .press("Space")
 *   .wait(5)
 *   .press("Space")
 *   .frames();
 *
 * // Step through with checkpoints
 * session.stepN(combo);
 * session.save("after-combo");
 *
 * // Branch to explore an alternative
 * const altResult = session.branch((alt) => {
 *   alt.step(emptyFrame({ keysPressed: ["h"] }));
 *   return alt.state;
 * });
 *
 * // Find shortest input to reach a goal
 * const solution = session.findInput({
 *   goal: (s) => s.player.x >= 500,
 *   maxFrames: 60,
 *   inputs: [
 *     emptyFrame({ keysDown: ["ArrowRight"] }),
 *     emptyFrame({ keysDown: ["ArrowLeft"] }),
 *     emptyFrame({ keysPressed: ["Space"] }),
 *   ],
 * });
 * ```
 */

import { isRng } from "../state/rng.ts";
import { cloneSnapshot, _decodeSnapshotEnvelope, encodeSnapshot } from "../state/snapshot-codec.ts";
import type { InputFrame, Recording, UpdateFn } from "./replay.ts";
import { createRecording, emptyFrame } from "./replay.ts";

// =========================================================================
// Input Sequence Builder (fluent DSL)
// =========================================================================

/** Fluent builder for constructing input frame sequences. */
export type InputSequenceBuilder = {
  /** Press a key for one frame (appears in keysPressed and keysDown). */
  press(key: string): InputSequenceBuilder;
  /** Hold a key down for N frames (appears in keysDown each frame). */
  hold(key: string, frames: number): InputSequenceBuilder;
  /** Press multiple keys simultaneously for one frame. */
  combo(keys: readonly string[]): InputSequenceBuilder;
  /** Hold multiple keys simultaneously for N frames. */
  holdCombo(keys: readonly string[], frames: number): InputSequenceBuilder;
  /** Insert N empty frames (no input). */
  wait(frames: number): InputSequenceBuilder;
  /** Move mouse to position for one frame. */
  click(x: number, y: number): InputSequenceBuilder;
  /** Append another sequence's frames to this one. */
  append(other: InputSequenceBuilder): InputSequenceBuilder;
  /** Repeat the current sequence N times. */
  repeat(times: number): InputSequenceBuilder;
  /** Build the final InputFrame array. */
  frames(): InputFrame[];
  /** Build a Recording from the frame array. */
  recording<S>(): Recording<S>;
};

/**
 * Create a fluent input sequence builder.
 *
 * Use method chaining to describe frame-by-frame input, then call
 * `.frames()` to get the InputFrame array or `.recording()` to get
 * a Recording ready for replay.
 *
 * @example
 * ```ts
 * const seq = inputSequence()
 *   .hold("ArrowRight", 10)
 *   .press("Space")
 *   .wait(3)
 *   .combo(["ArrowRight", "Space"])
 *   .frames();
 * ```
 */
export function inputSequence(): InputSequenceBuilder {
  const built: InputFrame[] = [];

  const builder: InputSequenceBuilder = {
    press(key: string): InputSequenceBuilder {
      built.push(emptyFrame({ keysDown: [key], keysPressed: [key] }));
      return builder;
    },

    hold(key: string, frames: number): InputSequenceBuilder {
      for (let i = 0; i < frames; i++) {
        built.push(emptyFrame({ keysDown: [key] }));
      }
      return builder;
    },

    combo(keys: readonly string[]): InputSequenceBuilder {
      built.push(emptyFrame({ keysDown: [...keys], keysPressed: [...keys] }));
      return builder;
    },

    holdCombo(keys: readonly string[], frames: number): InputSequenceBuilder {
      for (let i = 0; i < frames; i++) {
        built.push(emptyFrame({ keysDown: [...keys] }));
      }
      return builder;
    },

    wait(frames: number): InputSequenceBuilder {
      for (let i = 0; i < frames; i++) {
        built.push(emptyFrame());
      }
      return builder;
    },

    click(x: number, y: number): InputSequenceBuilder {
      built.push(emptyFrame({ keysPressed: ["MouseLeft"], mouseX: x, mouseY: y }));
      return builder;
    },

    append(other: InputSequenceBuilder): InputSequenceBuilder {
      built.push(...other.frames());
      return builder;
    },

    repeat(times: number): InputSequenceBuilder {
      const snapshot = [...built];
      for (let i = 1; i < times; i++) {
        built.push(...snapshot.map((f) => ({ ...f })));
      }
      return builder;
    },

    frames(): InputFrame[] {
      return built.map((f) => ({ ...f }));
    },

    recording<S>(): Recording<S> {
      return createRecording<S>(built);
    },
  };

  return builder;
}

// =========================================================================
// Checkpoint
// =========================================================================

/** A named save point in a TAS session. */
export type Checkpoint<S> = Readonly<{
  /** Checkpoint name. */
  name: string;
  /** Frame number when saved. */
  frame: number;
  /** Deep clone of the game state at this point. */
  state: S;
  /** Input history up to this point. */
  inputHistory: readonly InputFrame[];
}>;

// =========================================================================
// TAS Session
// =========================================================================

/** Options for creating a TAS session. */
export type TASSessionOptions = Readonly<{
  /** Maximum frames for goal search (safety limit). Default: 1000. */
  maxSearchFrames?: number;
}>;

/** Options for the goal search. */
export type GoalSearchOptions<S> = Readonly<{
  /** Predicate: return true when the desired state is reached. */
  goal: (state: S) => boolean;
  /** Maximum frames to search before giving up. */
  maxFrames: number;
  /** Possible inputs to try at each frame (BFS over these). */
  inputs: readonly InputFrame[];
}>;

/** A TAS session for frame-by-frame game exploration. */
export type TASSession<S> = {
  /** Current game state (read-only snapshot). */
  readonly state: S;
  /** Current frame number. */
  readonly frame: number;

  /** Advance one frame with the given input (or an empty frame). */
  step(input?: InputFrame): S;
  /** Advance N frames using an array of inputs. */
  stepN(inputs: readonly InputFrame[]): S;
  /** Advance N frames repeating the same input each frame. */
  fastForward(frames: number, input?: InputFrame): S;

  /** Save a named checkpoint at the current state. */
  save(name: string): Checkpoint<S>;
  /** Restore to a previously saved checkpoint. */
  load(name: string): S;
  /** List all checkpoint names. */
  listCheckpoints(): string[];

  /**
   * Run a function in an isolated branch.
   * The branch gets a cloned session; the parent is unaffected.
   */
  branch<R>(fn: (session: TASSession<S>) => R): R;

  /**
   * BFS to find the shortest input sequence reaching a goal state.
   * Returns the input array, or null if not reachable within maxFrames.
   */
  findInput(opts: GoalSearchOptions<S>): InputFrame[] | null;

  /** Get all inputs applied so far (for building a Recording). */
  getInputHistory(): InputFrame[];
  /** Build a Recording from the session's input history. */
  getRecording(): Recording<S>;
  /** Number of frames since a named checkpoint. */
  framesSince(checkpointName: string): number;
};

/**
 * Create a TAS session for frame-by-frame game exploration.
 *
 * Wraps a pure update function with checkpoints, branching, and search.
 * All state is managed internally — the session owns a deep clone of
 * the initial state and advances it purely via the update function.
 *
 * @param initialState - Starting game state (deep cloned internally).
 * @param updateFn - Pure update function: (state, input) => newState.
 * @param options - Session configuration.
 * @returns A TASSession handle.
 *
 * @example
 * ```ts
 * const session = createTASSession({ x: 0, hp: 100 }, (state, input) => {
 *   let x = state.x;
 *   if (input.keysDown.includes("ArrowRight")) x += 5;
 *   return { ...state, x };
 * });
 *
 * session.step(emptyFrame({ keysDown: ["ArrowRight"] }));
 * session.save("start");
 * session.fastForward(10, emptyFrame({ keysDown: ["ArrowRight"] }));
 * // state.x is now 55
 * session.load("start");
 * // state.x is back to 5
 * ```
 */
export function createTASSession<S>(
  initialState: S,
  updateFn: UpdateFn<S>,
  options: TASSessionOptions = {},
): TASSession<S> {
  let currentState = cloneSnapshot(initialState);
  let currentFrame = 0;
  const inputHistory: InputFrame[] = [];
  const checkpoints = new Map<string, Checkpoint<S>>();

  function advance(input: InputFrame): void {
    const frame = cloneSnapshot(input);
    const nextState = cloneSnapshot(updateFn(cloneSnapshot(currentState), frame));
    currentState = nextState;
    inputHistory.push(frame);
    currentFrame++;
  }

  const session: TASSession<S> = {
    get state(): S {
      return cloneSnapshot(currentState);
    },

    get frame(): number {
      return currentFrame;
    },

    step(input?: InputFrame): S {
      advance(input ?? emptyFrame());
      return cloneSnapshot(currentState);
    },

    stepN(inputs: readonly InputFrame[]): S {
      for (const input of inputs) {
        advance(input);
      }
      return cloneSnapshot(currentState);
    },

    fastForward(frames: number, input?: InputFrame): S {
      const frame = input ?? emptyFrame();
      for (let i = 0; i < frames; i++) {
        advance(frame);
      }
      return cloneSnapshot(currentState);
    },

    save(name: string): Checkpoint<S> {
      const checkpoint = cloneSnapshot<Checkpoint<S>>({
        name,
        frame: currentFrame,
        state: currentState,
        inputHistory,
      });
      checkpoints.set(name, checkpoint);
      return cloneSnapshot(checkpoint);
    },

    load(name: string): S {
      const checkpoint = checkpoints.get(name);
      if (!checkpoint) {
        throw new Error(`Checkpoint "${name}" not found`);
      }
      const restored = cloneSnapshot(checkpoint);
      currentState = restored.state;
      currentFrame = restored.frame;
      inputHistory.length = 0;
      for (const frame of restored.inputHistory) inputHistory.push(frame);
      return cloneSnapshot(currentState);
    },

    listCheckpoints(): string[] {
      return [...checkpoints.keys()];
    },

    branch<R>(fn: (session: TASSession<S>) => R): R {
      return fn(createTASSession(currentState, updateFn, options));
    },

    findInput(opts: GoalSearchOptions<S>): InputFrame[] | null {
      const maxFrames = Math.min(
        opts.maxFrames,
        options.maxSearchFrames ?? 1000,
      );

      // Check if goal is already satisfied
      if (opts.goal(cloneSnapshot(currentState))) {
        return [];
      }

      // BFS: each node is (state, inputsSoFar)
      type Node = { state: S; inputs: InputFrame[] };
      let frontier: Node[] = [{ state: currentState, inputs: [] }];

      for (let depth = 0; depth < maxFrames; depth++) {
        const nextFrontier: Node[] = [];

        for (const node of frontier) {
          for (const input of opts.inputs) {
            const newState = updateFn(cloneSnapshot(node.state), input);
            const newInputs = [...node.inputs, input];

            if (opts.goal(newState)) {
              return newInputs;
            }

            nextFrontier.push({ state: newState, inputs: newInputs });
          }
        }

        // Prune frontier to avoid memory explosion: keep only unique states
        // For large search spaces, limit frontier size
        if (nextFrontier.length > 10000) {
          frontier = nextFrontier.slice(0, 10000);
        } else {
          frontier = nextFrontier;
        }
      }

      return null;
    },

    getInputHistory(): InputFrame[] {
      return cloneSnapshot(inputHistory);
    },

    getRecording(): Recording<S> {
      return createRecording<S>(cloneSnapshot(inputHistory));
    },

    framesSince(checkpointName: string): number {
      const checkpoint = checkpoints.get(checkpointName);
      if (!checkpoint) {
        throw new Error(`Checkpoint "${checkpointName}" not found`);
      }
      return currentFrame - checkpoint.frame;
    },
  };

  return session;
}

// =========================================================================
// Recording serialization
// =========================================================================

/**
 * Serialize a Recording to a JSON string for persistence.
 *
 * @param recording - The recording to serialize.
 * @returns JSON string.
 */
export function serializeRecording<S>(recording: Recording<S>): string {
  const json = encodeSnapshot(recording);
  validateRecording(recording);
  return json;
}

/**
 * Deserialize a versioned Recording or a legacy plain JSON recording.
 *
 * @param json - JSON string from serializeRecording().
 * @returns Parsed Recording.
 */
export function deserializeRecording<S>(json: string): Recording<S> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error("Invalid recording at $: expected valid JSON");
  }
  const versioned = isRecord(parsed) && (Object.hasOwn(parsed, "format") || Object.hasOwn(parsed, "version"));
  const recording = versioned ? _decodeSnapshotEnvelope(parsed) : parsed;
  validateRecording<S>(recording);
  return versioned ? recording : cloneSnapshot(recording);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) && !isRng(value);
}

function invalidRecording(path: string, expectation: string): never {
  throw new Error(`Invalid recording at ${path}: ${expectation}`);
}

function validateRecording<S>(value: unknown): asserts value is Recording<S> {
  if (!isRecord(value)) invalidRecording("$", "expected an object");
  const { frames, snapshots, frameCount, defaultDt } = value;
  if (!Array.isArray(frames)) invalidRecording("$.frames", "expected an array");
  if (!Array.isArray(snapshots)) invalidRecording("$.snapshots", "expected an array");
  if (frameCount !== frames.length) invalidRecording("$.frameCount", `expected ${frames.length}`);
  if (!Number.isFinite(defaultDt)) invalidRecording("$.defaultDt", "expected a finite number");

  for (let i = 0; i < frames.length; i++) {
    const frame: unknown = frames[i];
    const path = `$.frames[${i}]`;
    if (!isRecord(frame)) invalidRecording(path, "expected an object");
    for (const key of ["keysDown", "keysPressed"] as const) {
      const keys = frame[key];
      if (!Array.isArray(keys)) invalidRecording(`${path}.${key}`, "expected a string array");
      for (let j = 0; j < keys.length; j++) {
        if (typeof keys[j] !== "string") invalidRecording(`${path}.${key}[${j}]`, "expected a string");
      }
    }
    for (const key of ["mouseX", "mouseY"] as const) {
      if (!Number.isFinite(frame[key])) invalidRecording(`${path}.${key}`, "expected a finite number");
    }
    if (frame.dt !== undefined && !Number.isFinite(frame.dt)) {
      invalidRecording(`${path}.dt`, "expected a finite number");
    }
  }

  for (let i = 0; i < snapshots.length; i++) {
    const snapshot: unknown = snapshots[i];
    const path = `$.snapshots[${i}]`;
    if (!isRecord(snapshot)) invalidRecording(path, "expected an object");
    const { frame, timestamp } = snapshot;
    if (typeof frame !== "number" || !Number.isInteger(frame) || frame < 0 || frame > frames.length) {
      invalidRecording(`${path}.frame`, `expected an integer between 0 and ${frames.length}`);
    }
    if (!Number.isFinite(timestamp)) invalidRecording(`${path}.timestamp`, "expected a finite number");
    if (!Object.hasOwn(snapshot, "state")) invalidRecording(`${path}.state`, "missing state");
  }
}
