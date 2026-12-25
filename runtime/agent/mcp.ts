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
export const MCP_TOOLS: readonly McpToolDef[] = [
  {
    name: "get_state",
    description: "Get the full game state or a specific path within it",
    inputSchema: {
      type: "object",
      properties: { path: { type: "string", description: "Optional dot-separated path (e.g. 'player.hp')" } },
    },
  },
  {
    name: "describe_state",
    description: "Get a human-readable text description of the game state",
    inputSchema: {
      type: "object",
      properties: {
        verbosity: { type: "string", enum: ["minimal", "normal", "detailed"], description: "Detail level" },
      },
    },
  },
  {
    name: "list_actions",
    description: "List the game's actions with their arguments, whether each can run now, and why not",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "execute_action",
    description: "Execute an action, by the rules that a player's input follows. Returns committed or rejected, the tick, events and changes",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Action name" },
        args: { type: "object", description: "Optional action arguments" },
        tick: { type: "integer", description: "Reject the request as stale if the game is not at this tick" },
        world: { type: "string", description: "The same for the world that observe returned" },
        paths: {
          type: "array",
          items: { type: "string" },
          description: "Parts of the state to return, e.g. ['hero.hp', 'enemies.goblin']. Also limits the listed changes",
        },
      },
      required: ["name"],
    },
  },
  {
    name: "inspect_scene",
    description: "Query a specific value in the game state by dot-path",
    inputSchema: {
      type: "object",
      properties: { path: { type: "string", description: "Dot-separated state path (e.g. 'player.inventory')" } },
      required: ["path"],
    },
  },
  {
    name: "capture_snapshot",
    description: "Capture a snapshot of the current game state",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "hot_reload",
    description: "Load the game's changed code now and wait for the result. The game goes on at the same tick, or the old code goes on if the new code fails. Returns reloaded, unchanged or refused, with the revision and the reason",
    inputSchema: {
      type: "object",
      properties: {
        revision: { type: "integer", description: "Reject the request as stale if the game runs another revision of the code" },
        state: {
          type: "string",
          enum: ["keep", "reset"],
          description: "reset starts a new game, also if the code did not change. Default: keep",
        },
      },
    },
  },
  {
    name: "pause",
    description: "Stop the game's frames, in any game. The window shows the last one. Actions and play_frames still work and show their result",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "resume",
    description: "Let the game's frames run again after pause. No time is made up",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "run_tests",
    description: "Run the game's test suite and return results",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "rewind",
    description: "Reset game state to initial state (captured at registerAgent time)",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "simulate_action",
    description: "Preview an action without changing the game. Returns simulated or rejected, events and changes",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Action name" },
        args: { type: "object", description: "Optional action arguments" },
        tick: { type: "integer", description: "Reject the request as stale if the game is not at this tick" },
        world: { type: "string", description: "The same for the world that observe returned" },
        paths: {
          type: "array",
          items: { type: "string" },
          description: "Parts of the state to return, e.g. ['hero.hp', 'enemies.goblin']. Also limits the listed changes",
        },
      },
      required: ["name"],
    },
  },
  {
    name: "observe",
    description: "Look at the last frame: its tick, input, last held keys and probes, and the parts of the state you name",
    inputSchema: {
      type: "object",
      properties: {
        paths: {
          type: "array",
          items: { type: "string" },
          description: "Parts of the state to return, e.g. ['hero.hp', 'enemies.goblin']. Also limits the listed changes",
        },
        probes: {
          type: "array",
          items: { type: "string" },
          description: "Names of the probes to read. Default: all",
        },
      },
    },
  },
  {
    name: "play_frames",
    description: "Run frames now with the given keys and mouse, at 60 per second of game time. Returns every frame with its tick, input, changes and probes, and optionally a picture of the last one",
    inputSchema: {
      type: "object",
      properties: {
        steps: {
          type: "array",
          description: "Played in order, at most 3600 frames in all",
          items: {
            type: "object",
            properties: {
              frames: { type: "integer", minimum: 1 },
              keys: { type: "array", items: { type: "string" }, description: "Keys held during these frames" },
              mouse: {
                type: "object",
                properties: {
                  x: { type: "number" },
                  y: { type: "number" },
                  buttons: {
                    type: "array",
                    items: { type: "integer" },
                    description: "0 left, 1 right, 2 middle",
                  },
                },
                required: ["x", "y"],
              },
            },
            required: ["frames"],
          },
        },
        capture: { type: "boolean", description: "Also return a PNG of the last frame. Needs a window" },
        scale: { type: "number", description: "Scale of the PNG (0.1-1.0)" },
        tick: { type: "integer", description: "Reject the request as stale if the game is not at this tick" },
        world: { type: "string", description: "The same for the world that observe returned" },
        paths: {
          type: "array",
          items: { type: "string" },
          description: "Parts of the state to return, e.g. ['hero.hp', 'enemies.goblin']. Also limits the listed changes",
        },
        probes: {
          type: "array",
          items: { type: "string" },
          description: "Names of the probes to read. Default: all",
        },
      },
      required: ["steps"],
    },
  },
  {
    name: "understand",
    description: "Get an overview of the game's rules: actions, systems, events, invariants and who uses each field, with source lines and what is unknown",
    inputSchema: {
      type: "object",
      properties: {
        paths: { type: "array", items: { type: "string" }, description: "Only rules seen to use these fields, e.g. ['player.hp']" },
        limit: { type: "integer", minimum: 1, description: "Entries per list. Default 20. `more` counts the rest" },
        text: { type: "boolean", description: "Answer with short text instead of JSON" },
      },
    },
  },
  {
    name: "explain",
    description: "Say which rules changed a field in a tick, in order, with causes, what they read, source lines and the frames of that tick. Or list the field's known writers",
    inputSchema: {
      type: "object",
      properties: {
        field: { type: "string", description: "Path of one field, e.g. 'player.hp' or 'enemies.goblin.hp'" },
        tick: { type: "integer", description: "Default: the latest tick that changed it" },
        run: { type: "string", description: "Name of a recorded run instead of the live game" },
        writers: { type: "boolean", description: "List the rules that were seen to write it in the recorded runs" },
        paths: { type: "array", items: { type: "string" }, description: "Only list reads of these fields" },
        limit: { type: "integer", minimum: 1, description: "Entries per list. Default 20. `more` counts the rest" },
        text: { type: "boolean", description: "Answer with short text instead of JSON" },
      },
      required: ["field"],
    },
  },
  {
    name: "impact",
    description: "Say what a change of a field, rule or event can reach: rules, events, fields and invariants, nearest first, and which tests to run first. The choice of tests is approximate",
    inputSchema: {
      type: "object",
      properties: {
        target: { type: "string", description: "A field, or a rule or event such as 'system:enemies' or 'event:damage'" },
        paths: { type: "array", items: { type: "string" }, description: "Only follow changes of these fields" },
        limit: { type: "integer", minimum: 1, description: "Entries per list. Default 20. `more` counts the rest" },
        text: { type: "boolean", description: "Answer with short text instead of JSON" },
      },
      required: ["target"],
    },
  },
  {
    name: "compare_branches",
    description: "Play two sets of rules from the same tick of the live game, on the side. Returns the first tick and fields that differ, why, changed actions, refused inputs, how each ended and the results of the invariants. The live game does not change",
    inputSchema: {
      type: "object",
      properties: {
        branches: {
          type: "array",
          minItems: 2,
          maxItems: 2,
          items: {
            oneOf: [
              { type: "string" },
              {
                type: "object",
                properties: { rules: { type: "string" }, options: { type: "object" }, name: { type: "string" } },
                required: ["rules"],
              },
            ],
          },
          description: "Two names of rules, e.g. ['unchanged', {rules: 'retreat', options: {retreatBelow: 4}}]",
        },
        tick: { type: "integer", description: "Where both start. Default: the live tick" },
        inputs: {
          type: "array",
          items: { type: "array", items: { type: "object" } },
          description: "The actions of each tick, the same for both. Default: what the live game did after that tick",
        },
        refused: {
          type: "string",
          description: "What to do when a branch refuses an input: 'stop' (default), 'skip', or the name of a policy that plays on",
        },
        policy: { type: "string", description: "Let this policy play both branches and react to each, instead of fixed inputs" },
        field: { type: "string", description: "The field to explain at the first difference. Default: the first one that differs" },
        manifests: { type: "boolean", description: "Also return a manifest of each branch, to replay in another process" },
        limit: { type: "integer", minimum: 1, description: "Entries per list. Default 20. `more` counts the rest" },
        text: { type: "boolean", description: "Answer with short text instead of JSON" },
      },
      required: ["branches"],
    },
  },
  {
    name: "resume_branch",
    description: "Make a branch of the last comparison the live game, so that a person or an agent plays on with its rules. The parent game waits unchanged, and saving is refused",
    inputSchema: {
      type: "object",
      properties: {
        branch: { type: "string", description: "Name of the branch" },
        tick: { type: "integer", description: "Default: the first tick that differs, or the last one" },
      },
      required: ["branch"],
    },
  },
  {
    name: "discard_branches",
    description: "Drop both branches and go on with the parent game, where it was",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_frame_stats",
    description: "Say what the last frame cost: milliseconds in the game script, draw calls and render passes. Each change of a mask needs a pass. Also the textures on the GPU. In a window also FPS, milliseconds between frames, the revision of the code and whether the game is paused. In arcane call put play_frames before it: the time is then the average of its frames",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "capture_frame",
    description: "Capture the next rendered frame as a PNG image, with the tick, input and probes it belongs to",
    inputSchema: {
      type: "object",
      properties: {
        scale: {
          type: "number",
          description: "Scale factor (0.1-1.0). Default 1.0. Use 0.5 to reduce file size to ~25%.",
          default: 1,
        },
        regionX: { type: "integer", description: "Region crop X coordinate (optional)" },
        regionY: { type: "integer", description: "Region crop Y coordinate (optional)" },
        regionWidth: { type: "integer", description: "Region crop width (optional)" },
        regionHeight: { type: "integer", description: "Region crop height (optional)" },
      },
    },
  },
];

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
  error?: { code: number; message: string };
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
export function buildToolCallRequest(
  toolName: string,
  args: Record<string, unknown> = {},
  id: number = 1,
): string {
  return JSON.stringify({
    jsonrpc: "2.0",
    method: "tools/call",
    params: { name: toolName, arguments: args },
    id,
  });
}

/**
 * Build a JSON-RPC 2.0 initialize request.
 *
 * @param id - Request ID. Default: 0.
 * @returns JSON string for the initialize handshake.
 */
export function buildInitializeRequest(id: number = 0): string {
  return JSON.stringify({
    jsonrpc: "2.0",
    method: "initialize",
    params: {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "arcane-test-client", version: "1.0.0" },
    },
    id,
  });
}

/**
 * Build a JSON-RPC 2.0 tools/list request.
 *
 * @param id - Request ID. Default: 1.
 * @returns JSON string for listing available tools.
 */
export function buildToolsListRequest(id: number = 1): string {
  return JSON.stringify({
    jsonrpc: "2.0",
    method: "tools/list",
    params: {},
    id,
  });
}

/**
 * Get an MCP tool definition by name.
 *
 * @param name - Tool name.
 * @returns The tool definition, or undefined if not found.
 */
export function getToolDef(name: string): McpToolDef | undefined {
  return MCP_TOOLS.find((t) => t.name === name);
}
