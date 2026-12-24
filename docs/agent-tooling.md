# Agent Tooling

Start with [the engine contributor guide](../AGENTS.md). The examples below describe tools and roles that may be available in a particular development environment.

## Philosophy

Arcane is built by AI agents. The tooling for building Arcane should itself be agent-native. This means:

1. **Specialized agents** for distinct domains (Rust core, TS runtime, testing, docs)
2. **CLI tools** for engine operations (`arcane test`, `arcane dev`, `arcane describe`, etc.)
3. **MCP server** for live game interaction (inspect state, execute actions, hot-reload)
4. **Self-evolution** — the tooling set is reviewed and updated as the project matures

## Agent Capabilities and Limitations

Check what the current session can capture and inspect. Use a small scene with a known result before relying on a new tool. A screenshot command can work even if the agent has no image input. A capable agent can still lack access to a GPU. Mesa's software Vulkan driver can run the [renderer tests and demos](../CONTRIBUTING.md#running-tests) without one, but its timings say nothing about real hardware.

| Question | Evidence to collect |
| --- | --- |
| Did damage apply exactly once? | Compare the state and the events of the step. |
| Was the correct sprite submitted? | Assert on captured draw commands and their ordering. |
| Did the wall actually hide the actor? | Compare rendered frames or selected GPU pixels with a known scene. Record backend and tolerances. |
| Did each lighting pass use its intended level? | Capture per-pass parameters and intermediate textures. See [#59](https://github.com/jsvd/arcane/issues/59) and [#60](https://github.com/jsvd/arcane/issues/60). |
| Did the sound play at the right moment? | Trace the audio event against the tick and inspect recorded output when available. Ask a listener to judge the mix. |

For a missing capability, report the skipped check, the evidence you gathered instead and the uncertainty that remains. Use scripted inputs for frame-sensitive interactions. Pair subjective visual or audio judgments with a human playtest.

## Agent Teams

Agent teams coordinate multiple Claude Code sessions working on the same repository. The agent definitions below describe *roles* — when spawning teammates, use these roles to scope each teammate's domain, file access, and knowledge.

### Mapping Agents to Teammates

Each agent definition describes a role a teammate can fill. When the team lead spawns a teammate, the spawn prompt should include:

1. **Domain** — which agent role this teammate fills (e.g., "You are the ts-runtime agent")
2. **File scope** — which files the teammate owns (from the agent's file scope)
3. **Relevant knowledge** — key patterns, conventions, or context the teammate needs

Teammates load `CLAUDE.md` automatically, so project-wide rules don't need to be repeated in spawn prompts.

### Task List Conventions

- Task subjects use imperative form: "Add event order tests", not "Event order tests"
- Task descriptions include acceptance criteria and file scope
- Each task lists the specific files the teammate should create or modify
- Tasks are self-contained — a teammate should be able to complete one without waiting on others

See [Development Workflow](development-workflow.md#agent-teams) for when to use agent teams vs subagents vs worktrees.

## Agents

Agents are defined in `AGENTS.md` files. Each handles a specific domain.

#### `rust-engine` — Rust Core Agent
- **When**: Working on anything under `core/` — renderer, physics, audio, scripting ops, platform
- **Tools**: `cargo build/test/clippy/check`, wgpu docs
- **Knowledge**: Rust idioms, wgpu API, deno_core `#[op2]` patterns, feature gating (`renderer`)
- **File scope**: `core/**/*.rs`, `cli/**/*.rs`, `Cargo.toml`, `Cargo.lock`

#### `ts-runtime` — TypeScript Runtime Agent
- **When**: Working on anything under `runtime/` — state, rendering, physics, UI, scenes, procgen, testing
- **Tools**: `./scripts/run-tests.sh` (Node), `cargo run -- test` (V8)
- **Knowledge**: TypeScript patterns, functional state management, zero-dependency constraint
- **File scope**: `runtime/**/*.ts`, `package.json`, `tsconfig.json`

#### `test` — Test Agent
- **When**: Writing or running tests for any layer
- **Tools**: `arcane test` (headless V8), `cargo test` (Rust), `./scripts/run-tests.sh` (Node)
- **Knowledge**: Testing patterns for game logic, state-based testing, deterministic test seeds, invariants in random play, snapshot-replay
- **File scope**: `**/*.test.ts`, `core/**/tests/**`

#### `docs` — Documentation Agent
- **When**: Updating design documents, ensuring cross-document consistency
- **Tools**: File search, cross-reference checking
- **Knowledge**: ADR format, Arcane architecture, document cross-references
- **File scope**: `docs/**/*.md`, `README.md`, `CLAUDE.md`, `CONTRIBUTING.md`

## CLI Tools

All engine operations are available as CLI commands:

| Command | Description |
|---|---|
| `arcane new <name>` | Create a new Arcane project from template. `--structured` starts from a small turn-based game on [`step`](simulation.md) |
| `arcane init` | Initialize an Arcane project in the current directory. Also takes `--structured` |
| `arcane dev [entry.ts]` | Run game with window, hot-reload. MCP on by default (auto-port), `--mcp-port <port>` to specify, `--no-mcp` to disable, `--inspector <port>` for HTTP inspector |
| `arcane test [path]` | Discover and run `*.test.ts` files headless in V8 |
| `arcane mcp [entry.ts]` | Stdio MCP bridge (JSON-RPC over stdin/stdout). Auto-launches `arcane dev` if needed |
| `arcane describe <entry.ts>` | Print text description of game state |
| `arcane inspect <entry.ts> <path>` | Query specific state path |
| `arcane call <entry.ts> <tool> [json] ...` | Send [MCP tools](#the-same-without-a-window) to a game without a window, in one process |
| `arcane catalog [pack-id]` | Browse and select CC0 sprites/sounds in a visual browser UI. Persistent cross-pack cart. `--sounds` for sound packs, `--browser <app>` to choose browser |

### Claude Code Skills

| Skill | Description |
|---|---|
| `/test-all` | Run all 4 test suites (Node, V8, Rust, headless check) and report a unified summary |
| `/phase-complete [N] [name]` | Phase transition checklist: run tests, discover new files, regenerate declarations, update status lines |
| `/api-sync` | Regenerate `arcane.d.ts` from runtime source and check for drift |
| `/release X.Y.Z` | Full release workflow: changelog, version bump, tests, commit, tag, push, crates.io publish, GitHub release |
| `/verify` | Run all tests, regenerate declarations, type-check scaffolded project. The "did I break anything?" button |

### Custom Agents

| Agent | Model | Description |
|---|---|---|
| `arcane-tester` | Sonnet | Runs suites and reports failures. |
| `arcane-api` | Sonnet | Read-only API expert. Answers "how do I...?" questions, recommends patterns, warns about gotchas. |
| `rust-engine` | Inherited | Rust core specialist. deno_core rules, feature gating, render bridge. |
| `ts-runtime` | Inherited | TS runtime specialist. Zero-dependency, dual-runtime, coordinate system. |

## MCP Server

The MCP (Model Context Protocol) server runs alongside `arcane dev` by default. It implements JSON-RPC 2.0 and exposes tools for AI agents to inspect and control a running game.

### Starting the MCP Server

MCP is enabled by default with an auto-assigned port. Use `--mcp-port <port>` to specify a port, or `--no-mcp` to disable.

```bash
arcane dev my-game.ts              # MCP on auto port (written to .arcane/mcp-port)
arcane dev my-game.ts --mcp-port 3001  # MCP on specific port
arcane dev my-game.ts --no-mcp     # Disable MCP
```

For stdio-based MCP (JSON-RPC over stdin/stdout), use the `arcane mcp` bridge:

```bash
arcane mcp my-game.ts              # Auto-discovers or launches dev server
```

The server responds to standard MCP protocol messages: `initialize`, `tools/list`, `tools/call`, and `ping`.

The MCP server, the HTTP inspector and `arcane catalog` listen on 127.0.0.1 only. They answer 403 when the `Host` or `Origin` header names another machine, so web pages cannot use them. Clients may leave out both headers. To reach a game on another machine, use an SSH tunnel.

### Available Tools

Check `tools/list` against the [server definitions](../core/src/agent/mcp.rs) for the running version. Preview and rewind use the [logical snapshot codec](architecture.md#logical-snapshots) to preserve Arcane RNG cursors. Inspector responses are JSON for display. To save resumable state in TypeScript, use `encodeSnapshot(agent.captureSnapshot().state)`.

| Tool | Description | Input |
|---|---|---|
| `get_state` | Get full game state or a nested path | `{ path?: string }` |
| `describe_state` | Human-readable text description of game state | `{ verbosity?: "minimal" \| "normal" \| "detailed" }` |
| `list_actions` | Actions with their arguments, whether each can run now, and why not | *none* |
| `simulate_action` | Preview an action. The game does not change | `{ name, args?, tick?, world?, paths? }` |
| `execute_action` | Run an action, by the rules that a player's input follows | `{ name, args?, tick?, world?, paths? }` |
| `observe` | The last frame: tick, input, last held keys, probes, and the parts of the state you name | `{ paths?, probes? }` |
| `play_frames` | Run frames now with the given keys and mouse, and return each one | `{ steps, capture?, scale?, tick?, world?, paths?, probes? }` |
| `inspect_scene` | Query a specific dot-path in the state tree | `{ path: string }` |
| `capture_snapshot` | Capture a snapshot of registered game state | *none* |
| `rewind` | Restore the snapshot taken at agent registration | *none* |
| `run_tests` | Run the game tests | *none* |
| `get_frame_stats` | Last frame: `fps`, `frame_ms` between frames, `script_ms` in the game script, `draw_calls` | *none* |
| `capture_frame` | Capture a PNG, optionally scaled or cropped, and the observation of the frame it shows | `{ scale?, regionX?, regionY?, regionWidth?, regionHeight? }` |
| `hot_reload` | Trigger a hot-reload of the game script | *none* |

### Example: MCP session

Start a turn-based game on a known port, from the repository root:

```bash
arcane dev demos/roguelike/encounter-visual.ts --mcp-port 4321
```

The server takes one JSON-RPC 2.0 message per HTTP POST. Initialize, then list the tools:

```bash
curl -s localhost:4321 -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}'
curl -s localhost:4321 -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'
```

Ask what can be done, preview one action, then do it:

```bash
curl -s localhost:4321 -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"list_actions"}}'
curl -s localhost:4321 -d '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"simulate_action","arguments":{"name":"move","args":{"direction":"right"},"tick":0,"paths":["game.player.pos","game.entities.enemy_0.pos"]}}}'
curl -s localhost:4321 -d '{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"execute_action","arguments":{"name":"move","args":{"direction":"right"},"tick":0,"paths":["game.player.pos","game.entities.enemy_0.pos"]}}}'
```

The text of the last answer is this JSON:

```json
{
  "status": "committed", "ok": true, "tick": 1, "world": "11bc429dd7c0f9",
  "action": { "type": "move", "direction": "right" },
  "events": [
    { "type": "moved", "who": "hero", "cause": { "action": "move", "index": 0 } },
    { "type": "moved", "who": "skeleton", "cause": { "system": "enemies" } }
  ],
  "changes": [
    { "path": "game.player.pos.x", "before": 2, "after": 3 },
    { "path": "game.entities.enemy_0.pos.x", "before": 9, "after": 8 }
  ],
  "view": { "game.player.pos": { "x": 3, "y": 3 }, "game.entities.enemy_0.pos": { "x": 8, "y": 3 } }
}
```

| `status` | The live game |
|---|---|
| `committed` | Changed. `tick` is the new one |
| `simulated` | Did not change. `events` and `changes` say what would happen |
| `rejected` | Did not change. `code` and `error` say why |

A result never has the whole state. Name the parts you need in `paths`. They come back in `view`, and `changes` then lists only what is below them. Without `paths` this step also lists each tile that came into sight, up to 100 changes. A list whose entries have a text `id` can be searched by it: `game.entities.enemy_0.hp`.

### Ticks and stale actions

A player, a timer or another agent can change the game between two requests. Send the `tick` you decided for, and the action runs only if the game is still there. The same request again, now that the game is at tick 1:

```json
{ "status": "rejected", "ok": false, "code": "stale", "tick": 1, "world": "11bc429dd7c0f9",
  "error": "Stale: this was meant for tick 0, but the game is at tick 1. Nothing was done. Observe again" }
```

- After an undo or rewind the game can come back to the same tick another way. Send `world` too, from `observe` or the last result, to catch that.
- In a demo that does not run on `step`, any frame may change the state. There every frame counts as a tick, and there is no `world`.
- A real-time game moves on 60 times a second, so an action with a `tick` is nearly always stale. Leave it out, or use `play_frames`. There is no pause yet.
- After a timeout (504) the action may still run. With a `tick` it is safe to send it again.

| `code` | Meaning |
|---|---|
| `stale` | The game moved on. Observe again |
| `unknown-action`, `invalid-arguments` | It can never run like this |
| `unavailable` | The rules do not allow it now. `error` is the reason a player gets |
| `error` | A rule, a handler or the game's `commit` threw |

### Example: does the camera stop?

`play_frames` runs frames at once, at 60 per second of game time, and reads no real input. Every frame comes back with its tick, keys, changes and probes. A probe is a function that the game registered to measure something. With `capture`, the last played frame is on the screen and in the answer.

```bash
arcane dev demos/isometric-dungeon/isometric-dungeon.ts --mcp-port 4321
curl -s localhost:4321 -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"play_frames","arguments":{"steps":[{"frames":90}],"probes":[]}}}'
curl -s localhost:4321 -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"play_frames","arguments":{"steps":[{"keys":["d"],"frames":40},{"frames":60}],"probes":["camera"],"capture":true}}}'
```

The camera moves on after D was released, for as long as the last step takes, and then stands still. `lastHeld` ties each position to the key that caused it:

| Frame of the run | `input.keysDown` | `lastHeld` | `probes.camera.x` |
|---|---|---|---|
| 40 | `["d"]` | frame 40, `["d"]` | -318.66 |
| 41 | `[]` | frame 40, `["d"]` | -316.66 |
| 47 | `[]` | frame 40, `["d"]` | -304.66 |
| 53 to 100 | `[]` | frame 40, `["d"]` | -304 |

[camera-stop.test.ts](../demos/isometric-dungeon/camera-stop.test.ts) checks this without a window.

### The same without a window

`arcane call` loads a game headless and sends it the same tools, each followed by its arguments. It prints one line of JSON per tool. Every call starts a new game, so put a whole session into one:

```bash
arcane call demos/roguelike/encounter-visual.ts \
  list_actions \
  simulate_action '{"name":"move","args":{"direction":"right"},"tick":0}' \
  execute_action '{"name":"move","args":{"direction":"right"},"tick":0}' \
  observe '{"paths":["game.player.pos","game.entities.enemy_0"]}'
```

It stops with exit code 1 at the first tool that fails. No frame runs unless `play_frames` asks for it. There is no picture: `capture_frame`, and `play_frames` with `capture`, answer with the code `unsupported` before anything runs.

### Failures

A tool that fails still answers with a result. `isError` is true and the text is JSON with an `error` string:

```bash
curl -s localhost:4321 -d '{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"execute_action","arguments":{"name":"equip","args":"now"}}}'
```

```json
{"jsonrpc":"2.0","result":{"content":[{"type":"text","text":"{\"code\":\"bad-request\",\"error\":\"\\\"args\\\" must be an object\"}"}],"isError":true},"id":7}
```

Other codes are `unsupported`, for something this host or game cannot do, and those of a rejected action. `run_tests` returns its output as plain text. An unknown tool or method, or a message that is not JSON, gets a JSON-RPC `error` instead of a result.

### HTTP inspector

`--inspector <port>` serves the same requests without JSON-RPC:

| Route | Body |
|---|---|
| `GET /state`, `GET /state/<path>` | |
| `GET /describe?verbosity=<level>` | |
| `GET /actions` | |
| `GET /snapshot` | |
| `GET /frame_stats` | |
| `GET /capture?scale=0.5` | |
| `GET /health` | |
| `GET /observe` | |
| `POST /observe`, `POST /action`, `POST /simulate`, `POST /play` | The input of the tool, as above |
| `POST /rewind` | none |
| `POST /hot_reload` | none |

A failed request has a status of 400 or more: 400 for a bad body, 404 for an unknown route or a game without `registerAgent()`, 409 for a stale action, 422 for any other rejected action, 500 for a thrown error, 501 for something this host or game cannot do.

`/capture` answers with the PNG in base64. The headers `X-Arcane-Frame` and `X-Arcane-Tick` say which frame it shows. `/play` with `capture` has it in the field `image`.

### Architecture

```
Agent (Claude Code / HTTP client)
    ↓ JSON-RPC 2.0 over HTTP
MCP Server (core/src/agent/mcp.rs, tiny_http)
    ↓ channel message
Frame callback (cli/src/commands/dev.rs)
    ↓
core/src/agent/dispatch.rs
    ↓ eval_to_string
globalThis.__arcaneAgent (runtime/agent/protocol.ts), request() for the tools with parameters
    ↓ response
Frame callback → channel → MCP Server → HTTP response
```

The MCP server runs on a background thread. Requests are forwarded to the game loop via an MPSC channel and answered before the next frame, so the frame shows what they did. A picture is taken from the frame that its observation describes, and no other request runs in between. [check-agent-window.mjs](../scripts/check-agent-window.mjs) checks this in a real window, with a game that draws its own tick.

### Registering an Agent in Your Game

For the MCP server to work, your game must call `registerAgent()`:

```typescript
import { registerAgent } from "@arcane/runtime/agent";

// A game that runs on step(). The agent gets its actions, arguments and refusals.
registerAgent({ game, world: () => world, commit });

// Any other game.
registerAgent({
  name: "my-game",
  getState: () => gameState,
  setState: (s) => { gameState = s; },
  actions: {
    move: {
      description: "Move the player right by args.dx",
      handler: (s, args) => ({ ...s, player: { ...s.player, x: s.player.x + Number(args.dx ?? 1) } }),
      args: [{ name: "dx", type: "number" }],
    },
  },
  describe: (s) => `Player at ${s.player.x},${s.player.y}`,
  probes: { camera: getCamera },
});
```

`probes` measure what is not in the state. Both forms take them, and so does `game.state()`. They run on every observation and must not change anything.

See [Simulation](simulation.md) for the first form.

## Self-Evolution Process

The agent/CLI/MCP tool set is not static. It evolves as the project matures.

### Review Triggers

Re-evaluate the tooling set when:
1. **Pain point accumulation** — the same manual workflow is repeated 3+ times
2. **Agent failure pattern** — an agent consistently struggles with a task type
3. **New capability** — a new engine feature enables new tooling

### Review Process

At each review:

1. **Audit agents**: Is each one being used? Is it scoped correctly? Too broad = unfocused. Too narrow = overhead.
2. **Audit MCP tools**: Does each tool expose the right granularity? Are there engine capabilities not yet exposed?
3. **Identify gaps**: What tasks are agents doing manually that could be automated?
4. **Act**: Create, retire, or update tools. Document changes.

### Evolution Log

| Change | Reason |
|---|---|
| Initial agent definitions | Project bootstrap |
| Add agent teams guidance | Enable coordinated multi-session development |
| `/sprite` and `/sound` agentic skills | Asset discovery via Asset Palace catalog |
| MCP server, JSON-RPC 2.0 | Live game interaction for AI agents |
| Snapshot-replay, invariants in random play | Determinism testing, automated regression |
| WFC procedural generation with constraints | Code-defined level generation |
| Radiance Cascades GI + advanced lighting | 2D global illumination, emissive surfaces |
| Recorded frames + visual testing assertions | Structured rendering validation for headless tests |
| `arcane-api` conversational agent | "How do I...?" synthesis beyond mechanical `/api` grep |
| `arcane catalog` persistent cart + file selector | Multi-pack selection workflow, sheet file chooser, grid alignment fix |

### Creating New Agents

When a new agent is needed:

1. Define its **domain** — what part of the codebase/problem space it owns
2. Define its **triggers** — when should it be activated
3. Define its **tools** — what tools it has access to
4. Define its **knowledge** — what domain expertise it needs
5. Define its **file scope** — what files it can read/write
6. Add it to `AGENTS.md`
7. Test it on representative tasks before relying on it

### Creating New MCP Tools

When a new MCP tool is needed:

1. Identify the **engine capability** to expose
2. Define the **API** — methods, parameters, return types
3. Implement in the MCP server
4. Test with Claude Code to verify it's usable
5. Document in this file

## Guiding Principles

1. **Agents should match the architecture.** The two-layer design (Rust + TS) maps to two primary agents. Don't fight the architecture.
2. **CLI tools over custom skills.** Prefer `arcane <command>` over slash commands — CLI tools are testable, scriptable, and available outside Claude Code.
3. **MCP tools expose capabilities, not UI.** Tools should be programmatic, composable, and queryable — not wrappers around CLI output parsing.
4. **Retire aggressively.** An unused agent/tool is worse than none — it's noise that slows down context loading.
5. **Dog-food everything.** If building Arcane with these tools is painful, the tools are wrong. The development experience IS the product validation.
