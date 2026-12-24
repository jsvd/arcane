# Architecture

## The Two-Layer Cake

Arcane has two layers with a hard boundary between them:

1. **Game Logic Layer** (TypeScript) — what the agent writes
2. **Engine Core** (Rust) — what the engine provides

This isn't just a language split. It's a design philosophy: game logic must be testable without the engine. If your combat system needs a GPU to validate, something is wrong.

## Engine Core (Rust)

The Rust core owns everything performance-critical and platform-specific:

### Renderer (`core/renderer/`)
- wgpu-based 2D renderer
- Tile-based rendering with multiple layers, autotiling, animated tiles
- Sprite system with atlases, animation state machines, blend trees
- GPU geometry pipeline for colored shapes (circles, lines, polygons, arcs, capsules, rings)
- Custom shaders in WGSL, hot-reloadable, with typed parameter binding
- Post-processing: bloom, blur, vignette, CRT scanlines
- MSDF text rendering for resolution-independent text with outlines and shadows

#### Lighting System

Point lights, directional lights, and spot lights are sent per-frame from TS to the Rust renderer via the render bridge. The sprite shader samples lights in the fragment stage.

- **Point lights**: position, radius, color, intensity
- **Directional lights**: angle, color, intensity (infinite distance, parallel rays)
- **Spot lights**: position, angle, spread cone, range, color, intensity
- **Ambient light**: global RGB tint (default white = no darkening)

#### Global Illumination — Radiance Cascades

Arcane implements 2D global illumination using Radiance Cascades, a multi-scale ray-marching approach run as a GPU compute pipeline (`core/renderer/radiance.rs`, `shaders/radiance.wgsl`).

```
Upload:            CPU draws emissive surfaces, point lights, spot lights and occluders to a
                   scene texture through the camera, one texel per screen pixel
Pass 1 (march):    Cast rays for one cascade, coarsest cascade first
Pass 2 (merge):    Add the light arriving from the cascade above (skipped for the coarsest)
                   Passes 1 and 2 repeat down to cascade 0
Pass 3 (finalize): Average the rays of cascade 0 into the light texture
```

Cascade `c` covers the distance from `interval * (4^c - 1) / 3` to `interval * (4^(c+1) - 1) / 3`, rounded to whole pixels. A ray keeps the light it collects and its transmittance: 1 if it stayed open, 0 if it hit an occluder. Merging computes `near + transmittance * far`.

All passes of a frame go into one submission. Two rules follow:
- Each cascade reads its own uniform slot through a dynamic offset. Buffer writes take effect before the submitted passes run, so a shared slot would hold only the last value.
- Rays and merged cascades use separate textures. A merge reads the rays of its own level and the merged level above, and writes a third texture.

The three cascade textures use `Rgba16Float` and have the same size. At 800x600 they take 0.27 MB each with the default settings, and 1.07 MB each with `probeSpacing: 4, cascadeCount: 5`. The scene texture takes 7.68 MB and the light texture 3.84 MB.

The tests in `core/src/renderer/radiance/gpu_tests.rs` read back every pass and compare it with a CPU reference.

Limits:
- Light travels in straight lines from emitters. It does not bounce.
- An emitter adds light for every pixel a ray crosses, so larger emitters are brighter, and it does not block light.
- A point light becomes a small emissive disc in GI and still lights sprites directly. A spot light becomes a small disc that shines in all directions. GI ignores its cone and range, and ignores directional lights.
- The light texture has the resolution of the viewport and is clamped to 1.
- `probeSpacing` and `interval` are in screen pixels. Zooming in keeps the cost and detail but shortens the reach in world units.

TS controls:
- `enableGlobalIllumination()` / `disableGlobalIllumination()` — toggle
- `setGIQuality({ probeSpacing, interval, cascadeCount })` — quality vs performance
- `setGIIntensity(multiplier)` — brightness
- `addEmissive({ x, y, width, height, r, g, b, intensity })` — light sources
- `addOccluder({ x, y, width, height })` — shadow casters

#### MSDF Text Pipeline

MSDF (Multi-channel Signed Distance Field) text uses a custom fragment shader for resolution-independent rendering. Each MSDF font gets a pool of 8 shader instances (same WGSL, separate uniform buffers) so different `drawText()` calls in the same frame can have distinct outline/shadow parameters without overwriting each other. The pool is keyed per unique param combo and reset every frame.

