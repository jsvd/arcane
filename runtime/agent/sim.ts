import { step } from "../sim/step.ts";
import type { ActionOf, Field, Fields, StateOf, StepResult, World } from "../sim/types.ts";
import { get } from "../state/query.ts";
import { cloneSnapshot } from "../state/snapshot-codec.ts";
import { defaultDescribe } from "./describe.ts";
import type { ActionInfo, ActionResult, AgentProtocol, AnySimGame, SimAgentConfig } from "./types.ts";

type Attempt<G extends AnySimGame> = { result: StepResult<G> } | { error: string };

const message = (error: unknown): string => error instanceof Error ? error.message : String(error);
const typeText = (field: Field): string =>
  typeof field === "string" ? field : field.map((value) => JSON.stringify(value)).join(" | ");

function parseArgs(argsJson: string | undefined): Record<string, unknown> {
  const args: unknown = argsJson ? JSON.parse(argsJson) : {};
  if (typeof args !== "object" || args === null || Array.isArray(args)) throw new Error("expected an object");
  if (Object.hasOwn(args, "type")) throw new Error('"type" is the action name, not an argument');
  return args as Record<string, unknown>;
}

// The agent side of a game that runs on `step`. Its actions take the same path as a player's:
// one step, then the game's own commit.
export function _createSimAgent<G extends AnySimGame>(config: SimAgentConfig<G>): AgentProtocol<StateOf<G>> {
  const { game, commit } = config;
  type State = StateOf<G>;
  const initial: World<State> = config.world();
  const getState = (): State => config.world().state;

  function attempt(name: string, argsJson?: string): Attempt<G> {
    let args: Record<string, unknown>;
    try {
      args = parseArgs(argsJson);
    } catch (error) {
      return { error: `Invalid JSON args: ${message(error)}` };
    }
    try {
      const result = step(game, config.world(), [{ ...args, type: name } as ActionOf<G>]);
      return result.rejected.length > 0 ? { error: result.rejected[0].reason } : { result };
    } catch (error) {
      return { error: message(error) };
    }
  }

  return {
    name: config.name ?? game.id,
    getState,
    inspect: (path) => get(getState(), path),
    describe: (options = {}) => (config.describe ?? defaultDescribe)(getState(), options),

    listActions: (): readonly ActionInfo[] =>
      Object.entries<{ description: string; args?: Fields }>(game.actions).map(([name, { description, args }]) => ({
        name,
        description,
        ...(args ? { args: Object.entries(args).map(([arg, field]) => ({ name: arg, type: typeText(field) })) } : {}),
      })),

    executeAction(name, argsJson): ActionResult<State> {
      const attempted = attempt(name, argsJson);
      if ("error" in attempted) return { ok: false, state: getState(), error: attempted.error };
      const { world, events } = attempted.result;
      try {
        commit(attempted.result);
      } catch (error) {
        // Reporting a failure after the world changed would invite a retry that applies the action twice.
        const committed = config.world() === world;
        const text = committed ? `Action committed, but commit then failed: ${message(error)}` : message(error);
        return { ok: committed, state: getState(), events: committed ? events : [], error: text };
      }
      return { ok: true, state: world.state, events };
    },

    simulateAction(name, argsJson) {
      const attempted = attempt(name, argsJson);
      if ("error" in attempted) return { ok: false, state: getState(), error: attempted.error };
      return { ok: true, state: attempted.result.world.state, events: attempted.result.events };
    },

    rewind(): State {
      commit({ world: initial, events: [], applied: [], rejected: [] });
      return getState();
    },

    captureSnapshot: () => ({ state: cloneSnapshot(getState()), timestamp: Date.now() }),
  };
}
