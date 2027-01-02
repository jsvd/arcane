# Technical Decisions

Architecture Decision Records (ADRs) for Arcane. Each decision documents the context, options considered, choice made, and rationale.

---

## Foundational Choices (ADR-001 through ADR-008)

| Decision | Choice | Key Reason |
|---|---|---|
| Engine language | Rust | Performance + memory safety + wgpu ecosystem |
| Scripting language | TypeScript | LLM fluency + V8 embedding via deno_core |
| GPU abstraction | wgpu 24 | Cross-platform (Vulkan/Metal/DX12/WebGPU) |
| V8 embedding | deno_core | Efficient FFI between Rust and V8, hot-reload support |
| Scope | 2D only | 3D art pipelines incompatible with agent authoring |
| Renderer | Built-in | Avoids lowest-common-denominator abstraction trap |
| License | Apache 2.0 | Permissive + patent protection |
| Why not Phaser/Pixi | Build Arcane | State that can be queried, an agent protocol and deterministic simulation should be part of the core, not added to a renderer. *Reworded in December 2026: this row said that no other framework has them. Nobody had checked.* |

---

## ADR-009: Universal Test Harness (Node + V8)

### Context
Phase 1 tests imported `node:test` and `node:assert` directly. Phase 1.5 embeds V8 via `deno_core` — these Node-specific modules don't exist in bare V8. Tests need to run identically in both environments.

### Decision
**Universal harness at `runtime/testing/harness.ts`.**

### Rationale
- Single source of truth: every test file imports `{ describe, it, assert }` from one place.
- In Node: delegates to `node:test` and `node:assert/strict` via dynamic `import()`.
- In V8: standalone implementations of `describe`/`it` (test collector + runner) and 7 assert methods.
- V8 runner exposes `globalThis.__runTests()` which iterates collected tests, reports via `globalThis.__reportTest()`, and returns `{ total, passed, failed }`.
- Mechanical migration: only the import line changes per test file, zero logic changes.

---

## ADR-010: Rendering Bridge via #[op2] Ops (Not Shared Memory)

### Context
Phase 2a needs TypeScript to issue render commands that Rust executes on the GPU. Two approaches: per-command `#[op2]` ops, or a shared-memory command buffer.

### Decision
**#[op2] per-command ops.**

### Rationale
- Simplicity: each op is a plain function call with typed parameters.
- Debuggability: each op can be logged, profiled, and inspected independently.
- deno_core's op system is already optimized for fast Rust-V8 calls.
- For 2D games, draw calls per frame are hundreds, not millions. Per-call overhead is negligible.
- Migration path: if profiling shows op overhead matters, batch commands on the TS side.

---

## ADR-011: Feature-Gated Renderer

### Context
The renderer depends on wgpu, winit, and a GPU. CI runners and headless test environments don't have GPUs. A software Vulkan driver can stand in for one, but not every environment has it.

### Decision
**Feature gate in `arcane-core`.** `renderer` Cargo feature, default on. Headless builds use `--no-default-features`.

### Rationale
- Minimal ceremony: `#[cfg(feature = "renderer")]` on module declarations.
- CI adds one job: `cargo check --no-default-features` to verify headless compiles. *Superseded: use `cargo check -p arcane-core --no-default-features`. For the whole workspace the CLI turns the renderer back on.*
- Existing tests don't need the GPU — `arcane test` runs in headless V8.
- Renderer tests are marked `#[ignore]`. A separate CI job runs them on Mesa's software Vulkan with `scripts/run-gpu-tests.sh`.

---

## ADR-012: TypeScript-Rust Type Boundary Uses f64

### Context
All rendering operations cross a TypeScript-Rust boundary via deno_core `#[op2]` ops. Numbers in JavaScript are always IEEE 754 f64, but GPUs work with f32. Initially, Rust ops accepted `f32` directly, causing persistent "expected f32" errors.

### Decision
**Accept f64 in all rendering ops, convert to f32 internally.**

```rust
#[deno_core::op2(fast)]
pub fn op_draw_sprite(state: &mut OpState, x: f64, y: f64, ...) {
    bridge.borrow_mut().sprite_commands.push(SpriteCommand {
        x: x as f32,  // Convert at the boundary
        y: y as f32,
    });
}
```

### Rationale
- JavaScript has ONE numeric type (f64). There is no f32 in JavaScript.
- V8's encoding is opaque — we can't control how V8 represents `10` vs `10.0`.
- The boundary should accept what TypeScript **actually provides** (f64), not what we **wish** it provided (f32).
- One conversion at the boundary beats scattered conversions everywhere else.

### Secondary Issue: Object Literal Property Access Bug
When using all four properties (x, y, w, h) from the same object in an object literal, V8 sometimes evaluates them incorrectly. Workaround: extract to temp variables first.

---

## ADR-013: npm Package Uses Copied Source Files (Tech Debt)

### Context
The `@arcane-engine/runtime` npm package shipped a copy of the `runtime/` source tree, requiring manual sync on every release.

### Resolution (v0.4.2)
Fixed by replacing the copy with a symlink (`packages/runtime/src` -> `../../runtime`). The npm package now always reflects the current source.

---

## ADR-014: CLI-First Asset Management

### Context
Phase 9.5 shipped an MCP server for asset discovery, requiring npm install + config + running Node.js process.

### Decision
**CLI-first.** Replace the MCP server with `arcane assets list/search/download` commands built into the binary.

### Rationale
- Zero friction: `cargo install arcane-engine` gives you asset discovery.
- Universal: Works identically for humans and agents.
- Embedded catalog: Asset metadata ships in the binary via `include_dir`.
- `--json` flag on all commands for structured output that agents can parse.

---

## ADR-015: Homebrew Rust Physics Engine (Not Rapier)

