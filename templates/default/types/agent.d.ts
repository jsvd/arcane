// Arcane Engine — Agent Module Declarations
// Generated from runtime source. Do not edit manually.
// Regenerate with: ./scripts/generate-declarations.sh
//
// Import from: @arcane/runtime/agent

declare module "@arcane/runtime/agent" {
  import type { FrameInput } from "@arcane/runtime/host";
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
      input: Readonly<{
          keysDown: readonly string[];
          keysPressed: readonly string[];
          mouse: FrameInput["mouse"];
      }>;
      /** The last frame that had keys held, and those keys. Null before the first key. */
      lastHeld: Readonly<{
          frame: number;
          keys: readonly string[];
      }> | null;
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
      mouse?: Readonly<{
          x: number;
          y: number;
          buttons?: readonly number[];
      }>;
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
      actions?: Record<string, {
          handler: ActionHandler<S>;
          description: string;
          args?: ArgInfo[];
      }>;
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
       * Answer a request of a tool such as MCP: `list_actions`, `execute_action`, `simulate_action`, `observe`
       * or `play_frames`, with its parameters as JSON. Returns an HTTP status of three digits, then JSON.
       */
      request: (method: string, paramsJson: string) => string;
      /** Restore the state captured at registerAgent() time. */
      rewind: () => S;
      /** Capture a deep clone of the current state as a snapshot. */
      captureSnapshot: () => SnapshotData<S>;
  }>;

  /** An action that ran on the side, or why it did not. */
  export type Attempt<S> = Readonly<{
      state: S;
      events?: readonly unknown[];
      /** Make its state the live one. */
      commit(): void;
      /** Whether that has happened, after `commit` threw. Left out if nobody can tell. */
      isLive?(): boolean;
  }> | Readonly<{
      code: RejectionCode;
      error: string;
  }>;
  /** What the two kinds of game do differently. The rest of the protocol is the same for both. */
  export type Adapter<S> = Readonly<{
      name: string;
      getState(): S;
      /** The state now, as a value that later frames and actions do not change. */
      keepState(): S;
      tick(): number;
      world?(): string;
      listActions(): readonly ActionInfo[];
      /** Run an action without touching the live game. A throw rejects it. */
      attempt(name: string, args: Record<string, unknown>): Attempt<S>;
      rewind(): S;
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
   * To start the MCP server: `arcane dev entry.ts --mcp-port 4322`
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
  /** The tools of the Arcane MCP server, as in `core/src/agent/mcp.rs`. A Rust test compares the two. */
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
  export declare function registerAgent<G extends AnySimGame>(config: SimAgentConfig<G>): AgentProtocol<StateOf<G>>;
  export declare function registerAgent<S>(config: AgentConfig<S>): AgentProtocol<S>;




}
