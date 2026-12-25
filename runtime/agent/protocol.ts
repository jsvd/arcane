import { frameCount, onFrameEnd } from "../host/frame.ts";
import type { StateOf } from "../sim/types.ts";
import { _createProtocol, _measure } from "./adapter.ts";
import type { Adapter } from "./adapter.ts";
import { _createSimAdapter } from "./sim.ts";
import type { AgentProtocol, AnySimGame, ProbeAgentConfig, SimAgentConfig } from "./types.ts";

declare const globalThis: { __arcaneAgent?: AgentProtocol<unknown> };

const NO_STEP = "This game does not run on step, so it";

/**
 * Let agents see this game, and play it.
 *
 * Must be called once at startup. Installs a protocol object on
 * `globalThis.__arcaneAgent` that enables:
 * - `arcane describe <entry.ts>` — text description of game state.
 * - `arcane inspect <entry.ts> <path>` — query specific state values.
 * - `arcane dev <entry.ts> --inspector <port>` — HTTP inspector for live interaction.
 *
 * Give it a `game` made by `defineGame`, its `world` and the `commit` that player input uses. An
 * agent action is then one `step`, like a player's, and an illegal one is refused with its reason.
 *
 * Also give it a `recording` and `evidence`, and tools can ask why a field changed, who writes it and
 * what a change can reach.
 *
 * A game that does not run on `step` gives a name and `probes`. Agents can then look at it and play its
 * keys with `play_frames`, but nothing can be replayed, taken back or kept over a reload.
 *
 * @typeParam G - The game, inferred from `game`.
 * @param config - A `game`, `world` and `commit`, or a `name` and `probes`.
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
 * registerAgent({ name: "my-game", probes: { player: () => player, camera: getCamera } });
 * ```
 */
export function registerAgent<G extends AnySimGame>(config: SimAgentConfig<G>): AgentProtocol<StateOf<G>>;
export function registerAgent(config: ProbeAgentConfig): AgentProtocol<Readonly<Record<string, unknown>>>;
export function registerAgent(config: ProbeAgentConfig | SimAgentConfig<any>): AgentProtocol<any> {
  const adapter = "game" in config ? _createSimAdapter(config) : createProbeAdapter(config);
  const protocol = _createProtocol<any>(adapter, config);
  globalThis.__arcaneAgent = protocol;
  return protocol;
}

/** The agent side of a game without rules. What its probes measure stands in for the state. */
function createProbeAdapter({ name, probes }: ProbeAgentConfig): Adapter<Readonly<Record<string, unknown>>> {
  if (!probes) {
    // What a project without tsc would otherwise hear of when an agent first looks
    throw new Error("registerAgent() needs `game`, `world` and `commit`, or `name` and `probes`. `getState`, `store` and `actions` " +
      "are gone since 0.26. See https://github.com/jsvd/arcane/blob/main/docs/upgrading.md");
  }
  onFrameEnd(null); // A game registered before may still be listening
  return {
    name,
    getState: () => _measure(probes),
    // Every frame has its probes already, so they are not listed again as changes
    keepState: () => ({}),
    tick: frameCount,
    listActions: () => [],
    attempt: () => ({ code: "unknown-action", error: `${NO_STEP} has no actions. Play its keys with play_frames` }),
    rewind() {
      throw new Error(`${NO_STEP} cannot go back. Start it again`);
    },
  };
}
