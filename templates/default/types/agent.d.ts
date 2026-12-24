// Arcane Engine — Agent Module Declarations
// Generated from runtime source. Do not edit manually.
// Regenerate with: ./scripts/generate-declarations.sh
//
// Import from: @arcane/runtime/agent

declare module "@arcane/runtime/agent" {
  import type { GameStore } from "@arcane/runtime/state";
  import type { SimGame } from "@arcane/runtime/sim";
  import type { StateOf } from "@arcane/runtime/sim";
  import type { StepResult } from "@arcane/runtime/sim";
  import type { World } from "@arcane/runtime/sim";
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
   * Metadata about a registered agent action, returned by `listActions()`.
   * Used by AI agents and the HTTP inspector to discover available commands.
   */
  export type ActionInfo = Readonly<{
      /** Action name used to invoke via executeAction(). */
      name: string;
      /** Human-readable description of what the action does. */
      description: string;
      /** Optional argument schema for the action. */
      args?: readonly ArgInfo[];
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
   * Result of executing an action via the agent protocol.
   * @typeParam S - The game state type.
   */
  export type ActionResult<S> = Readonly<{
      /** True if the action was committed. */
      ok: boolean;
      /** The live game state after execution. */
      state: S;
      /** What happened, if the game runs on `step`. */
      events?: readonly unknown[];
      /** Why the action failed. When ok is true, an observer error raised after the commit: do not retry. */
      error?: string;
  }>;
  /**
   * Result of simulating an action without committing the state change.
   * The original game state is not modified.
   * @typeParam S - The game state type.
   */
  export type SimulateResult<S> = Readonly<{
      /** True if the simulation executed successfully. */
      ok: boolean;
      /** The hypothetical state after the action (original state is untouched). */
      state: S;
      /** What would happen, if the game runs on `step`. */
      events?: readonly unknown[];
      /** Error message if ok is false. */
      error?: string;
  }>;
  /**
   * A captured snapshot of game state at a point in time, used for rewind.
   * @typeParam S - The game state type.
   */
  export type SnapshotData<S> = Readonly<{
      /** Deep clone of the game state at capture time. */
      state: S;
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
   * Configuration for registering an agent via {@link registerAgent}.
   *
   * Supports two state access patterns:
   * - **Store-backed**: provide a `store` (GameStore) — state access is automatic.
   * - **Manual**: provide `getState()` and `setState()` functions.
   *
   * @typeParam S - The game state type.
   */
  export type AgentConfig<S> = {
      /** Display name for the game/agent (shown in CLI and inspector). */
      name: string;
      /**
       * Optional map of named actions the agent can execute.
       * Each action has a handler, description, and optional argument schema.
       */
      actions?: Record<string, {
          handler: ActionHandler<S>;
          description: string;
          args?: ArgInfo[];
      }>;
      /** Optional custom describe function. Falls back to defaultDescribe() if not provided. */
      describe?: DescribeFn<S>;
  } & ({
      store: GameStore<S>;
  } | {
      getState: () => S; /** Replace current state. Called once per executed action and on rewind. */
      setState: (s: S) => void;
  });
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
      /** Optional custom describe function. */
      describe?: DescribeFn<StateOf<G>>;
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
      /** Query a value at a dot-separated path in the state tree. */
      inspect: (path: string) => unknown;
      /** Generate a text description of the current state. */
      describe: (options?: DescribeOptions) => string;
      /** List all registered actions with their metadata. */
      listActions: () => readonly ActionInfo[];
      /**
       * Execute a named action with optional JSON arguments. With a store, success is one observable
       * dispatch. Rejections and handler errors return `ok: false` and commit nothing. If an observer
       * throws, the action is already committed: the result has `ok: true` and an `error`.
       */
      executeAction: (name: string, argsJson?: string) => ActionResult<S>;
      /** Simulate a named action without committing or notifying. Returns hypothetical state. */
      simulateAction: (name: string, argsJson?: string) => SimulateResult<S>;
      /** Restore the snapshot captured at registerAgent() time. Skips observers and store history. */
      rewind: () => S;
      /** Capture a deep clone of the current state as a snapshot. */
      captureSnapshot: () => SnapshotData<S>;
  }>;

  /** Default describe function that summarizes game state at the given verbosity */
  export declare function defaultDescribe(state: unknown, options: DescribeOptions): string;

  /**
   * MCP (Model Context Protocol) tool definitions for Arcane.
   *
   * This module provides TypeScript types and utilities for MCP tool integration.
   * The MCP server runs on the Rust side (`core/src/agent/mcp.rs`), but this module
   * defines the tool schemas and provides a client helper for testing.
   *
   * To start the MCP server: `arcane dev entry.ts --mcp 4322`
   *
   * @example
   * ```ts
   * import { MCP_TOOLS, createMcpClient } from "../agent/mcp.ts";
   *
   * // List available tools
   * for (const tool of MCP_TOOLS) {
   *   console.log(`${tool.name}: ${tool.description}`);
   * }
   * ```
   */
  /** MCP tool definition with typed schema. */
  export type McpToolDef = Readonly<{
      /** Tool name used in tools/call. */
      name: string;
      /** Human-readable description. */
      description: string;
      /** JSON Schema for input parameters. */
      inputSchema: Record<string, unknown>;
  }>;
  /** Complete list of MCP tools exposed by the Arcane MCP server. */
  export declare const MCP_TOOLS: readonly McpToolDef[];
  /** MCP JSON-RPC request. */
  export type McpRequest = Readonly<{
      jsonrpc: "2.0";
      method: string;
      params?: Record<string, unknown>;
      id: number | string;
  }>;
  /** MCP JSON-RPC response. */
  export type McpResponse = Readonly<{
      jsonrpc: "2.0";
      result?: unknown;
      error?: {
          code: number;
          message: string;
      };
      id: number | string | null;
  }>;
  /**
   * Build a JSON-RPC 2.0 request body for an MCP tool call.
   *
   * @param toolName - Name of the MCP tool to call.
   * @param args - Arguments to pass to the tool.
   * @param id - Request ID. Default: 1.
   * @returns JSON string ready to POST to the MCP server.
   */
  export declare function buildToolCallRequest(toolName: string, args?: Record<string, unknown>, id?: number): string;
  /**
   * Build a JSON-RPC 2.0 initialize request.
   *
   * @param id - Request ID. Default: 0.
   * @returns JSON string for the initialize handshake.
   */
  export declare function buildInitializeRequest(id?: number): string;
  /**
   * Build a JSON-RPC 2.0 tools/list request.
   *
   * @param id - Request ID. Default: 1.
   * @returns JSON string for listing available tools.
   */
  export declare function buildToolsListRequest(id?: number): string;
  /**
   * Get an MCP tool definition by name.
   *
   * @param name - Tool name.
   * @returns The tool definition, or undefined if not found.
   */
  export declare function getToolDef(name: string): McpToolDef | undefined;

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
  export declare function registerAgent<G extends AnySimGame>(config: SimAgentConfig<G>): AgentProtocol<StateOf<G>>;
  export declare function registerAgent<S>(config: AgentConfig<S>): AgentProtocol<S>;


}
