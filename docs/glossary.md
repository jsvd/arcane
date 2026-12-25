# Glossary

Canonical definitions for terms used across Arcane. When a document uses one of these terms, it means exactly what's defined here. If you're unsure what something means, check here first.

Using consistent terminology is critical when both humans and LLMs work on the same codebase. Ambiguity in naming creates ambiguity in thinking.

---

## Architecture

**Engine Core**
The Rust layer. Handles rendering, physics, audio, and platform integration. Agents rarely modify this layer directly.

**Runtime**
The TypeScript layer. Where game logic lives — state management, systems, entities, events, and rendering API calls. This is what agents write.

**Bridge**
The interface between the TypeScript runtime and the Rust engine core. TypeScript issues high-level commands (e.g., "set sprite"); Rust translates them into GPU operations. Game logic never talks to the GPU directly.

**Host**
What runs a game and carries out what it asks for: the native host in a window, or the headless host in tests and tools. The same interface for both. See [Architecture](architecture.md#hosts-runtimehost).

**Headless Mode**
Running on the headless host: Node, `arcane test`, `arcane describe`, `arcane inspect` and `arcane call`. No window, no GPU, no audio. It keeps IDs, the camera, tiles and the last frame, so tests can read them. Physics needs the Rust engine and throws in Node.

**Hosted Mode**
Running on the native host inside `arcane dev`, with full rendering and platform access. `arcane call` uses it for pictures, without a window. The "real" game.

**Pass**
Things drawn together into the window or a render target, in world or in screen space. A frame is an ordered list of passes. A later pass covers an earlier one.

---

## Game Logic

**State (State Tree)**
The single, typed data structure containing all game data. One tree, one source of truth. Plain data, so it can be saved, compared and queried.

**World**
What `step` takes and returns: `{ tick, rng, state }`. Old worlds stay valid, so undo and branching keep them.

**Step**
One logical tick: `step(game, world, actions)` applies the actions, then the systems, then the reactions to their events.

**Diff**
The delta between two states. Records what changed and the before and after values. Made by `computeDiff`.

**Query**
A typed filter over the state tree. Returns matching entities or values. Works identically in headless and hosted mode.

**Event**
Something a rule reports while it runs, with declared fields. Reactions handle it inside the step. Sound and UI read it afterwards.

**Entity**
A game object identified by a unique `EntityId`. Characters, monsters, items, interactables, projectiles — anything that exists in the game world.

**Component**
A typed data bag attached to an entity. Entities are defined by their components (position, health, sprite, inventory, etc.), not by class inheritance.

**Archetype**
A template for creating entities with a predefined set of components. A "goblin" archetype creates entities with health, position, AI, and sprite components.

---

## Rules

**Action**
Something a player or agent can ask for, with typed arguments and an optional reason to refuse it.

**System**
A rule that runs once per tick, after the actions.

**Reaction**
A rule that runs for each event of one type. `after` orders systems and reactions, and IDs decide the rest.

**Modifiable value**
A value that a rule lets others change before it uses it, such as the damage of a hit. The rule asks with `ctx.modify`.

**Modifier**
A pure function that changes one modifiable value. `after` and IDs order them.

**Rule module**
A feature written apart from a game, with its own part of the state and its own rules. `combine` adds modules to a game and returns an ordinary game. See [Modules](simulation.md#modules). Not a JavaScript module.

---

## World

**Scene**
A lifecycle-managed game screen with typed state, enter/exit hooks, and update/render callbacks. See `runtime/scenes/scene.ts`.

**Tilemap**
A grid of tiles defining the visual and physical layout of a level. Supports layers, animated tiles, and auto-tiling. See `runtime/rendering/tilemap.ts`.

**Volume**
Something that takes up space in a level with height: an area, a bottom, a top and a stable ID. Floors, walls and actors are volumes. See [Height and Stacked Surfaces](spatial.md).

**Surface**
The top of a volume. It has the ID of the volume. Several surfaces can lie over the same tile.

**Clearance**
The free height above an area, up to the lowest volume over it. An actor exactly that high fits.

**Spot**
A place for an actor in a level with height: a tile and the surface that its feet are level with. Spots above each other on one tile are different. See [Movement](spatial.md#movement).

**Cutaway**
A view of a level without the parts of roofs and walls that hide an actor. Rules never see it. See [Cutaway](spatial.md#cutaway).

**Level source**
A level as an author writes it: a legend, rooms with maps, blocks, connections, named places and decoration, as plain data. `compileLevel()` checks it and makes the space that rules and drawing share. See [Levels as Data](world-authoring.md#levels-as-data).

---

## Agent Protocol

**Agent Protocol**
The built-in system for AI agent interaction. Includes CLI commands (`arcane describe`, `arcane inspect`, `arcane call`, `arcane understand`, `arcane explain`, `arcane impact`), HTTP inspector, MCP server (JSON-RPC 2.0), text description renderer, and headless execution. See [agent-tooling.md](agent-tooling.md).

**Text Description Renderer**
A renderer that outputs natural language instead of pixels. Describes game state in text so agents can "see" without vision. The primary way agents perceive the game.

**Inspector API**
The HTTP API exposed on localhost during dev mode. Allows querying state, executing actions, rewinding, and simulating.

**Error Snapshot**
An automatic capture of full game state when an error occurs. Includes the state tree, triggering action, stack trace, and text description. Gives agents everything needed to reproduce bugs.

**Hot Reload**
Loading changed TypeScript into the running game. The new code is tried in a second V8 isolate, and the old code goes on if it fails. A game on `step` keeps its world, and other games start over. The window and the GPU context stay. See [Hot Reload](testing-hot-reload.md).

---

## Rendering

**Geometry Pipeline**
GPU pipeline for colored shapes (triangles, lines, polygons) interleaved with sprites by layer. Used by `drawCircle()`, `drawTriangle()`, `drawPolygon()`, etc. See `core/src/renderer/geometry.rs`.

**Screen Space**
Coordinates in screen pixels (for HUD elements) rather than world units. Controlled via `screenSpace: true` in sprite options. Screen-space items ignore the camera, lighting and GI, and draw on top of the whole world. See [Rendering Philosophy](rendering-philosophy.md#screen-space-vs-world-space).

**MSDF Text**
Multi-channel Signed Distance Field text rendering. Stores glyph outlines as distance fields in an atlas texture, enabling resolution-independent crisp text with GPU-accelerated outline, shadow, and glow effects via a specialized fragment shader.

**Radiance Cascades**
A 2D global illumination algorithm. Propagates light through the scene in a multi-pass compute shader, allowing emissive surfaces to cast colored light and occluders to cast soft shadows. See `core/src/renderer/radiance.rs`.

**Global Illumination (GI)**
Lighting computed by casting rays from every part of the scene to its emissive surfaces. In Arcane, implemented via Radiance Cascades as a GPU compute pipeline. It has no bounced light. Controlled via `enableGlobalIllumination()` and `setGIQuality()`. See [Architecture](architecture.md#global-illumination--radiance-cascades) for the passes and limits.

**Emissive**
A rectangle that emits light into the GI system. Added every frame with `addEmissive()`, separately from any sprite.

**Mask**
An area that limits what is drawn, made with `withMask()`. It lasts for one frame and can be inverted or nested. See [Architecture](architecture.md#masks-and-depth).

**Material**
A normal map, an emissive map or both, made with `createMaterial()` and shared by any number of sprites with `materialId`. Its emission shows on the sprite and does not light the scene, unlike an emissive. See [Architecture](architecture.md#materials).

**Occluder**
A rectangle that blocks light in the GI system. Added every frame with `addOccluder()`, separately from any sprite.

**Post-Processing**
GPU effects applied after the scene renders: bloom, blur, vignette, CRT scanlines. Managed via `addPostProcessEffect()` / `setEffectParam()`. Each effect is a separate pass on an offscreen render target.

---

## Procedural Generation

**Wave Function Collapse (WFC)**
A constraint-based procedural generation algorithm. Starts with every tile in superposition (all options possible), then iteratively collapses tiles to single values while propagating adjacency constraints. Used for dungeon/level generation. See `runtime/procgen/collapse.ts`.

**Constraint** (in WFC context)
A rule that the generated output must satisfy. Built-in constraints: `reachability` (all floor tiles connected), `exactCount` / `minCount` / `maxCount` (tile frequency), `border` (forced edge tiles). See `runtime/procgen/constraints.ts`.

---

## Testing

**Invariant**
A promise that must hold in every state or for every step of a game, with a stable ID and a revision. Declared in `defineGame`. See [Simulation](simulation.md#invariants).

**Random Play**
Playing a game with random legal actions from a seed to find a broken invariant. `checkRandomPlay()` shortens a failing game. See `runtime/testing/random-play.ts`.

**Policy**
A scripted player with an ID and a version. It chooses the next actions from the state. See `runtime/testing/corpus.ts`.

**Corpus**
Many games, one for each policy and seed. `playCorpus()` plays it, and `compareCorpora()` compares two versions of a game on the same seeds. See [comparing versions](simulation.md#comparing-versions-of-a-game).

**Dead End**
A state from which the goal can no longer be reached, although the game goes on. Also called a softlock. `checkReachableStates()` finds a shortest way into one. See [every reachable state](simulation.md#every-reachable-state).

**Frontier**
The states that a search found but did not fully try. A search with an empty frontier has seen everything.

**Verdict**
What a check says about a promise: `proved`, `passed-within-bounds`, `failed`, `not-applicable` or `unknown`. See [what a verdict means](simulation.md#what-a-verdict-means) and [what a check shows](verification.md).

**Tick**
One call of `step`, and the unit of time in a game's rules. A real-time game runs a fixed number of them per second, whatever the frame rate. See [fixed ticks](simulation.md#fixed-ticks).

**Recording**
How a game started and the actions of each tick, as plain data. `replay()` plays it through `step` and reports the first tick that differs. See [recordings](simulation.md#recordings).

**Manifest**
What a game consists of and which rules were seen to read and write each field, as plain data for tools. Made by `describeGame()`. Observed entries cover the listed runs only. See [manifest](simulation.md#manifest).

**Checkpoint**
A whole world kept in a recording, or a named world in a session.

**Snapshot Testing**
Capturing a physics world's full state (bodies, positions, velocities) at a point in time for comparison.

---

## Tooling

**Agent** (in tooling context)
A specialized Claude Code sub-agent with a defined domain, file scope, and knowledge set. Different from "game entity agent" or "AI agent" in the general sense. See [agent-tooling.md](agent-tooling.md).

**Skill**
A repeatable workflow invoked as a slash command (`/verify`, `/release`). Encodes a process, not a single command.

**MCP Tool**
A Model Context Protocol tool that gives Claude Code programmatic access to engine functionality (state inspection, test execution, etc.). Arcane's MCP server (`core/src/agent/mcp.rs`) serves its [tools](agent-tooling.md#available-tools) with JSON-RPC 2.0 over HTTP, and `arcane mcp` passes them on over stdin and stdout.

---

## Infrastructure

**Phase**
A stage in the [roadmap](roadmap.md). Each phase has deliverables and success criteria. Tooling is reviewed at phase transitions.

**Acceptance Criteria**
Specific, testable conditions that must be true for work to be considered done. Written before implementation.

**Definition of Done**
The five conditions: it works, it's tested, it's consistent, it's documented, it's reviewed.

**The Three Laws**
The priority-ordered principles from [engineering-philosophy.md](engineering-philosophy.md): correct, then clear, then minimal.

---

## Conventions

When introducing a new term to the codebase:
1. Define it here first
2. Use it consistently across all documents and code
3. If an existing term covers the concept, use the existing term
4. If two terms seem synonymous, pick one and alias the other here with a redirect

When a term is ambiguous in context (e.g., "agent" could mean AI coding agent, game entity AI, or Claude Code sub-agent), qualify it: "coding agent," "entity AI," "tooling agent."
