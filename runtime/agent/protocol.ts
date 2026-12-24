import type {
  AgentConfig,
  AgentProtocol,
  AnySimGame,
  SimAgentConfig,
  ActionInfo,
  ActionResult,
  SimulateResult,
  SnapshotData,
  DescribeOptions,
} from "./types.ts";
import { defaultDescribe } from "./describe.ts";
import { _createSimAgent } from "./sim.ts";
import type { StateOf } from "../sim/types.ts";
import { get } from "../state/query.ts";
import type { GameStore } from "../state/store.ts";
import type { Mutation, TransactionResult } from "../state/transaction.ts";
import { cloneSnapshot } from "../state/snapshot-codec.ts";

declare const globalThis: { __arcaneAgent?: AgentProtocol<unknown> };

/** Handlers and observers can throw anything, including values String() rejects. */
function errorMessage(e: unknown): string {
  try {
    return e instanceof Error ? e.message : String(e);
  } catch {
    return "unknown error";
  }
}

/**
 * Register this game with Arcane's agent protocol.
 *
 * Must be called once at startup. Installs a protocol object on
 * `globalThis.__arcaneAgent` that enables:
 * - `arcane describe <entry.ts>` — text description of game state.
 * - `arcane inspect <entry.ts> <path>` — query specific state values.
 * - `arcane dev <entry.ts> --inspector <port>` — HTTP inspector for live interaction.
 *
 * The protocol supports executing/simulating actions, rewinding to initial state,
 * and capturing snapshots.
 *
 * Give it a `game` made by `defineGame`, its `world` and the `commit` that player input uses. An
 * agent action is then one `step`, like a player's, and an illegal one is refused with its reason.
 *
 * With a `store`, an executed action is one dispatch: one history entry, a component index
 * refresh and observer notifications, as for a player action. With `getState`/`setState`,
 * a successful action calls `setState` once with a new state. History and notifications
 * are then the game's responsibility.
 *
 * @typeParam S - The game state type.
 * @param config - Agent configuration with name, state accessors, optional actions, and describe function.
 *   Provide either a `store` (GameStore) or `getState`/`setState` functions.
 * @returns The created {@link AgentProtocol} instance (also installed on globalThis).
 *
 * @example
 * ```ts
 * let world = createWorld(skirmish, { seed: 7 });
 * function commit(result: StepResult<typeof skirmish>) {
 *   world = result.world;
 *   show(result.events);
 * }
 *
 * if (isKeyPressed("Space")) commit(step(skirmish, world, [{ type: "hit" }]));
 * registerAgent({ game: skirmish, world: () => world, commit });
 * ```
 *
 * @example
 * ```ts
 * let state = { score: 0, player: { x: 0, y: 0, hp: 100 } };
 *
 * registerAgent({
 *   name: "my-game",
 *   getState: () => state,
 *   setState: (s) => { state = s; },
 *   describe: (s, opts) => `Score: ${s.score}, HP: ${s.player.hp}`,
 *   actions: {
 *     heal: {
 *       handler: (s) => ({ ...s, player: { ...s.player, hp: 100 } }),
 *       description: "Restore player to full health",
 *     },
 *   },
 * });
 * ```
 */
export function registerAgent<G extends AnySimGame>(config: SimAgentConfig<G>): AgentProtocol<StateOf<G>>;
export function registerAgent<S>(config: AgentConfig<S>): AgentProtocol<S>;
export function registerAgent(config: AgentConfig<any> | SimAgentConfig<any>): AgentProtocol<any> {
  const protocol = "game" in config ? _createSimAgent(config) : createStateAgent(config);
  (globalThis as any).__arcaneAgent = protocol;
  return protocol;
}