- **Builtin font**: CP437 bitmap converted to SDF via `generate_builtin_msdf_font()`
- **External fonts**: Loaded via `loadMSDFFont(atlasPath, metricsJson)`, atlas uploaded with linear (not sRGB) texture format
- **Shader params** (per uniform buffer): slot 0 = SDF metrics, slots 1-2 = outline, slots 3-4 = shadow

#### Rendering Pipeline — Pass Order

The full per-frame GPU rendering pipeline executes in this order:

```
1. Radiance GI (compute)     — seed emissives/occluders, cascade ray-march, merge
2. Sprite batch (instanced)  — instanced quad rendering, sorted by layer + texture
3. Geometry batch (triangles) — colored triangles/lines, LoadOp::Load (overlay, no clear)
4. GI compose                — sample GI texture, additive blend onto scene
5. Post-process              — bloom, blur, vignette, CRT, custom effects
```

The geometry pipeline (`core/renderer/geometry.rs`, `shaders/geom.wgsl`) draws all shape primitives (circles, lines, triangles, arcs, sectors, ellipses, rings, capsules, polygons) as colored triangles via a dedicated `TriangleList` render pipeline. It shares the sprite pipeline's camera bind group and renders after the sprite batch using `LoadOp::Load` (overlay on top of sprites, no clear). Lines are expanded into quads (2 triangles) on the CPU side.

#### Particle Simulation (Rust-Native)

Particle simulation runs in Rust (`core/src/scripting/particle_ops.rs`) for performance. TS creates emitters via `op_create_emitter(configJSON)`, then each frame calls `op_update_emitter(id, dt, cx, cy)` which runs integration, spawning, and killing in Rust using xorshift32 RNG and semi-implicit Euler. TS reads back packed sprite data via `op_get_emitter_sprite_data(id)` and renders via `drawSprite()`. This eliminates the O(N) per-particle op-crossing overhead of the previous pure-TS simulation.

### Physics (`core/physics/`)
- Homebrew 2D rigid body physics (not feature-gated. Runs in `arcane dev`, `describe` and `inspect`. `arcane test` and Node do not have it, see the [host audit](audits/host-boundaries.md))
- Shapes: AABB, circle, convex polygon
- SAT collision detection, sequential impulse solver
- Distance and revolute joint constraints
- Sleep system, spatial hash broadphase
- Raycasts, AABB overlap queries

### Audio (`core/audio/`)
- Sound loading and playback via rodio
- Looping, per-sound volume, master volume
- Runs on a dedicated background thread

### Scripting (`core/scripting/`)
- V8 embedding via deno_core
- Script hot-reload (creates fresh V8 isolate on file change)
- FFI bridge between TS game logic and Rust systems
- Op files: `render_ops.rs` (sprites, camera, tilemap, lighting, audio), `physics_ops.rs` (bodies, constraints, queries), `geometry_ops.rs` (triangles, line segments via GeoState), `particle_ops.rs` (emitter lifecycle, simulation via ParticleState), `replay_ops.rs` (physics snapshots), `target_ops.rs` (render-to-texture)

### Platform (`core/platform/`)
- Windowing (winit)
- Input handling (keyboard, mouse, gamepad via gilrs, multi-touch)

## TypeScript Runtime

The TypeScript runtime is where games are built. It runs in two modes:

1. **Hosted** — inside the Rust engine, with rendering and platform access
2. **Headless** — standalone in Node/Deno, no engine, for testing and tooling

### State (`runtime/state/`)
- State tree with typed schemas
- Transactions with diffs
- Query API for filtering and selecting entities
- Observation/subscription system

#### Transaction isolation

[`transaction`](../runtime/state/transaction.ts) computes one diff from the original state to the final result. [`dispatch`](../runtime/state/store.ts) publishes that result on success, records one history entry, refreshes affected indexes and notifies observers. If a mutation throws, the store keeps the original state and publishes nothing.

