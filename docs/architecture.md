# Architecture

## The Two-Layer Cake

Arcane has two layers with a hard boundary between them:

1. **Game Logic Layer** (TypeScript) — what the agent writes
2. **Engine Core** (Rust) — what the engine provides

This isn't just a language split. It's a design philosophy: game logic must be testable without the engine. If your combat system needs a GPU to validate, something is wrong.

Six principles follow from it:

1. **The code is the scene.** There is no visual editor.
2. **State can be read.** A game registers the state it shows, and rules change it only through `step`.
3. **Tests come first.** Game logic runs without a window. Drawing is tested on its own.
4. **Agents are users.** They have a protocol, and the same actions as a player.
5. **Explicit over implicit.** No hidden state, no singletons, no magic strings.
6. **Pure rules.** State in, state out.

## Engine Core (Rust)

The Rust core owns everything performance-critical and platform-specific:

### Renderer (`core/src/renderer/`)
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
- **Directional lights**: angle, color, intensity. The same everywhere, so flat sprites only get brighter
- **Spot lights**: position, angle, spread, range, color, intensity. A point light in a cone, whose outer quarter fades
- **Ambient light**: how much red, green and blue light there is everywhere (default 1 = no darkening)
- **How many**: 16 of these three kinds together, in the order directional, point, spot. A pixel pays for each light that the frame has, wherever it shines
- **Custom shaders** get the sum from `light_at(in.world_position)`
- **Lamps with a height**: only for sprites that say where they are, see [Light in space](#light-in-space)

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
falloff  = smoothstep(radius, 0, distance) * cone * intensity   cone is 1 for a point light. A directional light has only its intensity
facing   = max(dot(normal, toLight) / dot(flat, toLight), 0)   lamps hang radius / 2 above the sprites, a directional light comes in at 45 degrees
lit      = texture * tint * clamp(ambient + sum(light color * falloff * facing), 0, 1)
pixel    = lit * (1 + GI) + emissive * emissiveIntensity
```

`texture`, `tint` and `emissive` are colors, converted to light. The others are amounts of light. See [ADR-036](technical-decisions.md#adr-036-a-color-is-what-a-color-picker-shows).

`facing` is 1 for a flat normal, so a flat map looks like no map, and a lamp keeps its brightness when a wall gets relief. Ambient light and GI have no direction, so they do not shade normals.

GI multiplies the finished world by `1 + GI`. The material shader reads the same light texture and divides emission by that factor first. So emission is counted once, and sprites on top still hide it. Emission lights nothing else. Add an `addEmissive()` rectangle for that.

Screen space is unlit, and emission is added there too. A custom `shaderId` decides the whole look, so the material is left out.

**Fallback**: a map that cannot be read, has a side of 0 or more than 8192 pixels, or has the wrong number of bytes, is reported in the log and is then absent. `createMaterial()` throws for pixels that could never work. Materials need no optional GPU feature. They use 4 bind groups, 4 sampled textures and 2 samplers, which is within the limits that the engine asks every backend for. There is no simpler shader for weaker devices: a device without these limits cannot start the engine at all.

**Cost** for 1,000 sprites of 16×16 with 64×64 textures and 4 lights:

| | Draw calls | Pipelines | Bind groups | Texture memory | Record | Until drawn |
|---|---:|---:|---:|---:|---:|---:|
| No material | 1 | 1 | 3 | 16 KB | 0.40 ms | 3.2 ms |
| One material with both maps | 1 | 1 | 5 | 48 KB | 0.49 ms | 7.4 ms |
| Half of the sprites, one after the other | 2 | 2 | 6 | 48 KB | 0.50 ms | 5.4 ms |
| Four materials with the same maps, one after the other | 4 | 1 | 11 | 48 KB | 0.52 ms | 7.5 ms |
| Two materials, sprite by sprite in turn | 1,000 | 1 | 2,003 | 48 KB | 5.2 ms | 16 ms |

The times are medians of 120 frames of 640×480 in a debug build on Mesa's software Vulkan with 2 cores. They do not describe real hardware. The counts hold everywhere, and `a_thousand_sprites_stay_in_one_batch_per_material` in `core/tests/renderer_gpu_tests.rs` checks them. A map takes 4 bytes per pixel. Pipelines and shaders of materials are made with the first `createMaterial()`.

#### Light in Space

For levels with stacked floors. [`lightSpace()`](spatial.md#light) gives a frame lamps with a height and the boxes that stop their light. Sprites with a place, `inSpace`, are then drawn by `shaders/space_light.wgsl` instead of the sprite or material shader. The code is in `core/src/renderer/space_light.rs`. [ADR-031](technical-decisions.md#adr-031-a-box-for-each-sprite-tells-light-where-it-is) says why a sprite brings its box.

```
place    = first point of the sprite's box on the line of sight of the pixel, with the normal of that face
light    = intensity * dot(normal, toLamp) * (64 / distance)^2 * (1 - (distance / radius)^4)^2, or 0 if a box is between
lit      = texture * tint * clamp(ambient + sum(lamp color * light), 0, 1)
```

- **The place of a pixel** is that of the middle of the image pixel that it shows. Without this, an image pixel that reaches over the edge of a tile was lit like its side there, which gave dark dots between tiles. Images whose pixels are drawn larger than 4 world units, such as plain colors, are lit point by point.
- **Rays** go from the place to each lamp that can reach the sprite, against the boxes that can stand before it. TypeScript leaves out boxes that are further from every lamp than its radius.
- **Which boxes** is worked out in the vertex shader, for each corner of a sprite and with the same answer: a bit for each box and lamp if the box reaches into the space between the lamp and a visible side of the sprite's box. The picture is the same as with all boxes. See [ADR-037](technical-decisions.md#adr-037-the-corners-of-a-sprite-find-its-boxes).
- **Floors** is the fallback: a box stops light where the line crosses the height of its middle. TypeScript sends only solids that are lower than they are wide.
- **Normal maps** lean along the face that is shown: red is right in the picture and green is up, both on the surface. Emission and GI work as for other [materials](#materials). Directions of the relief turn with flips and rotation.
- **An upright sprite** has no back. A flat normal gets the full light from every side, as with `addPointLight()`. A box around it does not shade it, because that is its own body.
- **Not reached:** only sprites have a place. Meshes, tiles, shapes, SDF, text, custom shaders and screen space keep their own light. The lamps are no emitters for GI, and nothing bounces.

**Without a call** a frame has the same draw calls, buffers, bindings and pixels as before. Places travel apart from the sprites, 32 bytes for each sprite that has one, so the packed sprite did not grow. The shader, a uniform buffer of 8.5 KB and the pipelines are made in the first frame that calls it. `without_lights_in_space_a_place_costs_and_changes_nothing` in `core/tests/renderer_gpu/space_light.rs` compares counts and bytes.

**Cost with it.** Sprites with and without a place do not share a draw call. A draw call of sprites with a place has one more buffer, for the places, and one more binding, for the material that every one of them has. The rest is the loop: one test for each pixel, lamp in reach and box that can stand before it. In a level drawn tile by tile that is one to three for a pixel. Ground that is one large sprite has *lamps × boxes*, because every box is over it.

| 640×480 covered by 1,000 sprites, 4 lamps | Until drawn |
| --- | ---: |
| Off | 3 ms |
| No box | 21 ms |
| 16 boxes, all tested by every pixel | 0.11 s |
| The same with floors | 0.10 s |
| 64 boxes, all tested by every pixel | 0.36 s |
| 64 boxes, all skipped | 36 ms |
| 256 boxes, all skipped | 92 ms. Without skipping they took 0.98 s |

`a_thousand_sprites_in_space_stay_in_one_batch` prints these, here from Mesa's software Vulkan with 2 cores. **They say nothing about real hardware.** They show that the time grows with the boxes that are tested, and that `"floors"` saves little with the same number of them. **On an iPhone** the light of the worst case, 16 boxes and 4 lamps, takes 14.5 ms on its whole screen, and floors 11.8 ms. Before boxes were skipped it was 11.8 and 9.9 ms. A level that is drawn tile by tile, with the same boxes and lamps, takes 3.4 ms. See [the table](audits/lighting-elevation.md#timing-a-real-graphics-chip).

#### Mist

`drawMist()` in `runtime/rendering/mist.ts` packs what the shaders read, and `core/src/renderer/mist.rs` and `runtime/browser/mist.ts` run them. Before the frame is drawn:

1. **The air moves.** For each sixtieth of a second, 19 compute passes of `shaders/mist_air.wgsl` go over a grid that lies on the floor. It holds the speed of the air, how much mist lies there, and two ways back to where the air came from. The pattern of the mist is read there, so it stays sharp on a coarse grid.
2. **Lines of sight end.** The sprites in space are drawn small, and write how high above the floor each dot ends.
3. **The picture.** For each dot, up to 18 slices from the top of the mist down to that height, lit as in [Light in space](#light-in-space).

Then the picture is one draw on its layer. [ADR-039](technical-decisions.md#adr-039-mist-is-a-picture-on-a-layer-and-sprites-say-what-hides-it) says why, and [Mist](spatial.md#mist) how to use it.

#### Masks and Depth

Both are opt-in. A pass without them has no depth-stencil attachment and draws as before, in layer order. The code is in `core/src/renderer/depth_stencil.rs` and `scene.rs`. The [guide for game authors](../templates/default/docs/rendering.md#depth-within-a-layer) shows how to use them.

| | `depth` on a sprite | `withMask(area, draw)` |
| --- | --- | --- |
| Does | Orders sprites within a layer | Limits draws to an area, or to the outside of it |
| Works for | Sprites, atlas frames, animated sprites | Sprites, tiles, text, shapes, SDF, custom shaders, materials |
| Uses | The depth buffer | The stencil buffer |

**Order within a layer:**

1. Sprites without a depth, in the order of the calls.
2. Cutouts: sprites with a depth whose texture has only opaque pixels and holes. They write depth, so the order in which the GPU gets them does not matter and they batch by texture.
3. Translucent sprites with a depth, such as those with soft edges, from far to near. They are tested against the depth of the cutouts and write none.
4. Shapes, then SDF. They have no depth and are on top.

A sprite is translucent if its texture has a pixel that is partly transparent, or a hole and `linear` filtering, which makes such pixels at the edge. The renderer finds out when the texture arrives, so a game does not have to say it. A render target can hold anything and always counts. So does a sprite with an opacity or tint alpha below 1, another blend mode than `alpha`, or a custom shader. Blending all of them instead would look the same and cost up to 58 times the draw calls: see "sorted without a depth buffer" below. That is also what soft pictures cost if each has a texture of its own. Those of one sheet share a draw call. Of equal depths, the sprite that was drawn later is on top.

**What the order of the calls costs.** Sprites without a depth used to be sorted by texture within their layer, so a floor could cover what was drawn on it. Now only neighbours share a draw call. Draw calls for the sprites of a frame, counted with both orders over 59 frames of the 36 demos and templates that run in Node:

| | Sorted by texture | In the order of the calls |
| --- | ---: | ---: |
| 21 of them | 1 to 14 | The same |
| 12 others | 3 to 12 | 1 to 21 more |
| `playtest-visual.ts` | 14 | 61 |
| `wfc-dungeon` | 11 | 73 |
| `isometric-dungeon`: 4,433 sprites, tile by tile in many colors | 367 | 2,023 |

1,000 draw calls took 18 ms to record when each had a buffer of its own. Now all sprites between two shapes share one, and they take 5 ms, in a debug build with two bindings for each. So the dungeon is about as fast as before.

**Any finite depth works, without a range to set up.** The renderer replaces the depths of a pass by their ranks, layer first and then the order of the calls. So two depths that differ as 32-bit numbers always stay apart, and a higher layer covers all depths of a lower one. A pass can hold 8 million sprites with a depth. A sprite has one depth for all its pixels. Something long that crosses others has to be cut into pieces.

**Masks** are drawn into the stencil when a draw needs them. Nested masks add up, and a mask limits only draws on the surface where it was opened. The world and the screen see the same area: its world part moves with the camera. Masks do not change the order of layers. On one layer, masked draws come after others of the same kind.

| | What happens |
| --- | --- |
| Create | When a surface first needs it: the window, or a render target. It takes 4 bytes per pixel in most drivers. The window and the texture that effects read share one |
| Clear | Depth at the start of every pass. The stencil every time another mask is needed, or shapes come again. So nothing stays for the next pass, target or frame |
| Load | Depth is kept between the render passes of one pass. The stencil never is |
| Resize | The attachment is made again when its surface has another size |
| Free | With its render target, or on hot reload |

The layer of [shapes](#rendering-pipeline--pass-order) is made, made again and freed in the same way.

**Without a stencil buffer**: WebGPU requires the format `depth24plus-stencil8`. The engine still asks the driver. If it is missing, sprites are sorted by depth instead, which gives the same picture with more batches. Masked draws are then shown whole, and the log says so once. A game stays playable that way, while leaving them out could hide all of it.

**Not supported:**

- A depth for shapes, SDF, text and tilemaps. Put them on a layer above or below.
- Masks with soft edges.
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

The times are medians of 300 frames with an optimized engine on Mesa's software Vulkan with 2 busy cores. They do not describe real hardware. The counts hold everywhere. They are for sprites in the order of their textures. The row without a depth buffer was measured when each draw call had a buffer of its own. Without masks and depth, the numbers of buffers, textures, bind groups and pipelines are the same as before. Pipelines for masks and depth are made when they are first needed, which can make that frame longer.

#### Meshes

`drawMesh()` draws textured triangles instead of the quad of a sprite. A mesh is a sprite command with other vertex buffers (`core/src/renderer/mesh.rs`). So it has the same shaders, layers, depth, masks, lights, materials, blend modes and custom shaders, and keeps its place among sprites of the same texture.

| | Uploaded | Size |
| --- | --- | ---: |
| Triangles, UVs and positions at rest | Once, with the first draw. They stay until a hot reload | 6 bytes per triangle, 16 per vertex |
| Positions of a deformed mesh | Every frame, for each draw | 8 bytes per vertex |
| Colors of its vertices, if it has any | Every frame, for each draw | 16 bytes per vertex |
| A mesh at rest, or a stiff one in a hand | Never again | – |

Meshes at rest that follow each other with the same texture and material share a draw call. A deformed mesh has one of its own.

With `triangles`, only so many are drawn, and only their vertices are uploaded. Colors have a vertex function of their own, `vs_colored`, so meshes without them cost what they did.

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

Arcane implements 2D global illumination using Radiance Cascades, a multi-scale ray-marching approach run as a GPU compute pipeline (`core/src/renderer/radiance.rs`, `shaders/radiance.wgsl`).

```
Upload:            CPU draws emissive surfaces, point lights and occluders to a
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
- A point light becomes a small emissive disc in GI and still lights sprites directly. Directional and spot lights only light sprites directly: GI does not spread them, and occluders do not stop them. Its rays add up light from every texel in the same way, whatever their direction.
- The light texture has the resolution of the viewport and is clamped to 1.
- `probeSpacing` and `interval` are in screen pixels. Zooming in keeps the cost and detail but shortens the reach in world units.
- Neither GI nor point lights know heights, so light goes through floors. The [lighting study](audits/lighting-elevation.md) measured this. [Light in space](#light-in-space) came out of it.

TS controls:
- `enableGlobalIllumination()` / `disableGlobalIllumination()` — toggle
- `setGIQuality({ probeSpacing, interval, cascadeCount })` — quality vs performance
- `setGIIntensity(multiplier)` — brightness
- `addEmissive({ x, y, width, height, r, g, b, intensity })` — light sources
- `addOccluder({ x, y, width, height })` — shadow casters

#### MSDF Text Pipeline

MSDF (Multi-channel Signed Distance Field) text uses a custom fragment shader for resolution-independent rendering. All fonts share one shader, and each `drawText()` sets what it reads.

**Parameters of custom shaders** belong to a draw. A frame lists its uses of shaders (`FrameOutput.shaderUses`): a shader with its 14 slots as they were when something was drawn. A sprite names a use, and sprites with the same numbers share one. A renderer writes all uses into one uniform buffer, 256 bytes each, and binds it with an offset for each use.

- **Builtin font**: CP437 bitmap converted to SDF via `generate_builtin_msdf_font()`
- **External fonts**: Loaded via `loadMSDFFont(atlasPath, metricsJson)`, atlas uploaded with linear (not sRGB) texture format
- **Shader params**: slot 0 = SDF metrics, slots 1-2 = outline, slots 3-4 = shadow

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

`runtime/host/frame.ts` builds the list and `core/src/renderer/scene.rs` draws it. Today a game fills at most one world and one screen pass per target. The renderer takes any number.

The geometry pipeline (`core/src/renderer/geometry.rs`, `shaders/geom.wgsl`) draws all shape primitives (circles, lines, triangles, arcs, sectors, ellipses, rings, capsules, polygons) as colored triangles via a dedicated `TriangleList` render pipeline. It shares the sprite pipeline's camera bind group. In a layer, they are triangles that the CPU side makes.

**Lines and ellipses that do not touch are drawn straight into the surface**, in the render pass of the sprites around them on a page. The host hands over the numbers that the game packed, and the shader makes one rectangle of each and works out how much of a pixel it covers (`vs_cover`, `fs_cover`). A game may have hundreds: foam, shadows, glows, sparks, ropes. Why, and when two lines touch, see [ADR-042](technical-decisions.md#adr-042-lines-need-no-layer-unless-they-touch).

**Smooth edges of all other shapes.** Shapes that follow each other are drawn together, lines and ellipses among them too, into a layer with four samples per pixel. The layer goes over the surface in one more draw call. A sprite or another mask in between begins a new layer, which costs two render passes in a window. A layer covers only the part of the surface where its shapes are. A surface has one texture for all of them, in steps of 128 pixels as large as the largest, and a smaller one when nothing needed that size for 300 frames. It takes 20 bytes per pixel: 16 for the samples and 4 for their mean. Everything else is drawn as without shapes. The area of a mask goes straight into the stencil, which has one sample, so masks keep hard edges. Why, see [ADR-038](technical-decisions.md#adr-038-shapes-have-a-layer-with-four-samples).

### Physics (`runtime/physics/`)
- Rigid bodies as plain data in the state of a game, in TypeScript, so that every host has them. [RFC 2](rfcs/0002-physics-in-the-world.md) has the reasons and measurements
- Shapes: box, circle, convex polygon
- SAT collision detection, sequential impulse solver with four small steps in a tick
- Distance and pin joints, with or without a spring
- Sleep, a grid to find pairs, rays and searches

### Audio (`core/src/audio/`)
- Sound loading and playback via rodio
- Looping, per-sound volume, master volume
- `voice.rs` has the wait before the start, the low-pass filter, the echo and left and right, with the same numbers as the Web Audio nodes of a page. How a sound at a place is heard is worked out before, in `runtime/rendering/audio.ts`
- Runs on a dedicated background thread

### Scripting (`core/src/scripting/`)
- V8 embedding via deno_core
- Script [hot-reload](testing-hot-reload.md) (tries new code in a second V8 isolate, which takes over only if it works)
- FFI bridge between TS game logic and Rust systems
- Op files: `frame_ops.rs` (frame input, frame settings, passes), `render_ops.rs` (loading assets, audio, save files)

### Platform (`core/src/platform/`)
- Windowing (winit)
- Input handling (keyboard, mouse, gamepad via gilrs, multi-touch)

## TypeScript Runtime

The TypeScript runtime is where games are built. It runs on one of two [hosts](#hosts-runtimehost), with the same code:

1. **Native** — inside `arcane dev`, with a window, sound and save files
2. **Headless** — in Node, `arcane test`, `describe` and `inspect`, for testing and tooling

### Hosts (`runtime/host/`)

A [`Host`](../runtime/host/types.ts) is whatever runs a game and carries out what it asks for. It is chosen once, when the engine loads. No other engine code looks for the native engine, and a test checks that.

```
host.readFrame()   →   FrameInput    time, viewport, keys, mouse, gamepad, fingers, whether the player leaves
                       your onFrame callback
host.submitFrame() ←   FrameOutput   camera, lights, passes, shader parameters, audio
```

- **Input is one value per frame.** Everything that a frame reads stays the same until the next one. A recorded `FrameInput` could drive a game the same way. Whether a finger came down or a stick was pushed in this frame is the difference to the frame before, worked out here and not by the hosts. The host only gives each finger an `id` that no other one ever gets, and keeps a tap that ends between two frames for the next.
- **State lives in TypeScript.** Camera, bounds, tilemaps, lights and font metrics are ordinary variables that go out with the frame. Reading them back gives the same answer on both hosts.
- **`load(asset)` answers at once** with an ID. The pixels or samples may arrive later.
- **The headless host keeps IDs, saves and the last frame.** Tests read that frame with [`recordFrame()` and `playFrame()`](../runtime/testing/frames.ts). It draws and plays nothing.
- **What a host cannot do is an error**, not a silent zero. A browser names what it leaves out.

| | `arcane dev` | `arcane test`, `describe`, `inspect` | Node | [Browser](browser.md) |
|---|---|---|---|---|
| Frames | Drawn | Kept for reading | Kept for reading | Drawn, [with gaps](browser.md#what-does-not-work) |
| Input | Window and devices | Idle, or what the test gives | Idle, or what the test gives | Page events, no gamepads |
| Save files | On disk | In memory | In memory | `localStorage` |

See [ADR-022](technical-decisions.md#adr-022-one-host-interface) for the reasons and the [host audit](audits/host-boundaries.md) for the measurements.

### Simulation (`runtime/sim/`)
- A game is data plus rules: typed actions, ordered systems and reactions to events
- One function, `step`, applies them for player input, agents, previews, tests and replays
- `combine` adds [modules](simulation.md#modules), features with their own part of the state. The result is an ordinary game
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

Use [the state codec](../runtime/state/snapshot-codec.ts) for a game state that will resume execution. Recordings, saves, property checks and agent snapshots use the same copy rules. A restored RNG continues from the saved cursor. Creating another RNG from the seed would repeat earlier draws.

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
- A `World` made by `step` is plain data, so it needs no special case: its random cursor is stored as numbers. A [hot reload](testing-hot-reload.md) carries such a world over to the new code. Inspector JSON is for display only.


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
drawCircle(x, y, r, opts)   →      One ellipse in the pass's shape buffer
drawPolygon(points, opts)   →      Triangles in the same buffer
setCamera(x, y, zoom)       →      frame.camera
addPointLight(x, y, ...)    →      frame.lighting.pointLights
```

The native host makes one call for each kind of draw in a pass, whatever the number of sprites.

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
- There is no importer. [ADR-029](technical-decisions.md#adr-029-bones-and-meshes-in-a-format-of-our-own) compares formats.

See the [guide for game authors](../templates/default/docs/animation.md#characters-with-bones).

### Procedural Generation (`runtime/procgen/`)
- Wave Function Collapse (WFC) algorithm for tile-based level generation. To go back, a run keeps one list of the tiles that it ruled out, not a copy of the grid for each choice, so its memory grows with the cells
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

| | `game` on `step` | `name` and `probes` |
|---|---|---|
| Executed action | One `step`, then one `commit` call with its result | Refused. There are no actions |
| Preview, unknown action, invalid arguments, refusal, rule error | `commit` is not called | Refused |
| Rewind | One `commit` call with the first world and no events | Refused |
| What changed | The step's events, also in the result, and the changed fields | The probes of each frame |
| Tick | `world.tick`, and a hash of the world | Counts frames, because any of them may change something |
| State, for `describe` and `inspect` | The state | What the probes measure |

The second column is for demos that only draw, and for small games that keep their state in variables. An agent plays them with keys, as a player does. That is why there is no way to give them actions: nothing could check that those do the same as the keys.

`result.state` is the live state, so treat it as read-only. If `commit` throws after the world changed, the result has `ok: true` and an `error`. Do not retry it.

## Where the code is

The [code map](code-map.md) lists every folder and what each file does. Rust is in `core/` and `cli/`, TypeScript in `runtime/`.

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
| image 0.25 | Texture loading | PNG and WebP decoding, all in Rust |
| tiny_http 0.12 | Inspector/MCP | HTTP server for agent protocol |
| notify 7 | Hot-reload | File watching for `arcane dev` |

See [Technical Decisions](technical-decisions.md) for detailed rationale.
