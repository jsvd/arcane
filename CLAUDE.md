# Arcane — Agent Instructions

## What This Is

Arcane is a code-first, test-native, agent-native 2D game engine. Rust core for performance, TypeScript scripting for game logic.

Follow [AGENTS.md](AGENTS.md) for issue selection, verification and handoff. [Issue #4](https://github.com/jsvd/arcane/issues/4) sets the current focus. Use this file for the code map and engineering conventions.

## Repository Structure

```
arcane/
├── README.md                      — Vision, elevator pitch, quick overview
├── AGENTS.md                     — Engine contributor workflow
├── ROADMAP.md                    — Milestones and exit criteria
├── CLAUDE.md                      — You are here
├── CONTRIBUTING.md                — How to contribute (humans and agents)
├── LICENSE                        — Apache 2.0
├── Cargo.toml                     — Workspace root (core + cli)
├── .github/workflows/ci.yml      — CI: Node tests, Rust tests, GPU tests, V8 tests
├── docs/
│   ├── engineering-philosophy.md  — The Three Laws, development principles, code personality
│   ├── api-design.md              — LLM-friendly API rules, error design, naming
│   ├── glossary.md                — Canonical definitions for all terms
│   ├── architecture.md            — Two-layer design (Rust + TypeScript)
│   ├── simulation.md              — defineGame() and step(): guarantees, order, limits
│   ├── spatial.md                 — Height, stacked surfaces, intervals, ties, movement, projection
│   ├── world-authoring.md         — Code-defined scenes, levels as data, tilemaps
│   ├── agent-tooling.md           — Claude Code agents, skills, MCP tools
│   ├── audits/                    — Measured reviews behind architecture decisions
│   ├── development-workflow.md    — Parallel dev, model selection, worktrees
│   ├── roadmap.md                 — Historical phase archive
│   ├── technical-decisions.md     — ADR-style decision log
│   ├── save-migrations.md         — Save versions, writing a migration, replays and saves
│   ├── reviewing-promises.md      — What CI flags when a promise gets weaker, and how to accept a change
│   ├── verification.md            — Which evidence supports which claim, and how to report it
│   ├── documentation-refresh.md   — Checklist for auditing and refreshing all docs
│   ├── publishing-guide.md        — crates.io release process and checklist
│   ├── testing-hot-reload.md      — What a hot reload keeps, refused code, revisions, pause, hangs
│   └── rendering-philosophy.md    — Rendering UX design principles and layer conventions
├── core/                          — arcane-core lib crate
│   ├── Cargo.toml                 — Feature-gated: `renderer` (default on)
│   ├── src/
│   │   ├── lib.rs
│   │   ├── scripting/
│   │   │   ├── mod.rs             — Public API: TsModuleLoader, ArcaneRuntime, run_test_file
│   │   │   ├── module_loader.rs   — TsModuleLoader: TS transpilation via deno_ast
│   │   │   ├── runtime.rs         — ArcaneRuntime: V8 + module loader + crypto polyfill
│   │   │   ├── watchdog.rs        — Stops scripts that run too long
│   │   │   ├── test_runner.rs     — V8 test runner with #[op2] result reporting
│   │   │   ├── frame_ops.rs       — #[op2] ops: frame input, camera, lights, passes of packed draws
│   │   │   ├── render_ops.rs      — #[op2] ops: assets, audio, save files. The bridge to the renderer
│   │   │   ├── save_files.rs    — Save files behind the op_*_file ops: key check, atomic write
│   │   │   └── physics_ops.rs    — #[op2] ops: physics world, bodies, constraints, queries (NOT feature-gated)
│   │   ├── physics/               — Homebrew rigid body physics (NOT feature-gated)
│   │   │   ├── mod.rs             — Module declarations
│   │   │   ├── types.rs           — RigidBody, Shape, Material, Contact, Constraint
│   │   │   ├── integrate.rs       — Semi-implicit Euler integration
│   │   │   ├── broadphase.rs      — Spatial hash grid
│   │   │   ├── narrowphase.rs     — SAT collision detection (all shape pairs)
│   │   │   ├── resolve.rs         — Sequential impulse solver
│   │   │   ├── constraints.rs     — Distance + revolute joint solving
│   │   │   ├── sleep.rs           — Sleep system (velocity threshold + timer)
│   │   │   └── world.rs           — PhysicsWorld: fixed timestep, body storage, queries, raycast
│   │   ├── renderer/              — [feature = "renderer"]
│   │   │   ├── mod.rs             — Renderer: owns GPU, sprite pipeline, textures, lighting
│   │   │   ├── gpu.rs             — GpuContext: wgpu device/surface/pipeline setup
│   │   │   ├── frame.rs           — Frame, Pass: what one frame shows
│   │   │   ├── requests.rs        — Request: textures, shaders, effects and targets to create or free
│   │   │   ├── scene.rs           — Scene: draws passes in order: targets, world, GI, then screen space
│   │   │   ├── depth_stencil.rs   — Masks and depth: the attachment, stencil states, ranks of depths
│   │   │   ├── sprite.rs          — SpritePipeline: instanced quad rendering + lighting
│   │   │   ├── material.rs        — Materials: pipelines and bindings of sprites with normal and emissive maps
│   │   │   ├── texture.rs         — TextureStore: handle-based texture loading + raw upload
│   │   │   ├── camera.rs          — Camera2D: position, zoom, view/proj matrix
│   │   │   ├── lighting.rs        — LightingState, PointLight, LightingUniform for GPU
│   │   │   ├── msdf.rs              — Built-in MSDF font atlas and text shader
│   │   │   ├── radiance.rs          — Radiance Cascades 2D GI compute pipeline
│   │   │   ├── shader.rs            — ShaderStore: custom WGSL fragment shaders, 16 vec4 uniforms
│   │   │   ├── postprocess.rs       — PostProcessPipeline: offscreen targets, bloom/blur/vignette/CRT
│   │   │   ├── geometry.rs          — GeometryBatch: colored geometry GPU pipeline (triangles, lines)
│   │   │   ├── font.rs            — CP437 8×8 bitmap font data, generate_builtin_font()
│   │   │   └── shaders/
│   │   │       ├── sprite.wgsl    — Instanced sprite shader with lighting (3 bind groups)
│   │   │       ├── material.wgsl  — The same with normal maps and emission (4 bind groups)
│   │   │       ├── radiance.wgsl    — GI compute shader (3-pass)
│   │   │       ├── geom.wgsl        — Geometry vertex+color shader
│   │   │       └── msdf.wgsl        — MSDF distance field text fragment shader
│   │   ├── platform/              — [feature = "renderer"]
│   │   │   ├── mod.rs             — Platform public API
│   │   │   ├── window.rs          — winit ApplicationHandler + event loop
│   │   │   └── input.rs           — Keyboard/mouse state tracking
│   │   └── agent/                 — [feature = "renderer"]
│   │       ├── mod.rs             — InspectorRequest/Response types, channel types
│   │       ├── inspector.rs       — tiny_http HTTP server on background thread
│   │       └── local_http.rs      — Loopback-only listener shared by inspector, MCP and catalog
│   │   └── audio/                 — [feature = "renderer"]
│   │       └── mod.rs             — AudioCommand, audio_channel(), start_audio_thread() (rodio)
│   └── tests/                     — Rust integration tests
├── catalog/                       — Asset catalog data + browser UI
│   ├── catalog.json               — Pack metadata (id, tileSize, spacing, tags, downloadUrl)
│   ├── html/                      — Browser templates (browse, sheet, gallery, sounds)
│   └── sounds/kenney/             — Sound pack JSON definitions
├── cli/                           — arcane-engine bin crate
│   ├── Cargo.toml
│   └── src/
│       ├── main.rs                — clap CLI entrypoint
│       └── commands/
│           ├── mod.rs
│           ├── test.rs            — `arcane test` — discovers & runs *.test.ts in V8
│           ├── dev.rs             — `arcane dev` — window + game loop + inspector + audio
│           ├── reload.rs          — The running game and its code: tries new code, revisions
│           ├── describe.rs        — `arcane describe` — text description of game state
│           ├── inspect.rs         — `arcane inspect` — query specific state paths
│           ├── call.rs            — `arcane call` — MCP tools without a window
│           ├── ask.rs             — `arcane understand`, `explain`, `impact` — questions about the rules
│           ├── check.rs           — `arcane check` — fast type-check
│           └── catalog.rs         — `arcane catalog` — visual asset browser with persistent cart
├── runtime/
│   ├── host/                      — The only code that talks to Rust: see docs/architecture.md
│   │   ├── types.ts               — Host, FrameInput, FrameOutput, Pass, Asset
│   │   ├── index.ts               — host: native or headless, chosen when the engine loads. requirePhysics()
│   │   ├── frame.ts               — The frame being built: drawPass(), draft, frameInput(), submitFrame()
│   │   ├── native.ts              — createNativeHost(): the interface on Rust ops
│   │   ├── native-physics.ts      — Physics on Rust ops
│   │   ├── headless.ts            — createHeadlessHost(): keeps IDs, saves and the last frame
│   │   └── physics.ts             — Physics interface
│   ├── testing/
│   │   ├── harness.ts             — Universal test harness (Node + V8)
│   │   ├── frames.ts              — recordFrame(), playFrame(), assertSpriteDrawn(), assertTextDrawn()
│   │   ├── failure.ts             — Saved failures: createFailure(), replayFailure(), updateFailure()
│   │   ├── tas.ts                 — createTASSession(): tick by tick play, branches, goal search
│   │   ├── search.ts              — Breadth-first search over distinct states, shared by tas.ts and explore.ts
│   │   ├── explore.ts             — checkReachableStates(): invariants, goals and dead ends over every state
│   │   ├── corpus.ts              — playCorpus(), recordGame(), mergeCorpora(): policies on many seeds
│   │   ├── corpus-summary.ts      — summarizeCorpus(), compareCorpora() and their text
│   │   ├── branches.ts            — compareBranches(): two sets of rules from one tick, manifests, resumeBranch()
│   │   ├── branches-text.ts       — A comparison as short text
│   │   ├── estimate.ts            — Rates and means with 95% intervals
│   │   ├── random-play.ts         — checkRandomPlay(), checkExample(): invariants in random games, shrinking
│   │   ├── report.ts              — Verification reports and verdicts, assertPassed()
│   │   ├── version.ts             — ENGINE_VERSION, for reports
│   │   └── index.ts               — Testing barrel export
│   ├── procgen/
│   │   ├── types.ts               — TileId, WFCOptions, Constraint, WFCResult
│   │   ├── wfc.ts                 — Wave Function Collapse algorithm
│   │   ├── constraints.ts         — reachability, exactCount, minCount, maxCount, border
│   │   ├── validate.ts            — validateLevel, generateAndTest
│   │   ├── regenerate.ts          — regenerate(): replace a bad level within a limit, for any generator
│   │   └── index.ts               — Barrel export
│   ├── sim/                       — The rule core: see docs/simulation.md
│   │   ├── types.ts               — SimGame, World, StepResult, ActionOf, EventOf, RuleContext
│   │   ├── game.ts                — defineGame() checks and orders rules, createWorld()
│   │   ├── step.ts                — step(): actions, systems, reactions, events
│   │   ├── invariants.ts          — checked(), the engine's own invariants
│   │   ├── candidates.ts          — Actions worth trying in a state, legalActions()
│   │   ├── values.ts              — Argument checks, state freezing
│   │   ├── manifest.ts            — describeGame(): rules, events, readers and writers as plain data
│   │   ├── manifest-schema.ts     — parseManifest()
│   │   ├── manifest-problems.ts   — Undeclared order, event cycles, unknown paths
│   │   ├── observe.ts             — Which fields a rule reads and writes while it runs
│   │   ├── source.ts              — Lines of rules, from error stacks
│   │   ├── ticker.ts              — createTicker(): frame time into fixed ticks
│   │   ├── recording.ts           — createRecorder(), replay(), encodeRecording(), decodeRecording()
│   │   ├── seek.ts                — seek(), fork(): any tick of a recording, branches with a lineage
│   │   ├── compare.ts             — World hashes, first difference between two worlds
│   │   ├── trace.ts               — createTracer(), explainChange(), staleRules(): which rule changed a field
│   │   ├── trig.ts                — sin() and cos() that are the same in every host
│   │   ├── rule-scope.ts          — Refuses device, physics and effect calls inside rules
│   │   └── index.ts               — Barrel export
│   ├── state/
│   │   ├── types.ts               — EntityId, Vec2, DeepReadonly
│   │   ├── error.ts               — ArcaneError, createError()
│   │   ├── prng.ts                — PRNGState, seed(), rollDice(), xoshiro128**
│   │   ├── diff.ts                — Diff, computeDiff()
│   │   ├── query.ts               — query(), get(), has(), filter combinators
│   │   └── index.ts               — Public API barrel export
│   ├── physics/
│   │   ├── aabb.ts                — AABB type, aabbOverlap(), circleAABBOverlap/Resolve()
│   │   ├── types.ts               — BodyId, BodyDef, ShapeDef, MaterialDef, BodyState, Contact, RayHit
│   │   ├── world.ts               — createPhysicsWorld(), stepPhysics(), destroyPhysicsWorld()
│   │   ├── body.ts                — createBody(), destroyBody(), getBodyState(), setBodyVelocity(), applyForce/Impulse()
│   │   ├── constraints.ts         — createDistanceJoint(), createRevoluteJoint(), removeConstraint()
│   │   ├── query.ts               — queryAABB(), raycast(), getContacts()
│   │   └── index.ts               — Barrel export (aabb helpers + physics engine API)
│   ├── assets/                    — Build time only: *.assets.json into checked sheets and a module. Games never import it
│   ├── rendering/
│   │   ├── types.ts               — TextureId, SpriteOptions, CameraState, TilemapId
│   │   ├── atlas.ts               — SpriteAtlas: loadAtlasFromDef(), UV normalization, tag queries
│   │   ├── sprites.ts             — drawSprite() (unified: color, parallax, tiling), clearSprites()
│   │   ├── mask.ts                — withMask(): limit draws to an area
│   │   ├── camera.ts              — setCamera(), getCamera(), followTarget(), followTargetSmooth(), setCameraBounds(), setCameraDeadzone(), zoomTo(), zoomToPoint()
│   │   ├── autotile.ts            — 4-bit/8-bit bitmask auto-tiling
│   │   ├── animation-fsm.ts       — Animation state machine (states, transitions, blending)
│   │   ├── input.ts               — isKeyDown(), isKeyPressed(), getMousePosition()
│   │   ├── tilemap.ts             — createTilemap(), setTile(), getTile(), drawTilemap()
│   │   ├── lighting.ts            — setAmbientLight(), addPointLight(), clearLights()
│   │   ├── texture.ts             — loadTexture(), createSolidTexture(), preloadAssets(), isTextureLoaded(), getLoadingProgress()
│   │   ├── material.ts            — createMaterial(): normal and emissive maps for sprites
│   │   ├── loop.ts                — onFrame(), getDeltaTime()
│   │   ├── text.ts                — drawText(), measureText(), loadFont(), getDefaultFont(), MSDF font support, wrapText(), drawTextWrapped(), drawTextAligned()
│   │   ├── animation.ts           — createAnimation(), updateAnimation(), drawAnimatedSprite()
│   │   ├── audio.ts               — loadSound(), playSound(), playMusic(), stopSound(), setVolume(), instance-based playback, spatial audio, bus mixing, crossfade, pooling
│   │   ├── shader.ts              — createShaderFromSource(), setShaderParam(), createShader(), setShaderUniform(), getShaderUniformNames()
│   │   ├── effects.ts             — 8 effect presets: outline, flash, dissolve, pixelate, hologram, water, glow, grayscale
│   │   └── index.ts               — Barrel export
│   ├── ui/
│   │   ├── types.ts               — Color, RectOptions, PanelOptions, BarOptions, LabelOptions
│   │   ├── primitives.ts          — drawRect(), drawPanel(), drawBar(), drawLabel()
│   │   ├── shapes.ts              — drawCircle(), drawEllipse(), drawRing(), drawLine(), drawTriangle(), drawArc(), drawSector(), drawCapsule(), drawPolygon()
│   │   ├── button.ts              — createButton(), updateButton(), drawButton()
│   │   ├── toggle.ts              — createCheckbox(), createRadioGroup(), updateCheckbox(), updateRadioGroup()
│   │   ├── slider.ts              — createSlider(), updateSlider(), drawSlider()
│   │   ├── text-input.ts          — createTextInput(), updateTextInput(), drawTextInput()
│   │   ├── layout.ts              — verticalStack(), horizontalRow(), anchorTo()
│   │   ├── focus.ts               — createFocusManager(), updateFocus(), tab navigation
│   │   └── index.ts               — Barrel export
│   ├── spatial/                   — Stacked surfaces: see docs/spatial.md
│   │   ├── types.ts               — TILE_UNITS, Area, Volume, Connection, Space, Point3, IsoView
│   │   ├── query.ts               — surfaceBelow(), occupants(), clearance(), supports()
│   │   ├── movement.ts            — Spot, Mover, stepProblem(), legalSteps(), findSpacePath()
│   │   ├── trace.ts               — traceSegment(): exact hits of a line, in order
│   │   ├── line.ts                — checkLine(): what stops sight or a projectile, lineOverlay()
│   │   ├── iso-view.ts            — spaceToPixels(), pixelsToSpace(), pickSurfaces()
│   │   ├── iso-stack.ts           — drawOrder(), tileParts(), cutaway(), pickSpots(): drawing and clicking stacked floors
│   │   ├── space.ts               — tileArea(), spaceProblems()
│   │   ├── level-types.ts         — LevelSource, Level, LevelProblem: levels as data
│   │   ├── level.ts               — compileLevel(), levelProblems(): see docs/world-authoring.md
│   │   ├── decoration.ts          — Seeded decoration that rules never see
│   │   └── index.ts               — Barrel export
│   ├── pathfinding/
│   │   ├── types.ts               — PathGrid, PathOptions, PathResult, SearchResult
│   │   ├── astar.ts               — findPath() on square grids
│   │   ├── hex.ts                 — findHexPath(), hexReachable()
│   │   ├── search.ts              — The A* search that all paths share
│   │   └── index.ts               — Barrel export
│   ├── scenes/
│   │   ├── types.ts               — SceneContext, SceneDef, SceneInstance, TransitionConfig
│   │   ├── scene.ts               — createScene(), pushScene(), popScene(), replaceScene(), startSceneManager()
│   │   └── index.ts               — Barrel export
│   ├── persistence/
│   │   ├── types.ts               — SaveStore, SaveResult, LoadResult, Migration, StorageBackend
│   │   ├── storage.ts             — createMemoryStorage()
│   │   ├── file-storage.ts        — createFileStorage(): the storage of the host
│   │   ├── save.ts                — createSaveStore(): slots, migrations, checks
│   │   ├── autosave.ts            — createAutoSave()
│   │   └── index.ts               — Barrel export
│   ├── agent/
│   │   ├── types.ts               — AgentConfig, ActionInfo, DescribeOptions, etc.
│   │   ├── protocol.ts            — registerAgent(), AgentProtocol on globalThis
│   │   ├── sim.ts                 — Agent adapter for games that run on step()
│   │   ├── reload.ts              — Keeps the world of such a game over a reload
│   │   ├── adapter.ts, request.ts, view.ts — Adapter interface, request checks and results, selected state
│   │   ├── ask.ts                 — Answers understand, explain and impact: evidence, recording, frames
│   │   ├── queries.ts, query-text.ts — The same questions on a manifest, and the answers as text
│   │   ├── branches.ts            — createBranchSession(): compare rules with the live game, play on in a branch, go back
│   │   ├── describe.ts            — Default text description renderer (minimal/normal/detailed)
│   │   ├── mcp.ts                 — MCP tool definitions, request builders
│   │   ├── index.ts               — Barrel export
│   │   └── agent.test.ts          — Agent protocol tests (~37 tests)
│   └── game/
│       ├── types.ts               — Convenience layer type definitions
│       ├── hud.ts                 — hud.text(), hud.bar(), hud.label() shortcuts
│       ├── widgets.ts             — captureInput(), autoUpdate* widget helpers
│       ├── collision.ts           — Collision event registry + callbacks
│       ├── entity.ts              — Lightweight entity handles (sprite+physics)
│       ├── game.ts                — createGame() bootstrap
│       ├── transform.ts           — Scene node hierarchy: createNode(), setNodeTransform(), getWorldTransform(), applyToSprite()
│       └── index.ts               — Barrel export
├── demos/
│   ├── agent-testing/             — Phase 17 demo: MCP tools, recordings, invariants in random play
│   ├── asteroids/                 — Phase 8 demo: rotation, flip, opacity, blend modes, CRT post-processing
│   ├── audio-showcase/            — Phase 20 demo: spatial audio, crossfade, mixer panel
│   ├── breakout/                  — Phase 2b demo: real-time arcade on fixed ticks (paddle, ball, bricks)
│   ├── card-battler/              — Phase 1 demo: card game
│   ├── character-controller/      — Phase 15 demo: animation state machine + blending
│   ├── gamepad-platformer/        — Phase 24 demo: gamepad/touch input, action mapping
│   ├── hello-world/               — Minimal starter: sprite + text
│   ├── hex-strategy/              — Phase 23 demo: hex grid strategy, terrain, pathfinding
│   ├── isometric-dungeon/         — Phase 22 demo: isometric 2.5D, coordinate transforms, depth sorting
│   ├── juice-showcase/            — Phase 9 demo: tweening, particles, camera shake
│   ├── key-puzzle/                — Dead end found by a search of every state, and the level that fixes it
│   ├── knight/                    — Character drawn as text, built by runtime/assets, with a mirrored attack
│   ├── lighting-showcase/         — Phase 19 demo: point/directional/spot lights, GI, day/night
│   ├── menu-flow/                 — Phase 10 demo: scene management, save/load, menu flow
│   ├── msdf-text-showcase/        — MSDF text rendering: outlines, shadows, crisp scaling
│   ├── parallax-scroller/         — Phase 13 demo: parallax scrolling + camera features
│   ├── physics-playground/        — Phase 11 demo: rigid body physics sandbox
│   ├── platformer/                — Phase 4 demo: gravity, platforms, coins, text HUD, UI bars
│   ├── roguelike/                 — Phase 2b demo: procedural dungeon, FOV, fog of war
│   ├── shader-showcase/            — Phase 28 demo: effect presets, named uniforms, time-based animation
│   ├── shapes-showcase/           — Phase 25 demo: geometry pipeline shapes, colors, layers
│   ├── sokoban/                   — Phase 1 demo: grid puzzle + Phase 2a visual demo
│   ├── sprite-demo/               — Phase 5.5 demo: asset loading validation with sprite sheet + sound
│   ├── tilemap-showcase/          — Phase 14 demo: layers, auto-tiling, animated tiles
│   ├── tower-defense/             — Phase 5 demo: tower placement, enemy waves, pathfinding
│   ├── two-storey-ruin/           — Shared test level for height, navigation, sight, authoring and stacked rendering, and a small game on it
│   ├── ui-showcase/               — Phase 16 demo: interactive UI widgets
│   ├── verified-transfer/         — Proof pilot: a transfer as data, run in a game and checked by Z3
│   ├── visual-polish/             — Phase 21 demo: transitions, nine-slice, trails, floating text
│   └── wfc-dungeon/               — Phase 18 demo: WFC procedural dungeon generation
├── templates/
│   ├── default/                   — Scaffolded project template (AGENTS.md, docs/, types/)
│   └── structured/                — src/ of `arcane new --structured`: actions, rules, content, tests
├── scripts/
│   ├── evaluate-interpolation.mjs — Two plain in-betweening algorithms against hand-made frames
│   ├── generate-declarations.sh   — Generates per-module .d.ts files from runtime source JSDoc
│   ├── check-promises.mjs         — Compares promises, limits and faults with the reviewed copy in promises/
│   ├── compare-policies.mjs       — Scripted players on two versions of the roguelike, on several workers
│   ├── replay-failure.mjs         — Play saved failures again, or change what they expect
│   ├── inbetween/                 — Rejected prototype for middle frames of sprites, and its test character: see docs/audits
│   ├── run-tests.sh               — Node TS test runner (all runtime + demo tests)
│   ├── prove-transfer.mjs         — Optional: proves the rule in demos/verified-transfer with a pinned Z3
│   ├── run-gpu-tests.sh           — Ignored renderer tests; needs a GPU or software Vulkan
│   ├── check-agent-window.mjs     — Plays frames in a real window and compares pictures with ticks
│   ├── verify.mjs                 — Runs the checks of CI here and says what passed, failed or was skipped
│   ├── bump-version.sh            — Changes the engine version in the working tree, everywhere
│   ├── check-version.mjs          — Checks that all copies of the version agree, and before a release its notes and tag
│   ├── check-camera-window.mjs    — Checks in a real window where the camera puts the world
│   ├── check-branches.mjs         — Compares rules in a window, takes pictures of both, plays on in one and goes back
│   ├── compare-branches.mjs       — Roguelike encounter with two sets of rules from one turn, and its manifests
│   ├── check-reload.mjs           — Edits a running game in a window: 100 times, and in every bad way
│   ├── smoke-demos.sh             — Starts every visual demo under Xvfb and checks that it renders
│   ├── run-coverage.sh            — Node TS tests with V8 coverage
│   └── run-coverage-rust.sh       — Rust tests with cargo-llvm-cov coverage
```

## Conventions

### Design Documents
- Write clearly and concisely. Prefer examples over explanation.
- Include TypeScript code examples for any API design.
- Use ASCII diagrams, not images.
- Every design claim should be consistent across all documents. If you change the architecture in one doc, update all others.
- ADRs in `technical-decisions.md` follow the format: Context → Options → Decision → Rationale.

### Cross-References
- Link between documents using relative paths: `[Architecture](architecture.md)`
- When a concept is defined in one doc and referenced in another, link to the definition.

### Code Examples
- All TypeScript examples should be valid, readable, and illustrate the actual intended API.
- Use realistic game scenarios (RPG, roguelike, platformer examples preferred).
- Show both the "what" (API usage) and the "why" (what problem it solves).

## Engineering Philosophy

Read `docs/engineering-philosophy.md` first. It governs everything else.

**The Three Laws** (in priority order):
1. **Is it correct?** — Verified by tests, not inspection.
2. **Is it clear?** — Readable by a human or agent six months from now.
3. **Is it minimal?** — The least code/complexity that achieves correctness and clarity.

**Definition of Done**: It works, it's tested, it's consistent, it's documented, it's reviewed.

**Acceptance criteria before implementation**: Write what "done" looks like before writing code. Write the tests (or test signatures) before the implementation.

## Key Design Principles

1. **Code-is-the-scene** — No visual editor. Scenes are TypeScript code.
2. **State inspection** — Register the state the game exposes. Rules change it only through `step`.
3. **Testing-first** — Game logic runs headless. Test rendering separately.
4. **Agent-native** — Built-in protocol for AI agent interaction.
5. **Explicit over implicit** — No hidden state, no singletons, no magic strings.
6. **Functional core** — State in, state out. Pure functions for game logic.

## Current Constraints

- TypeScript code lives under `runtime/`. Rust code under `core/` and `cli/`.
- TS runtime has zero external dependencies. Rust crates use deno_core, deno_ast, clap, tokio, anyhow, wgpu, winit, image, bytemuck, notify, tiny_http, rodio.
- Keep transition functions pure. The RNG wrapper and host resources can be mutable. See [the audit](https://github.com/jsvd/arcane/issues/56).
- TS files use `.ts` extension imports (no bundler).
- Test files import from `runtime/testing/harness.ts` (not `node:test`/`node:assert` directly).
- Tests must pass in both Node (`./scripts/run-tests.sh`) and V8 (`cargo run -- test`). Whole games are compared between them by `node scripts/check-parity.mjs`.
- Pin exact versions of deno_core and deno_ast to avoid API churn.
- Renderer is behind `renderer` Cargo feature (default on). Headless: `--no-default-features`.
- Engine code never touches `Deno.core.ops`. It goes through `runtime/host/`, and a test checks this.
- Rendering functions work headless (safe to import anywhere). The headless host keeps the last frame for tests. Physics throws in Node and runs in `arcane test`.
- `arcane dev <entry.ts>` opens a window with hot-reload. `arcane test` stays headless.
- `arcane describe <entry.ts>` prints text description. `arcane inspect <entry.ts> <path>` queries state.
- Agent protocol: games call `registerAgent()` to install `globalThis.__arcaneAgent`. Rust evals TS to interact.
- HTTP inspector (`--inspector <port>` on dev): channel-based, polls requests in frame callback.

## Maintaining API Declarations

After changing any public API in `runtime/`, run `scripts/generate-declarations.sh` and commit the updated `templates/default/types/*.d.ts` files. These per-module declaration files ship with scaffolded projects and are the primary API reference for LLMs.

## Documentation Refresh

After phase completions or significant changes, run the documentation refresh checklist in [docs/documentation-refresh.md](docs/documentation-refresh.md). It covers auditing `docs/`, verifying user-facing READMEs, updating the scaffolding template (AGENTS.md, topic guides, per-module types/*.d.ts), and fixing stale test counts, demo lists, and cross-references.

## Agent Tooling

See `docs/agent-tooling.md` for the full specification of agents, skills, and MCP tools used to develop Arcane. The tooling set evolves with the project — review it at each phase transition.

### Agent Teams

Arcane supports coordinated multi-session development via agent teams. See `docs/development-workflow.md` for the full workflow (when to use teams vs subagents vs worktrees, task sizing, model selection). Teammates read this file automatically and should follow all conventions above. **File ownership discipline is critical in team mode** — each teammate owns distinct files, no two teammates edit the same file simultaneously.
