/**
 * Takes the place of @arcane/runtime/agent for a game on the shared page, as runtime/browser/no-agent.ts does in a build
 * for players: what the game gives to `registerAgent` is all that the page needs to play and draw it.
 */
import type { AnySimGame, SimAgentConfig } from "../../runtime/agent/types.ts";

export * from "../../runtime/browser/no-agent.ts";

let registered: Partial<SimAgentConfig<AnySimGame>> | null = null;

export function registerAgent(config: Partial<SimAgentConfig<AnySimGame>>): void {
  registered = config;
}

/** What the game that was loaded last has registered. Each version of a game is loaded once. */
export function takeRegistered(): typeof registered {
  const config = registered;
  registered = null;
  return config;
}
