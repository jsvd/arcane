# Arcane Rendering Philosophy

A critical analysis of how rendering works in Arcane, the design decisions behind it, and the mental model developers need.

## The Two-Pipeline Architecture

Arcane has two GPU rendering pipelines that run each frame:

1. **Sprite pipeline** — Instanced textured quads. Every image, colored rectangle, text glyph, and UI widget goes through this path. Commands are `SpriteCommand` structs with texture ID, position, UV, tint, layer, blend mode, and shader ID.

2. **Geometry pipeline** — Colored triangles and thick lines with no textures. Every shape primitive (circle, polygon, arc, etc.) goes through this path. Commands are `GeoCommand` enums with vertex positions, color, and layer.

Both pipelines share the same camera uniform (view-projection matrix). Within each [space](#screen-space-vs-world-space) they are **interleaved by layer** — a geometry circle at layer 1 renders before a sprite at layer 5. 

Both pipelines draw into [passes](architecture.md#rendering-pipeline--pass-order). A pass belongs to the window or to a render target.

### What Goes Through Each Pipeline

| Pipeline | Functions | Notes |
|----------|-----------|-------|
| Sprite | drawSprite, drawRect, drawPanel, drawBar, drawLabel, drawText, drawAnimatedSprite, drawNineSlice, drawTilemap, drawTrail, drawFloatingTexts, drawTypewriter | Everything texture-based |
| Geometry | drawCircle, drawEllipse, drawRing, drawLine, drawTriangle, drawArc, drawSector, drawCapsule, drawPolygon | Everything shape-based |

**Key consequence:** Shapes look different from sprites. They are flat-colored triangles with no texture support, no tint, no blend modes, no shaders. A circle drawn with `drawCircle()` is a 64-triangle fan — visually clean but limited. There is no way to apply a texture or gradient to a shape.

## The Coordinate System

### World Space (default)

**(0, 0) = top-left corner.** Matches web canvas, Unity 2D, and Godot conventions.

```
  (0,0) -------- +x
    |
    |               Y increases downward
    |
   +y
```

`setCamera(x, y)` positions the viewport's top-left at world (x, y). Default camera at (0, 0) means world (0, 0) is at the top-left of the screen — no setup needed.

`followTargetSmooth(player.x, player.y)` centers the player on screen automatically (handles the half-viewport offset internally).

### Screen Space vs World Space

Some functions accept a `screenSpace` option. When `screenSpace: true`, coordinates are in screen pixels (0,0 = top-left). The camera position and zoom do not move or scale them.

The renderer draws the two spaces one after the other:

1. The world, in layer order, with ambient and point lights.
2. Global illumination over the world.
3. Screen space, in layer order, without lighting or GI.
4. Post-processing effects such as CRT over the whole frame.

This gives two rules:

- **Screen space is never lit.** A white `hud.text()` is white in a dark cave. A label that belongs to the scene, such as a name above a character, goes in world space and gets the scene's light.
- **Screen space is always on top of the world.** Layers only order items within the same space. A screen-space rect at layer 0 covers a world sprite at layer 100. For a fixed background behind the world, use `setBackgroundColor()` or a world sprite with `parallax: 0`, which the lighting affects like any other world sprite.

```ts
setAmbientLight(0.05, 0.05, 0.08);
drawSprite({ textureId: cave, x: 0, y: 0, w: 800, h: 600 });       // nearly black
drawText("Grim", npc.x, npc.y - 12);                               // nearly black
hud.text("HP: 20/20", 10, 10);                                     // white
```

Emission of a [material](architecture.md#materials) is added in both spaces, whatever the light.

Custom shaders follow the same rules. In screen space the `lighting` uniform is plain white, and `in.world_position` is in screen pixels.

| Supports screenSpace | Doesn't support screenSpace |
|-|-|
| drawSprite, drawRect, drawPanel, drawBar, drawLabel | drawTilemap (always world) |
| drawCircle, drawLine, drawTriangle, drawRectangle, all shapes | drawAnimatedSprite (always world) |
| drawText, drawTextWrapped, drawTextAligned, drawTypewriter | SDF shapes (always world) |
| drawNineSlice, atlas.draw | |

Everything between `beginRenderTarget()` and `endRenderTarget()` goes into that target: sprites, text, tilemaps, shapes and SDF. Inside a target, `(0, 0)` is its top-left corner in both spaces, and nothing is lit by GI.

**The `hud.*` helpers** force `screenSpace: true` automatically, so `hud.text("Score", 10, 10)` renders at screen pixel (10, 10) regardless of camera position.

## Layer Ordering

Layers are integers. Lower values render first (appear behind). Higher values render on top. This holds within world space and within screen space. Screen space as a whole draws [on top of the world](#screen-space-vs-world-space).

Within a layer, a sprite with a `depth` is ordered by it: greater is nearer. Use layers for what is always on top, and depth for things that walk around each other. `withMask()` limits draws to an area and leaves the layers as they are. See [Masks and depth](architecture.md#masks-and-depth).

### Conventional Ranges

| Range | Purpose | Examples |
|-------|---------|----------|
| 0-10 | Game world | Tilemap (0), props (1-3), characters (5), projectiles (8) |
| 10-50 | World overlays | Selection highlights, debug visualization |
| 90-99 | UI primitives | drawRect default=90, drawPanel default=90 |
| 100-110 | Text | drawText default=100, hud.label default=110 |
| 200+ | Overlays | Full-screen fades, pause screens |
| 250 | Screen transitions | startScreenTransition |

### The Layer Default Problem

This is the most confusing aspect of the rendering API. Different function families have different default layers:

- `drawSprite()` → layer **0**
- `drawCircle()` → layer **0**
- `drawRect()` → layer **90**
- `drawText()` → layer **100**

This means calling `drawRect(10, 10, 50, 50)` then `drawCircle(30, 30, 10)` will show the circle BEHIND the rect, because rect defaults to 90 and circle defaults to 0.

**Recommendation:** Always pass explicit `layer` values. Don't rely on defaults.

## Drawing Colored Rectangles — Five Ways

This is the clearest example of API surface area that confuses developers:

### 1. `drawRectangle()` — Game world shapes (recommended for simple rects)
```ts
drawRectangle(100, 100, 50, 50, { color: rgb(255, 0, 0), layer: 5 });
```
- Uses geometry pipeline (two triangles, no texture)
- Default layer: **0** (same as other shapes)
- Supports screenSpace
- Flat color only, no rotation/blend mode

### 2. `drawSprite()` with `color` — Game world with sprite features
```ts
drawSprite({ color: rgb(255, 0, 0), x: 100, y: 100, w: 50, h: 50, layer: 5 });
```
- Pass `color` instead of `textureId`; a 1x1 solid texture is auto-cached per color
- Default layer: 0
- Supports screenSpace, rotation, flip, opacity, blend mode

### 3. `drawRect()` — UI/HUD rectangles
```ts
drawRect(100, 100, 50, 50, { color: rgb(255, 0, 0), layer: 90, screenSpace: true });
```
- Also creates/caches a solid texture internally
- Default layer: **90** (designed for UI)
- Supports screenSpace
- No rotation/flip/blend mode

### 4. `drawPolygon()` — Arbitrary geometry (verbose)
```ts
drawPolygon([[100,100],[150,100],[150,150],[100,150]], { color: rgb(255,0,0), layer: 5 });
```
- Uses geometry pipeline (no texture at all)
- Default layer: 0
- Supports screenSpace
- Verbose vertex list — prefer `drawRectangle()` for axis-aligned rects

### 5. `drawSprite()` — Full control
```ts
const tex = createSolidTexture("red", { r: 1, g: 0, b: 0, a: 1 });
drawSprite({ textureId: tex, x: 100, y: 100, w: 50, h: 50, layer: 5, screenSpace: true });
```
- Explicit texture management
- Full sprite options (rotation, blend, shader, screenSpace, etc.)

### When to Use Which

- **Simple colored rect** (game world) → `drawRectangle()`
- **Colored rect with rotation/blend** → `drawSprite({ color })` with rotation/blend options
- **HUD elements** (health bars, menus) → `drawRect()` with `screenSpace: true`
- **Textured sprites** → `drawSprite()` with a loaded texture
- **Debug/wireframe** → `drawPolygon()` or `drawLine()`

## Color System

Colors are `{ r, g, b, a }` objects with values **0.0 to 1.0**.

The `rgb(r, g, b)` helper converts 0-255 integers to 0.0-1.0:
```ts
rgb(255, 128, 0) → { r: 1.0, g: 0.502, b: 0.0, a: 1.0 }
```

Common mistake: passing 0-255 integers directly where 0.0-1.0 is expected.

A color is what a color picker shows, in every call. [Colors](../templates/default/docs/rendering.md#colors) in the game guide has the rule and what is not a color. A frame carries colors as the game gave them. `to_linear()` in `shaders/color.wgsl` turns them into light, in the vertex shader of sprites and shapes and in the fills of SDF shapes, so blending works with light. [ADR-036](technical-decisions.md#adr-036-a-color-is-what-a-color-picker-shows) says why.

## Text Rendering

Two font systems:

1. **Bitmap font** (CP437 8x8) — Built-in, pixel-perfect at small sizes, aliased when scaled up. Used by passing the `font` option to `drawText()`.

2. **MSDF font** — Resolution-independent signed distance field. Crisp at any size. Supports outlines and shadows. Used by default. Pass `msdfFont` for a font of your own.

```ts
// Bitmap — good for pixel art games
drawText("Score: 100", 10, 10, { font: getDefaultFont(), scale: 2 });

// MSDF (default) — good for polished/readable text
drawText("Score: 100", 10, 10, { scale: 2 });
```

MSDF is significantly higher quality. Use it for anything player-facing that should look good.

## Visual Quality Considerations

### Why Games Look "Ugly"

Games built by agents often look like simple colored polygons because:

1. **No textures loaded** — Agent defaults to `drawSprite({ color })` which creates 1x1 solid textures. Everything is flat rectangles.

2. **Bitmap text** — The bitmap font is 8x8 pixels. At scale 1 it's tiny. At scale 4 it's blocky. The default MSDF font stays crisp.

3. **No post-processing** — The engine supports bloom, blur, vignette, CRT, and custom shaders. These add visual polish but agents don't know to use them.

4. **Default layer 0 for everything** — Without explicit layering, sprites overlap unpredictably.

5. **No parallax or depth** — A static camera with flat sprites feels lifeless. Adding parallax layers or camera follow adds perceived depth.

### Quick Visual Upgrade Checklist

- [ ] Keep the default MSDF font for text, unless the game has pixel art
- [ ] Load actual sprite textures instead of solid colors
- [ ] Set explicit layers for all draw calls
- [ ] Use `followTargetSmooth()` instead of static camera
- [ ] Add at least one post-processing effect (e.g., vignette)
- [ ] Use `drawPanel()` for UI containers instead of bare `drawRect()`
- [ ] Apply slight camera shake on impacts: `shakeCamera(3, 0.1)` (intensity, duration)

## HUD Positioning

For screen-space UI, use the `hud.*` helpers which auto-set `screenSpace: true`:

```ts
hud.text("Score: 100", 10, 10);           // top-left corner, screen pixels
hud.bar(10, 30, hp / maxHp);              // health bar below score
hud.label("GAME OVER", 300, 250);         // centered label with panel
```

For custom HUD layout, use `getViewportSize()`:
```ts
const vp = getViewportSize();
drawText("Right-aligned", vp.width - 100, 10, { screenSpace: true, layer: 100 });
```

**Never destructure `getViewportSize()` as an array** — it returns `{ width, height }`, not `[w, h]`.

## The createGame() Bootstrap

`createGame()` sets up the frame loop with sensible defaults:

```ts
const game = createGame({
  background: rgb(20, 20, 41),  // dark blue background
  // autoClear: true,      // default: clears sprites each frame
  // autoSubsystems: true, // default: auto-updates tweens, particles, transitions
});

game.onFrame((ctx) => {
  // Your game logic and rendering here. ctx.dt is the frame time in seconds
});
```

With `autoSubsystems: true` (default), you don't need to manually call `updateTweens()`, `updateParticles()`, `updateScreenTransition()`, `drawScreenTransition()`, or `drawScreenFlash()`. They're handled automatically.

## Three Shader Tiers

Custom shaders provide a progressive disclosure path from zero-WGSL to full control:

### Tier 1: Effect Presets (no WGSL)
```ts
const fx = outlineEffect({ color: [1, 0, 0, 1], width: 2 });
drawSprite({ textureId: tex, x, y, w: 64, h: 64, shaderId: fx.shaderId });
fx.set("outlineWidth", 3.0);
```
8 presets: `outlineEffect`, `flashEffect`, `dissolveEffect`, `pixelateEffect`, `hologramEffect`, `waterEffect`, `glowEffect`, `grayscaleEffect`. Each is a factory returning a `ShaderEffect` with named uniform accessors.

### Tier 2: Named Uniform API (custom WGSL, ergonomic params)
```ts
const fx = createShader("dissolve", wgslSource, { threshold: "float", edgeColor: "vec3" });
setShaderUniform(fx, "threshold", 0.5);
setShaderUniform(fx, "edgeColor", 1.0, 0.5, 0.0);
```
You write WGSL, but reference uniforms by name instead of slot index.

### Tier 3: Raw WGSL (full control)
```ts
const fx = createShaderFromSource("custom", wgslSource);
setShaderParam(fx, 0, 1.0, 0.5, 0.0, 1.0);
```
Direct slot-indexed access. 14 user vec4 slots.

All three tiers get auto-injected built-in uniforms: `shader_params.time`, `.delta`, `.resolution`, `.mouse`.

## Architecture Summary

```
TypeScript Game Code
  ├── drawSprite()  → 21 values in the pass's sprite buffer
  ├── drawTilemap() → one sprite per visible tile
  ├── drawText()    → one sprite per glyph
  ├── drawCircle()  → 64 triangles in the pass's shape buffer
  └── hud.*()       → drawText/drawRect/etc. with screenSpace: true

At the end of the frame, passes in order:
  1. Render targets, in the order the game began them
  2. World of the window: merge sprites, shapes and SDF by layer (sprites first at the same layer)
  3. Global illumination over the world (if enabled)
  4. Screen space of the window: the same merge, with a fixed camera and no lighting
  5. Post-processing effects (if any)
  6. Present frame
```

## What a Rendering Check Shows

Three kinds of evidence, for three different questions. None of them answers another one.

| Evidence | How to get it | Shows | Does not show |
|---|---|---|---|
| **Recorded draw commands** | [`recordFrame()`, `playFrame()`](../templates/default/docs/testing.md#testing-what-is-drawn) in any test | The game submitted this sprite, with this position, layer and texture | That anyone can see it. It may be hidden, dark, off screen or broken by a shader |
| **Rendered pixels** | `./scripts/run-gpu-tests.sh` reads pixels back. `capture_frame` takes a picture of a window | This driver drew these pixels | That another driver draws the same, or that it looks good |
| **Time on a physical GPU** | No engine command measures it | How long that GPU takes, in that build, scene and resolution | Anything about other hardware |

- **Name the adapter.** CI uses a software driver. For revision `1bc8667` it printed `GPU adapter: llvmpipe` with Mesa 26.2.4, and 91 renderer tests passed. On macOS and Windows it is `Apple Paravirtual device`, with Metal, and `Microsoft Basic Render Driver`, a software driver for DirectX 12. This repository has no recorded result from a computer with its own graphics card.
- **`smoke-demos.mjs` checks that demos start,** draw more than one flat color and log no error. It does not check that the picture is right.
- **`frame_ms` and `script_ms`** in [`get_frame_stats`](agent-tooling.md#what-does-a-frame-cost) are the time between frames and the time in the game's script. Neither is GPU time. The render times in [Architecture](architecture.md) come from the software driver and do not describe real hardware.

[What a check shows](verification.md) has the same for the rules of a game.
