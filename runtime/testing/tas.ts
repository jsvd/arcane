/**
 * Sessions for exploring a game built with `defineGame`: step it tick by tick, go back to named
 * checkpoints, try things in a branch, and search for the shortest way to a goal.
 *
 * The name comes from tool-assisted speedruns. A session uses the game's own actions and the same
 * `step` as a player, and what it did can be saved as a recording.
 *
 * @example
 * ```ts
 * const session = createTASSession(sokoban, { seed: 1, options: { level } });
 * session.step([{ type: "move", direction: "right" }]);
 * session.save("beside the box");
 *
 * const moves = (["up", "down", "left", "right"] as const).map((direction) => [{ type: "move", direction } as const]);
 * const solution = session.findActions({ goal: (state) => state.won, moves, maxTicks: 40 });
 * if (solution.status === "found") session.play(solution.ticks);
 *
 * const json = encodeRecording(session.recording());
 * ```
 */

import { createRecorder } from "../sim/recording.ts";
import type { RecorderOptions, Recording, StartOf } from "../sim/recording.ts";
import { step } from "../sim/step.ts";
import type { ActionOf, AnyGame, StateOf, StepResult, World } from "../sim/types.ts";
import { encodeSnapshot } from "../state/snapshot-codec.ts";

/** What a goal search looks for, and how far. */
export type GoalSearchOptions<G extends AnyGame> = Readonly<{
  /** Return true when the wanted state is reached. */
  goal: (state: StateOf<G>) => boolean;
  /**
   * What can be done in one tick. Each entry is the list of actions of a tick, so `[]` waits and two
   * actions in one list happen together. Only these are tried.
   */
  moves: readonly (readonly ActionOf<G>[])[];
  /** Longest solution to look for, in ticks. */
  maxTicks: number;
  /**
   * Distinct states to check before stopping. Default: 10,000. Memory grows with this number times
   * the size of an encoded state, so raise it freely for small states and with care for large ones.
   */
  maxStates?: number;
}>;

/** What a goal search covered. */
export type GoalSearchSummary = Readonly<{
  /** Distinct states checked, including the starting state. */
  explored: number;
  /** The tick limit that applied. */
  maxTicks: number;
  /** The state limit that applied. */
  maxStates: number;
}>;

/**
 * Result of a goal search. Check `status` before drawing a conclusion.
 *
 * - `"found"` - `ticks` is a shortest way to the goal. Give it to `play`.
 * - `"not-within-ticks"` - No way of up to `maxTicks` ticks reaches the goal.
 *   A longer one, or an action that was not listed, still might.
 * - `"incomplete"` - The state limit stopped the search, so nothing is known about the goal beyond
 *   `completeTicks`. Never read this as unreachable. Raise `maxStates` to look further.
 */
export type GoalSearchResult<G extends AnyGame> = GoalSearchSummary & (
  | Readonly<{ status: "found"; ticks: (readonly ActionOf<G>[])[] }>
  | Readonly<{ status: "not-within-ticks" }>
  | Readonly<{
    status: "incomplete";
    /** Every way of up to this many ticks was checked. */
    completeTicks: number;
  }>
);

/** A session for playing a game tick by tick. */
export type TASSession<G extends AnyGame> = Readonly<{
  /** The current world. */
  world: World<StateOf<G>>;
  /** The state of the current world. */
  state: StateOf<G>;

  /** Play one tick. Refused actions are in the result's `rejected`. */
  step(actions?: readonly ActionOf<G>[]): StepResult<G>;
  /** Play many ticks. Each entry is the list of actions of one tick. */
  play(ticks: readonly (readonly ActionOf<G>[])[]): World<StateOf<G>>;

  /** Name the current world, to come back to it with `load`. */
  save(name: string): void;
  /** Go back to a named world. The recording forgets what came after it. */
  load(name: string): void;
  /** Run a function in a session of its own, which starts at the current world. This one does not change. */
  branch<R>(fn: (session: TASSession<G>) => R): R;

  /**
   * Find the shortest way to a goal by trying every list of moves. Does not advance the session.
   *
   * Two states are merged only when their snapshots are identical, random cursor included. The tick
   * does not count, because rules cannot see it.
   */
  findActions(options: GoalSearchOptions<G>): GoalSearchResult<G>;

  /** Everything played so far, without what `load` went back over. */
  recording(): Recording<G>;
}>;

