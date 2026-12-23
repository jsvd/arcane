import type {
  AgentConfig,
  AgentProtocol,
  ActionInfo,
  ActionResult,
  SimulateResult,
  SnapshotData,
  DescribeOptions,
  ActionHandler,
} from "./types.ts";
import { defaultDescribe } from "./describe.ts";
import { get } from "../state/query.ts";
import { cloneSnapshot } from "../state/snapshot-codec.ts";

declare const globalThis: { __arcaneAgent?: AgentProtocol<unknown> };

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
 * @typeParam S - The game state type.
 * @param config - Agent configuration with name, state accessors, optional actions, and describe function.
 *   Provide either a `store` (GameStore) or `getState`/`setState` functions.
 * @returns The created {@link AgentProtocol} instance (also installed on globalThis).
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
export function registerAgent<S>(config: AgentConfig<S>): AgentProtocol<S> {
  const getState = "store" in config
    ? () => config.store.getState() as S
    : config.getState;

  const setState = "store" in config
    ? (s: S) => config.store.replaceState(s)
    : config.setState;

  const initialState = cloneSnapshot(getState());

  const actions = config.actions ?? {};
  const describeFn = config.describe ?? defaultDescribe;

  function applyAction(action: { handler: ActionHandler<S> }, args: Record<string, unknown>): S {
    const workingState = cloneSnapshot(getState());
    return cloneSnapshot(action.handler(workingState, args));
  }

  const protocol: AgentProtocol<S> = {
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
      const action = actions[name];
      if (!action) {
        return { ok: false, state: getState(), error: `Unknown action: ${name}` };
      }

      let args: Record<string, unknown> = {};
      if (argsJson) {
        try {
          args = JSON.parse(argsJson);
        } catch (e) {
          return { ok: false, state: getState(), error: `Invalid JSON args: ${(e as Error).message}` };
        }
      }

      try {
        const newState = applyAction(action, args);
        setState(newState);
        return { ok: true, state: newState };
      } catch (e) {
        return { ok: false, state: getState(), error: `Action failed: ${(e as Error).message}` };
      }
    },

    simulateAction(name: string, argsJson?: string): SimulateResult<S> {
      const action = actions[name];
      if (!action) {
        return { ok: false, state: getState(), error: `Unknown action: ${name}` };
      }

      let args: Record<string, unknown> = {};
      if (argsJson) {
        try {
          args = JSON.parse(argsJson);
        } catch (e) {
          return { ok: false, state: getState(), error: `Invalid JSON args: ${(e as Error).message}` };
        }
      }

      try {
        const newState = applyAction(action, args);
        return { ok: true, state: newState };
      } catch (e) {
        return { ok: false, state: getState(), error: `Simulation failed: ${(e as Error).message}` };
      }
    },

    rewind(): S {
      setState(cloneSnapshot(initialState));
      return cloneSnapshot(initialState);
    },

    captureSnapshot(): SnapshotData<S> {
      return {
        state: cloneSnapshot(getState()),
        timestamp: Date.now(),
      };
    },
  };

  (globalThis as any).__arcaneAgent = protocol;
  return protocol;
}
