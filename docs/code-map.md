# Code Map

What lies where in this repository. For how the parts work together, read [Architecture](architecture.md).

Add a line when you add a file, and remove it with the file. A folder without lines below it needs no more than its own line, and tests (`*.test.*`) need none. `node scripts/check-guides.mjs` compares this map with the files, and CI does too.

```
arcane/
├── README.md                      — Vision, elevator pitch, quick overview
├── AGENTS.md                     — Engine contributor workflow
├── ROADMAP.md                    — Milestones and exit criteria
├── CLAUDE.md                      — Entry point of Claude Code. Points to AGENTS.md
├── CONTRIBUTING.md                — How to contribute (humans and agents)
├── CODE_OF_CONDUCT.md             — How we treat each other
├── CHANGELOG.md                   — What changed for games, and what replaces a removed API
├── LICENSE                        — Apache 2.0
├── Cargo.toml                     — Workspace root (core + cli)
├── Cargo.lock                     — Exact versions of the Rust crates
├── package.json                   — Development packages only. The runtime has none
├── package-lock.json              — Their exact versions
├── tsconfig.json                  — Strict types of runtime, demos and structured template
├── tsconfig.declarations.json     — Settings for generate-declarations.sh
├── .gitattributes                 — The same line ends on every system
├── .github/workflows/ci.yml      — CI: Node tests, Rust tests, GPU tests, V8 tests
├── .github/workflows/platforms.yml — Builds, tests and plays on macOS and Windows
├── .github/workflows/pages.yml   — Publishes the playable demos, only when a maintainer starts it
├── .github/workflows/games.yml   — The Museum Cat as an app and as programs for three systems
├── .github/ISSUE_TEMPLATE/       — Forms for new issues
├── .github/PULL_REQUEST_TEMPLATE.md — What a pull request reports
├── .claude/                         — Optional helpers for Claude Code: agents/ and skills/. See docs/agent-tooling.md
├── docs/
│   ├── engineering-philosophy.md  — The Three Laws, development principles, code personality
│   ├── api-design.md              — LLM-friendly API rules, error design, naming
│   ├── glossary.md                — Canonical definitions for all terms
│   ├── code-map.md                — You are here
│   ├── architecture.md            — Two-layer design (Rust + TypeScript)
│   ├── rfcs/0001-one-step.md      — RFC 1: why rules run in one step, the migration and how to undo it
│   ├── rfcs/0002-physics-in-the-world.md — RFC 2, option B accepted: rigid bodies as part of a game's state
│   ├── rfcs/0003-shared-page.md   — RFC 3, proposed: a page where a person and an agent work on the same running game
│   ├── rfcs/0003-shared-page/     — Its picture
│   ├── simulation.md              — defineGame() and step(): guarantees, order, limits
│   ├── spatial.md                 — Height, stacked surfaces, intervals, ties, movement, projection
│   ├── browser.md                 — Building a game for browsers: what works, what does not, what was checked
│   ├── desktop.md                 — Building a game as a program: options, what it does, what was checked
│   ├── world-authoring.md         — Code-defined scenes, levels as data, tilemaps
│   ├── isometric-games.md         — How to build an isometric game
│   ├── sdf-shapes.md              — Recipes for shapes made of distance functions
│   ├── visual-pipeline.md         — Mixing SDF shapes and generated sprites
│   ├── agent-tooling.md           — Claude Code agents, skills, MCP tools
│   ├── audits/                    — Measured reviews behind architecture decisions
│   ├── development-workflow.md    — Parallel dev, model selection, worktrees
│   ├── roadmap.md                 — Historical phase archive
│   ├── technical-decisions.md     — ADR-style decision log
│   ├── upgrading.md               — Moving a game to a newer version of the engine: what breaks, and what to write instead
│   ├── save-migrations.md         — Save versions, writing a migration, replays and saves
│   ├── reviewing-promises.md      — What CI flags when a promise gets weaker, and how to accept a change
│   ├── verification.md            — Which evidence supports which claim, and how to report it
│   ├── documentation-refresh.md   — What check-guides.mjs covers, and what a person has to read
│   ├── publishing-guide.md        — crates.io release process and checklist
│   ├── testing-hot-reload.md      — What a hot reload keeps, refused code, revisions, pause, hangs
│   └── rendering-philosophy.md    — Rendering UX design principles and layer conventions
├── core/                          — arcane-core lib crate
│   ├── Cargo.toml                 — Feature-gated: `renderer` (default on)
│   ├── examples/host_bench.rs     — Runs a game and times each stage of a frame, for bench-host.mjs and compare-hosts.mjs
│   ├── src/
│   │   ├── lib.rs
│   │   ├── scripting/
│   │   │   ├── mod.rs             — Public API: TsModuleLoader, ArcaneRuntime, run_test_file
│   │   │   ├── module_loader.rs   — TsModuleLoader: TS transpilation via deno_ast
│   │   │   ├── one_script.rs      — one_script(): joins the modules of a browser build
│   │   │   ├── runtime.rs         — ArcaneRuntime: V8 + module loader + crypto polyfill
│   │   │   ├── watchdog.rs        — Stops scripts that run too long
│   │   │   ├── test_runner.rs     — Runs test files in V8, side by side, with #[op2] result reporting
│   │   │   ├── frame_ops.rs       — #[op2] ops: frame input, camera, lights, passes of packed draws
│   │   │   ├── render_ops.rs      — #[op2] ops: assets, audio, save files. The bridge to the renderer
│   │   │   ├── save_files.rs    — Save files behind the op_*_file ops: key check, atomic write
│   │   ├── renderer/              — [feature = "renderer"]
│   │   │   ├── mod.rs             — Renderer: owns GPU, sprite pipeline, textures, lighting
│   │   │   ├── gpu.rs             — GpuContext: wgpu device/surface/pipeline setup
│   │   │   ├── frame.rs           — Frame, Pass: what one frame shows
│   │   │   ├── requests.rs        — Request: textures, shaders, effects and targets to create or free
│   │   │   ├── loader.rs          — Loader: reads and decodes pictures on other threads
│   │   │   ├── scene.rs           — Scene: draws passes in order: targets, world, GI, then screen space
│   │   │   ├── depth_stencil.rs   — Masks and depth: attachments of a surface, stencil states, ranks of depths
│   │   │   ├── sprite.rs          — SpritePipeline: instanced quad rendering + lighting
│   │   │   ├── material.rs        — Materials: pipelines and bindings of sprites with normal and emissive maps
│   │   │   ├── mist.rs            — Moves the air of drawMist() and draws its picture
│   │   │   ├── space_light.rs     — SpaceLighting, SpritePlace: lamps with a height, and the boxes that stop their light
│   │   │   ├── mesh.rs            — MeshData, MeshUse: textured triangles that a sprite has instead of its quad
│   │   │   ├── texture.rs         — TextureStore: handle-based texture loading + raw upload
│   │   │   ├── camera.rs          — Camera2D: position, zoom, view/proj matrix
│   │   │   ├── lighting.rs        — LightingState, PointLight, LightingUniform for GPU
│   │   │   ├── msdf.rs              — Built-in MSDF font atlas and text shader
│   │   │   ├── radiance.rs          — Radiance Cascades 2D GI compute pipeline
│   │   │   ├── radiance/gpu_tests.rs — Its tests, which read pixels
│   │   │   ├── shader.rs            — ShaderStore: custom WGSL fragment shaders, 16 vec4 uniforms
│   │   │   ├── rendertarget.rs      — Textures that a game draws into and then uses as sprites
│   │   │   ├── sdf.rs               — SDF shapes: expressions compiled to shaders, drawn as instanced quads
│   │   │   ├── postprocess.rs       — PostProcessPipeline: offscreen targets, bloom/blur/vignette/CRT
│   │   │   ├── geometry.rs          — GeometryBatch: triangles and lines, drawn into a layer with smooth edges
│   │   │   ├── font.rs            — CP437 8×8 bitmap font data, generate_builtin_font()
│   │   │   ├── test_harness.rs    — A GPU without a window, for tests that read pixels
│   │   │   └── shaders/
│   │   │       ├── color.wgsl     — to_linear(): the one place that turns a color into light
│   │   │       ├── sprite.wgsl    — Instanced sprite shader with lighting (3 bind groups)
│   │   │       ├── material.wgsl  — The same with normal maps and emission (4 bind groups)
│   │   │       ├── mist.wgsl      — Where lines of sight end, the mist before that, and its picture over the world
│   │   │       ├── mist_air.wgsl  — A grid of air that is pushed, flows around walls and takes mist along
│   │   │       ├── space_light.wgsl — Which boxes can shade a sprite, the place of a pixel in space, and lines from it to lamps
│   │   │       ├── radiance.wgsl    — GI compute shader (3-pass)
│   │   │       ├── geom.wgsl        — Colored triangles, and the layer of shapes over a surface
│   │   │   │   ├── sdf_primitives.wgsl — Distance functions of the basic shapes
│   │   │   │   ├── sdf_ops.wgsl        — Combining and changing distance fields
│   │   │       └── msdf.wgsl        — MSDF distance field text fragment shader
│   │   ├── platform/              — [feature = "renderer"]
│   │   │   ├── mod.rs             — Platform public API
│   │   │   ├── window.rs          — winit ApplicationHandler + event loop
│   │   │   ├── input.rs           — Keyboard/mouse state tracking
│   │   │   ├── gamepad.rs         — Gamepad buttons and axes, connecting and leaving
│   │   │   └── touch.rs           — Fingers on the screen, by a name that no other finger gets
│   │   └── agent/                 — [feature = "renderer"]
│   │       ├── mod.rs             — InspectorRequest/Response types, channel types
│   │       ├── inspector.rs       — tiny_http HTTP server on background thread
│   │   │   ├── mcp.rs             — MCP server: JSON-RPC over HTTP, and the tool definitions
│   │   │   ├── dispatch.rs        — Answers agent requests by evaluating them in the game's V8
│   │       └── local_http.rs      — Loopback-only listener shared by inspector, MCP and catalog
│   │   └── audio/                 — [feature = "renderer"]
│   │       ├── mod.rs             — AudioCommand, audio_channel(), start_audio_thread() (rodio)
│   │       └── voice.rs           — Start, low-pass filter, echo and pan of one sound, as Web Audio has them
│   └── tests/                     — Rust integration tests
├── catalog/                       — Asset catalog data + browser UI
│   ├── catalog.json               — Pack metadata (id, tileSize, spacing, tags). The id is also its name on kenney.nl
│   ├── html/                      — Browser templates (browse, add, sheet, gallery, sounds). add.html takes the zip file of a pack
│   └── sounds/kenney/             — Sound pack JSON definitions
├── cli/                           — arcane-engine bin crate
│   ├── Cargo.toml
│   ├── build.rs                  — Embeds runtime, templates and catalog in the binary
│   ├── tests/ask.rs              — Tests of understand, explain and impact
│   ├── licenses.txt              — What a built game consists of, with all licenses. Written by scripts/licenses.mjs
│   ├── tests/icon.png            — The icon that the tests of package.rs turn into others
│   ├── tests/other_version.rs    — What a project of an older version is told
│   ├── tests/guides.rs           — `arcane docs` and `arcane api` need no project and no other program
│   ├── tests/test_names.rs       — `arcane test --name` runs one test
│   ├── tests/test_files.rs       — `arcane test` runs files side by side and prints them in order
│   ├── tests/type_check.rs       — Which projects `arcane test` and `check` hand to tsc, and files that do not exist
│   └── src/
│       ├── main.rs                — clap CLI entrypoint
│       └── commands/
│           ├── mod.rs
│           ├── test.rs            — `arcane test` — discovers & runs *.test.ts in V8
│           ├── dev.rs             — `arcane dev` — window + game loop + inspector + audio
│           ├── reload.rs          — The running game and its code: tries new code, revisions
│           ├── stage.rs           — Input, time, sound and picture of a game in a window, for dev.rs and play.rs
│           ├── start.rs           — `--set level=3`, for startOptions() of a game
│           ├── describe.rs        — `arcane describe` — text description of game state
│           ├── inspect.rs         — `arcane inspect` — query specific state paths
│           ├── call.rs            — `arcane call` — MCP tools and pictures without a window
│           ├── ask.rs             — `arcane understand`, `explain`, `impact` — questions about the rules
│           ├── check.rs           — `arcane check` — types, scripts in tools/, and files that do not exist
│           ├── node.d.ts         — Everything of Node may be anything, for scripts without its types
│   │   │   ├── type_check.rs      — Runs tsc, or warns that it is not installed
│   │   │   ├── new.rs             — `arcane new` — a project from a template
│   │   │   ├── init.rs            — `arcane init` — the same in the current folder
│   │   │   ├── build.rs           — `arcane build` — a folder with a program that plays the game
│   │   │   ├── package.rs         — What each system expects of a game: an app, an icon in an .exe, no console
│   │   │   ├── play.rs            — What that program does: finds the game beside it and plays it. Also where its saves are
│   │   │   ├── trouble.rs         — What a player sees when a game cannot go on, and its log
│   │   │   ├── mcp_bridge.rs      — `arcane mcp` — MCP over stdin and stdout
│   │   │   ├── screenshot.rs      — `arcane screenshot` — a picture of the running game
│   │   │   ├── studio.rs          — `arcane studio` — starts the shared page of scripts/studio in Node, from the repository or from the copy in the program
│   │   │   ├── docs.rs            — `arcane docs` — guides of the template, by name, section or word
│   │   │   ├── api.rs             — `arcane api` — declarations of the template, by name or module. Also the list of modules
│   │   │   ├── engine.rs          — The engine files of this program, and the cache that tsc, Node and games read them from
│   │   │   ├── node.rs            — `arcane web`, `assets`, `gallery` and `run` — what runs in Node
│   │   │   ├── upgrade.rs         — `arcane upgrade` — moves a game to this version, and keeps what somebody changed
│   │   │   ├── released.txt       — What released versions put into a project, for upgrade.rs. Written by scripts/released-files.mjs
│           └── catalog.rs         — `arcane catalog` — visual asset browser with persistent cart
├── runtime/
│   ├── index.ts                   — Everything in one import
│   ├── env.d.ts                   — Globals that both Node and embedded V8 have
│   ├── node.mjs                   — Tells Node where @arcane/runtime is, for scripts in the tools/ of a game
│   ├── host/                      — The only code that talks to Rust: see docs/architecture.md
│   │   ├── types.ts               — Host, FrameInput, FrameOutput, Pass, Asset
│   │   ├── index.ts               — host: native, headless or a page, chosen when the engine loads. requirePhysics()
│   │   ├── frame.ts               — The frame being built: drawPass(), draft, frameInput(), submitFrame()
│   │   ├── layout.ts              — How sprites and shapes are packed
│   │   ├── native.ts              — createNativeHost(): the interface on Rust ops
│   │   ├── headless.ts            — createHeadlessHost(): keeps IDs, saves and the last frame
│   ├── browser/                   — The host of a web page: see docs/browser.md
│   │   ├── start.ts               — start(): waits for the GPU, makes the host, loads the game, runs its frames
│   │   ├── host.ts                — createPageHost(): the interface on the parts below
│   │   ├── renderer.ts            — Draws a frame with WebGPU and the native WGSL
│   │   ├── plan.ts                — Order of draws, masks, depths and numbers for the GPU, as in the native renderer
│   │   ├── effects.ts             — Post-processing effects
│   │   ├── mist.ts                — Moves the air of a mist and draws its picture
│   │   ├── sdf.ts                 — The shader of an SDF shape
│   │   ├── radiance.ts            — Global illumination
│   │   ├── gpu.ts                 — Short forms for WebGPU
│   │   ├── native.ts              — Shaders and font of the native renderer, written by scripts/generate-native.mjs
│   │   ├── font.ts                — Textures of the built-in font
│   │   ├── input.ts               — PageInput: DOM events into FrameInput. fitViewport(): the picture on a small screen
│   │   ├── controls.ts            — Buttons beside the picture on a touch screen
│   │   ├── gamepad.ts             — PageGamepads: gamepads into FrameInput
│   │   ├── audio.ts               — Sound commands with Web Audio
│   │   ├── storage.ts             — Saves in localStorage
│   │   ├── unsupported.ts         — What a browser cannot show, and what the player gets instead
│   │   ├── no-agent.ts            — Takes the place of agent/ in public builds
│   │   ├── build.mjs              — Builds a game as static files, in a project too
│   │   ├── play.mjs               — Plays a build as a phone does: fingers, a notch, pictures, frame by frame
│   │   ├── chrome.mjs             — Drives a real Chromium, with nothing but Node
│   │   ├── icon.mjs               — Icons for the home screen of a phone from one picture
│   │   ├── probe.mjs              — Plays the first frames of a game for build.mjs, to see what it uses
│   │   └── index.html             — The page around a game
│   ├── testing/
│   │   ├── harness.ts             — Universal test harness (Node + V8)
│   │   ├── frames.ts              — recordFrame(), playFrame(), assertSpriteDrawn(), assertTextDrawn()
│   │   ├── debug.ts               — Live debug session: injected input, a probe for every frame
│   │   ├── mock-renderer.ts       — Records and checks calls of drawing functions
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
│   │   ├── sample.ts              — sampleGame(): random games that go on from what is new, for questions about the rules
│   │   ├── report.ts              — Verification reports and verdicts, assertPassed()
│   │   ├── version.ts             — ENGINE_VERSION, for reports
│   │   └── index.ts               — Testing barrel export
│   ├── procgen/
│   │   ├── types.ts               — TileId, WFCOptions, Constraint, WFCResult
│   │   ├── wfc.ts                 — generate(): attempts, retries and constraints
│   │   ├── collapse.ts            — One attempt of Wave Function Collapse, with one list to go back
│   │   ├── constraints.ts         — reachability, exactCount, minCount, maxCount, border
│   │   ├── validate.ts            — validateLevel, generateAndTest
│   │   ├── regenerate.ts          — regenerate(): replace a bad level within a limit, for any generator
│   │   └── index.ts               — Barrel export
│   ├── sim/                       — The rule core: see docs/simulation.md
│   │   ├── types.ts               — SimGame, World, StepResult, ActionOf, EventOf, RuleContext
│   │   ├── game.ts                — defineGame() checks and orders rules, createWorld()
│   │   ├── step.ts                — step(): actions, systems, reactions, events, modifiers
│   │   ├── modules.ts             — defineModule(), combine(): features with their own part of the state
│   │   ├── invariants.ts          — checked(), assertState(), the engine's own invariants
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
│   │   ├── rule-scope.ts          — Refuses device and effect calls inside rules
│   │   └── index.ts               — Barrel export
│   ├── state/
│   │   ├── types.ts               — EntityId, Vec2, DeepReadonly
│   │   ├── error.ts               — ArcaneError, createError()
│   │   ├── prng.ts                — PRNGState, seed(), rollDice(), xoshiro128**
│   │   ├── rng.ts                 — createRng(): a handle that moves on by itself
│   │   ├── snapshot-codec.ts      — encodeSnapshot(), decodeSnapshot(): state and random cursors as text
│   │   ├── diff.ts                — Diff, computeDiff()
│   │   ├── query.ts               — query(), get(), has(), filter combinators
│   │   └── index.ts               — Public API barrel export
│   ├── net/                      — Games for two over the internet, on trial
│   │   ├── session.ts             — createSession(): play at once, guess the other player, go back when that was wrong
│   │   ├── online.ts              — createOnline(): from the link over the lobby to the end of a game
│   │   ├── panel.ts               — lobbyPanel(): the link, the code and what went wrong, as part of the page
│   │   ├── key.ts                 — The secret in a link, the code, and closing messages with them
│   │   ├── channel.ts             — How pages meet: a room on claude.ai, windows of one browser, or a meeting point
│   │   ├── peer.ts                — A connection of their own (WebRTC), over a relay unless the game says otherwise
│   │   └── index.ts               — Barrel export
│   ├── physics/
│   │   ├── types.ts               — Physics, Body, Kind, Shape, BodyJoint, Contact, Force
│   │   ├── physics.ts             — createPhysics(), addBody(), setBody(), addJoint(), addPin(), stepPhysics()
│   │   ├── narrow.ts              — Where two shapes touch
│   │   ├── solve.ts               — Contacts and joints, solved in small steps
│   │   ├── query.ts               — castRay(), bodiesAt(), bodiesIn()
│   │   ├── aabb.ts                — AABB type, aabbOverlap(), circleAABBOverlap/Resolve(): boxes that never turn
│   │   └── index.ts               — Barrel export
│   ├── assets/                    — Build time only: *.assets.json into checked sheets and a module. Games never import it
│   │   ├── frames.ts, frames.mjs  — packFrames(): drawings of a large figure into a frame sheet, for `arcane frames`
│   │   ├── build.ts, build.mjs    — buildAssets(), and the command with files: --check, --page, --generate
│   │   ├── manifest.ts, sheet.ts, generators.ts, compare.ts, image.ts, png.mjs — Its parts
│   │   ├── page.ts                — All sprites on one picture, to look at
│   │   ├── sculpt.ts              — sculpt(), and all that a script in tools/ needs for figures and things
│   │   ├── solids.ts              — ball(), limb(), box(), lathe(), clay(), and ways to place them
│   │   ├── painter.ts             — paint(): the three views, light, edges, outline, normal and glow maps
│   │   ├── sculpture.ts, workshop.mjs — Frames and manifest of a sculpture, and its files and workers
│   │   ├── sound.ts               — sounds(), and all that a script in tools/ needs to make sounds
│   │   ├── wave.ts                — Building blocks: strike(), body(), burst(), step(), noise(), tone(), filters, voice(), hall()
│   │   ├── soundbook.ts, booth.mjs — Recipes into values, what is wrong with a sound, its module, and the files
│   │   ├── wav.ts                 — Reads and writes WAV files, and measures them as ears would
│   │   ├── listen.ts              — listen(): what a player hears while a game runs, as one file
│   │   ├── style.ts               — style.json: edges, outline and palette of a game, and what does not fit
│   │   └── gallery.mjs, gallery-page.mjs, gallery-play.mjs — One page with every asset of a game, its license and whether the game loads it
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
│   │   ├── texture.ts             — loadTexture(), createSolidTexture(), unloadTexture(), preloadTextures(), isTextureLoaded(), getLoadingProgress(), getFailedTextures()
│   │   ├── data.ts                — loadText(), loadJson(): data files of the game
│   │   ├── framesheet.ts          — loadFrameSheet(), drawSheetFrame(), placeSheetPoint(): large figures from `arcane frames`
│   │   ├── mist.ts                — drawMist(): mist on a floor that makes way for whoever walks
│   │   ├── space-light.ts         — lightSpace(): lamps with a height for levels with several floors
│   │   ├── material.ts            — createMaterial(): normal and emissive maps for sprites
│   │   ├── mesh.ts                — drawMesh(): textured triangles, with vertices that may move and have colors
│   │   ├── loop.ts                — onFrame(), getDeltaTime()
│   │   ├── text.ts                — drawText(), measureText(), loadFont(), getDefaultFont(), MSDF font support, wrapText(), drawTextWrapped(), drawTextAligned()
│   │   ├── msdf-metrics.ts        — Glyph sizes of the built-in font, or read from the JSON of an atlas
│   │   ├── typewriter.ts          — Text that appears letter by letter
│   │   ├── floatingtext.ts        — Damage numbers and other text that rises and fades
│   │   ├── animation.ts           — createAnimation(), updateAnimation(), drawAnimatedSprite()
│   │   ├── audio.ts               — loadSound(), uploadSound(), playSound(), playMusic(), stopInstance(), setVolume(), instance-based playback, spatial audio, bus mixing, crossfade, pooling
│   │   ├── wav-file.ts            — The bytes of a WAV file, also for uploadSound()
│   │   ├── shader.ts              — createShaderFromSource(), setShaderParam(), createShader(), setShaderUniform(), getShaderUniformNames()
│   │   ├── effects.ts             — 8 effect presets: outline, flash, dissolve, pixelate, hologram, water, glow, grayscale
│   │   ├── sdf.ts                 — sdfEntity(): shapes from distance functions
│   │   ├── postprocess.ts         — Effects on the finished frame: bloom, blur, vignette, CRT
│   │   ├── rendertarget.ts        — Drawing into a texture
│   │   ├── transition.ts          — Screen transitions: fade, wipe, iris, pixelate
│   │   ├── trail.ts               — Ribbons behind moving things
│   │   ├── juice.ts               — impact(): hitstop, shake and flash in one call
│   │   ├── nineslice.ts           — Panels whose corners keep their size
│   │   ├── context.ts             — withScreenSpace(): draw on the screen instead of in the world
│   │   ├── placeholder.ts         — Simple textures for prototypes
│   │   ├── isometric.ts           — Grid, world and screen in the diamond projection
│   │   ├── iso-tilemap.ts         — Isometric tilemaps, sorted by depth
│   │   ├── hex.ts                 — Hex cube coordinates (q + r + s = 0)
│   │   ├── hex-tilemap.ts         — Hex tilemaps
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
│   │   ├── colors.ts              — Colors, lighten(), withAlpha(), toLinear(), fromLinear(), the warning about a wrong range
│   │   ├── palette.ts             — setPalette(), paletteColor()
│   │   └── index.ts               — Barrel export
│   ├── input/                    — Action maps for keyboard, gamepad and touch
│   │   ├── types.ts                  — InputSource, InputBinding, InputMapDef
│   │   ├── actions.ts                — createInputMap(), isActionDown(), buffering
│   │   ├── direction.ts              — One direction from keys or a stick
│   │   ├── presets.ts                — WASD_ARROWS and other maps
│   │   ├── touch.ts               — setTouchControls(): actions as buttons on a touch screen
│   │   ├── index.ts                  — Barrel export
│   ├── tweening/                 — Values that change over time
│   │   ├── types.ts                  — Tween types
│   │   ├── tween.ts                  — tween(), updateTweens(), pauseTween()
│   │   ├── easing.ts                 — Easing functions
│   │   ├── chain.ts                  — sequence(), parallel(), stagger()
│   │   ├── helpers.ts                — Camera shake, screen flash and other ready tweens
│   │   ├── index.ts                  — Barrel export
│   ├── particles/                — Particles, simulated in TypeScript
│   │   ├── types.ts                  — Emitter settings
│   │   ├── emitter.ts                — spawnEmitter(), spawnBurst(), updateParticles(), drawAllParticles()
│   │   ├── presets.ts                — Fire, smoke, sparks and others
│   │   ├── index.ts                  — Barrel export
│   ├── spatial/                   — Stacked surfaces: see docs/spatial.md
│   │   ├── types.ts               — TILE_UNITS, Area, Volume, Connection, Space, Point3, IsoView
│   │   ├── query.ts               — surfaceBelow(), occupants(), clearance(), supports()
│   │   ├── movement.ts            — Spot, Mover, stepProblem(), legalSteps(), inReach(), findSpacePath()
│   │   ├── trace.ts               — traceSegment(): exact hits of a line, in order
│   │   ├── line.ts                — checkLine(): what stops sight or a projectile, lineOverlay()
│   │   ├── iso-view.ts            — spaceToPixels(), pixelsToSpace(), pickSurfaces()
│   │   ├── iso-stack.ts           — drawOrder(), tileParts(), cutaway(), pickSpots(): drawing and clicking stacked floors
│   │   ├── space.ts               — tileArea(), spaceProblems()
│   │   ├── level-types.ts         — LevelSource, Level, LevelProblem: levels as data
│   │   ├── level.ts               — compileLevel(), levelProblems(): see docs/world-authoring.md
│   │   ├── decoration.ts          — Seeded decoration that rules never see
│   │   └── index.ts               — Barrel export
│   ├── rig/                       — Characters with bones, without a window: see docs/architecture.md
│   │   ├── types.ts               — Skeleton, Mesh, Clip, Pose, Placement and how they are written down
│   │   ├── compile.ts             — compileSkeleton(), compileMesh(), compileClip(): refuse mistakes with their place
│   │   ├── pose.ts                — samplePose(), blendPoses(), placeBones(), placeSocket(), deformMesh()
│   │   └── index.ts               — Barrel export
│   ├── pathfinding/
│   │   ├── types.ts               — PathGrid, PathOptions, PathResult, SearchResult
│   │   ├── astar.ts               — findPath() on square grids: directions, corners and estimates
│   │   ├── field.ts               — distanceField(): one search from the goal for everybody who wants to go there
│   │   ├── hex.ts                 — findHexPath(), hexReachable()
│   │   ├── place.ts               — findPlacePath() over places of any kind
│   │   ├── search.ts              — The A* search that all paths share
│   │   ├── view.ts                — fieldOfView(): what a figure sees, and from where it is seen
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
│   │   ├── world-saves.ts         — createWorldSaves(): one list of migrations for slots, texts and reloads of a step game
│   │   ├── autosave.ts            — createAutoSave()
│   │   └── index.ts               — Barrel export
│   ├── agent/
│   │   ├── types.ts               — SimAgentConfig, ProbeAgentConfig, ActionInfo, DescribeOptions, etc.
│   │   ├── protocol.ts            — registerAgent(), AgentProtocol on globalThis
│   │   ├── sim.ts                 — Agent adapter for games that run on step()
│   │   ├── reload.ts              — Keeps the world of such a game over a reload
│   │   ├── adapter.ts, request.ts, view.ts — Adapter interface, request checks and results, selected state
│   │   ├── ask.ts                 — Answers understand, explain and impact: runs or random games, recording, frames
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
│       ├── entity.ts              — Lightweight entity handles, and drawBody()
│       ├── game.ts                — createGame() bootstrap
│       ├── start.ts               — startOptions(): a level or seed from `arcane dev --set level=3`
│       ├── transform.ts           — Scene node hierarchy: createNode(), setNodeTransform(), getWorldTransform(), applyToSprite()
│   │   ├── platformer.ts          — Platformer movement: jump buffer, coyote time, collision
│   │   ├── sprite-group.ts        — Several sprites drawn as one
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
│   ├── marionette/                — Puppet of bones and meshes: blending, a sword or torch in its hand, depth
│   ├── lighting-showcase/         — Phase 19 demo: point/directional/spot lights, GI, day/night
│   ├── menu-flow/                 — Phase 10 demo: scene management, save/load, menu flow
│   ├── msdf-text-showcase/        — MSDF text rendering: outlines, shadows, crisp scaling
│   ├── museum-cat/                — A finished game: five rooms, menus, saves, sounds, a phone. src/ is the game, tools/ makes its pictures and sounds and plays it in Chromium, assets/ is what they made
│   ├── parallax-scroller/         — Phase 13 demo: parallax scrolling + camera features
│   ├── physics-playground/        — Shapes that fall, stack, swing and roll, with bodies in the state: go back in time, replay
│   ├── pinball/                   — A table with flippers, bumpers, targets and lanes on the same bodies
│   ├── platformer/                — Phase 4 demo: gravity, platforms, coins, text HUD, UI bars
│   ├── roguelike/                 — Phase 2b demo: procedural dungeon, FOV, fog of war. modules/ has armor and poison as rule modules, experiments/run/ the enemy experiment
│   ├── shader-showcase/            — Phase 28 demo: effect presets, named uniforms, time-based animation
│   ├── sdf-primitives/             — Every basic SDF shape
│   ├── sdf-effects/                — SDF fills, glow and combinations
│   ├── sdf-scene/                  — A landscape of SDF shapes only
│   ├── sdf-vs-sprite/              — The same picture with SDF and with sprites
│   ├── shapes-showcase/           — Phase 25 demo: geometry pipeline shapes, colors, layers
│   ├── sokoban/                   — Phase 1 demo: grid puzzle + Phase 2a visual demo
│   ├── sprite-demo/               — Phase 5.5 demo: asset loading validation with sprite sheet + sound
│   ├── tilemap-showcase/          — Phase 14 demo: layers, auto-tiling, animated tiles
│   ├── together/                  — Two heads and a ball, for two people with one link each
│   ├── tower-defense/             — Phase 5 demo: enemy waves that walk around towers, with one distance field for all
│   ├── two-storey-encounter/      — Acceptance game of the roadmap on two floors, with the saves and recordings of its old revisions
│   ├── two-storey-ruin/           — Shared test level for height, navigation, sight, authoring and stacked rendering, and a small game on it
│   ├── ui-showcase/               — Phase 16 demo: interactive UI widgets
│   ├── verified-transfer/         — Proof pilot: a transfer as data, run in a game and checked by Z3
│   ├── visual-polish/             — Phase 21 demo: transitions, nine-slice, trails, floating text
│   └── wfc-dungeon/               — Phase 18 demo: WFC procedural dungeon generation
├── templates/
│   ├── default/                   — Scaffolded project template: AGENTS.md is all that a change of a game needs, HANDOFF.md the form for notes, and docs/ has the rest
│   ├── meeting/                   — worker.js, wrangler.jsonc: where two players find each other on the internet, on Cloudflare. README.md says how to put it there
│   └── structured/                — src/ of `arcane new --structured`: actions, rules, content, saves, tests
├── scripts/
│   ├── evaluate-interpolation.mjs — Two plain in-betweening algorithms against hand-made frames
│   ├── generate-declarations.sh   — Generates per-module .d.ts files from runtime source JSDoc
│   ├── check-promises.mjs         — Compares promises, limits and faults with the reviewed copy in promises/
│   ├── compare-policies.mjs       — Scripted players on two versions of the roguelike, on several workers
│   ├── replay-failure.mjs         — Play saved failures again, or change what they expect
│   ├── far-states/                — Rejected prototype of random play that goes back to seldom seen worlds, and its study against checkRandomPlay(): see docs/audits
│   ├── inbetween/                 — Rejected prototype for middle frames of sprites, and its test character: see docs/audits
│   ├── lighting/                  — Study of light between stacked floors, with a rejected prototype of probes: see docs/audits. Its scene also checks lightSpace(), check-skips.mjs shows that skipped boxes change no pixel, and benchmark/ times all lights on a graphics chip
│   ├── papers/                    — Demo of a technique from papers, outside the engine: mist that makes way for people: see its README and docs/audits
│   ├── layers/                    — Rejected prototype that splits a picture into layers, meshes from alpha, and its test character: see docs/audits
│   ├── physics/                   — A yard full of bodies for tests and the comparison of hosts, the time of a tick, and nine scenes whose motion must stay the same to the last bit
│   ├── studio/                    — RFC 3, on trial: a page to play, point, write notes and try changes, and the same as tools of an MCP server. any-game.ts is the adapter of every game of its own, and gatehouse.ts that of the demo
│   ├── trials/                    — Trials with fresh agents: guide/ asks what the guide and the questions about rules are worth. maintenance/ has the plan, harness and results of ten changes in three arms
│   ├── run-tests.sh               — Node TS test runner (all runtime + demo tests)
│   ├── prove-transfer.mjs         — Optional: proves the rule in demos/verified-transfer with a pinned Z3
│   ├── run-gpu-tests.sh           — Ignored renderer tests; needs a GPU or software Vulkan
│   ├── check-agent-window.mjs     — Plays frames in a real window and compares pictures with ticks
│   ├── verify.mjs                 — Runs the checks of CI here and says what passed, failed or was skipped
│   ├── bump-version.sh            — Changes the engine version in the working tree, everywhere
│   ├── build-pages.mjs            — A folder with playable demos and a page that lists them, for GitHub Pages
│   ├── check-version.mjs          — Checks that all copies of the version agree, and before a release its notes and tag
│   ├── check-camera-window.mjs    — Checks in a real window where the camera puts the world
│   ├── check-branches.mjs         — Compares rules in a window, takes pictures of both, plays on in one and goes back
│   ├── check-session.mjs          — One session with a running encounter: pause, go back, fork, reload, compare, restore
│   ├── compare-branches.mjs       — Roguelike encounter with two sets of rules from one turn, and its manifests
│   ├── check-reload.mjs           — Edits a running game in a window: 100 times, and in every bad way
│   ├── smoke-demos.mjs            — Starts every visual demo in a window and checks that it renders
│   ├── run-coverage.sh            — Node TS tests with V8 coverage
│   ├── run-coverage-rust.sh       — Rust tests with cargo-llvm-cov coverage
│   ├── check-faults.mjs           — Breaks a copy of the engine and checks that the tests notice
│   ├── check-guides.mjs           — Compares the guides with the engine: links, modules, commands, examples, this map
│   ├── check-parity.mjs           — Plays the same games in Node and in embedded V8
│   ├── generate-native.mjs        — Copies the native shaders and font into runtime/browser/native.ts
│   ├── check-browser.mjs          — Plays browser builds in Chromium and compares them with Node and the native window
│   ├── build-together.mjs         — demos/together as a page that lies next to a meeting point
│   ├── check-online.mjs           — Two Chromium pages play one game with each other, from the link to the end
│   ├── net/                       — meeting.mjs: the same on this computer, without a relay
│   ├── check-desktop.mjs          — Builds a game as a program, deletes the project, and plays it
│   ├── licenses.mjs               — Writes the licenses of everything in a built game, to cli/licenses.txt
│   ├── licenses/                  — License texts that crates do not bring along, and those of V8
│   ├── desktop/                   — The game that it builds: pinball that plays itself. package.mjs makes The Museum Cat as people get it, and starts it
│   ├── browser/                   — Test pages and the scenes that are compared
│   ├── check-encounter.mjs        — Prints the frames and forks of the reference encounter
│   ├── check-two-storey.mjs       — Plays the two-storey encounter headless, in a window and in Chromium, and keeps its history
│   ├── check-stacked-floors.mjs   — Compares stacked floors in a window with reference frames, and clicks on them
│   ├── check-colors.mjs           — Draws one color with every call that takes one, and reads each back in a window and in Chromium
│   ├── check-character.mjs        — Compares a lit character of bones behind a masked wall with painted references
│   ├── released-files.mjs         — Writes down what releases put into a project, for `arcane upgrade`
│   ├── smoke-test.sh              — Creates, tests and describes new projects from both templates
│   ├── update-manifest.mjs        — Writes the manifest of the encounter again
│   ├── prepublish.sh              — Copies what the CLI embeds, before publishing
│   ├── promises/                  — The checks and the reviewed copy behind check-promises.mjs
│   ├── parity/                    — The games that check-parity.mjs plays
│   ├── agent/                     — Small games and helpers for the checks in windows
│   ├── host/                      — Helpers of the host measurements
│   ├── audit-host.mjs             — The operations in docs/audits/host-boundaries.md
│   ├── audit-state.mjs            — The claims in docs/audits/state-ownership.md
│   ├── bench-host.mjs             — Measures the two hosts
│   ├── compare-hosts.mjs          — Every demo on both hosts, frame by frame
│   ├── bench-modules.mjs          — Step of the encounter with and without modules
│   ├── bench-fields.mjs           — One distance field against a path for each of 200 figures
│   ├── bench-levels.mjs           — Time and memory of level generation, also of another checkout
│   ├── bench-maps.mjs             — Caves, rooms, trees and mazes for the other benchmarks
│   ├── bench-paths.mjs            — How many paths over caves, rooms, trees and mazes take over 2 ms
│   ├── bench-views.mjs            — Fields of view: time, and pairs of tiles where only one sees the other
│   ├── bench-recording.mjs        — Cost of recordings, seek and fork
│   ├── bench-trace.mjs            — Cost of tracing
│   ├── measure-enemy-control.mjs  — Baseline of the enemy experiment
│   ├── tune-enemy.mjs             — Runs the enemy experiment in stages, checks it again, builds its page
│   ├── check-enemy-page.mjs       — That page and its playtest in Chromium, at the size of a phone
│   ├── sweep-spawns.mjs           — Enemy spawns of the roguelike for 10,000 seeds
│   └── z3-requirements.txt        — The Z3 version of prove-transfer.mjs, with hashes
├── tools/                        — asset-gen-mcp/: an MCP server that generates sprites
```
