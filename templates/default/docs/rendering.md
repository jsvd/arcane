# Rendering: Sprites, Text, Shaders & Effects

> **Tip:** Use `/sprite player enemies tiles` to find and download sprite packs from Asset Palace. The skill generates atlas code with proper UV coordinates.

> **Procedural graphics:** For resolution-independent vector shapes without image assets, see [sdf.md](sdf.md).

## Sprites

Draw calls are not persisted. Redraw everything inside `onFrame()` every frame.

```typescript
import { drawSprite, clearSprites, createSolidTexture, loadTexture } from "@arcane/runtime/rendering";
import { rgb } from "@arcane/runtime/ui";

// Create textures once at module scope
const TEX = createSolidTexture("player", rgb(60, 180, 255));  // solid color via rgb()
const TEX2 = loadTexture("assets/sprite.png");            // image file (cached by path)

// In onFrame:
clearSprites();
drawSprite({ textureId: TEX, x: 100, y: 200, w: 32, h: 32, layer: 1 });
```

`drawSprite` positions the sprite's **top-left corner** in world space. Pass `screenSpace: true` to use screen pixels instead -- see [ui.md](ui.md#screen-space-rendering).

### Sprite Atlases

Load sprites from Asset Palace JSON definitions with automatic UV normalization:

```typescript
import { loadAtlasFromDef } from "@arcane/runtime/rendering";

const atlas = loadAtlasFromDef({
  id: "space-shooter",
  primarySheet: "Spritesheet/sheet.png",
  sheetWidth: 1024,
  sheetHeight: 1024,
  sprites: {
    "player-ship": { x: 211, y: 941, w: 99, h: 75 },
    "enemy-ufo": { x: 444, y: 0, w: 91, h: 91 },
  },
}, { basePath: "assets/space-shooter-redux/" });

// Draw centered at position (unlike raw drawSprite which uses top-left)
atlas.draw("player-ship", { x: player.x, y: player.y, scale: 0.5 });
atlas.draw("enemy-ufo", { x: enemy.x, y: enemy.y, rotation: angle });

// Or get SpriteOptions for manual control
const opts = atlas.sprite("player-ship", { x: 100, y: 200 });
drawSprite(opts);
```

Use `/sprite` to find packs and generate atlas definitions automatically.

### Sprite Transforms

Rotation, flip, opacity, and blend modes are all `SpriteOptions` fields:

```typescript
// Rotation (radians, positive = clockwise, around center by default)
drawSprite({ textureId: TEX, x, y, w: 32, h: 32, rotation: angle, layer: 1 });

// Custom rotation origin (0-1 relative to sprite size)
drawSprite({ textureId: TEX, x, y, w: 32, h: 32, rotation: angle,
  originX: 0.5, originY: 1.0, layer: 1 });  // rotate around bottom-center

// Flip + opacity
drawSprite({ textureId: TEX, x, y, w: 32, h: 32, flipX: facingLeft, opacity: 0.5, layer: 1 });

// Blend modes: "alpha" (default), "additive" (glow/fire), "multiply" (shadows), "screen" (highlights)
drawSprite({ textureId: TEX, x, y, w: 8, h: 8, blendMode: "additive", layer: 5 });
```

### Color Sprites (No Texture Needed)

Pass a `color` option to `drawSprite()` instead of `textureId`. Solid textures are auto-cached internally.

```typescript
import { drawSprite } from "@arcane/runtime/rendering";
import { rgb } from "@arcane/runtime/ui";

drawSprite({ color: rgb(255, 0, 0), x: 100, y: 200, w: 32, h: 32, layer: 1 });
```

`rgb()` takes 0-255 integers. Alpha defaults to 255; pass a fourth arg for transparency: `rgb(255, 0, 0, 128)`.

### Sprite Groups (Composite Characters)

Bundle multiple sprite parts with relative offsets. Draw multi-part characters, equipment, or vehicles with a single call.

