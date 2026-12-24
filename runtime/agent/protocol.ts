import { frameCount, onFrameEnd } from "../host/frame.ts";
import { cloneSnapshot } from "../state/snapshot-codec.ts";
import type { StateOf } from "../sim/types.ts";
import { _errorMessage } from "../sim/values.ts";
import { _createProtocol } from "./adapter.ts";
import type { Adapter } from "./adapter.ts";
import { _createSimAdapter } from "./sim.ts";
import type { AgentConfig, AgentProtocol, AnySimGame, SimAgentConfig } from "./types.ts";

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
 * Give it a `game` made by `defineGame`, its `world` and the `commit` that player input uses. An
 * agent action is then one `step`, like a player's, and an illegal one is refused with its reason.
 *
 * Also give it a `recording` and `evidence`, and tools can ask why a field changed, who writes it and
 * what a change can reach.
 *
 * A demo without `step` gives `getState` and `setState` instead. A successful action then calls
 * `setState` once with a new state. See {@link AgentConfig} for what this cannot guarantee.
 *
 * @typeParam S - The game state type.
 * @param config - A `game`, `world` and `commit`, or a name with `getState`/`setState` and actions.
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
  const adapter = "game" in config ? _createSimAdapter(config) : createStateAdapter(config);
  const protocol = _createProtocol<any>(adapter, config);
  globalThis.__arcaneAgent = protocol;
  return protocol;
}

/** The agent side of a demo that keeps its state in variables. */
function createStateAdapter<S>({ name, getState, setState, actions = {} }: AgentConfig<S>): Adapter<S> {
  const initial = cloneSnapshot(getState());
  onFrameEnd(null); // A game registered before may still be listening
  let writes = 0;

  function write(state: S): void {
    writes++;
    setState(state);
  }

  return {
    name,
    getState,
    keepState: () => cloneSnapshot(getState()),
    // The game may change its variables in any frame. A number that never comes back is safe to compare.
    tick: () => frameCount() + writes,

    listActions: () => Object.entries(actions).map(([action, { description, args }]) => ({
      name: action,
      description,
      ...(args ? { args } : {}),
      availability: "unknown",
      reason: "This game does not run on step, so it cannot say. Simulate the action to find out",
    })),

    attempt(action, args) {
      if (!Object.hasOwn(actions, action)) {
        return { code: "unknown-action", error: `Unknown action ${JSON.stringify(action)}. Use ${Object.keys(actions).join(", ")}` };
      }
      try {
        // On a detached copy, and its result has to be plain data too
        const state = cloneSnapshot(actions[action].handler(cloneSnapshot(getState()), args));
        return { state, commit: () => write(state) };
      } catch (error) {
        return { code: "error", error: `Action "${action}" failed: ${_errorMessage(error)}` };
      }
    },

    rewind() {
      write(cloneSnapshot(initial));
      return cloneSnapshot(initial);
    },
  };
}
