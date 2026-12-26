# Drawing: Which Function, Which Layer

Read this before you write drawing code. The functions are in [rendering.md](rendering.md) (sprites, text, light), [ui.md](ui.md) (HUD, shapes, buttons) and [sdf.md](sdf.md) (vector graphics). Shape composition, depth, starfields and animals are in [visual-composition.md](visual-composition.md).

**This is a game for humans.** Good mechanics with flat visuals feel unfinished. Add particles, glows, layers and variety of shape as you build.

## Look at It

One command plays keys and writes pictures. It needs no window and no display:

```bash
arcane call src/visual.ts \
  play_frames '{"steps":[{"keys":["ArrowRight"],"frames":60},{"frames":10}],"capture":".arcane/walks.png"}' \
  play_frames '{"steps":[{"keys":["Space"],"frames":5}],"capture":".arcane/jumps.png"}'
```

60 frames are one second. Each picture shows the last frame of its tool, and the next tool goes on from there. In a game made with `defineGame`, `execute_action '{"name":"attack"}'` can stand between them. A missing texture is pink.

The screen has 800 by 600 pixels. For another one, such as an upright phone, write `arcane call --size 390x844 src/visual.ts ...`.

For a detail, cut it out and enlarge it: `"capture":".arcane/eyes.png","region":{"x":380,"y":200,"w":60,"h":40},"scale":8`.

Add `get_frame_stats` to see what the last frame cost: draw calls, render passes and the milliseconds of your code. Each change of a mask costs a render pass. Shapes that come after sprites cost two, on the same layer or on the next, so put them on few layers.

The page that `npm run web` makes is another program. [Play it as a phone does](testing.md#play-the-page) before you publish.

## What Should I Draw?

Pick the right function for what you're rendering:

```
"I want to draw..."
├── A textured image -> drawSprite({ textureId, x, y, w, h })
├── A colored rectangle
│   ├── Game world (layer 0) -> drawRectangle(x, y, w, h, { color })
│   ├── HUD / UI (layer 90) -> drawRect(x, y, w, h, { color, screenSpace: true })
│   └── With rotation/blend -> drawSprite({ color, x, y, w, h, rotation })
├── A figure that turns and walks, or a solid thing -> make its sheet with a script (sculpting.md)
├── Shapes (see visual-composition.md for examples)
│   ├── Pointed -> drawTriangle() (ships, arrows, crystals)
│   ├── Irregular -> drawPolygon() (asteroids, terrain, shields)
│   ├── Rounded -> drawCircle(), drawEllipse(), drawCapsule()
│   ├── Outline -> drawLine(), drawArc(), drawRing()
│   └── Behind some sprites and in front of others -> a render target (visual-composition.md)
├── Text
│   ├── HUD text -> hud.text("Score", 10, 10)
│   ├── World text -> drawText("Hello", x, y)
│   └── Note: drawText() uses the crisp built-in MSDF font by default
├── A health / progress bar
│   ├── HUD -> hud.bar(x, y, fillRatio)
│   └── World (above enemy) -> drawBar(x, y, w, h, fillRatio, { screenSpace: false })
├── A panel / dialog box -> drawPanel() or drawNineSlice()
├── A tilemap -> createTilemap() + drawTilemap()
└── Procedural vector graphics (gradients, glows, stars, hearts, mountains)
    └── SDF shapes -> sdfEntity() + circle/star/heart/union/gradient (see sdf.md)
```

## Layer Map

Lower layers render first (behind). Higher layers render on top. Screen-space elements always render on top of the world, whatever their layer.

```
Layer 0-10:   Game world — tilemap (0), props (1-3), characters (5), projectiles (8)
Layer 10-50:  World overlays — selection highlights, debug visualization
Layer 90-99:  UI primitives — drawRect (default 90), drawPanel (default 90)
Layer 100:    Text — drawText (default 100)
Layer 110:    Labels — hud.label (default 110)
Layer 200+:   Overlays — pause screens, full-screen fades
Layer 250:    Screen transitions — startScreenTransition
```

**Always pass explicit `layer` values.** Don't rely on defaults — they differ between function families (sprites=0, UI=90, text=100).

## Common Mistakes

**Missing re-draw every frame.** Draw calls are not persisted. Redraw everything in `onFrame()`. (`createGame()` auto-clears.)

**Camera of a scrolling game.** The default camera at (0,0) shows the world from the top left. To follow a player, call `followTargetSmooth(player.x, player.y)` every frame. It centers the player, so do not subtract half the viewport yourself.

**Hardcoding the viewport size.** Never use `800`, `600`. Always: `const { width: VPW, height: VPH } = getViewportSize();`

**Drawing the HUD in world space.** Use `hud.*` or `screenSpace: true` for health bars, scores and menus. World-space text moves with the camera and goes dark with the lighting.

**Color ranges.** `rgb(r, g, b)` takes integers from 0 to 255 and returns a `Color`. All other functions (`setBackgroundColor`, `flashScreen`, particle colors, `createSolidTexture`) take a `Color` with floats from 0.0 to 1.0. Always convert with `rgb()`. A color looks the same in every call. Lights are amounts of light instead: see [Colors](rendering.md#colors).

**Shadows that nobody sees.** Opacity takes away light, so a black shadow with 0.5 turns `rgb(40, 40, 40)` only into 26. On a dark ground it needs about 0.8, which gives 13. To find a shadow that seems to be missing, paint it green.

**Calling `rgb()` inside `onFrame`** makes garbage and freezes. Make colors once at module scope: `const WHITE = rgb(255, 255, 255);`

**`hud.text` takes `tint:`, not `color:`.** Write `hud.text("Score", 10, 10, { tint: GOLD })`. A `color` does nothing, without an error.

**Particles that nobody sees.** `createGame()` updates tweens, particles and screen transitions by itself (`autoSubsystems: true`), so do not call `updateTweens(dt)` or `updateParticles(dt)`. It does not draw them: call `drawAllParticles()`.

**Flipping a character with separate if/else blocks.** Use a multiplier, `const flip = facingRight ? 1 : -1;`, and multiply all X offsets.
