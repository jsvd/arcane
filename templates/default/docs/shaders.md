# Shaders

Custom fragment shaders for per-sprite visual effects. Three tiers from zero-WGSL to full control.

## Effect Presets (Tier 1 — recommended)

One-liner factories that return a `ShaderEffect` with named uniform accessors. No WGSL needed.

```typescript
import { outlineEffect, flashEffect, dissolveEffect, pixelateEffect, hologramEffect, waterEffect, glowEffect, grayscaleEffect } from "@arcane/runtime/rendering";

// Create an effect with options
const fx = outlineEffect({ color: [1, 0, 0, 1], width: 2 });

// Apply to a sprite
drawSprite({ textureId: tex, x, y, w: 64, h: 64, shaderId: fx.shaderId });

// Update uniforms at runtime
fx.set("outlineWidth", 3.0);
```

### Available Presets

| Preset | Uniforms | Description |
|--------|----------|-------------|
| `outlineEffect({ color?, width? })` | `outlineColor` (vec4), `outlineWidth` (float) | 4-neighbor edge detection outline |
| `flashEffect({ color?, intensity? })` | `flashColor` (vec3), `intensity` (float) | Mix with solid color (hit feedback) |
| `dissolveEffect({ edgeColor?, edgeWidth? })` | `threshold` (float), `edgeColor` (vec3), `edgeWidth` (float) | Hash noise dissolve with glowing edge |
| `pixelateEffect({ pixelSize? })` | `pixelSize` (float) | UV grid-snapping pixelation |
| `hologramEffect({ speed?, lineSpacing?, aberration? })` | `speed` (float), `lineSpacing` (float), `aberration` (float) | Scanlines + chromatic aberration |
| `waterEffect({ amplitude?, frequency?, speed? })` | `amplitude` (float), `frequency` (float), `speed` (float) | Sine-wave UV distortion |
| `glowEffect({ color?, radius?, intensity? })` | `glowColor` (vec3), `glowRadius` (float), `glowIntensity` (float) | Multi-sample outer glow |
| `grayscaleEffect({ amount? })` | `amount` (float) | Luminance-weighted desaturation |

Time-based presets (dissolve, hologram, water) use `shader_params.time` automatically — no per-frame boilerplate.

### Animating Presets

```typescript
const fx = dissolveEffect();

let elapsed = 0;
onFrame(() => {
  elapsed += getDeltaTime();
  const t = Math.sin(elapsed * 0.8) * 0.5 + 0.5;
  fx.set("threshold", t); // ping-pong dissolve
  drawSprite({ textureId: tex, x, y, w: 64, h: 64, shaderId: fx.shaderId });
});
```

## Named Uniform API (Tier 2)

Custom WGSL with named uniforms instead of indexed slots.

```typescript
import { createShader, setShaderUniform, getShaderUniformNames } from "@arcane/runtime/rendering";

const fx = createShader("tint", `
@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
    let tex = textureSample(t_diffuse, s_diffuse, in.tex_coords);
    let color = to_linear(shader_params.values[0].rgb);
    let intensity = shader_params.values[1].x;
    return vec4<f32>(mix(tex.rgb, color, intensity) * in.tint.rgb, tex.a * in.tint.a);
}
`, {
  color: "vec3",
  intensity: "float",
});

setShaderUniform(fx, "color", 1.0, 0.5, 0.0);
setShaderUniform(fx, "intensity", 0.8);

// Agent introspection
getShaderUniformNames(fx); // ["color", "intensity"]
```

Uniform types: `"float"`, `"vec2"`, `"vec3"`, `"vec4"`. Max 14 named uniforms per shader.

## Raw WGSL (Tier 3)

Direct slot-indexed access for full control.

```typescript
import { createShaderFromSource, setShaderParam } from "@arcane/runtime/rendering";

const fx = createShaderFromSource("custom", `
@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
    let tex = textureSample(t_diffuse, s_diffuse, in.tex_coords);
    let param = shader_params.values[0];
    return vec4<f32>(tex.rgb * param.rgb, tex.a * in.tint.a);
}
`);

setShaderParam(fx, 0, 1.0, 0.5, 0.0, 1.0); // slot 0, vec4
```