// V8 throws when a Set grows past this, which would replace an incomplete result with a crash.
const MAX_SET_SIZE = 2 ** 24;

function checkLimit(name: string, value: number, min: number, max: number): void {
  if ((Number.isInteger(value) || value === Infinity) && value >= min && value <= max) return;
  throw new Error(`${name} must be a whole number from ${min} to ${max}, got ${value}`);
}

function findActions<G extends AnyGame>(
  game: G, start: World<StateOf<G>>, options: GoalSearchOptions<G>,
): GoalSearchResult<G> {
  const { goal, moves, maxTicks, maxStates = 10_000 } = options;
  checkLimit("maxTicks", maxTicks, 0, Infinity);
  checkLimit("maxStates", maxStates, 1, MAX_SET_SIZE);

  type Actions = readonly ActionOf<G>[];
  type Node = { world: World<StateOf<G>>; via?: { parent: Node; actions: Actions } };
  const keyOf = ({ state, rng }: World<StateOf<G>>) => encodeSnapshot({ state, rng });
  const visited = new Set([keyOf(start)]);
  const summary = () => ({ explored: visited.size, maxTicks, maxStates });

  if (goal(start.state)) return { status: "found", ticks: [], ...summary() };
  let frontier: Node[] = [{ world: start }];
  for (let depth = 0; depth < maxTicks && frontier.length > 0; depth++) {
    const next: Node[] = [];
    for (const parent of frontier) {
      for (const actions of moves) {
        const { world } = step(game, parent.world, actions);
        const key = keyOf(world);
        if (visited.has(key)) continue;
        if (visited.size >= maxStates) return { status: "incomplete", completeTicks: depth, ...summary() };
        visited.add(key);

        const node: Node = { world, via: { parent, actions } };
        if (goal(world.state)) {
          const ticks: Actions[] = [];
          for (let at = node.via; at; at = at.parent.via) ticks.push(at.actions);
          return { status: "found", ticks: ticks.reverse(), ...summary() };
        }
        next.push(node);
      }
    }
    frontier = next;
  }
  return { status: "not-within-ticks", ...summary() };
}

/**
 * Start a session at a new world or at an existing one.
 *
 * @param start - `{ seed, options }` for a new world, or `{ world }`.
 * @param options - What the recording keeps. A session keeps every tick unless `keep` says otherwise.
 *
 * @example
 * const session = createTASSession(encounter, { seed: 1 });
 * session.play([[{ type: "equip" }], [{ type: "focus" }]]);
 * session.save("ready");
 * session.step([{ type: "move", direction: "right" }]);
 * session.load("ready");
 */
export function createTASSession<G extends AnyGame>(
  game: G, start: StartOf<G>, options: RecorderOptions = {},
): TASSession<G> {
  const recorder = createRecorder(game, start, { keep: "all", ...options });
  const saved = new Map<string, World<StateOf<G>>>();

  function advance(actions: readonly ActionOf<G>[] = []): StepResult<G> {
    const result = step(game, recorder.world, actions);
    recorder.record(result);
    return result;
  }

  return {
    get world() {
      return recorder.world;
    },
    get state() {
      return recorder.world.state;
    },
    step: advance,
    play(ticks) {
      for (const actions of ticks) advance(actions);
      return recorder.world;
    },
    save(name) {
      saved.set(name, recorder.world);
    },
    load(name) {
      const world = saved.get(name);
      if (!world) throw new Error(`No checkpoint "${name}". Known: ${[...saved.keys()].join(", ") || "none"}`);
      recorder.rewind(world);
    },
    branch: (fn) => fn(createTASSession(game, { world: recorder.world }, options)),
    findActions: (search) => findActions(game, recorder.world, search),
    recording: recorder.recording,
  };
}
