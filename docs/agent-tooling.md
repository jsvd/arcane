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
| `arcane understand` | [Outline the rules](#questions-about-the-rules): actions, systems, events, invariants and who uses each field |
| `arcane explain <field>` | Which rules changed a field in a tick, and why. `--writers` lists all that were seen to write it |
| `arcane impact <target>` | What a change of a field, rule or event can reach, and which tests to run first |
| `arcane call <entry.ts> <tool> [json] ...` | Send [MCP tools](#the-same-without-a-window) to a game without a window, in one process |
| `arcane catalog [pack-id]` | Browse and select CC0 sprites/sounds in a visual browser UI. Persistent cross-pack cart. `--sounds` for sound packs, `--browser <app>` to choose browser |

### Claude Code Skills

| Skill | Description |
|---|---|
| `/test-all` | Run the tests in Node, embedded V8 and Rust, the type check, host parity and the headless build, and report what passed, failed or was skipped |
| `/phase-complete [M4]` | Compare a milestone's exit criteria with evidence, run the checks, and prepare the update of [#4](https://github.com/jsvd/arcane/issues/4) |
| `/api-sync` | Regenerate `templates/default/types/*.d.ts` from runtime source and check for drift |
| `/release X.Y.Z` | Follow the [publishing guide](publishing-guide.md): version, notes, preflight and pull request, then after approval the tag, crates.io and GitHub release |
| `/ci-check` | What CI found for a commit, and the first cause of each failure |
| `/verify` | Run the checks of CI with `scripts/verify.mjs`. The "did I break anything?" button |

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
| `understand` | [Outline the rules](#questions-about-the-rules) | `{ paths?, limit?, text? }` |
| `explain` | Why a field changed in a tick, with the frames that ended with it. Or its known writers | `{ field, tick?, run?, writers?, paths?, limit?, text? }` |
| `impact` | What a change can reach, and which tests to run first | `{ target, paths?, limit?, text? }` |
| `compare_branches` | [Play two sets of rules](#comparing-rules-in-a-running-game) from the same tick, on the side | `{ branches, tick?, inputs?, refused?, policy?, field?, manifests?, limit?, text? }` |
| `resume_branch` | Make one of them the live game | `{ branch, tick? }` |
| `discard_branches` | Go back to the game from before | *none* |
| `inspect_scene` | Query a specific dot-path in the state tree | `{ path: string }` |
| `capture_snapshot` | Capture a snapshot of registered game state | *none* |
| `rewind` | Restore the snapshot taken at agent registration | *none* |
| `run_tests` | Run the game tests | *none* |
| `get_frame_stats` | Last frame: `fps`, `frame_ms` between frames, `script_ms` in the game script, `draw_calls`. Also `textures` on the GPU, the `revision` of the code and `paused` | *none* |
| `capture_frame` | Capture a PNG, optionally scaled or cropped, and the observation of the frame it shows | `{ scale?, regionX?, regionY?, regionWidth?, regionHeight? }` |
| `hot_reload` | Load the changed code now, and wait for the result. See [Hot Reload](testing-hot-reload.md) | `{ revision?, state?: "keep" \| "reset" }` |
| `pause`, `resume` | Stop calling the game's frames, and go on. See [Pause](testing-hot-reload.md#pause) | *none* |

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
- A real-time game moves on 60 times a second, so an action with a `tick` is nearly always stale. Leave it out, use `play_frames`, or call `pause` first.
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

### Questions about the rules

Three questions about a game that runs on [`step`](simulation.md). The commands and the MCP tools of the same name give the same answers. Nothing in the game changes, whatever you ask.

```bash
arcane understand                          # the game in src/visual.ts. Use --entry for another file
arcane explain hero.hp --writers           # who was seen to write the field
arcane explain hero.hp --run win --tick 6  # why it changed in one tick of a recorded run
arcane impact hero.hp                      # what a change can reach, and which tests to run first
```

From this repository, with the [encounter](../demos/roguelike/README.md):

```
$ arcane explain game.player.hp --run damage --path game.player --entry demos/roguelike/encounter-visual.ts
state.game.player.hp at tick 6 of run damage: 20 -> 16, attribution complete
  20 -> 16  system:enemies  encounter.ts:111
    read state.game.player.hp = 20  encounter.ts:40
    read state.game.player.pos.x = 5  roguelike.ts:238
    read state.game.player.pos.y = 3  roguelike.ts:239
    took whole, so it may use anything in: state.game.player
Frames: unknown
Unknown:
  Run "damage" is a recording, and frames are only known for the live game
```

Text is the default of the commands. `--json` gives what the MCP tools give: plain data with a `format` and a `version`. The tools give the text with `"text": true`.

| `format`, all version 1 | From | Holds |
|---|---|---|
| `arcane.overview` | `understand` | The [manifest](simulation.md#manifest) in short |
| `arcane.explanation` | `explain` | An [explanation](simulation.md#why-a-field-changed), and `frames` |
| `arcane.writers` | `explain` with `writers` | Rules, their lines, runs and tests, and what each one read |
| `arcane.impact` | `impact` | `producers`, `consumers`, `invariants`, `events`, `fields`, `possible`, `cycles` and `tests` |

**Give the game something to answer from.** Without `recording`, nothing is known about the live game. Without `evidence`, who reads and writes a field is unknown. Both are functions, called when somebody asks.

```typescript
registerAgent({
  game, world: () => recorder.world, commit,
  recording: () => recorder.recording(),      // the live game so far
  evidence: () => ({                          // the same as the options of describeGame()
    runs: { win: { recording: winningRun(), test: "game.test.ts" } },
    views: { status: statusText },
  }),
});
```

**Names.** A field is written as for `inspect`, `enemies.goblin.hp`, or as in a manifest, `state.enemies[0].hp`. One that starts with `state` is always read the second way. A target of `impact` is a field, or a rule or event such as `system:enemies` or `event:damage`. The part before the colon can be left out if only one thing has the name. Otherwise the answer is the code `ambiguous`, with the choices.

**Impact.** The search goes from a field to what reads it, from a rule to what it writes and emits, from an event to its reactions, and from a guard to its action. `distance` counts the rules on the shortest way, so what matters most comes first. Each thing is listed once, and loops end. It follows rules, not values: a rule that reads one field and writes another connects the two, even if they have nothing to do with each other.

**What an answer leaves out, it says.**

- `unknown` says what cannot be told, such as rules that never ran. An empty list of writers or readers comes with a warning, because a run that was not recorded may show more.
- `possible` lists rules that took the object around a field as a whole, as `{ ...state }` does. Whether they use the field is unknown, and nothing behind them is followed. In reads this is `whole`.
- `more` counts what a `limit` cut from each list. The default is 20.
- With `paths`, only those fields are listed or followed, and `unknown` says so.
- `tests.selection` is always `"approximate"`. Only tests that `evidence` names are known, and nobody checks that a named test plays its run. **A test that is not listed is not safe to skip.** Run the listed ones first, and all of them before you finish.
- Code outside the rules is only known as far as `views` goes. The screen can use an event, and no answer shows it.

**Frames.** `frames: { first, last }` are the frames that ended with this tick's world, counted as in `observe`. `hidden` marks those that `play_frames` ran without a picture. It does not show that the game drew the field. Frames are found by comparing worlds, so another past with the same tick is not mixed in. They are known for the last 600 worlds since `registerAgent()`. A tick that passed inside a frame has none.

**Cost.** `explain` plays the recording again up to the tick, and all of it when no tick is given. The game waits meanwhile. In a long session, record with `checkpointEvery` and name the tick. The manifest is made once, at the first question that needs it.

An answer refers to the rules as they are loaded now. If a recorded run plays differently with them, that is an error and not a guess. Record the run again.

[explain-benchmark.md](audits/explain-benchmark.md) is the plan for measuring whether this helps an agent. It has not been run.

### Comparing rules in a running game

A game on `step` can offer other rules. An agent compares them from any tick of the live game, and a person or the agent then plays on in either branch. What a comparison holds is in [Simulation](simulation.md#two-sets-of-rules-from-one-tick).

```bash
arcane call demos/roguelike/encounter-visual.ts \
  execute_action '{"name":"equip"}' execute_action '{"name":"focus"}' \
  compare_branches '{"branches":["unchanged",{"rules":"retreat","options":{"retreatBelow":4}}],"policy":"fighter","field":"game.player.hp","text":true}' \
  resume_branch '{"branch":"retreat"}' \
  execute_action '{"name":"move","args":{"direction":"right"}}' \
  discard_branches
```

- Both start at `tick`, by default the live one. The inputs are what the live game did after that tick, or `inputs`, or the choices of a `policy`.
- `resume_branch` starts at the first tick that differs, unless you name one. Keys and `execute_action` then play that branch, by its rules. Call it again for the other branch, or to start the same one anew.
- **The game from before waits.** `discard_branches` goes back to it, with the same world and recording. If steps of a branch went into it because of a wrong `commit`, they are taken back and it says so.
- **Its save files are safe.** While a branch is live, `createFileStorage()` refuses to write and remove.
- **A reload is refused** while a branch is live, because new code could not get the game that waits. Discard, then call `hot_reload`.
- `manifests` adds the two files that another process can play again.

**Pictures of the same tick.** Resume each branch at the tick and call `capture_frame`. Its answer has the `tick` and the `world`. [check-branches.mjs](../scripts/check-branches.mjs) does this for five turns, plays on with keys, and checks that the run and its save file are as they were: `node scripts/check-branches.mjs <folder>` keeps the pictures.

Create the session once and give it to every `registerAgent`:

```typescript
let branch: LiveBranch<typeof encounter> | null = null;
const live = () => branch ?? main;                    // main: { game: encounter, recorder }
const branches = createBranchSession<typeof encounter>({
  rules: { make: encounterWith, sets: { unchanged: {}, retreat: { retreatBelow: 3 } } },
  policies: [fighter],
  live,
  show(next) { branch = next; register(); },          // null: back to main
});
function register() {
  registerAgent({
    game: live().game, world: () => live().recorder.world, branches,
    commit: (result) => live().recorder.record(result),
    recording: () => live().recorder.recording(),
  });
}
```

Keys can call `branches.compare()`, `resume()` and `discard()` too. In the [encounter viewer](../demos/roguelike/encounter-visual.ts), C compares, 1 and 2 take over a branch, and X discards.

### Failures

A tool that fails still answers with a result. `isError` is true and the text is JSON with an `error` string:

```bash
curl -s localhost:4321 -d '{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"execute_action","arguments":{"name":"equip","args":"now"}}}'
```

```json
{"jsonrpc":"2.0","result":{"content":[{"type":"text","text":"{\"code\":\"bad-request\",\"error\":\"\\\"args\\\" must be an object\"}"}],"isError":true},"id":7}
```

Other codes are `refused`, for a comparison or branch that cannot be, `unsupported`, for something this host or game cannot do, `not-found` and `ambiguous` for a target of `impact`, and those of a rejected action. `run_tests` returns its output as plain text. An unknown tool or method, or a message that is not JSON, gets a JSON-RPC `error` instead of a result.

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
| `POST /hot_reload` | The input of the tool, or none |
| `POST /pause`, `POST /resume` | none |

A failed request has a status of 400 or more: 400 for a bad body, 404 for an unknown route or a game without `registerAgent()`, 409 for a stale action or reload, 422 for any other rejected action and for refused code, 500 for a thrown error, 501 for something this host or game cannot do.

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
| `understand`, `explain`, `impact` | Finding a writer and what a change reaches took a search of the source |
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