/** The agent side of a game that keeps its state in a store or a variable. */
function createStateAgent<S>(config: AgentConfig<S>): AgentProtocol<S> {
  const getState = "store" in config
    ? () => config.store.getState() as S
    : config.getState;

  // Rewind is a restore, so observers and history do not see it.
  const restoreState = "store" in config
    ? (s: S) => config.store.replaceState(s)
    : config.setState;

  const initialState = cloneSnapshot(getState());

  const actions = config.actions ?? {};
  const describeFn = config.describe ?? defaultDescribe;

  type Action = NonNullable<typeof config.actions>[string];

  /** Run a handler on a detached copy and validate its result. Never touches live state. */
  function applyAction(action: Action, state: S, args: Record<string, unknown>): S {
    return cloneSnapshot(action.handler(cloneSnapshot(state), args));
  }

  function parseArgs(argsJson?: string): Record<string, unknown> {
    return argsJson ? JSON.parse(argsJson) : {};
  }

  /** Look up the action and check its arguments before running it. */
  function withAction(name: string, argsJson: string | undefined, run: (action: Action) => ActionResult<S>): ActionResult<S> {
    const action = actions[name];
    if (!action) {
      return { ok: false, state: getState(), error: `Unknown action: ${name}` };
    }
    try {
      parseArgs(argsJson);
    } catch (e) {
      return { ok: false, state: getState(), error: `Invalid JSON args: ${errorMessage(e)}` };
    }
    return run(action);
  }

  /** Commit through dispatch, so a store sees an agent action exactly as it sees a player's. */
  function dispatchAction(store: GameStore<S>, name: string, action: Action, argsJson?: string): ActionResult<S> {
    const mutation: Mutation<S> = {
      type: "action",
      path: "root",
      description: `Agent action ${name}${argsJson ? ` ${argsJson}` : ""}`,
      // Parse per application: a handler may edit its arguments, and history keeps this mutation.
      apply: (state) => {
        try {
          return applyAction(action, state, parseArgs(argsJson));
        } catch (e) {
          throw new Error(errorMessage(e), { cause: e });
        }
      },
    };

    let result: TransactionResult<S>;
    try {
      result = store.dispatch([mutation]);
    } catch (e) {
      // A failed handler returns an invalid result, so this is an observer throwing after the
      // commit. Reporting a failure would invite a retry that applies the action twice.
      const error = `Action committed, but an observer failed: ${errorMessage(e)}`;
      return { ok: true, state: getState(), error };
    }
    return result.valid
      ? { ok: true, state: getState() }
      : { ok: false, state: getState(), error: `Action failed: ${result.error!.context.reason}` };
  }

  return {
    name: config.name,

    getState(): S {
      return getState();
    },

    inspect(path: string): unknown {
      return get(getState(), path);
    },

    describe(options?: DescribeOptions): string {
      return describeFn(getState(), options ?? {});
    },

    listActions(): readonly ActionInfo[] {
      return Object.entries(actions).map(([name, action]) => ({
        name,
        description: action.description,
        ...(action.args ? { args: action.args } : {}),
      }));
    },

    executeAction(name: string, argsJson?: string): ActionResult<S> {
      return withAction(name, argsJson, (action) => {
        if ("store" in config) return dispatchAction(config.store, name, action, argsJson);
        try {
          const state = applyAction(action, getState(), parseArgs(argsJson));
          config.setState(state);
          return { ok: true, state };
        } catch (e) {
          return { ok: false, state: getState(), error: `Action failed: ${errorMessage(e)}` };
        }
      });
    },

    simulateAction(name: string, argsJson?: string): SimulateResult<S> {
      return withAction(name, argsJson, (action) => {
        try {
          return { ok: true, state: applyAction(action, getState(), parseArgs(argsJson)) };
        } catch (e) {
          return { ok: false, state: getState(), error: `Simulation failed: ${errorMessage(e)}` };
        }
      });
    },

    rewind(): S {
      restoreState(cloneSnapshot(initialState));
      return cloneSnapshot(initialState);
    },

    captureSnapshot(): SnapshotData<S> {
      return {
        state: cloneSnapshot(getState()),
        timestamp: Date.now(),
      };
    },
  };
}