14 user vec4 slots: `shader_params.values[0]` through `shader_params.values[13]`.

## One Shader, Many Sprites

A parameter counts for the sprites that are drawn after it, until you set it again. That is so for `fx.set()`, `setShaderUniform()` and `setShaderParam()`. So one shader is enough for all lamps of a room:

```typescript
for (const lamp of lamps) {
  setShaderParam(fx, 0, lamp.x, lamp.y, lamp.radius);
  drawSprite({ textureId: floor, x: 0, y: 0, w: 800, h: 600, shaderId: fx });
}
```

Sprites that follow each other with the same numbers are one draw call. In a test, each recorded sprite has its `shaderId` and its `shaderParams`.

## Opacity and Blend Modes

`shaderId` says which colors a sprite has, and `blendMode` how they go onto what is there, as for every sprite. So a light that adds up is a shader with `blendMode: "additive"`: it returns the light, and as alpha how much of it. A shader leaves out materials, and `inSpace`.

## Colors in a Shader

A shader works with light and returns light. Textures and `in.tint` are already converted. A parameter is what you gave it, so convert a [color](rendering.md#colors) with `to_linear()`, as in the example with named uniforms. Leave out the conversion for numbers that are not colors.

## Built-in Uniforms

Every custom shader (all tiers) has these auto-injected:

| WGSL name | Type | Description |
|-----------|------|-------------|
| `shader_params.time` | `f32` | Elapsed seconds since start |
| `shader_params.delta` | `f32` | Frame delta time in seconds |
| `shader_params.resolution` | `vec2<f32>` | Viewport size (logical pixels) |
| `shader_params.mouse` | `vec2<f32>` | Mouse position (screen pixels) |

```wgsl
// Example: time-animated scanlines
let scanline = sin(in.tex_coords.y * 100.0 + shader_params.time * 2.0) * 0.5 + 0.5;
```

## WGSL Reference

### Available in Fragment Shader

Your `@fragment fn fs_main(in: VertexOutput)` has access to:

```wgsl
// Vertex output (from vertex shader)
struct VertexOutput {
    @builtin(position) clip_position: vec4<f32>,
    @location(0) tex_coords: vec2<f32>,
    @location(1) tint: vec4<f32>,       // already light
    @location(2) world_position: vec2<f32>,
};

// Texture (group 1)
@group(1) @binding(0) var t_diffuse: texture_2d<f32>;
@group(1) @binding(1) var s_diffuse: sampler;

// A color of the API as light. For colors that you give as parameters
fn to_linear(color: vec3<f32>) -> vec3<f32>

// Ambient light and all lights of the frame at a place. Multiply a color by light_at(in.world_position)
fn light_at(position: vec2<f32>) -> vec3<f32>

// Only for drawSheetFrame(): the color of the figure as light, and its alpha. Give it in.tex_coords
fn sheet_color(tex_coords: vec2<f32>) -> vec4<f32>

// Two numbers from 0 up to 1 for a cell, the same on every graphics card
fn random_at(cell: vec2<f32>) -> vec2<f32>

// Shader params (group 3)
@group(3) @binding(0) var<uniform> shader_params: ShaderParams;
```

### Chance in a Shader

`random_at(cell)` gives two numbers from 0 up to 1 for a cell, always the same ones. A cell is a place without its fraction, so multiply first by how many cells there are.

```wgsl
// Windows of a house that go on one after the other: 20 columns, 12 rows
let chance = random_at(in.tex_coords * vec2<f32>(20.0, 12.0));
let lit = step(chance.x, fract(shader_params.time * 0.01 + chance.y));
```

**Do not use `fract(sin(…) * 43758.5453)`**, which many examples have. `sin()` of a large number is another on each graphics card, so the picture is another too. In a game the same fog lay in other places on two drivers, and nearly a third of its pixels differed. With whole numbers, as in `random_at()`, it was the same.

### Combining with Post-Processing

Shaders and post-processing are independent. A sprite can have a custom shader AND the scene can have post-process effects:

```typescript
const fx = hologramEffect();
addPostProcessEffect("bloom");
addPostProcessEffect("vignette");
// Hologram shader applied per-sprite, bloom/vignette applied to the whole frame
```
