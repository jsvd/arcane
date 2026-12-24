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

Each frame carries its own list of lights. The sprite shader samples them in the fragment stage.

- **Point lights**: position, radius, color, intensity
- **Directional lights**: angle, color, intensity (infinite distance, parallel rays)
- **Spot lights**: position, angle, spread cone, range, color, intensity
- **Ambient light**: global RGB tint (default white = no darkening)

#### Materials

A material gives sprites a normal map, an emissive map, or both. `createMaterial()` returns a handle that any number of sprites, atlas frames and tiles share. Sprites without one use the same shader, bindings and packed layout as before. The code is in `core/src/renderer/material.rs` and `shaders/material.wgsl`.

| | Normal map | Emissive map |
|---|---|---|
| Meaning | Red is right, green is up in the image, blue is towards the viewer. 128 is zero, so `(128, 128, 255)` is exactly flat | Light that the pixel gives off |
| Color space | Linear: values are used as they are | sRGB, like color textures |
| Alpha | Ignored | Straight. A transparent pixel gives off nothing |
| Absent, or failed to load | Flat | Black |

- **Texture space**: both maps have the layout of the color texture and use its UVs and its filtering. They may have another resolution. Flips, rotation, negative sizes and mirrored UVs turn the normals with the picture.
- **Not a normal**: a pixel whose blue is 128 or less faces away from the viewer, such as black padding. It counts as flat.
- **Coverage**: only the color texture, tint and opacity decide it. Emission fades with them, but the tint does not color it.

```
falloff  = smoothstep(radius, 0, distance) * intensity
facing   = max(dot(normal, toLight) / dot(flat, toLight), 0)   lights hang radius / 2 above the sprites
lit      = texture * tint * clamp(ambient + sum(light color * falloff * facing), 0, 1)
pixel    = lit * (1 + GI) + emissive * emissiveIntensity
```

`facing` is 1 for a flat normal, so a flat map looks like no map, and a lamp keeps its brightness when a wall gets relief. Only point lights shade normals. Ambient light and GI have no direction. Directional and spot lights exist only in GI.

GI multiplies the finished world by `1 + GI`. The material shader reads the same light texture and divides emission by that factor first. So emission is counted once, and sprites on top still hide it. Emission lights nothing else. Add an `addEmissive()` rectangle for that.

Screen space is unlit, and emission is added there too. A custom `shaderId` decides the whole look, so the material is left out.

**Fallback**: a map that cannot be read, has a side of 0 or more than 8192 pixels, or has the wrong number of bytes, is reported in the log and is then absent. `createMaterial()` throws for pixels that could never work. Materials need no optional GPU feature. They use 4 bind groups, 4 sampled textures and 2 samplers, which is within the limits that the engine asks every backend for. There is no simpler shader for weaker devices: a device without these limits cannot start the engine at all.

**Cost** for 1,000 sprites of 16×16 with 64×64 textures and 4 lights:

| | Draw calls | Pipelines | Bind groups | Texture memory | Record | Until drawn |
|---|---:|---:|---:|---:|---:|---:|
| No material | 1 | 1 | 3 | 16 KB | 0.30 ms | 3.7 ms |
| One material with both maps | 1 | 1 | 5 | 48 KB | 0.40 ms | 7.1 ms |
| Every second sprite | 2 | 2 | 6 | 48 KB | 0.58 ms | 5.6 ms |
| Four materials with the same maps | 4 | 1 | 11 | 48 KB | 0.76 ms | 7.5 ms |

The times are medians of 120 frames of 640×480 in a debug build on Mesa's software Vulkan with 2 cores. They do not describe real hardware. The counts hold everywhere, and `a_thousand_sprites_stay_in_one_batch_per_material` in `core/tests/renderer_gpu_tests.rs` checks them. A map takes 4 bytes per pixel. Pipelines and shaders of materials are made with the first `createMaterial()`.

#### Masks and Depth