```typescript
import { createSpriteGroup, drawSpriteGroup, setPartVisible } from "@arcane/runtime/game";
import { rgb } from "@arcane/runtime/ui";

const knight = createSpriteGroup([
  { name: "body",   offsetX: 0, offsetY: 0,    w: 16, h: 16, color: rgb(150, 150, 150) },
  { name: "head",   offsetX: 2, offsetY: -12,  w: 12, h: 12, color: rgb(255, 200, 170) },
  { name: "sword",  offsetX: 14, offsetY: -2,  w: 6,  h: 20, color: rgb(200, 200, 230), layerOffset: 1 },
  { name: "shield", offsetX: -8, offsetY: 0,   w: 8,  h: 14, color: rgb(139, 69, 19), layerOffset: 1 },
], /* baseLayer */ 5);

// Draw at position — all parts rendered with correct offsets
drawSpriteGroup(knight, player.x, player.y);

// Flip entire group (sword swaps sides, offsets mirror automatically)
drawSpriteGroup(knight, player.x, player.y, { flipX: !facingRight });

// Control opacity (e.g., ghost effect)
drawSpriteGroup(knight, player.x, player.y, { opacity: 0.5 });

// Toggle individual parts
setPartVisible(knight, "shield", hasShield);
setPartVisible(knight, "sword", hasSword);
```

Parts with `flipWithParent: false` stay in place when the group flips (useful for symmetrical elements). Part opacity multiplies with group opacity.

## Colors

**A color is what a color picker shows.** `rgb(100, 100, 100)` looks the same in every call: rectangles, shapes, lines, text with its outline and shadow, tints on white, backgrounds, particles, trails, UI, SDF shapes and effect presets. It is also the color of a pixel 100, 100, 100 in an image. The numbers are sRGB, as in CSS and drawing programs.

| | What happens |
| --- | --- |
| Between two colors: particles, trails, `gradient()`, `lerpColorInto()`, tweens | The numbers are mixed, as in CSS. Halfway from black to `rgb(200, 200, 200)` is `rgb(100, 100, 100)` |
| `tint` on a picture | Multiplies it. White changes nothing, and `rgb(128, 128, 128)` makes it look about half as bright |
| Opacity, soft edges, `additive` and `screen` | Mix light, as lamps do. Half of white over black looks like `rgb(188, 188, 188)`, which is lighter than in CSS |

**Lights are not colors.** `r`, `g` and `b` of lights, ambient light and emissive rectangles, every `intensity`, and `emissiveIntensity` are amounts of light. They add up: ambient light of 0.4 and a lamp of 0.6 show a texture as it is. 0.5 is half the light, and white looks like `rgb(188, 188, 188)` in it. Two functions convert:

```typescript
import { setAmbientLight } from "@arcane/runtime/rendering";
import { fromLinear, rgb, toLinear } from "@arcane/runtime/ui";

// Light in which white looks like this color
const { r, g, b } = toLinear(rgb(60, 70, 120));
setAmbientLight(r, g, b);

fromLinear({ r: 0.5, g: 0.5, b: 0.5, a: 1 });  // The color of half the light: about rgb(188, 188, 188)
```

