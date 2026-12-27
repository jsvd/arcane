# UI: HUD, Widgets & Layout

## HUD Shortcuts

The `hud` object provides screen-space text, bars, and labels with sensible defaults:

```typescript
import { hud } from "@arcane/runtime/game";
import { rgb } from "@arcane/runtime/ui";

hud.text("Score: 100", 10, 10);
hud.bar(10, 30, health / maxHealth);
hud.label("PAUSED", 350, 280);

// Override defaults
hud.text("Critical!", 10, 10, { tint: { r: 1, g: 0.2, b: 0.2, a: 1 }, scale: 3 });
hud.bar(10, 40, mana / maxMana, { fillColor: rgb(50, 100, 255), width: 120 });
hud.label("Game Over", 300, 250, { textColor: rgb(255, 80, 80), scale: 3 });

// Full-screen overlay (pause, damage flash, fade-to-black)
hud.overlay({ r: 0, g: 0, b: 0, a: 0.5 });                    // 50% black
hud.overlay({ r: 1, g: 0, b: 0, a: 0.3 });                    // red damage flash
hud.overlay({ r: 0, g: 0, b: 0, a: fadeAlpha }, { layer: 300 }); // custom layer
```

`hud.overlay()` covers the full viewport with a colored rect at layer 200 (above other HUD). Use it for pause screens, damage flashes, or fade effects. For animated screen transitions, use `startScreenTransition()` instead — see [transitions.md](transitions.md).

## Shape Drawing

Draw circles, lines, and triangles as colored primitives. Same pattern as `drawRect` — supports `screenSpace`, `layer`, and `color`.

```typescript
import { drawCircle, drawLine, drawTriangle } from "@arcane/runtime/ui";
import { rgb } from "@arcane/runtime/ui";

// Circle (cx, cy, radius)
drawCircle(100, 100, 20, { color: rgb(255, 100, 50), layer: 5 });

// Line (x1, y1 → x2, y2, thickness)
drawLine(50, 50, 200, 150, { color: rgb(255, 255, 255), thickness: 2, layer: 5 });

// Triangle (three vertices)
drawTriangle(100, 50, 50, 150, 150, 150, { color: rgb(0, 200, 100), layer: 5 });

// Screen-space shapes (HUD)
drawCircle(20, 20, 8, { color: rgb(255, 0, 0), screenSpace: true, layer: 100 });
```

Edges are smooth at any zoom and on any screen. An edge along the pixels stays sharp if it lies between two of them: a line 1 thick from `x, 10.5` covers one row, and from `x, 10` half of two. Shapes that touch show no seam if they have the same corners there and no sprite is drawn between them. Elsewhere let them overlap by a pixel.

Shapes are made of colored triangles and lines. Tests find them in `recordFrame(...).shapes`, see [Testing](testing.md#testing-what-is-drawn).

> **Complex shapes:** For stars, hearts, rounded shapes, gradients, and glow effects, use SDF shapes instead. See [sdf.md](sdf.md).

## Screen-Space Rendering

`drawText`, `drawBar`, `drawLabel`, `drawRect`, `drawPanel`, `drawSprite` and the shape functions accept `screenSpace: true` to render fixed to the viewport. These elements:

- ignore the camera
- ignore lighting and global illumination, so a HUD stays readable in a dark scene
- always draw on top of the world. `layer` only orders them among themselves

SDF shapes and tilemaps are always in the world. For a fixed background behind the world, use `setBackgroundColor()` or a world sprite with `parallax: 0`.

```typescript
import { drawText } from "@arcane/runtime/rendering";
import { drawBar, drawRect, Colors } from "@arcane/runtime/ui";

drawText("HP: 10", 10, 10, { screenSpace: true, layer: 100 });
drawBar(10, 30, 80, 12, 0.75, { fillColor: Colors.SUCCESS, screenSpace: true, layer: 100 });
```

## Buttons

Immediate-mode buttons with hover/press states. Call update then draw each frame.

```typescript
import { createButton, updateButton, drawButton } from "@arcane/runtime/ui";
import { getMousePosition, isKeyPressed, isMouseButtonDown } from "@arcane/runtime/rendering";

const btn = createButton(100, 200, 120, 40, "Start Game", {
  normalColor: { r: 0.2, g: 0.4, b: 0.8, a: 1 },
  hoverColor:  { r: 0.3, g: 0.5, b: 0.9, a: 1 },
  textColor:   { r: 1, g: 1, b: 1, a: 1 },
});

// In onFrame:
const { x: mx, y: my } = getMousePosition();
const leftDown = isMouseButtonDown(0);
updateButton(btn, mx, my, leftDown, isKeyPressed("Enter"));
drawButton(btn);
if (btn.clicked) { /* handle click */ }
```

## Sliders

Draggable sliders with label and value display:

```typescript
import { createSlider, updateSlider, drawSlider } from "@arcane/runtime/ui";

const volume = createSlider(100, 150, 200, 0, 100, 75, "Volume", {
  showValue: true, decimals: 0,
  fillColor: { r: 0.2, g: 0.7, b: 0.3, a: 1 },
});

// In onFrame:
const { x: mx, y: my } = getMousePosition();
const leftDown = isMouseButtonDown(0);
updateSlider(volume, mx, my, leftDown, isKeyPressed("ArrowLeft"), isKeyPressed("ArrowRight"));
drawSlider(volume);
if (volume.changed) { setMusicVolume(volume.value / 100); }
```

## Toggles

Checkboxes and radio groups follow the same create/update/draw pattern. Check `.toggled` (checkbox) or `.changed` (radio) each frame:

```typescript
import { createCheckbox, updateCheckbox, drawCheckbox,
         createRadioGroup, updateRadioGroup, drawRadioGroup } from "@arcane/runtime/ui";

const muteBox = createCheckbox(100, 100, "Mute Audio", false);
const diffRadio = createRadioGroup(100, 140, ["Easy", "Normal", "Hard"], 1);
// update*(widget, mx, my, leftDown, ...) then draw*(widget) each frame
```

## Layout Helpers

`verticalStack()`, `horizontalRow()`, and `anchorPosition()` compute widget positions for stacks, rows, and viewport anchoring. `arcane api verticalStack horizontalRow anchorPosition` prints their options.

## Focus / Keyboard Navigation

Tab through UI widgets without a mouse:

```typescript
import { createFocusManager, registerFocusable, updateFocus } from "@arcane/runtime/ui";

const fm = createFocusManager();
registerFocusable(fm, btn);
registerFocusable(fm, slider);
registerFocusable(fm, checkbox);

// In onFrame:
updateFocus(fm, isKeyPressed("Tab"), isKeyDown("Shift"));
```

## Widget Auto-Input (Convenience)

`captureInput()` snapshots mouse/keyboard state once per frame. The `autoUpdate*` functions pass that snapshot to widgets automatically:

```typescript
import { createButton, drawButton } from "@arcane/runtime/ui";
import { createSlider, drawSlider } from "@arcane/runtime/ui";
import { captureInput, autoUpdateButton, autoUpdateSlider } from "@arcane/runtime/game";

// Every frame -- capture once, pass to all widgets:
const input = captureInput();

autoUpdateButton(btn, input);
drawButton(btn);
autoUpdateSlider(volume, input);
drawSlider(volume);
```

Also available: `autoUpdateCheckbox(cb, input)` and `autoUpdateFocus(fm, input)`.