**Superseded by [ADR-040](#adr-040-physics-is-part-of-the-state), 26 December 2026.** That also ends the target of 500 bodies below.

### Context
Phase 11 adds rigid body physics. The performance target is 500+ bodies at 60 FPS.

### Options
1. **Pure TypeScript** — Consistent with "game logic in TS" philosophy, but performance ceiling.
2. **Wrap Rapier2D** — Mature, but pulls in nalgebra/parry2d, overkill for 2D indie games.
3. **Homebrew Rust physics** — Zero new dependencies, API designed for `#[op2]` ops.

### Decision
**Homebrew Rust physics.**

### Rationale
- Physics belongs in Rust for the same reason rendering does — performance-critical engine system.
- Rapier2D is excellent but overpowered for platformers, breakout, physics puzzles.
- Core algorithm (integrate -> broad phase -> narrow phase -> resolve) fits in ~1500 lines.

### What We Built
- Shapes: circle, AABB, convex polygon
- Integrator: semi-implicit Euler
- Broad phase: spatial hash grid
- Narrow phase: SAT for all shape pairs
- Resolution: sequential impulse solver with warm starting
- Constraints: distance joint, revolute joint
- Sleep system: island-based via union-find

---

## ADR-016: Single Binary Distribution

### Context
Arcane published 4 packages per release (2 npm, 2 crates.io), causing user friction, staleness bugs, and release complexity.

### Decision
**Single binary distribution.** Embed runtime + templates in CLI. `cargo install arcane-engine` is the only step.

### Rationale
- Runtime TS source is ~888KB — trivial to embed.
- Eliminates entire class of staleness bugs (npm version mismatches).
- Release process drops from 7 files + 4 packages to 3 files + 2 crates.

---

## ADR-017: Geometry Pipeline over Texture-Based Shapes

### Context
Shape drawing (circles, lines, arcs) was implemented by rasterizing shapes into scanline sprites. `drawCircle()` used ~80 scanline sprites per call.

### Decision
**Geometry pipeline** (`core/src/renderer/geometry.rs`, `shaders/geom.wgsl`).

### Rationale
- Triangles are the native GPU primitive; no caching, no textures.
- Dynamic shapes (varying radius, arc angle) are free — just different vertex data.
- Pre-baked textures blur at scale and waste VRAM.
- Geometry pipeline shares sprite pipeline's camera bind group, renders after sprites using `LoadOp::Load`.

---

## ADR-018: Rust-Native Particle Simulation

### Context
The TS particle system issued one `drawSprite()` op call per particle per frame. At 200 particles and 60 FPS, that's 12,000 op crossings per second.

### Decision
**Rust simulation with packed float array readback** (`core/src/scripting/particle_ops.rs`).

### Rationale
- Particle simulation is pure math (integrate position, decay alpha, kill expired) — no game logic. It belongs in the engine core.
- One `op_update_emitter(id, dt, cx, cy)` call replaces N `drawSprite()` calls.
- Readback via `op_get_emitter_sprite_data(id)` returns a packed `Float32Array` that TS renders.
- Original TS particle system remains as headless-compatible fallback.

### Superseded, December 2026
Particles are simulated in TypeScript only. Sprites are batched since then, so a particle no longer costs a crossing. Only `spawnBurst()` had come to use the Rust path, and its TypeScript twin had no gravity and drew nothing, so the two disagreed. See the [host audit](audits/host-boundaries.md).

---

## ADR-019: Catalog Persistent Cart + Sheet File Selector

### Context
`arcane catalog` launched a browser UI for browsing CC0 asset packs. Each pack view (sheet, gallery, sounds) had its own local selection that was lost on navigation. Users picking sprites from multiple packs had to complete one pack at a time. Additionally, the sheet view defaulted to `Preview.png` (a non-tilemap composite) instead of the actual tilemap, causing grid misalignment.

### Decision
**Persistent cross-page cart via localStorage + sheet file selector dropdown.**

### What We Built
- **ArcaneCart**: Shared JS module (inlined in each template) backed by `localStorage` key `arcane-catalog-cart`. Stores items grouped by pack with full metadata (type, sprites/sounds, paths, grid settings).
- **Cart UI**: 280px right sidebar on every page (browse, sheet, gallery, sounds). Items grouped by pack with remove buttons. "Copy & Close" assembles the full cart and POSTs to `/done`.
- **Sheet file selector**: `<select>` dropdown in the sheet header populated via `GET /pack-files/{packId}`. Defaults to tilemap files, skipping `Preview.png`/`Sample.png`. Selected file persists in localStorage.
- **Output format**: When the cart contains a single pack, output is a single object. When multiple packs, output is an array of pack objects.

### Rationale
- Multi-pack workflows are the common case — a game needs sprites from one pack and sounds from another.
- LocalStorage is the simplest persistence that survives page navigation without server-side state.
- The file selector fixes the grid alignment bug at its root (wrong image) rather than adding compensating offsets.

---

## ADR-020: One Step for Every Game Rule

**Accepted, 24 December 2026.** Extensions by separate modules are still open in [#122](https://github.com/jsvd/arcane/issues/122). [RFC 1](rfcs/0001-one-step.md) has the evidence, alternatives and rollback plan.

### Context
Two of 31 demos use the store. Its observers depend on registration order and run after the commit. No logical tick exists, and headless runs silently skip native work.

### Decision
**Game rules run in one pure function, `step(game, world, actions)`.** Player input, agents, previews, tests and replays all call it. The store, mutation primitives and rule system are removed. Rust with embedded V8 stays, behind one host interface ([#81](https://github.com/jsvd/arcane/issues/81)). This is a breaking release with no compatibility layer.

The removal landed on 24 December 2026. The second agent adapter, `getState` and `setState`, followed with [ADR-033](#adr-033-one-way-for-agents-to-act).

### Rationale
- One path for every caller removes the class of bug behind #57.
- State and the random cursor are plain data, so saves, forks and rewinds cannot lose part of a game.
- Crossing into Rust costs about 11 µs in an idle roguelike frame, so replacing the host would not make games faster.

---

## ADR-021: Screen Space Is a Separate Pass

### Context
TypeScript turned screen-space items into world items, so the scene lighting darkened HUD text and global illumination tinted it. Shapes were not lit, so mixed HUDs looked inconsistent.

### Options
1. **A flag in the sprite shader, and a mask for GI.** Keeps one layer order for both spaces. GI multiplies the finished frame, so a mask is wrong under translucent panels and at the edges of text. Every pipeline and custom shader would need to handle the flag.
2. **A separate pass after GI.** Screen space gets its own camera and white lighting. It always covers the world.

### Decision
**A separate pass** (`core/src/renderer/scene.rs`). Layers order items within each space.

### Rationale
- Translucent HUDs blend correctly over the lit world.
- No shader changes. Screen space binds a different camera and lighting uniform, so custom shaders are unlit there too.
- The TypeScript helpers no longer read the camera for every glyph and rectangle.
- The cost is that a screen-space item cannot go behind the world. No demo did this. `parallax: 0` covers fixed backgrounds.

## ADR-022: One Host Interface

### Context
Engine modules looked for Rust operations by name, in 21 files, and fell back to zeros without them. Node, `arcane test`, `describe` and a window therefore answered the same question differently. `getCamera()` returned the origin in every test, `getTile()` returned 0 and physics stood still. Tests passed on worlds that did nothing. See the [host audit](audits/host-boundaries.md).

### Options
1. **Fill in each fallback.** Every module would keep a second implementation, and nothing would stop the next one from drifting.
2. **Mock Rust operations in tests.** Tests would depend on names and packed layouts that are private to the engine.
3. **One interface with two implementations**, chosen once. State moves to TypeScript, so there is nothing to answer differently.

### Decision
**One `Host` interface** (`runtime/host/`). `readFrame()` gives one input value per frame. `submitFrame()` takes the whole frame: camera, lights and an ordered list of passes. The headless host serves Node, `arcane test`, `describe` and `inspect`. Physics is an optional part of the host, and asking for it where there is none throws.

### Rationale
- Camera, tilemaps, lights and font metrics have one implementation, so both hosts agree by construction.
- A frame is plain data. Tests read the frame that a window would get, not a separate record of draw calls.
- Passes replace a render target flag, a screen-space flag and separate queues for sprites, tiles and shapes. Clip regions can become passes too.
- Sprites were already sent in one call. The interface is for correctness, not speed. Costs are in the [audit](audits/host-boundaries.md).
- The cost is that tiles are packed in TypeScript now, one sprite each.

---

## ADR-023: No Solver in the Engine Yet

**Proposed, 24 December 2026.** [The pilot](audits/verified-transfer.md) has the theorem, the costs and the limits.

### Context
Tests and bounded search cannot cover every balance and every number of accounts. A pilot proved these promises for one rule, a money transfer.

### Options
1. **A rule language in the engine, with a solver in CI.** None of the 19 actions in the engine's games fits the pilot's language.
2. **A deductive tool such as Dafny or Lean.** Not reachable where the pilot was made, so not tried.
3. **Defer.** Keep the pilot as an example that anyone can run.

### Decision
**Defer.** Invariants, random play and search of every state stay the way to check rules. `"proof"` stays a method in reports, and the pilot is its only user.

### Rationale
- The proof is about formulas. That the game does the same is only tested, and those tests alone found every mistake that was planted.
- Running it is cheap. Writing it took about 540 lines for one rule.
- The pilot lists what would change this.

## ADR-024: Emission Takes Out the GI That Follows

### Context
Materials add emission to sprites. GI is composed later and multiplies the finished world by `1 + light`. Emission in that image would be lit a second time, and brighter with more GI.

### Options
1. **Draw emission after GI.** A second pass would need to know what covers each sprite. There is no depth buffer, so every sprite would have to be drawn again as a mask.
2. **Move GI into the sprite shader.** Correct, but every sprite and custom shader would pay for a texture read, and shapes and SDF would need it too.
3. **Divide emission by `1 + light` in the material shader.** The light texture is ready before the world is drawn.

### Decision
**Divide first** (`core/src/renderer/shaders/material.wgsl`). `Scene::render` passes the light texture to a world pass only if GI is still to come.

### Rationale
- Blending is linear, so this stays right under opacity and under sprites on top.
- Sprites without a material do not change.
- The cost is precision. Where GI doubles the light, emission has 128 steps instead of 256.
- Custom shaders that add emission of their own still get multiplied, as before.

## ADR-025: Masks and Depth Inside a Pass

### Context
Characters should show through windows, stand behind walls and in front of others, and roofs should open above them. Layers alone need a layer for every row, and nothing could be cut to a shape. Games that use neither should not pay or change.

### Options
1. **A masked group is a pass of its own.** Simple, but a later pass covers an earlier one. One mask in the world would cut the layers of the whole frame in two.
2. **Each group goes into a texture first.** This gives soft edges, but costs a texture per group and changes how additive and multiplied sprites blend.
3. **A stencil within the pass.** Masked draws keep their place among the layers.

For depth: a range that the game sets up, or ranks.

### Decision
**The stencil, one mask at a time** (`core/src/renderer/depth_stencil.rs`). A mask is drawn again when another one was needed in between. **Depths become ranks** in one sort per pass.

### Rationale
- The stencil is cleared each time, so a mask cannot leak. There is no limit on the number of masks, unlike with a bit for each.
- Drawing all masks once would be cheaper with many masks on many layers. Nothing needs that yet.
- A range fails when a level grows or two depths come close. Ranks cannot.
- Cutouts are fully opaque. Only that makes the result independent of the order. It also makes sorting a complete substitute where the attachment is missing, and tests compare the two byte for byte.

---

## ADR-026: Compare Boxes to Order Stacked Floors

### Context
Isometric levels with bridges and roofs need an order for tiles, walls and actors at any height. A sprite has one depth for all its pixels.

### Options
1. **A formula** from x, y and z to a depth. It is cheap, and each sprite needs only its own position.
2. **Rows of tiles, then height.** This is what the ruin did.
3. **Compare the boxes** that a pixel shows together, and sort by the result.
4. **A depth for each pixel**, in the shader.

### Decision
**Compare the boxes** (`drawOrder` in `runtime/spatial/iso-stack.ts`). Floors and walls are cut into tiles first.

### Rationale
- No formula works for every pair. A roof one tile to the south hides a person, and a person on that roof is in front of it. A wall on the west edge of a tile is behind who stands there, and one on the east edge is in front.
- Rows fail for a bat beside a wall on the same tile, and for an actor between two tiles.
- Depth per pixel needs a depth image for every sprite, and changes the renderer. The comparison needs neither, and is exact for boxes.
- It costs more than a formula: 1.2 ms for 833 parts. If that becomes too much, the parts of the solids can keep their order while only actors are sorted in.

---

## ADR-027: Break APIs Until 1.0, With a Note

**Accepted, 24 December 2026,** by the maintainer, for [#113](https://github.com/jsvd/arcane/issues/113). It writes down how the engine has been changed since #88.

### Context
[API design](api-design.md) promised that every old API stays for one phase beside the new one. No change of December 2026 did that, and phases have ended. A contributor could not follow both the page and the code.

### Options
1. **Follow the old promise.** Every change ships twice. Few games exist that would need it, and agents copy the old form from the declarations.
2. **Break freely.** The next reader has to find out alone what replaced a name.
3. **Break in one step, and pay for it** with ported callers and a note from old to new.

### Decision
**The third**, until 1.0. [Changing a public API](api-design.md#changing-a-public-api) has the steps, the two exceptions and the rule for saves.

### Rationale
- There is one form to learn at any time, and the type checker finds most old calls.
- The cost falls on games that skip versions. They have to read every **Breaking** line in between.
- Reconsider it when a game that we do not maintain depends on Arcane, or at 1.0.

## ADR-028: Modules Own Their Part and Ask for the Rest

**Accepted, 24 December 2026.** The maintainer approved the direction in [#122](https://github.com/jsvd/arcane/issues/122): ordered pure modifiers, and modules that combine with a game into an ordinary game. The shape was chosen here.

### Context
Reactions run after a hit landed, so armor had to sit inside the function that applies damage. A game was one object, so a feature could not be written apart from it. Armor and poison for the [roguelike encounter](../demos/roguelike/modules) are the test.

### Options
All three were built and gave the same HP, armor and poison on every turn of an eight-turn fight.

1. **Nothing new.** A hit waits in the state while reactions change it, then a second event lands it. The hero's hit and the skeleton's hit had to be taken out of the shared combat rules and written again, about 35 lines. Only one hit can wait at a time, so two enemies would need a queue. Every feature sees and writes the whole state, and parts are joined by hand.
2. **Modifiers, and modules that read and write a declared view of the game's state.** Modules can do more without asking. But poison had to know how the hero dies and how a turn passes, and it would keep the old rule if the game changed it. Two modules can write one field, so every pair needs an order.
3. **Modifiers, and modules that write only their own part.** To change the game, a module emits an event that the game reacts to.

### Decision
**The third.** `modifiable`, `modifiers` and `ctx.modify` in `defineGame`, and `defineModule` and `combine` in `runtime/sim/modules.ts`. See [Modules](simulation.md#modules).

### Rationale
- Every change of the game's state is still made by its own rules. Death is written once, and removing a module leaves a state that the game could have made.
- Two modules never write the same field. What is left to order are modifiers, which the manifest reports without playing anything.
- The price is that the owner of a game has to offer events. The encounter got two, `hurt` and `waited`, with a reaction each.
- `step` only gained `ctx.modify`. Rules of a module are wrapped when the game is combined, so a game without modules runs the same code as before.
- `defineModule` takes what a module is and what it does as two arguments. In one object, TypeScript did not know the declared reads in reactions and modifiers.
- The combined ID holds the modules and revisions, so recordings, failures and reports needed no new field.

**Left out,** because armor and poison did not need it: seeds and options in a module's `setup`, modifiable values declared by a module, values with several fields, a save version per module, and a `before`.

**This would change it:** a module that needs a dozen events from its game, or a game that drops the parts of modules often because its rules do not spread the state.

---

## ADR-029: Bones and Meshes in a Format of Our Own

### Context
Characters should bend, blend from one motion into another, and hold things that can be exchanged ([#27](https://github.com/jsvd/arcane/issues/27)). Later, a mesh should come from an image and take poses that exist ([#105](https://github.com/jsvd/arcane/issues/105)). Editors for such characters exist, each with a file format.

### Options for the format
**This table is from general knowledge and was not checked against a source.** Check the license and the current version of a format before anyone writes an importer.

| Format | Fits | Against it |
|---|---|---|
| Spine | Weighted meshes, sockets and blending. The most used one for 2D | The runtimes need a license for the editor from everyone who builds with them. Whether a separate reader of the JSON does is a legal question |
| DragonBones | Much like Spine. The runtimes were under the MIT license | Development seemed to have stopped |
| glTF 2.0 | An open standard for bones, weights and clips. Many tools write it | Made for 3D: quaternions, 4 by 4 matrices and binary buffers. No draw order and no convention for 2D |
| Live2D Cubism | Fine deformation of faces | Closed core library, and a license that depends on revenue |
| Rive | Bones, meshes and state machines, with runtimes under the MIT license | A binary format made for vector graphics and its own renderer |
| Spriter SCML, Lottie | Simple text formats | Mostly parts that move as a whole. Lottie has vector shapes and no bones for meshes |

### Options for the work of each frame
1. **Deform in a shader.** Uploads only the bones, but needs another vertex layout, a limit on bones, and gives a test nothing to compare.
2. **Deform in Rust.** Fast, but Node would need a second implementation.
3. **Deform in TypeScript** and upload the positions.

### Decision
**A plain data format of our own, and no importer** (`runtime/rig/`). **Deform in TypeScript.** Skeletons, meshes and clips are separate and refer to each other only by the names of bones. A clip holds offsets from rest.

### Rationale
- None of the formats is open, made for 2D and alive at once, as far as we know. An importer can turn any of them into ours later, outside the runtime.
- Names and offsets let characters of different sizes share a clip. That is what #105 needs.
- The same function gives the drawn vertices, the place of a sword in a rule and the numbers in a test.
- The cost is time on the CPU and 8 bytes for each vertex and frame. For crowds, a shader could take over behind `drawMesh()`, and the TypeScript version would be its reference.
- Angles blend from number to number and not by the shorter way. A blend then never jumps, but a clip that ends after a whole turn turns back.

---

## ADR-030: A TypeScript Host on WebGPU for Browsers

For [#36](https://github.com/jsvd/arcane/issues/36).

### Context
A game should run in a browser from the same TypeScript. The engine reaches the outside only through [`Host`](architecture.md#hosts-runtimehost), so a browser needs one more host. The [host audit](audits/host-boundaries.md#options) left open whether to write it in TypeScript or to compile the renderer to WebAssembly.

### Options
1. **Compile the Rust renderer with wgpu to WebAssembly.** One renderer for all, with materials, masks, GI and effects. Its setup blocks on two asynchronous calls, which a browser does not allow, and it would add a binary, generated glue and the `wasm32` toolchain to every build.
2. **TypeScript on WebGL2.** More browsers have it. Each WGSL shader needs a second version in GLSL, and a game's own shaders could not run.
3. **TypeScript on WebGPU**, with the WGSL files of the native renderer.

### Decision
**TypeScript on WebGPU** (`runtime/browser/`), packaged by a Node script without a bundler.

### Rationale
- It is small: about 1,100 lines for drawing, input, sound, saves and startup. Shaders, packed draws, IDs and save rules are shared with the other hosts.
- On a scene with every supported kind of draw it gives the same picture as the native window, apart from edges.
- **Option 1 was not measured.** The `wasm32` standard library could not be downloaded where this was written. So this is the smallest host that works, and not a proof that WebAssembly is worse.
- The cost is a second implementation of the draw order. A scene that both draw is compared in `check-browser.mjs --native`.
- Reconsider it when a game for browsers needs GI, masks or materials: porting them one by one may then cost more than option 1. Physics needs WebAssembly in any case.
- What is not supported stops the build or is named in the console. See [Playing in a Browser](browser.md#what-does-not-work).

---

## ADR-031: A Box for Each Sprite Tells Light Where It Is

For [#145](https://github.com/jsvd/arcane/issues/145), after the [lighting study](audits/lighting-elevation.md).

### Context
A shadow ray needs the point in space that a pixel shows, and the direction of the surface there. The study traced its pictures, so it knew both. The renderer draws sprites. A pixel of the picture is a whole line in space, and nothing in a sprite says which point of it is meant. The `depth` of a sprite only orders it.

### Options
Compared on the gatehouse with 14 to 16 boxes and two lamps, at the start and with a broken floor (`node scripts/lighting/places.mjs`). *Wrong lamp* is the part of the pixels where a lamp is on that should be off, or the other way round.

| | Wrong lamp: building | Faded parts | Figures | Needs |
|---|---:|---:|---:|---|
| **One point for each sprite**, such as its feet | 17 to 21% | 73 to 77% | 4 to 9% | A point. A tile is lit or dark as a whole |
| **Search**: the first box of the level behind the pixel | 3 to 4% | 47 to 56% | 10 to 56% | Nothing for each sprite, but one more ray, and the boxes that are drawn besides those that cast shadows |
| **A plane for each sprite**: floor, east side or south side | 0 | 0 | 0 | One sprite for each face: 194 instead of 78 |
| **A texture of places** beside each image | 0 | 0 | 0 | Another map for all art, 121 KB here, and one more read |
| **The box that the sprite shows** | 0 | 0 | 0 | 32 bytes for each sprite that has one |

The zeros for the last three hold by construction for a sprite that shows exactly its box. The box was compared with small steps along the line of sight.

### Decision
**A sprite can bring its box** (`inSpace`), and the shader finds the first point of it on the line of sight, with the face. A figure is not a box. It is `upright`: a flat picture on the middle of its box, facing the viewer, lit from all sides.

### Rationale
- Games with stacked floors have these boxes. `drawOrder` needs the same ones for the same sprites, so nothing new has to be made or kept right.
- One sprite with three faces, as `drawBox` makes them, stays one sprite.
- The search is tempting, because no sprite would change. It fails where the picture is not the level: actors, props and everything that a cutaway fades.
- **Falloff** is that of a real lamp, with the square of the distance, and not the soft edge of `addPointLight()`. It is what the study measured. Full light at one tile gives intensity a meaning, and the radius only says where the light ends.
- **`lightSpace()` has its own ambient light**, so a game does not make everything else dark, and a host that cannot do it shows the scene as before.
- **One place for each pixel of the image**, and not for each pixel of the window. The silhouette of the art then agrees with the box, and shadows look like pixel art.
- **Limits are fixed**, 8 lamps and 256 boxes in a uniform buffer. That works on every device that runs the engine. A storage buffer would take more, but a loop over thousands of boxes for each pixel needs a tree first.

**What it cannot do:** art whose shape is not a box, such as a round tower or a tree, is lit as its box or as a flat figure. A texture of places would fix that and could be added to materials. **It was not timed on a physical graphics card**, so it stays off by default.

**This would change it:** a timing that shows the loop to be too slow, or a game whose art does not fit into boxes. The first came, see [ADR-037](#adr-037-the-corners-of-a-sprite-find-its-boxes).

---

## ADR-032: The Browser Follows the Native Renderer

For [#146](https://github.com/jsvd/arcane/issues/146).

### Context
[ADR-030](#adr-030-a-typescript-host-on-webgpu-for-browsers) left out masks, materials, meshes, render targets, effects, SDF shapes and GI, and said to look at WebAssembly again before porting them one by one. The maintainer approved closing the gap. A build also needed a checkout of the engine, because the shaders lie in the Rust code.

### Decision
1. **Go on in TypeScript.** All of them are ported, with the WGSL of the engine. A build in WebAssembly was again not tried.
2. **`runtime/browser/native.ts` is a generated copy of the shaders and the font**, committed like the declarations of the template. A test fails when it is old.
3. **The build is a script in the runtime**, as the one for sprite sheets, and not a command of `arcane`.
4. **Nothing of the native renderer changes.** What only Chromium refuses is switched off in the browser: it does not allow a texture to be read after an `if`, which the CRT effect and shaders of games do.

### Rationale
- The port took about 630 lines more than the first host with its 1,100, without the copied shaders. One scene for each feature shows the same picture in both, apart from edges.
- Reading the shaders from Rust files would tie a build to the source of the engine. Writing them into a project from `cli/build.rs` would do as well, but nothing could test it without a Rust build. The cost of the copy is one command after a change to a shader.
- A command `arcane web` would still need Node to remove types and to find modules. It can call this script later.
- **The cost stays: two implementations of one renderer.** Each new kind of draw has to be added twice, and until then the build stops at it. If that happens often, WebAssembly is worth measuring.
- Light for stacked floors ([ADR-031](#adr-031-a-box-for-each-sprite-tells-light-where-it-is)) was the first new feature after this. It took about 90 lines and the same shader.
- Physics still needs a decision of its own.

---

## ADR-033: One Way for Agents to Act

For [#147](https://github.com/jsvd/arcane/issues/147). It ends what [RFC 1](rfcs/0001-one-step.md) left open.

### Context
Demos that change variables in a frame callback registered `getState`, `setState` and handlers for their actions. A handler was a second way to change the game, next to the keys, and nothing compared the two. Of the 21 demos that did this, eight ignored `setState`, and the character controller offered two actions that did nothing.

### Options
1. **Keep it** for small games. Every tool then has to say what it cannot promise for them.
2. **Remove it and require `step`** for every game that an agent should see. The simple template would then need actions, a world and a ticker before anything moves.
3. **Remove the actions and keep the looking**: a name and `probes`.

### Decision
**Option 3.** Games with rules moved to `step`. Everything else registers `{ name, probes }`. Agents play its keys with `play_frames`, which is the path that players use.

`createGame()` no longer knows about agents. Its `name` and `state()` only registered one.

### Rationale
- One path for each kind of game. A game on `step` has actions, and any other has keys.
- The simple template got shorter, and a beginner needs no new idea.
- The cost: a small game cannot be rewound, and an agent needs keys instead of a call to reach a place in it. A game that wants either has a reason to use `step`.
- Reconsider it if agents often need to set up a scene in games without rules.

---

## ADR-035: The Page Draws Touch Controls

For [#146](https://github.com/jsvd/arcane/issues/146).

### Context
A game for the keyboard cannot be played on a phone. The first page for one was written by hand, around the game in a frame of its own.

### Options
1. **The engine draws buttons into the picture**, from TypeScript. They would work in every host, and take part of the picture, its scale and its layers. A finger on one would also be a touch and a click in the game.
2. **The page draws them** as HTML beside the picture, from data in each frame.
3. **Each game brings its own page.**

### Decision
**The page draws them.** A game names actions of its input map in `setTouchControls()`. They travel in the frame like the background color, and the page holds the key of an action while a finger is on its button.

### Rationale
- Only the page knows the notch, the address bar, the size of a finger in pixels and whether the screen is touched at all. It can give the picture the room that is left, so nothing is covered.
- Keys are the one input that every game and every test already has. So there is no new kind of input that a game, a recording or an agent would have to know.
- An action without a key is refused, instead of a button that does nothing.
- The cost: a native window on a touch screen has no buttons. If that is needed, option 1 can draw the same data.
- The picture keeps at least 800 by 600 pixels of the game, because that is what games were made for and tested in. It makes texts small on a phone, and a game can say that it needs less.

---

## ADR-036: A Color Is What a Color Picker Shows

For [#164](https://github.com/jsvd/arcane/issues/164).

### Context
`rgb(100, 100, 100)` was 100 on the screen from `drawRect()`, and 168 from `drawCircle()`, text, tints, backgrounds, particles and SDF shapes. The first group went through a texture, which the GPU converts from sRGB. The second went into shaders as it was, and shaders work with light. No page said so.

### Options
1. **Say which calls take light.** Nothing changes, and every author has to know two meanings.
2. **Convert colors in TypeScript or Rust**, when a call or a frame is packed. It costs three powers for each sprite on the CPU, and needs the same code for the window and the page.
3. **Convert in the shaders**, which the window and the page share.
4. **Work with sRGB numbers all the way.** Then colors need no conversion, but lights and soft edges add up wrongly, and every picture changes.

### Decision
**Option 3.** Every color of the API is sRGB. `to_linear()` in `shaders/color.wgsl` is the only place that converts, once: in the vertex shader for sprites, meshes, text and shapes, in the text shader for outlines and shadows, and in the fill of an SDF shape. Blending, light and soft edges come after it, so they work with light as before. A background never reaches a shader, so each host converts it when it clears.

| | Is | Because |
| --- | --- | --- |
| Between two colors: particles, trails, SDF gradients, tweens | Numbers are mixed, then converted | CSS and drawing programs do it, and `lerpColorInto()` cannot do anything else |
| Tints | Converted, then multiplied | Powers keep products, so this comes close to multiplying the numbers: a gray tint of 128 makes 200 look like 99. Before, it was 147 |
| Lights, ambient light, emissive rectangles, every intensity | Amounts of light, not converted | They add up and are multiplied with each other. 0.4 and 0.6 have to make 1. None of them is seen on the screen by itself |
| Normal maps, distances of fonts | Not converted | They are not colors |
| Parameters of a game's own shader | Not converted | The engine cannot know. `to_linear()` is there to call. The presets call it |

### Rationale
- An author can pick a color anywhere, and it is right everywhere. A circle fits a rectangle.
- Nothing is converted on the CPU, and a sprite brings the same numbers as before. Batches do not change.
- `r`, `g` and `b` of a light are the part to argue about. They could be a picked color, and only the intensity light. But ambient light has no intensity of its own, so its channels are the strength. A second meaning for lamps would break the sum of the two. `toLinear()` is for authors who pick the color of a lamp.
- Half-transparent colors stay lighter than in CSS. That is how textures always looked, and what soft edges and lights need.
- The cost: every game that drew shapes, text or tints looks darker until its colors are changed. `fromLinear()` gives the old look, except between two colors.
- What the engine draws by itself kept its look: its constants were converted.
- Reconsider lights if authors keep reaching for `toLinear()`.

---

## ADR-037: The Corners of a Sprite Find Its Boxes

For [#170](https://github.com/jsvd/arcane/issues/170), after [the first timing on a phone](audits/lighting-elevation.md#the-first-device-an-iphone). It changes the loop of [ADR-031](#adr-031-a-box-for-each-sprite-tells-light-where-it-is).

### Context
Every pixel tested every box for every lamp. On an iPhone that cost 11.8 ms for 16 boxes and 4 lamps on its own screen, and 4 were allowed. Most boxes of a level cannot stand between one tile and one lamp.

### Options
1. **TypeScript, for both hosts.** A mask for each sprite and lamp goes along with its place. A plain version took 42 ms in Node and 54 ms in Chromium for 1,000 sprites, 4 lamps and 256 boxes. It would need a grid or sorted boxes, and results that are kept while nothing moves, which a lamp in someone's hand undoes.
2. **Rust and TypeScript, each for its host.** The same work twice, and the page still pays in script.
3. **A compute pass** that writes lists into a buffer. One more pass and binding in both renderers.
4. **The vertex shader.** It runs 4 to 6 times for a sprite, and both hosts already share it.

### Decision
**Option 4.** Each corner of a sprite works out the same answer: which lamps reach the sprite's box, and for each lamp a bit for each box that can stand before it. The pixels test only those.

- **The test** asks whether a box meets the pyramid from a visible side of the sprite's box to the lamp. Along the way to the lamp that pyramid is a box that shrinks evenly, so each axis gives a range, as for a ray. For the three sides that face the viewer it is asked one by one, because the ground under a tile and the box of the sprite itself touch every pyramid of the whole box.
- **It may only err in one direction.** The pyramid is half a unit larger than needed. What merely touches its bounds is left out without that slack, and only where the arithmetic of the ray says "not stopped" too. That covers sides in one plane, which every level on a grid has.
- **512 bits** go from the corners to the pixels: 8 lamps with 64 boxes each, or 4 with 128. With more, some lamps share their bits and have the boxes of both. Then a pixel tests more than it has to, and the picture stays right.

### Rationale
- Script does the same as before, batches do not change, and frames without `lightSpace()` never load this shader.
- The pictures are the same byte for byte, see [the numbers](audits/lighting-elevation.md#skipping-boxes-that-cannot-matter).
- **The cost:** for ground that is one large sprite nothing can be left out, and masks that every pixel reads made it 1.24 times as slow on an iPhone. So the corners also say when a lamp has every box, and then a pixel counts through the boxes and reads no mask. With that it is [1.04 times](audits/lighting-elevation.md#which-loop-is-the-fastest), 12.3 ms instead of 11.8, and the level of the benchmark takes 3.5 ms. Corners test every box for every lamp in reach. For 1,000 sprites, 4 lamps and 256 boxes that took under a tenth of what the pixels took before, on software rendering too.
- Multiplying with one divided by the direction, instead of dividing six times for each box, saved 11 to 15% there. It changed pixels where a lamp hangs in the plane of a side, so it is not done.
- **Fewer pixels** help as much: `setMaxPixelRatio()` limits what a page draws. It is off, because it makes edges softer.

**This would change it:** a phone on which the level of the benchmark still costs more than 4 ms, or on which the worst case got more than a tenth slower. The second came on the first phone, and [#200](https://github.com/jsvd/arcane/issues/200) corrected it.

---

## ADR-038: Shapes Have a Layer with Four Samples

**Changed on 30 December 2026** by [ADR-041](#adr-041-ellipses-alone-need-no-layer): ellipses that are drawn without other shapes need no layer. **And on 2 January 2027** by [ADR-042](#adr-042-lines-need-no-layer-unless-they-touch): lines do not either, and a layer is only as large as its shapes.

For [#197](https://github.com/jsvd/arcane/issues/197).

### Context
A pixel belonged to a triangle or not, so every slanted or round edge had steps. Two sessions with a real game made pictures of discs instead. Smooth edges must not cost what hard ones have: two shapes with the same corners meet without a gap, also when they are half-transparent, and a rectangle on whole pixels is sharp.

### Options

| | Costs | Fails at |
| --- | --- | --- |
| 1. **A soft border of one pixel** around each shape, as geometry | Vertices for every outer edge, and the outline of each shape in the frame instead of loose triangles. No memory and no render pass | Shapes that touch. Two borders of a half cover three quarters, so the background shines through. A border outside of the edge closes that for opaque shapes, makes each one larger, and leaves darker lines where half-transparent ones meet |
| 2. **Coverage in the shader**, from the distance to each edge | A few numbers for each corner, and a mark for each side that is inside of a shape. The cheapest one on a phone | The same as the first, because it mixes the same halves. Corners sharper than a pixel and lines thinner than one need rules of their own |
| 3. **Four samples for everything** that a surface shows | 32 bytes for each pixel with depth, and a second kind of every pipeline. On a phone the samples can stay on the chip for a whole pass | Sprites. Their edges would get soft too, and a part of a sheet shows its neighbour at the border unless each shader is changed. If only frames with shapes did it, all sprites would change when the first shape comes |
| 4. **Four samples for shapes**, in a layer that goes over the surface | 20 bytes for each pixel of a surface with shapes. A render pass over the whole surface for each run of shapes | Many runs: shapes and sprites that take turns on many layers. Areas of masks stay hard |

### Decision
**Option 4.** Shapes that follow each other are drawn together, with four samples per pixel and nothing behind them. The mean goes over the surface like a picture. Colors in it are multiplied by their alpha, so the result is the same as drawing each shape on the surface itself, sample by sample.

- **A sample belongs to one of two triangles with the same side**, never to both or none. So there is no seam, whatever the opacity.
- **A render pass has one run of shapes**, because a surface has one layer. A layer for each run would save the pass on a page, but memory would grow with the layers of a game.
- **Arcs and capsules had seams of their own.** An arc was a row of lines that overlapped, and a capsule had corners in the middle of a side. Both are now triangles that share their corners. Large circles have more of them.
- **Four samples and no choice.** WebGPU has no other number that every device knows.

### Rationale
- It is the only one that is right in every case above without touching sprites. What a game packs into a frame stays the same.
- The window and the page do the same with the same WGSL.

### What it costs
300 discs and 300 lines, 59,400 vertices before and after, at 800 by 600 on lavapipe in a debug build. **Software rendering says nothing about a real chip**: there each sample is work for the processor.

| | Render passes | Draw calls | Time |
| --- | ---: | ---: | ---: |
| 1,000 sprites and no shapes | 2, as before | 1, as before | 3.8 ms, as before |
| Shapes alone | 2 → 3 | 1 → 2 | 14 → 46 ms |
| Sprites over shapes | 3 → 4 | 2 → 3 | 18 → 50 ms |
| The same in 10 turns of shapes and sprites | 21 → 31 | 20 → 30 | 22 → 109 ms |

`cargo test -p arcane-core --test renderer_gpu_tests -- --ignored --nocapture the_cost_of_shapes` measures it again.

**What games pay.** A run of shapes adds one render pass and one draw call in a window. On a page the first run of a frame adds one pass and each further one up to two, because a page drew sprites and shapes in one pass. Counted from the frames that games submit, over 1,500 frames with random keys and taps for each demo (100 for `isometric-dungeon`), and over all rooms of a second game that a script plays. Usual frame, and the most in one frame:

| | Runs of shapes | Passes on a page | Draw calls on a page |
| --- | ---: | ---: | ---: |
| 24 of 35 demos | none | as before | as before |
| `juice-showcase`, `lighting-showcase`, `isometric-dungeon` | 0, most 1 | 1, most 1 → 2 | 1 more at most |
| `breakout`, `sdf-vs-sprite`, `shapes-showcase` | 1 | 1 → 2 | 1 more |
| `asteroids` | 1, most 2 | 1 → 2, most 1 → 4 | 1 more, most 2 |
| `hex-strategy` | 2 | 1 → 4 | 21 → 23 |
| The second game, about a museum | 3, most 5 | 2 → 6, most 6 → 10 | 18 → 21, most 31 → 34 |

`hello-world` has one run and `physics-playground` had none, both counted in a window. `audio-showcase` was not counted and calls no shapes. A HUD of texts, bars and panels has no runs, because `drawRect()`, `drawBar()`, `drawPanel()` and `hud` draw sprites. So most games pay nothing or little, and the largest one pays four passes in a usual frame. To leave upright rectangles out of the layer would not help: only the run of `hello-world` and a line in `lighting-showcase` are of that kind.

**On a phone.** The maintainer played two rooms of the museum game on his iPhone on 25 December 2026, with hard and with smooth edges. All four ran at 60 frames a second. In five seconds, the first room had one slow frame with each, and the largest room, with two guards and a dog, had three with hard edges and none with smooth ones. The page counts no more than 60, so this does not say how much time is left in a frame. One phone.

### Limits
- Shapes that touch have a seam if a sprite or another mask comes between them, on a layer in the middle. They are in two layers then, and each covers a part of the pixel.
- Four samples give an edge five steps. A line thinner than half a pixel can still be uneven.
- Where a corner of one shape lies on the side of another, a sample can fall between them. That was a whole pixel before and is a quarter of one now. In a mask it is still a whole pixel, as areas of masks have one sample.
- A line that is 1 thick and lies on whole numbers covers half of two rows, where the screen has one pixel for each unit.
- The layer keeps 8 bits, so half-transparent shapes can differ by 2 of 255 from before.

**This would change it:** a timing on a phone that shows the layers to be too slow for a game with up to five runs of shapes. Then the third option is next, with sprites that keep their hard edges in the shader.

---

## ADR-039: Mist Is a Picture on a Layer, and Sprites Say What Hides It

For [#203](https://github.com/jsvd/arcane/issues/203), out of the [study of papers](audits/2d-techniques.md). The study asked for two things before this: that mist which makes way looks clearly better than mist which does not, and that it takes at most 2 ms on a phone. On the iPhone of the maintainer the demo took 0.26 ms, and he found it "very clean and fluid".

### Context
The demo had one room, and a list of the blocks and figures that hide its mist, with their pictures. A game would have to keep such a list next to its sprites, and it would be wrong with the first change.

### Options
For what hides the mist:

1. **A list from the game**, as in the demo.
2. **The depth buffer.** Only passes with depths have one, its numbers are ranks and not places, and a sprite that is partly transparent is not in it.
3. **The boxes of `inSpace`.** Sprites have said where they are since [ADR-031](#adr-031-a-box-for-each-sprite-tells-light-where-it-is). From that the shader of `lightSpace()` already finds the point in space of each pixel.

For the place in the frame: after the world, as global illumination, or as a draw on a layer.

### Decision
- **Option 3.** The sprites in space are drawn once more, small, into a picture that holds how high above the floor each line of sight ends. The higher end is the nearer one, so the pipeline keeps the larger number, and their order does not matter. The last bit says that it is a figure, before which mist is thinner.
- **A draw on a layer.** Its picture is ready before the frame begins, so it takes one draw, and none of the steps of a pass changes. What belongs over the mist goes on a higher layer.
- **The numbers of the shaders are packed in TypeScript**, once for both hosts. A host moves textures and starts passes, and has no idea what a mover is.
- **The engine works out speeds.** A game knows where it draws somebody, and seldom how fast that is.
- **Steps of a sixtieth of a second**, at most three in a frame. A slow device gets slow mist, and not a slower one still.

### Rationale
- Nothing new has to be said about a level that `lightSpace()` can light.
- Mist without anybody in it, or drawn without this, costs nothing: no shader is compiled before the first call.
- **What it costs elsewhere:** a frame with mist compiles the shader of `lightSpace()` a second time, with mist after it. Sprites in masks cannot hide mist, because a mask is known only to the stencil.
- The dots of the mist are about 3 pixels of the game wide. At the edge of a wall or figure that leaves a line of half a dot with too little mist. Smaller dots would cost four times as much.

### Limits
One mist in a frame, in one area with one grid. A world that scrolls would need a grid that follows the camera and forgets what leaves it. Two floors with mist would need two grids and two pictures. Both can come without a change of the call.

**This would change it:** a game that needs either of these, or a phone on which the gatehouse pays more than 2 ms for its mist.

---

## ADR-040: Physics Is Part of the State

**Accepted, 26 December 2026,** by the maintainer, for [#148](https://github.com/jsvd/arcane/issues/148). He approved the direction, and the [conditions](#conditions) below were met before the Rust physics went. ADR-034 was kept for this and is not used.

### Context
The physics of [ADR-015](#adr-015-homebrew-rust-physics-engine-not-rapier) kept its bodies in Rust. Saves, recordings, going back, forks, reloads, tests in Node and browser builds could not have them, and each of these had code to refuse.

### Options
[RFC 2](rfcs/0002-physics-in-the-world.md) compares them, with measurements of all three:

1. **The Rust world, with its snapshot in every tick.** Neither Node nor a browser has it.
2. **A solver in TypeScript**, with the bodies as plain data in the state.
3. **The Rust solver as WebAssembly.** It runs in every host.

### Decision
- **The second.** The state holds plain data, and one function, `stepPhysics`, takes it and returns it a tick later.
- **500 moving bodies in a tick are no requirement any more.** They stay a benchmark: `node scripts/physics/study.mjs times` reports 10, 100 and 500 bodies.
- **What has to hold is 4 ms for a tick with 100 awake bodies**, on the maintainer's computer.
- **A compiled solver may come back behind the same function.** [What it has to keep](rfcs/0002-physics-in-the-world.md#the-door-for-a-compiled-solver) is written down, so nothing that would close this way may enter the state: no handles, no hidden caches, no numbers that only one host can make.

### Conditions
The Rust physics was removed in a pull request of its own, after everything in [Before the removal](audits/physics-guarantees.md#before-the-removal). The audit there says which guarantees survive. No proof does.

### Rationale
- Everything that works for a state works for bodies, and nothing has to refuse them any more.
- WebAssembly was the argument for waiting. Measured in three hosts, the Rust solver of today took about one and a half times as long there as the one in TypeScript with 100 bodies, and 1.3 to 1.5 times with 500. Plain data in and out worked, and gave the same bits.
- The cost is time with many bodies. In a window, 500 take between 1.3 times and almost twice as long as in Rust, depending on the computer.

**This would change it:** the playground misses the 4 ms, or a real game needs more bodies than a better method in TypeScript can move.

---

## ADR-041: Ellipses Alone Need No Layer

**Extended on 2 January 2027** by [ADR-042](#adr-042-lines-need-no-layer-unless-they-touch), to lines.

For [#307](https://github.com/jsvd/arcane/issues/307). It changes a part of [ADR-038](#adr-038-shapes-have-a-layer-with-four-samples), which stays for all other shapes.

### Context
A real game was measured in a browser. It draws foam, shadows and glows with `drawEllipse()`, between sprites on several layers. Each of them was at least 64 triangles, 13,000 in a picture, and each run of shapes was a layer with four samples and two more render passes over the whole screen: 6 to 9 passes in a usual fight.

### Options

| | Costs | Fails at |
| --- | --- | --- |
| 1. **Fewer triangles** for small ellipses | Nothing | The layers stay, and with them the passes |
| 2. **A picture of a disc** that sprites draw | A texture | Its edge is as soft as the picture is small. It goes under other shapes of its layer, whatever the game drew first |
| 3. **Coverage in the shader for every ellipse** | A rectangle | Shapes that touch. A ring around a disc shows the background between them, as option 2 of ADR-038 |
| 4. **Coverage in the shader for runs that are only ellipses**, and samples in all others | A second pair of shaders, and triangles where other shapes are near | An ellipse has a slightly other edge when a line joins its run |

### Decision
**Option 4.** An ellipse is one record in the frame.

- **A run of nothing but ellipses is drawn straight into the surface**, each as one rectangle. Two ellipses never share a side, so there is no seam to avoid.
- **In a run with other shapes, an ellipse is triangles as before**, made by the host from the same record, with the corners that a ring has. So a ring around a disc closes, and these pictures do not change.
- **The shader cannot do that.** Two versions asked for each of the four samples whether it is inside, first of the true curve and then of the same straight sides. A half-transparent disc and its ring still had some samples both, which showed as lighter dots. A graphics chip rounds corners to a part of a pixel, and a formula does not know how.
- **Coverage is worked out in four slices of the pixel**, across the way that the edge goes. In each, an ellipse covers what lies between two heights. That is off by 0.02 of a pixel for ordinary sizes and by 0.15 at most for one thinner than half a pixel. Four samples are off by up to 0.3.
- **What is thinner than a pixel becomes a pixel wide and lighter.** Dots of a fifth of a pixel were there or not, depending on their place.

### What it gives
That game in Chrome, with the drawing itself left out, on average for each picture in three stages. Before is with one texture for all colors:

| | Script | Sent to the graphics card | Render passes |
| --- | ---: | ---: | ---: |
| Foam shares its layer with other shapes | 3.8 → 3.0 ms | 937 → 1,003 KB | 6.4 → 4.1 |
| Some of it does | 4.1 → 2.8 ms | 723 → 534 KB | 9.1 → 4.1 |
| Nearly none does | 4.0 → 1.8 ms | 909 → 152 KB | 7.6 → 2.3 |

On the iPhone of the maintainer, a scene with 198 ellipses in four runs, one of them with a polygon, at 2796 by 1290: 2.1 → 0.9 ms for a whole picture, 1.0 → 0.5 ms of it script. Edges were off by 0.06 of a pixel at most, before by 0.27, and next to other shapes no pixel was different.

### Limits
- Rings, arcs and capsules are still triangles, and take a layer. So do ellipses that are drawn with them. Give foam and shadows a layer of their own, with a sprite between.
- An ellipse that touches a shape of another run has a seam there, as any two shapes did.

**This would change it:** a game whose rings or lines cost as much as its ellipses did. A ring is an ellipse with a hole, so the same shader could draw it.

---

## ADR-042: Lines Need No Layer Unless They Touch

For [#318](https://github.com/jsvd/arcane/issues/318). It goes on from [ADR-041](#adr-041-ellipses-alone-need-no-layer), which said what would be a reason: a game whose lines cost as much as its ellipses did.

### Context
A real game was measured with 0.32.0. Up to 2.4 runs of shapes in each picture had a layer. In three of four stages that were counted, 40 to 70 % of these runs had nothing but lines and ellipses, and half of all runs covered 1 % of the screen or less. Each paid two render passes over all of it. The layer took 59 MB on a screen of 2532 by 1170, next to 110 MB of artwork, and was never given back.

### Options

| | Costs | Fails at |
| --- | --- | --- |
| 1. **Coverage in the shader for every line** | A rectangle | Lines that touch. Two soft edges in one place cover three quarters, so a curve of short lines has a lighter dot at each bend |
| 2. **The same, and the game says which lines touch** | An option of `drawLine()` | Games that exist, and whoever forgets it |
| 3. **The same, and the host finds out** | Pairs of lines are compared | More than a few hundred lines |
| 4. **Samples that stay on the chip** (transient attachments) | No memory | Safari has none yet. The passes stay |

### Decision
**Option 3**, and a layer that is only as large as its shapes.

- **Two lines touch** if they share a side, if one ends at the side of the other, or if one goes on where the other ends with a bend of less than 45 degrees. All within 0.05 units. Then the whole run goes into a layer, as before. Lines that cross, or that end inside of each other, do not need one: there, one of the two covers the whole pixel.
- **A run with more than 128 lines goes into a layer without a look.** That is at most 8,128 pairs.
- **A pixel is taken as if it were turned like the line.** For lines at least a pixel thick that is off by 0.13 at most, where four samples are off by 0.32. A line thinner than a pixel becomes a pixel wide and lighter, as an ellipse does.
- **The shader reads the numbers that the game packed**, 48 bytes for each line or ellipse in place of 192.
- **A layer covers the box around its corners**, with a pixel more on each side. The corners go through the same camera and are then moved into the box, and no pixel was different in the tests. The texture grows at once, in steps of 128 pixels. It shrinks when twice the area was not needed for 300 frames, so that a wipe does not keep 59 MB, and a game that wipes often does not make a new texture each time.

### What it gives
That game in Chrome, at 2532 by 1170, with the GPU work left out. Passes and bytes are for each picture, over 20 seconds. The layer was looked at once in each second of a minute, and its mean is given:

| | Render passes | Sent to the graphics card | Memory of the layer |
| --- | ---: | ---: | ---: |
| Stage A | 4.7 → 2.0 | 85 → 56 KB | 59 → 39 MB |
| Stage B | 4.7 → 2.2 | 133 → 94 KB | 59 → 48 MB |
| Stage C | 4.0 → 2.5 | 82 → 80 KB | not looked at |
| Stage D, large polygons | 3.8 → 3.6 | 431 → 420 KB | 59 → 59 MB |

Its script time is as before, 1.3 to 2.5 ms.

### Limits
- Triangles, and so rings, arcs, capsules and polygons, still take a layer, with all lines and ellipses of their run.
- A line that touches an ellipse from outside, or a line of another run, has a seam there.
- A game with a wipe or a large polygon every few seconds keeps the large layer.
- No phone and no graphics card was measured when this was decided.

**This would change it:** a phone on which a picture takes longer than before, or a game whose many lines touch and still cost too much. For those, the end that two lines share could be drawn hard.