The engine cannot know which parameters of your own [shaders](shaders.md#colors-in-a-shader) are colors, so they arrive as you gave them.

## Depth Within a Layer

Give things that walk around each other the same `layer`, and the y of their feet as `depth`. Greater is nearer. The order in which you draw them matters only for equal depths, where the last one is on top.

```typescript
drawSprite({ textureId: hero, x, y, w: 32, h: 48, layer: 1, depth: y + 48 });
drawSprite({ textureId: wallWithWindows, x: 200, y: 100, w: 128, h: 128, layer: 1, depth: 228 });
drawSprite({ textureId: smoke, x: 220, y: 90, w: 64, h: 64, layer: 1, depth: 240 });
```

- Holes, soft edges and glass show what is behind them.
- Any finite numbers work. The layer still comes first.
- Within a layer, sprites without a depth are behind the others. Shapes, text and tilemaps have no depth. Put them on another layer, or draw them into [a picture](visual-composition.md#a-figure-that-walks-behind-things).
- `atlas.draw()` and `drawAnimatedSprite()` take a `depth` too.

## Masks

`withMask(area, draw)` shows what `draw` draws only where `area` covers the screen. The area itself is not shown.

```typescript
// A round window into another place
withMask(() => drawCircle(200, 150, 60), () => drawTilemap(otherWorld));

// Open the roof above the player
withMask(() => drawCircle(player.x, player.y, 48), () => drawSprite(roof), { invert: true });

// A list that ends at the edge of its panel
withMask(() => drawRect(20, 40, 200, 160, { screenSpace: true }), () => drawList(items, scroll));
```

- The area can be sprites with holes, shapes, tiles, or text with `font: getDefaultFont()`. What counts is an alpha of at least 0.5.
- Everything can be masked, also text and SDF shapes. Layers work as if there was no mask.
- Masks inside `draw` are limited to the outer one.
- A mask has hard edges, also one of shapes, and lasts for one frame.
- Polygons that touch need the same corners there, or have to overlap by a pixel. Otherwise single pixels between them are not covered.
- Each change of the mask costs a render pass. Draw many things in one `withMask()`, on few layers.

In tests, a recorded sprite has `depth` and `mask`. `mask.shapes` and `mask.sprites` are the area. The headless host does not cut anything out.

## Text

### Bitmap Text (Fixed-Size)

```typescript
import { drawText, getDefaultFont } from "@arcane/runtime/rendering";

const font = getDefaultFont();  // CP437 8x8 bitmap font
drawText("Hello World", 100, 100, { scale: 2, layer: 10 });

// Screen-space HUD text (ignores camera)
drawText("Score: 42", 10, 10, { screenSpace: true, layer: 100 });
```

### MSDF Text (Crisp at Any Zoom)

Resolution-independent text with outlines and shadows. Use when text needs to look sharp at varying zoom levels.

```typescript
import { getDefaultMSDFFont, loadMSDFFont, drawText, measureText } from "@arcane/runtime/rendering";

const font = getDefaultMSDFFont();

// Basic crisp text
drawText("Hello World", 100, 100, { msdfFont: font, scale: 2.0, layer: 10 });

// With outline — note: outline is a nested object, not flat fields
drawText("Outlined", 100, 140, {
  msdfFont: font, scale: 2.0, layer: 10,
  outline: { width: 2, color: { r: 0, g: 0, b: 0, a: 1 } },
});

// With drop shadow
drawText("Shadowed", 100, 180, {
  msdfFont: font, scale: 2.0, layer: 10,
  shadow: { offsetX: 2, offsetY: 2, color: { r: 0, g: 0, b: 0, a: 0.5 } },
});

// Measure width for centering
const { width: VPW } = getViewportSize();
const { width: textW } = measureText("Centered", { msdfFont: font, scale: 2.0 });
drawText("Centered", (VPW - textW) / 2, 50, { msdfFont: font, scale: 2.0, screenSpace: true, layer: 100 });

// Load external MSDF font
const customFont = loadMSDFFont("assets/roboto-msdf.png", "assets/roboto-msdf.json");
```

## Nine-Slice Panels

Draw a texture as a scalable UI panel. Corners stay fixed, edges stretch, center fills.

```typescript
import { drawNineSlice, loadTexture } from "@arcane/runtime/rendering";

const panelTex = loadTexture("panel.png");

// Uniform 16px border
drawNineSlice(panelTex, 50, 50, 300, 200, {
  border: 16, textureWidth: 64, textureHeight: 64, layer: 10,
});

// Per-edge borders
drawNineSlice(panelTex, 400, 50, 200, 150, {
  border: { top: 12, bottom: 16, left: 8, right: 8 },
  textureWidth: 64, textureHeight: 64, screenSpace: true, opacity: 0.9,
});
```

## Post-Processing

Screen-wide effects applied after all sprites are drawn:

```typescript
import { addPostProcessEffect, setEffectParam, removeEffect, clearEffects } from "@arcane/runtime/rendering";

const crt = addPostProcessEffect("crt");       // scanlines + barrel distortion
const bloom = addPostProcessEffect("bloom");    // glow around bright areas
const blur = addPostProcessEffect("blur");      // gaussian blur
const vig = addPostProcessEffect("vignette");   // darkened edges

setEffectParam(crt, 0, 0.3);  // param index 0, value 0.3
removeEffect(bloom);
clearEffects();
```

## Custom Shaders

Three tiers of shader usage — from zero-WGSL to full control. See [Shaders](shaders.md) for the complete guide.

**Tier 1: Effect presets** (most common — no WGSL needed):
```typescript
import { outlineEffect, dissolveEffect } from "@arcane/runtime/rendering";

const fx = outlineEffect({ color: [1, 0, 0, 1], width: 2 });
drawSprite({ textureId: tex, x, y, w: 64, h: 64, shaderId: fx.shaderId });
fx.set("outlineWidth", 3.0); // update at runtime
```

**Tier 2: Named uniforms** (custom WGSL with ergonomic params):
```typescript
import { createShader, setShaderUniform } from "@arcane/runtime/rendering";

const fx = createShader("tint", wgslSource, { color: "vec3", intensity: "float" });
setShaderUniform(fx, "color", 1.0, 0.5, 0.0);
setShaderUniform(fx, "intensity", 0.8);
```

All shaders get auto-injected built-ins: `shader_params.time`, `.delta`, `.resolution`, `.mouse`.

## Lighting

Ambient darkness with point light sources. Lights are [amounts of light](#colors), not colors on the screen. They must be re-added each frame. **Shapes are not lit:** `drawCircle()`, `drawRectangle()` and the others keep their full color in the dark. Use sprites for things in a dark room, such as `placeholder("coin", { shape: "circle", color: [1, 0.8, 0] })` while you have no art. Lighting and GI only affect the world: HUD elements (`hud.*` and anything with `screenSpace: true`) keep their own colors in the dark.

```typescript
import { setAmbientLight, addDirectionalLight, addPointLight, addSpotLight } from "@arcane/runtime/rendering";

setAmbientLight(0.15, 0.15, 0.2);  // dark dungeon

// In onFrame:
addPointLight(player.x + 16, player.y + 16, 120, 1.0, 0.8, 0.5, 1.2);  // warm torch

// Flickering campfire
const flicker = 1.0 + Math.sin(totalTime * 8) * 0.1;
addPointLight(fireX, fireY, 80 * flicker, 1.0, 0.6, 0.2, flicker);

// A flashlight, and moonlight that shines down and to the left. Angles as everywhere: 0 is right, PI / 2 is down
addSpotLight({ x: guardX, y: guardY, angle: guardAngle, spread: Math.PI / 6, range: 200, b: 0.8, intensity: 1.5 });
addDirectionalLight({ angle: Math.PI * 0.75, r: 0.3, g: 0.3, b: 0.5, intensity: 0.4 });
```

- A frame takes 16 lights: directional lights first, then point lights, then spot lights. The console says once if there are more. Add only those near the camera.
- A directional light is as bright everywhere. Its direction shows only in the relief of a [normal map](#materials-normal-maps-and-glow).
- `spread` goes from the middle of the cone to its edge.
- Nothing stops these lights, walls included. For shadows use [global illumination](#global-illumination) or [`lightSpace()`](#light-on-several-floors).

### Light on Several Floors

`addPointLight()` knows no height, so a lamp upstairs lights the cellar too. For [levels with stacked floors](grids.md), `lightSpace()` gives lamps a height, and floors and walls stop their light. It lights only sprites that say where they are.

```typescript
import { drawSprite, lightSpace } from "@arcane/runtime/rendering";

// In onFrame. `part` is a piece from tileParts(), `hero` a body from bodyAt()
drawSprite({ ...floorSprite, depth, inSpace: part });
drawSprite({ ...heroSprite, depth, inSpace: { ...hero, upright: true } });
const { leftOut } = lightSpace({
  solids: [...level.solids, hero], view: VIEW, shadows: "rays",  // or "floors": light goes through walls, and it is hardly faster
  ambient: { r: 0.1, g: 0.1, b: 0.2 },
  lights: [{ x: 96, y: 96, z: 280, radius: 640, g: 0.7, b: 0.4, intensity: 3 }],
});
```

- `x`, `y`, `z` and `radius` are units of space, 64 to a tile. Intensity 1 is full light one tile away.
- Give it all solids, also those that a cutaway hides. A frame takes 8 lamps and 256 boxes, and `leftOut` counts the rest.
- **Draw floors and walls tile by tile**, with a sprite for each of `tileParts()`, and give lamps a small `radius`. Then most boxes cannot stand between a sprite and a lamp, and are skipped. On the one iPhone that was timed, 16 boxes and 4 lamps took 3.4 ms of a frame that way, and 14.5 ms with ground that is one large sprite. The one Mac that was timed, an M1 Max, took 1.3 and 3.0 ms.
- **Let players switch it off:** skip the call, and everything is lit as before. On phones, start with it only in a level drawn in tiles with up to 16 boxes and 4 lamps.
- `"floors"` saves only the walls that it leaves out. With the same boxes it was 16 to 19% faster.
- In a browser, `setMaxPixelRatio(1)` draws 2 to 9 times fewer pixels on a phone. Everything has softer edges then.
- It decides nothing. Use `checkLine()` in a rule for who sees whom.

## Mist

`drawMist()` lays mist on the floor of an [isometric level](grids.md). It opens for whoever walks, closes behind them and flows around walls. One call for each frame:

```typescript
import { drawMist } from "@arcane/runtime/rendering";

drawMist({
  view: VIEW, area: { x0: 0, y0: 0, x1: 320, y1: 320 }, solids: level.solids, layer: 0,
  movers: [{ id: "hero", x: hero.x, y: hero.y }, { id: "bat", x: bat.x, y: bat.y, radius: 13, push: 0.5 }],
});
```

- `area`, `x`, `y`, `floor` and `height` are units of space, 64 to a tile.
- Sprites with [`inSpace`](#light-on-several-floors) hide the mist behind them. Give it to floors, walls and figures, or the mist lies over all of them.
- It goes over everything on its `layer` and those below. Draw names and health bars on a higher one.
- `movers` need the position that you draw, not the tile. The mist finds their speed out by their `id`.
- It is a picture. A rule cannot call it, and has to say itself who sees whom.
- One in a frame, for a room of up to about 10 by 10 tiles. With `lightSpace()` it is lit by the lamps.

## Materials: Normal Maps and Glow

A material gives a sprite relief under point lights, and pixels that glow in the dark. Many sprites can share one.

```typescript
import { createMaterial, loadTexture } from "@arcane/runtime/rendering";

const wall = loadTexture("assets/wall.png");
const stone = createMaterial({
  normal: "assets/wall-normal.png",     // green is up (OpenGL). Invert green for DirectX maps
  emissive: "assets/wall-runes.png",    // black does not glow
  emissiveIntensity: 1.5,
});

// In onFrame:
drawSprite({ textureId: wall, materialId: stone, x: 0, y: 0, w: 128, h: 128 });
```

- Both images have the layout of the color texture, so atlas frames work: `atlas.draw(name, { x, y, materialId })`. `createTilemap()` and `drawAnimatedSprite()` take a `materialId` too. The resolution may differ.
- Pass the path of the image, not a texture from `loadTexture()`. Normal maps are not colors and are read differently.
- Point, spot and directional lights show relief. Without one, a normal map changes nothing.
- Glow shows on the sprite and does not light its surroundings. Add `addPointLight()` or, with GI, `addEmissive()`.
- A sprite with a `shaderId` ignores its material.
- If an image is missing, the log says so. A missing glow is pink, and a missing normal map changes nothing.

In tests, a recorded sprite has `materialId` and `material` with the channels.

## Global Illumination

2D GI via Radiance Cascades. Emissive regions and point lights cast colored light; occluders block it. Light does not bounce. Directional and spot lights light sprites as without GI: they do not spread, and occluders do not stop them.

```typescript
import {
  enableGlobalIllumination, setGIQuality, setAmbientLight,
  addPointLight, addEmissive, addOccluder,
} from "@arcane/runtime/rendering";

enableGlobalIllumination();
setGIQuality({ probeSpacing: 8, cascadeCount: 4 });  // light reaches 84 px with 3 cascades, 340 with 4, 1364 with 5
setAmbientLight(0.08, 0.08, 0.12);

// In onFrame:
addPointLight(player.x, player.y, 120, 1.0, 0.8, 0.5, 1.5);

// Emissive regions emit light into GI (separate from sprites)
addEmissive({ x: 100, y: 200, width: 32, height: 8, r: 1, g: 0.5, b: 0.1, intensity: 2.0 });

// Occluder regions block light (separate from sprites)
addOccluder({ x: 150, y: 200, width: 16, height: 64 });
```

### Day/Night Cycle

```typescript
import { setDayNightCycle } from "@arcane/runtime/rendering";

// In onFrame. 0 is midnight and 0.5 is noon. Sets the ambient light and adds a sun that goes from left to right
setDayNightCycle({ timeOfDay: (totalTime % 60) / 60 });
```

Layer ordering: lower numbers draw behind higher ones, and on one layer the last call is on top. A layer is a whole number. To sort by any number, such as the y of the feet, use [`depth`](#depth-within-a-layer). Things with the same texture that are drawn one after the other share a draw call, so draw all floors before all walls, not tile by tile. Screen-space elements always draw on top of the world, whatever their layer. Use the `LAYERS` constants (`BACKGROUND=0`, `GROUND=10`, `ENTITIES=20`, `FOREGROUND=30`, `UI=40`) or custom numbers. If something is invisible, check it isn't behind a higher-layer or screen-space element.