Both are opt-in. A pass without them has no depth-stencil attachment and draws as before, in layer order. The code is in `core/src/renderer/depth_stencil.rs` and `scene.rs`. The [guide for game authors](../templates/default/docs/rendering.md#depth-within-a-layer) shows how to use them.

| | `depth` on a sprite | `withMask(area, draw)` |
| --- | --- | --- |
| Does | Orders sprites within a layer | Limits draws to an area, or to the outside of it |
| Works for | Sprites, atlas frames, animated sprites | Sprites, tiles, text, shapes, SDF, custom shaders, materials |
| Uses | The depth buffer | The stencil buffer |

**Order within a layer:**

1. Sprites without a depth.
2. Cutouts: sprites with a depth. A pixel is opaque, or left out if its alpha is below 0.5. They write depth, so their order does not matter and they batch by texture.
3. Translucent sprites with a depth, from far to near. They are tested against the depth of the cutouts and write none.
4. Shapes, then SDF. They have no depth and are on top.

A sprite is translucent if it says so, or if its opacity or tint alpha is below 1, its blend mode is not `alpha`, or it has a custom shader. With equal depth, translucent sprites are on top. Two cutouts of equal depth are ordered by shader, texture and material, and then by drawing.

**Any finite depth works, without a range to set up.** The renderer replaces the depths of a pass by their ranks, layer first. So two depths that differ as 32-bit numbers always stay apart, and a higher layer covers all depths of a lower one. A pass can hold 8 million distinct depths. A sprite has one depth for all its pixels. Something long that crosses others has to be cut into pieces.

**Masks** are drawn into the stencil when a draw needs them. Nested masks add up, and a mask limits only draws on the surface where it was opened. The world and the screen see the same area: its world part moves with the camera. Masks do not change the order of layers. On one layer, masked draws come after others of the same kind.

| | What happens |
| --- | --- |
| Create | When a surface first needs it: the window, or a render target. It takes 4 bytes per pixel in most drivers. The window and the texture that effects read share one |
| Clear | Depth at the start of every pass. The stencil every time another mask is needed. So nothing stays for the next pass, target or frame |
| Load | Depth is kept between the render passes of one pass. The stencil never is |
| Resize | The attachment is made again when its surface has another size |
| Free | With its render target, or on hot reload |

**Without a stencil buffer**: WebGPU requires the format `depth24plus-stencil8`. The engine still asks the driver. If it is missing, sprites are sorted by depth instead, which gives the same picture with more batches. Masked draws are then shown whole, and the log says so once. A game stays playable that way, while leaving them out could hide all of it.

**Not supported:**

- A depth for shapes, SDF, text and tilemaps. Put them on a layer above or below.
- Soft edges. Cutouts and masks have hard ones, so a texture with smooth edges needs `translucent: true`.
- An area made with a `shaderId`, MSDF text or SDF shapes. `withMask()` throws.
- Masks for lights and GI. They reach masked draws like any others.
- More than 254 masks inside each other.

**Cost** for 1,000 sprites of 16×16 with 8 textures at 640×480:

| | Render passes | Draw calls | Extra memory | CPU to record | Until the GPU is done |
| --- | ---: | ---: | ---: | ---: | ---: |
| Layers only, before this feature | 1 | 8 | – | 0.42 ms | 3.5 ms |
| Layers only | 1 | 8 | – | 0.42 ms | 3.5 ms |
| Every sprite has a depth | 1 | 8 | 1.2 MB | 0.55 ms | 4.4 ms |
| The same, sorted without a depth buffer | 1 | 464 | – | 7.6 ms | 13 ms |
| One mask | 1 | 9 | 1.2 MB | 0.49 ms | 2.8 ms |
| Eight masks | 8 | 16 | 1.2 MB | 1.4 ms | 7.8 ms |

The times are medians of 300 frames with an optimized engine on Mesa's software Vulkan with 2 busy cores. They do not describe real hardware. The counts hold everywhere. A draw call makes one buffer. Without masks and depth, the numbers of buffers, textures, bind groups and pipelines are the same as before. Pipelines for masks and depth are made when they are first needed, which can make that frame longer.

#### Meshes

`drawMesh()` draws textured triangles instead of the quad of a sprite. A mesh is a sprite command with other vertex buffers (`core/src/renderer/mesh.rs`). So it has the same shaders, layers, depth, masks, lights, materials, blend modes and custom shaders, and keeps its place among sprites of the same texture.

| | Uploaded | Size |
| --- | --- | ---: |
| Triangles, UVs and positions at rest | Once, with the first draw. They stay until a hot reload | 6 bytes per triangle, 16 per vertex |
| Positions of a deformed mesh | Every frame, for each draw | 8 bytes per vertex |
| A mesh at rest, or a stiff one in a hand | Never again | – |

Meshes at rest that follow each other with the same texture and material share a draw call. A deformed mesh has one of its own.

A normal map turns with every triangle. The directions of the texture come from screen derivatives, in shader functions that only meshes use.

**Cost** of 100 meshes with 200 vertices and 198 triangles each, next to 1,000 sprites:

| | Draw calls | Uploaded per frame | Record |
| --- | ---: | ---: | ---: |
| 1,000 sprites | 1 | – | 0.4 to 0.9 ms |
| 100 meshes at rest | 1 | – | 0.4 to 0.5 ms |
| 100 deformed meshes | 100 | 160 KB | 4 to 18 ms |

The times are the medians of five runs in a debug build, on Mesa's software Vulkan with 2 very busy cores. They do not describe real hardware. The counts and bytes hold everywhere, and `a_moving_mesh_uploads_only_its_positions` in `core/tests/renderer_gpu/meshes.rs` checks them. Sprites without a mesh have the same draw calls, buffers, bind groups and pipelines as before. Pipelines for meshes are made when they are first needed.

**Not supported:** UVs that move, vertex colors, more than 65,536 vertices in a mesh, and a depth for each vertex. The Rust side leaves out a mesh whose vertices are missing. It does not check indices, because `compileMesh()` did.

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

A frame is an ordered list of passes. A pass has a target (a render target or the window), a space (`world` or `screen`) and its own sprites, shapes and SDF shapes. A later pass covers an earlier one, whatever the layers are. Within a pass, the layer decides. At the same layer, sprites come first, then shapes, then SDF. Sprites with a [depth](#masks-and-depth) come after those without one.

```
1. Render targets            — passes of each target, in the order the game began them
2. Radiance GI (compute)     — seed emissives/occluders, cascade ray-march, merge
3. World passes              — through the camera, lit
4. GI compose                — sample GI texture, additive blend onto the world
5. Screen passes             — in viewport pixels, unlit
6. Post-process              — bloom, blur, vignette, CRT, custom effects
```

`runtime/host/frame.ts` builds the list and `core/renderer/scene.rs` draws it. Today a game fills at most one world and one screen pass per target. The renderer takes any number.

The geometry pipeline (`core/renderer/geometry.rs`, `shaders/geom.wgsl`) draws all shape primitives (circles, lines, triangles, arcs, sectors, ellipses, rings, capsules, polygons) as colored triangles via a dedicated `TriangleList` render pipeline. It shares the sprite pipeline's camera bind group. Lines are expanded into quads (2 triangles) on the CPU side.

### Physics (`core/physics/`)
- Homebrew 2D rigid body physics (not feature-gated. Runs in `arcane dev`, `arcane test`, `describe` and `inspect`. In Node every physics function throws)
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
- Script [hot-reload](testing-hot-reload.md) (tries new code in a second V8 isolate, which takes over only if it works)
- FFI bridge between TS game logic and Rust systems
- Op files: `frame_ops.rs` (frame input, frame settings, passes), `render_ops.rs` (loading assets, audio, save files), `physics_ops.rs` (bodies, constraints, queries)

### Platform (`core/platform/`)
- Windowing (winit)
- Input handling (keyboard, mouse, gamepad via gilrs, multi-touch)

## TypeScript Runtime

The TypeScript runtime is where games are built. It runs on one of two [hosts](#hosts-runtimehost), with the same code:

1. **Native** — inside `arcane dev`, with a window, sound and save files
2. **Headless** — in Node, `arcane test`, `describe` and `inspect`, for testing and tooling

### Hosts (`runtime/host/`)

A [`Host`](../runtime/host/types.ts) is whatever runs a game and carries out what it asks for. It is chosen once, when the engine loads. No other engine code looks for the native engine, and a test checks that.

```
host.readFrame()   →   FrameInput    time, viewport, keys, mouse, gamepad, touches
                       your onFrame callback
host.submitFrame() ←   FrameOutput   camera, lights, passes, shader parameters, audio
```

- **Input is one value per frame.** Everything that a frame reads stays the same until the next one. A recorded `FrameInput` could drive a game the same way.
- **State lives in TypeScript.** Camera, bounds, tilemaps, lights and font metrics are ordinary variables that go out with the frame. Reading them back gives the same answer on both hosts.
- **`load(asset)` answers at once** with an ID. The pixels or samples may arrive later.
- **The headless host keeps IDs, saves and the last frame.** Tests read that frame with [`recordFrame()` and `playFrame()`](../runtime/testing/frames.ts). It draws and plays nothing.
- **What a host cannot do is an error**, not a silent zero. Physics in Node is the one case.

| | `arcane dev` | `arcane test`, `describe`, `inspect` | Node |
|---|---|---|---|
| Frames | Drawn | Kept for reading | Kept for reading |
| Input | Window and devices | Idle, or what the test gives | Idle, or what the test gives |
| Physics | Yes | Yes | Throws |
| Save files | On disk | In memory | In memory |

See [ADR-022](technical-decisions.md#adr-022-one-host-interface) for the reasons and the [host audit](audits/host-boundaries.md) for the measurements.

### Simulation (`runtime/sim/`)
- A game is data plus rules: typed actions, ordered systems and reactions to events
- One function, `step`, applies them for player input, agents, previews, tests and replays
- See [Simulation](simulation.md)

### Height (`runtime/spatial/`)
- Levels with stacked floors as plain data: volumes, holes and connections with stable IDs
- Pure queries: the floor below a point, what occupies a box, head clearance, what is drawn at a pixel, what stops a line of sight or a projectile
- Movement: one definition of a legal step for walkers and fliers, used by rules and by the path search
- Levels as data: `compileLevel` checks rooms, blocks, connections and places, and makes the space from them. Decoration stays outside it
- See [Height and Stacked Surfaces](spatial.md) and [World Authoring](world-authoring.md#levels-as-data)

### State (`runtime/state/`)
- Seeded PRNG: pure functions and a handle
- Snapshot codec for logical state
- `computeDiff` between two states
- Query helpers for filtering and selecting entities

#### Logical snapshots

Use [the state codec](../runtime/state/snapshot-codec.ts) for a game state that will resume execution. Recordings, saves, property checks, rewind and the `getState`/`setState` agent adapter use the same copy rules. A restored RNG continues from the saved cursor. Creating another RNG from the seed would repeat earlier draws.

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
- For recordings, use `encodeRecording` and `decodeRecording` from [`runtime/sim`](simulation.md#recordings). They also check the shape of the recording. Objects that worlds have in common are written once.
- For save files, use [`createSaveStore`](../runtime/persistence/save.ts). It wraps the same encoding in a file with a save version, runs migrations and never overwrites data it cannot load. See [Save migrations](save-migrations.md), including [how recordings relate to save versions](save-migrations.md#recordings-and-save-versions).
- A `World` made by `step` is plain data, so it needs no special case: its random cursor is stored as numbers. Native physics cannot be captured. A [hot reload](testing-hot-reload.md) carries such a world over to the new code. Inspector JSON is for display only.


### Rendering Bridge (`runtime/rendering/`)
- Sprite control from game logic
- Visual effect triggers
- Camera control
- UI component tree

Drawing functions pack what they are given into the current frame. The host gets all of it at the end:

```
TypeScript                          In the frame
─────────                          ────────────
drawSprite({...})           →      21 values in the pass's sprite buffer
drawMesh(mesh, {...})       →      The same 21 values, and the vertices if it is deformed
drawTilemap(id)             →      One sprite per visible tile, in order with other sprites
drawText(str, x, y, opts)   →      One sprite per glyph, and the text for tests
drawCircle(x, y, r, opts)   →      Triangles in the pass's shape buffer
setCamera(x, y, zoom)       →      frame.camera
addPointLight(x, y, ...)    →      frame.lighting.pointLights
```

The native host makes one call for each kind of draw in a pass, whatever the number of sprites. Physics calls go to Rust one by one, because batching them gained nothing. To read many bodies, use `getAllBodyStates()`.

### Bones and Poses (`runtime/rig/`)
Three kinds of plain data stay apart, so each can be exchanged:

| Data | Has | Knows nothing of |
|---|---|---|
| `Skeleton` | Bones with parents, and named sockets | Meshes, textures, animation |
| `Mesh` | Positions, UVs, triangles, and weights by bone name | Textures and animation |
| `Clip`, `Pose` | Offsets from rest, by bone name | Meshes, textures and the size of the bones |

```
samplePose(clip, time) → blendPoses(a, b, amount) → placeBones(skeleton, pose) → deformMesh(mesh, bones) → drawMesh()
                                                                               → placeSocket(bones, "hand", at)
```

- All of it is TypeScript without a window. It uses `sin()` and `cos()` from `runtime/sim`, so rules may ask where a blade is, and `node scripts/check-parity.mjs` finds the same bones and vertices in Node and embedded V8.
- The `compile` functions refuse wrong indices, circles of bones, missing bones, weights that do not add up to 1 and keys out of order. The error has every problem with its file and place, such as `arm.json: weights[7]`.
- A vertex is the weighted mean of where its bones take it (linear blend skinning). A joint that bends far gets thinner. More columns do not help, a corrective bone does.
- One character of the [demo](../demos/marionette/marionette.ts) has 14 bones and 240 vertices. Its pose and its vertices took 0.15 ms in Node on the busy machine of the table above.
- There is no importer. [ADR-027](technical-decisions.md#adr-027-bones-and-meshes-in-a-format-of-our-own) compares formats.

See the [guide for game authors](../templates/default/docs/animation.md#characters-with-bones).

### Procedural Generation (`runtime/procgen/`)
- Wave Function Collapse (WFC) algorithm for tile-based level generation
- Configurable adjacency rules per tile (north/east/south/west neighbor lists)
- Constraint system: `reachability()`, `exactCount()`, `minCount()`, `maxCount()`, `border()`, `custom()`
- `validateLevel()` — run constraints against a generated grid
- `generateAndTest()` — generate many levels and count how many pass a test
- `regenerate()` — generate again, for any generator, until a level is good or the attempts run out. It keeps the original seed and every reason
- Seeded PRNG for deterministic generation

### Testing (`runtime/testing/`)
- Universal test harness (`describe`, `it`, `assert`) that runs in both Node and V8
- **Frames**: `recordFrame(draw)` returns what a function drew, `playFrame(input)` runs the game's `onFrame` callback once with the given keys, mouse and time
- **Sessions**: `createTASSession()` plays a game tick by tick, with named checkpoints and branches. It uses the game's own actions and its history is a [recording](simulation.md#recordings). [`seek` and `fork`](simulation.md#seek-and-fork) go to any tick of one
- **Random play**: `checkRandomPlay()` plays seeded random games, checks the [invariants](simulation.md#invariants) of the game after each step and shortens a failing game
- **Every state**: `checkReachableStates()` visits [every state](simulation.md#every-reachable-state) a small game can get to. It checks the invariants, whether a goal can be reached, and whether it can still be reached from everywhere
- **Corpora**: `playCorpus()` lets scripted policies play many seeds, and `compareCorpora()` compares two versions of a game [seed by seed](simulation.md#comparing-versions-of-a-game), with sample sizes and intervals
- **Verification reports**: `createReport()`, `reportText()` and `assertPassed()` keep "passed within these bounds" apart from "proved", and never pass a check that did not apply or did not finish
- **Goal search**: `session.findActions()` runs the same breadth-first search over listed moves, each the actions of one tick, until it finds a goal. Check `status` before drawing a conclusion:

| `status` | Meaning |
|---|---|
| `found` | `ticks` is a shortest way to the goal. Give it to `session.play()` |
| `not-within-ticks` | Every sequence of listed moves up to `maxTicks` was covered, and none reaches the goal. A longer one still might |
| `incomplete` | `maxStates` stopped the search. `completeTicks` is the longest length fully covered. This is not evidence that the goal is unreachable |

States are merged only when their [logical snapshots](#logical-snapshots) are identical, including the random cursor. The tick does not count. A turn counter or message log in the state makes otherwise equal states distinct and uses up `maxStates` faster.

### Agent Protocol (`runtime/agent/`)
- Games that run on [`step`](simulation.md) pass `game`, `world` and `commit`. An agent action is then the same step as a key press
- `registerAgent()` installs `globalThis.__arcaneAgent` with `getState`, `inspect`, `describe`, `listActions`, `executeAction`, `simulateAction`, `observe`, `play`, `rewind`, `captureSnapshot`, and `request` for tools
- Every observation has the tick, input and probes of one frame. An action can name the [tick it was decided for](agent-tooling.md#ticks-and-stale-actions)
- Games on `step` also answer [questions about their rules](agent-tooling.md#questions-about-the-rules). `queries.ts` works on a manifest and `ask.ts` finds the data. The CLI and MCP only pass the answers on
- Rust evaluates TS expressions via `eval_to_string` to interact with the agent
- HTTP inspector (`--inspector <port>` on `arcane dev`) answers requests before each frame
- **MCP server** — `arcane dev` starts JSON-RPC on an automatic port. Use `--mcp-port <port>` or `--no-mcp`. See the [tool reference](agent-tooling.md#available-tools) and query `tools/list` for the running version.

| | `game` | `getState` / `setState` |
|---|---|---|
| Executed action | One `step`, then one `commit` call with its result | One `setState` call with a new state |
| Preview, unknown action, invalid arguments, refusal, rule or handler error | `commit` is not called | `setState` is not called |
| Rewind | One `commit` call with the first world and no events | One `setState` call, indistinguishable from an action |
| What changed | The step's events, also in the result | The game's responsibility |
| Legal actions | Listed by the check that every step makes | Unknown until simulated |
| Tick | `world.tick`, and a hash of the world | Counts every frame and every write, because either may change the state |

The second column is for demos that change variables from a frame callback. It cannot guarantee what `step` does:

- A handler that writes outside the state it is given, such as a module variable, a camera or physics, has done so even in a preview. So has one that draws from an outside RNG.
- A `setState` that writes only some fields, or none, still reports success. A rewind restores only those fields.
- Nothing checks that player input does the same as an agent action, and there are no events.
- A handler cannot refuse with a reason. One that returns the state unchanged reports success.

`result.state` is the live state, so treat it as read-only. If `commit` throws after the world changed, the result has `ok: true` and an `error`. Do not retry it. If `setState` throws, the result has `ok: false`, but Arcane cannot tell whether the setter had already changed the state.

## Directory Structure

```
arcane/
├── core/                    # Rust engine core
│   ├── renderer/            # wgpu-based 2D renderer
│   │   ├── mod.rs           # Renderer: GPU, sprites, textures, camera, lighting
│   │   ├── frame.rs         # Frame and Pass: what one frame shows
│   │   ├── requests.rs      # Textures, shaders, effects and targets to create or free
│   │   ├── scene.rs         # Draws passes in order: targets, world, GI, screen space
│   │   ├── depth_stencil.rs # Masks and depth
│   │   ├── sprite.rs        # Instanced quad rendering + lighting
│   │   ├── mesh.rs          # Textured triangles for sprites
│   │   ├── geometry.rs      # GPU geometry batch: colored triangles/lines for shapes
│   │   ├── lighting.rs      # Point lights, ambient, GPU uniform
│   │   ├── radiance.rs      # Radiance Cascades 2D GI compute pipeline
│   │   ├── rendertarget.rs  # Off-screen render targets (render-to-texture)
│   │   ├── msdf.rs          # MSDF font atlas and text shader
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
│   ├── scripting/           # V8 embedding, hot-reload, frame/render/physics ops
│   └── platform/            # Windowing (winit), input (keyboard, mouse, gamepad, touch)
│
├── runtime/                 # TypeScript game runtime
│   ├── host/                # Host interface, native and headless hosts, the frame being built
│   ├── sim/                 # defineGame, createWorld, step
│   ├── state/               # PRNG, snapshot codec, diffs, queries
│   ├── rendering/           # Drawing, camera, input, audio
│   │   ├── sprites.ts       # drawSprite(), clearSprites()
│   │   ├── mask.ts          # withMask()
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
│   ├── spatial/             # Height, stacked surfaces, queries, isometric projection with height
│   ├── pathfinding/         # A* pathfinding
│   │   ├── astar.ts         # findPath() A* with binary min-heap
│   │   └── hex.ts           # Hex A* pathfinding + flood-fill reachable
│   ├── agent/               # Agent protocol, MCP tools, describe
│   └── testing/             # Harness, recorded frames, snapshots, sessions and goal search, property-based testing
│
├── cli/                     # The arcane CLI
│   └── commands/
│       ├── dev.rs           # arcane dev (window + game loop)
│       ├── reload.rs        # The running game and its code: trying new code, revisions
│       ├── test.rs          # arcane test (V8 headless test runner)
│       ├── describe.rs      # arcane describe (text state description)
│       ├── inspect.rs       # arcane inspect (query state paths)
│       ├── call.rs          # arcane call (MCP tools without a window)
│       ├── ask.rs           # arcane understand, explain, impact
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
import { createWorld, defineGame, step } from '@arcane/runtime/sim'

// No engine. No GPU. No window. Just logic.
const fight = defineGame({
  id: 'fight',
  revision: 1,
  setup: () => ({ hp: 20 }),
  actions: {
    // A rule: state in, state out
    hurt: { description: 'Take damage', args: { amount: 'int' }, run: (s, { amount }) => ({ hp: Math.max(0, s.hp - amount) }) },
  },
})

const { world } = step(fight, createWorld(fight, { seed: 42 }), [{ type: 'hurt', amount: 5 }])
world.state.hp // 15
```

Game logic is pure functions over state. The engine core provides performance, not correctness.

Drawing code is testable too. It runs on the headless [host](#hosts-runtimehost), which keeps each frame for the test to read.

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