Store-backed agent actions commit through the same `dispatch`. The history entry has one mutation of type `action`, described by the action name and its JSON arguments. `replaceState` is the separate restore path. It refreshes the component index but skips history and observers. Agent rewind uses it. See [agent commits](#agent-protocol-runtimeagent) for the guarantees of each adapter.

| Operation | Data exposed to the callback | What commits |
| --- | --- | --- |
| `set`, `push`, `removeKey` | No callback | A path copy with the requested change |
| `update` | A writable copy of the selected value | The return value, which can be the edited copy |
| `removeWhere` | A separate copy of each item | Only the removal decision. Compare IDs when matching objects |
| Custom `Mutation.apply` in a transaction | A writable copy of the whole current state | The returned state |

Prefer `update("player.hp", ...)` for frequent edits. A scalar needs no draft. An object update copies the selected subtree, preserving aliases inside it. A reference outside that path still points to the original object. Custom callbacks can reach any path, so their cost scales with the whole state. Measure with `node scripts/bench-transaction.mjs`, optionally passing a baseline checkout directory.

Drafts support acyclic plain records and arrays. Copying a class instance, Map, Set, accessor or cycle fails the transaction. Treat inputs, committed values and snapshots as read-only outside a callback. Never keep a draft to edit later. Direct calls to a custom `apply` bypass the transaction boundary. Arcane RNG handles in a draft have their own cursors. Other functions retain their identity. Writing through a captured reference or performing I/O changes something outside the draft. Defer those effects until commit.

Writable copies let a transform edit its input and return it. Freezing the original would change caller-owned objects and reject those edits. Restricting transactions to built-in primitives would break games that define their own mutations.

#### Logical snapshots

Use [the state codec](../runtime/state/snapshot-codec.ts) for a game state that will resume execution. Replay, property checks, TAS checkpoints, agent simulation and rewind all use the same copy rules. A restored RNG continues from the saved cursor. Creating another RNG from the seed would repeat earlier draws.

```ts
import { createRng, encodeSnapshot, decodeSnapshot } from "@arcane/runtime/state";

const game = { rng: createRng(7), turn: 1 };
game.rng.int(1, 20);
const saved = encodeSnapshot(game);
const left = decodeSnapshot<typeof game>(saved);
const right = decodeSnapshot<typeof game>(saved);
const roll = left.rng.int(1, 20); // right still has its original cursor
```

- `cloneSnapshot(game)` creates an independent in-memory branch. Multiple references to the same object or RNG remain shared inside that branch.
- `encodeSnapshot` writes JSON with format `arcane.snapshot`, version `1` and tagged data. It supports plain records, dense arrays, strings, booleans, finite numbers, null, explicit undefined and Arcane RNG handles. Keep callbacks, texture IDs and other host resources outside logical state and reconnect them after restore. A numeric resource ID is indistinguishable from a game number.
- Capture rejects cycles, non-finite numbers, accessors and unsupported values with a path such as `$.enemies[1].hp`. Decode validates the envelope, tags, references and RNG words. The generic type argument describes the expected game schema. Validate game-specific fields before replacing live state.
- For recordings, use `serializeRecording` and `deserializeRecording`. The latter also reads valid unversioned JSON recordings. A method or cursor already discarded by an older JSON writer cannot be recovered. Decode into a temporary value and retain the original bytes until validation succeeds.
- For save files, use [`createSaveStore`](../runtime/persistence/save.ts). It wraps the same encoding in a file with a save version, runs migrations and never overwrites data it cannot load. See [Save migrations](save-migrations.md), including [how recordings relate to save versions](save-migrations.md#recordings-and-save-versions).
- [WorldSnapshot](../runtime/testing/snapshot.ts) is a separate subsystem format. Pass `rng.snapshot()` to its `prng` field. To include logical state in its JSON-only `userData`, pass the string returned by `encodeSnapshot` and decode it on restore. Native physics snapshots, inspector JSON and file-watcher reloads have separate lifecycles.

### Systems (`runtime/systems/`)
- Declarative system/rule definitions
- The `extend` pattern for customization

### Rendering Bridge (`runtime/rendering/`)
- Sprite control from game logic
- Visual effect triggers
- Camera control
- UI component tree

The bridge translates high-level TypeScript commands into renderer instructions:

```
TypeScript                          Rust
─────────                          ────
drawSprite({...})           →      Batch sprite draw
submitSpriteBatch(f32arr)   →      Bulk sprite submission (one op, N sprites)
drawCircle(x, y, r, color) →      Geometry pipeline: colored triangles
setCamera(x, y, zoom)      →      Update view matrix
addPointLight(x, y, ...)   →      Update light uniform
drawText(str, x, y, opts)  →      Emit text command
updateParticles(id, dt)     →      Rust-native particle simulation + packed readback
```

For performance-critical paths, bulk submission is available:
- **Bulk sprite submission** (`op_submit_sprite_batch`): all frame sprites packed into a `Float32Array` and submitted in one op call instead of N individual calls.
- **Bulk physics readback** (`getAllBodyStates()`): read all body states in one op call instead of N `getBodyState()` calls.

### Procedural Generation (`runtime/procgen/`)
- Wave Function Collapse (WFC) algorithm for tile-based level generation
- Configurable adjacency rules per tile (north/east/south/west neighbor lists)
- Constraint system: `reachability()`, `exactCount()`, `minCount()`, `maxCount()`, `border()`, `custom()`
- `validateLevel()` — run constraints against a generated grid
- `generateAndTest()` — retry generation until constraints pass or max attempts reached
- Seeded PRNG for deterministic generation

### Testing (`runtime/testing/`)
- Universal test harness (`describe`, `it`, `assert`) that runs in both Node and V8
- **Snapshot replay**: `startRecording()` / `stopRecording()` / `replay()` — record input sequences and replay them deterministically against physics or game state
- **Replay diffing**: `diffReplays()` — compare two replay sessions to find divergence points
- **Property-based testing**: `checkProperty()` / `assertProperty()` — generate random input sequences, test invariants across many runs, with automatic shrinking on failure
- **Generators**: `randomKeys()`, `randomClicks()`, `randomActions()`, `combineGenerators()` — composable input generators for property tests
- State snapshots for determinism verification
- **Goal search**: `session.findInput()` runs a breadth-first search over listed inputs. Check `status` before drawing a conclusion:

| `status` | Meaning |
|---|---|
| `found` | `inputs` is a shortest sequence that reaches the goal |
| `not-within-frames` | Every listed input sequence up to the requested length was covered, and none reaches the goal. A longer one still might |
| `incomplete` | A limit stopped the search. `cause` names it, and `completeFrames` is the longest length fully covered. This is not evidence that the goal is unreachable |

States are merged only when their [logical snapshots](#logical-snapshots) are identical, including RNG cursors. The update function must depend only on the state and input it receives. A frame counter or input log in the state makes otherwise equal states distinct and uses up `maxStates` faster.

### Agent Protocol (`runtime/agent/`)
- Games that run on [`step`](simulation.md) pass `game`, `world` and `commit`. An agent action is then the same step as a key press
- `registerAgent()` installs `globalThis.__arcaneAgent` with `getState`, `inspect`, `describe`, `listActions`, `executeAction`, `simulateAction`, `rewind`, `captureSnapshot`
- Rust evaluates TS expressions via `eval_to_string` to interact with the agent
- HTTP inspector (`--inspector <port>` on `arcane dev`) polls requests in the frame callback
- **MCP server** — `arcane dev` starts JSON-RPC on an automatic port. Use `--mcp-port <port>` or `--no-mcp`. See the [tool reference](agent-tooling.md#available-tools) and query `tools/list` for the running version.

| | `game` | `store` | `getState` / `setState` |
|---|---|---|---|
| Executed action | One `step`, then one `commit` call with its result | One `dispatch`: state, history entry, component index, then observers | One `setState` call with a new state |
| Preview, unknown action, invalid arguments, refusal, rule or handler error | `commit` is not called | Nothing changes and nothing is recorded | `setState` is not called |
| Rewind | One `commit` call with the first world and no events | `replaceState`: no history entry and no notification | One `setState` call, indistinguishable from an action |
| What changed | The step's events, also in the result | Diff, history and notifications | The game's responsibility |

Handlers receive a detached copy. A handler that reaches live state through a closure is outside this isolation, as is any external effect. `result.state` is the live state, so treat it as read-only.

If a store observer throws, the action is already committed and the remaining observers are skipped. The result has `ok: true` and an `error` describing the observer failure. Do not retry it. If a plain `setState` throws, the result has `ok: false`, but Arcane cannot tell whether the setter had already changed the state.

## Directory Structure

```
arcane/
├── core/                    # Rust engine core
│   ├── renderer/            # wgpu-based 2D renderer
│   │   ├── mod.rs           # Renderer: GPU, sprites, textures, camera, lighting
│   │   ├── scene.rs         # Frame order: world, GI, screen space
│   │   ├── sprite.rs        # Instanced quad rendering + lighting
│   │   ├── geometry.rs      # GPU geometry batch: colored triangles/lines for shapes
│   │   ├── tilemap.rs       # Tile data, atlas UV, camera culling
│   │   ├── lighting.rs      # Point lights, ambient, GPU uniform
│   │   ├── radiance.rs      # Radiance Cascades 2D GI compute pipeline
│   │   ├── rendertarget.rs  # Off-screen render targets (render-to-texture)
│   │   ├── msdf.rs          # MSDF font atlas, glyph metrics, SDF shader
│   │   ├── shader.rs        # Custom WGSL fragment shaders, 16 vec4 uniforms
│   │   ├── postprocess.rs   # Bloom, blur, vignette, CRT effects
│   │   └── shaders/
│   │       ├── sprite.wgsl
│   │       ├── geom.wgsl    # Geometry pipeline vertex/fragment shader
│   │       ├── radiance.wgsl
│   │       └── msdf.wgsl
│   ├── audio/               # rodio-based sound loading + playback
│   ├── physics/             # Homebrew 2D rigid body physics
│   ├── agent/               # HTTP inspector + MCP server
│   ├── scripting/           # V8 embedding, hot-reload, render/physics/geometry/particle/replay/target ops
│   └── platform/            # Windowing (winit), input (keyboard, mouse, gamepad, touch)
│
├── runtime/                 # TypeScript game runtime
│   ├── state/               # State tree, transactions, queries, PRNG
│   ├── systems/             # Declarative system/rule definitions
│   ├── rendering/           # TS → Rust renderer bridge
│   │   ├── sprites.ts       # drawSprite(), clearSprites()
│   │   ├── camera.ts        # Camera control, follow, bounds, deadzone
│   │   ├── tilemap.ts       # Tilemaps, layers, auto-tiling
│   │   ├── lighting.ts      # Lights, GI, emissives, occluders, day/night
│   │   ├── text.ts          # Bitmap + MSDF text, outlines, shadows
│   │   ├── animation.ts     # Sprite animation
│   │   ├── animation-fsm.ts # Animation state machine, transitions, blending
│   │   ├── audio.ts         # Sound loading, playback, music
│   │   ├── postprocess.ts   # Post-processing effects
│   │   ├── rendertarget.ts  # Render-to-texture API
│   │   ├── transition.ts    # Screen transitions (fade, wipe, iris, pixelate)
│   │   ├── nineslice.ts     # Nine-slice sprite rendering
│   │   ├── trail.ts         # Trail/ribbon renderer
│   │   ├── juice.ts         # Impact combinator (hitstop + shake + flash)
│   │   ├── floatingtext.ts  # Floating text / damage numbers
│   │   ├── typewriter.ts    # Progressive text reveal
│   │   ├── isometric.ts     # Isometric coordinate system (diamond projection)
│   │   ├── iso-tilemap.ts   # Isometric tilemap renderer with depth sorting
│   │   ├── hex.ts           # Hex cube coordinates (q + r + s = 0)
│   │   └── hex-tilemap.ts   # Hex tilemap renderer
│   ├── ui/                  # Buttons, sliders, checkboxes, text input, layout
│   │   ├── primitives.ts    # drawRect(), drawPanel(), drawBar(), drawLabel()
│   │   ├── shapes.ts        # drawCircle(), drawLine(), drawPolygon(), drawArc()
│   │   ├── colors.ts        # Color manipulation utilities
│   │   ├── palette.ts       # Predefined color palettes
│   │   ├── button.ts        # createButton(), updateButton(), drawButton()
│   │   ├── toggle.ts        # createCheckbox(), createRadioGroup()
│   │   ├── slider.ts        # createSlider(), updateSlider(), drawSlider()
│   │   ├── text-input.ts    # createTextInput(), updateTextInput()
│   │   ├── layout.ts        # verticalStack(), horizontalRow(), anchorTo()
│   │   └── focus.ts         # createFocusManager(), tab navigation
│   ├── input/               # Input action mapping system
│   │   ├── actions.ts       # createActionMap(), mapKey(), isActionActive()
│   │   ├── presets.ts       # WASD_ARROWS, GAMEPAD_STANDARD presets
│   │   └── types.ts         # ActionMap, InputBinding types
│   ├── game/                # High-level game helpers
│   │   ├── game.ts          # createGame() bootstrap
│   │   ├── entity.ts        # Lightweight entity handles (sprite + physics)
│   │   ├── collision.ts     # Collision event registry + callbacks
│   │   ├── hud.ts           # hud.text(), hud.bar(), hud.label() shortcuts
│   │   ├── widgets.ts       # captureInput(), autoUpdate* widget helpers
│   │   ├── transform.ts     # Scene node hierarchy, world transforms
│   │   ├── sprite-group.ts  # Sprite grouping utilities
│   │   └── platformer.ts    # Platformer-specific helpers
│   ├── physics/             # Physics world, body, constraint, query wrappers
│   ├── procgen/             # Wave Function Collapse, constraints, validation
│   ├── scenes/              # Scene stack, transitions, lifecycle
│   ├── persistence/         # Save/load, migrations, auto-save
│   ├── tweening/            # Tween, easing, sequence, parallel, stagger
│   │   ├── tween.ts         # tween(), updateTweens(), pauseTween()
│   │   ├── easing.ts        # 30 easing functions
│   │   ├── chain.ts         # sequence(), parallel(), stagger()
│   │   └── helpers.ts       # Tween utility functions
│   ├── particles/           # Particle emitter with pooling
│   │   ├── emitter.ts       # spawnEmitter(), updateParticles()
│   │   └── presets.ts       # Particle presets (fire, smoke, sparks)
│   ├── pathfinding/         # A* pathfinding
│   │   ├── astar.ts         # findPath() A* with binary min-heap
│   │   └── hex.ts           # Hex A* pathfinding + flood-fill reachable
│   ├── agent/               # Agent protocol, MCP tools, describe
│   └── testing/             # Harness, snapshots, replay, property-based testing
│
├── cli/                     # The arcane CLI
│   └── commands/
│       ├── dev.rs           # arcane dev (window + game loop + hot-reload)
│       ├── test.rs          # arcane test (V8 headless test runner)
│       ├── describe.rs      # arcane describe (text state description)
│       ├── inspect.rs       # arcane inspect (query state paths)
│       ├── init.rs          # arcane init (initialize project in current dir)
│       ├── new.rs           # arcane new (create new project directory)
│       ├── mcp_bridge.rs    # arcane mcp (stdio MCP bridge)
│       └── type_check.rs    # arcane check (TypeScript type checking)
│
└── demos/                   # Genre-spanning demo games
```

This separation means:
- Game logic is testable without a GPU
- The renderer can be optimized without changing game code
- Visual effects don't leak into game state

## Headless Mode

The critical design constraint: **everything the agent writes must be testable headless**, without the Rust engine running.

```typescript
import { createStore } from '@arcane/runtime/state'
import { seed, rollDice } from '@arcane/runtime/state'

// No engine. No GPU. No window. Just logic.
const store = createStore({
  player: { hp: 20, maxHp: 20, x: 5, y: 5 },
  rng: seed(42),
})

// Pure function: state in, state out
function takeDamage(state: typeof store.state, amount: number) {
  return { ...state, player: { ...state.player, hp: Math.max(0, state.player.hp - amount) } }
}
```

Game logic is pure functions over state. The engine core provides performance, not correctness.

## Dependency Choices

| Dependency | Purpose | Why |
|---|---|---|
| wgpu 24 | GPU rendering | Cross-platform (Vulkan, Metal, DX12, WebGPU) |
| deno_core 0.385 | V8 embedding | Solved Rust↔V8 FFI, performant data bridge |
| winit 0.30 | Windowing | Standard Rust windowing, cross-platform |
| rodio 0.20 | Audio | Sound loading, mixing, playback |
| image 0.25 | Texture loading | PNG/JPEG decoding |
| tiny_http 0.12 | Inspector/MCP | HTTP server for agent protocol |
| notify 7 | Hot-reload | File watching for `arcane dev` |

See [Technical Decisions](technical-decisions.md) for detailed rationale.
