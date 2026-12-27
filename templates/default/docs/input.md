# Input: Keyboard, Gamepad & Touch

## Keyboard

```typescript
import { isKeyDown, isKeyPressed } from "@arcane/runtime/rendering";

// isKeyDown: true while held
if (isKeyDown("ArrowRight")) player.x += speed * dt;

// isKeyPressed: true only on the frame the key goes down
if (isKeyPressed("Space")) jump();
```

A key keeps its name while Shift is held, so `"a"` works for both a and A. For text entry, read `getTypedText()`: it returns what was typed this frame, such as `"A"` or `"!"`.

Key names use the `KeyName` type: `"ArrowLeft"`, `"ArrowRight"`, `"ArrowUp"`, `"ArrowDown"`, `"Space"`, `"Enter"`, `"Escape"`, `"Shift"`, `"Control"`, `"Alt"`, `"a"` through `"z"`, `"0"` through `"9"`.

## Gamepad

Xbox layout as canonical button/axis names:

```typescript
import {
  isGamepadConnected, isGamepadButtonDown, isGamepadButtonPressed,
  getGamepadAxis, getGamepadCount,
} from "@arcane/runtime/rendering";

if (isGamepadConnected()) {
  // Analog sticks: -1 to 1, negative to the left and upwards, as y on the screen (apply deadzone!)
  const rawX = getGamepadAxis("LeftStickX");
  const rawY = getGamepadAxis("LeftStickY");
  const DEADZONE = 0.15;
  const dx = Math.abs(rawX) > DEADZONE ? rawX : 0;
  const dy = Math.abs(rawY) > DEADZONE ? rawY : 0;
  player.x += dx * speed * dt;
  player.y += dy * speed * dt;

  // Face buttons
  if (isGamepadButtonPressed("A")) jump();
  if (isGamepadButtonDown("RightTrigger")) fire();
  // A trigger is also an axis, from 0 to 1
  const throttle = getGamepadAxis("LeftTrigger");
}
```

See `types/input.d.ts` for the full `GamepadButton` and `GamepadAxis` type definitions.

## Touch

```typescript
import { getTouches, getViewportSize } from "@arcane/runtime/rendering";

let thumb: { id: number; x: number; y: number } | null = null; // where it came down
let push = { x: 0, y: 0 }; // -1 to 1, like a stick

// In onFrame. A finger is "start" in its first frame, then "hold", and "end" once after it was lifted
for (const { id, x, y, phase } of getTouches()) {
  if (phase === "start" && !thumb && x < getViewportSize().width / 2) thumb = { id, x, y };
  if (id !== thumb?.id) continue;
  const [right, down] = [(x - thumb.x) / 48, (y - thumb.y) / 48]; // 48 pixels are a full push
  const far = Math.max(1, Math.hypot(right, down));
  push = phase === "end" ? { x: 0, y: 0 } : { x: right / far, y: down / far };
  if (phase === "end") thumb = null;
}
```

Follow a finger by its `id`, not by its place in the list, or the second finger takes over when the first is lifted. No two fingers ever get the same `id`. `isTouchActive()` says whether there is any. `x` and `y` are screen pixels, and `screenToWorld(x, y)` gives the place in the world.

`isTouchDevice()` is true on a phone from the start, and elsewhere from the first touch on. Ask it before you write "Press Space".

## The Whole Screen

Players switch a window to the whole screen and back with F11 or Alt+Enter, and on a Mac with the green button or Control+Command+F. The game never hears of these keys. For an entry in a menu, or another key:

```typescript
import { isFullscreen, isKeyPressed, setFullscreen } from "@arcane/runtime/rendering";

if (isKeyPressed("f")) setFullscreen(!isFullscreen());
```

The viewport gets as large as the screen, so ask `getViewportSize()` in every frame. In a browser this only works right after a key, a click or a tap, and on an iPhone not at all.

## Buttons on a Touch Screen

In a [browser build](https://github.com/jsvd/arcane/blob/main/docs/browser.md), a phone can show buttons for the actions of an input map. Each presses the first key of its action, so the game needs no other change:

```typescript
import { createInputMap, setTouchControls } from "@arcane/runtime/input";
import { setMaxPixelRatio, setMinViewport } from "@arcane/runtime/rendering";

const input = createInputMap({ left: ["ArrowLeft"], right: ["ArrowRight"], jump: ["Space", "GamepadA"] });
setTouchControls(input, { directions: { left: "left", right: "right" }, buttons: { jump: "Jump" } });
setMinViewport(480, 320); // optional: how much of the game has to fit. Default: 800 by 600
setMaxPixelRatio(1); // optional: draw no more pixels than the game has. Faster on phones, with softer edges
```

They stand beside or below the picture and show only where the screen is touched. Add `lit: ["jump"]` to light up what can be done now, and `{}` hides them all, for example in a menu. A native window has none.

### A Stick

A cross knows eight directions at most, and holds a key or does not. A stick also knows how far it is pushed:

```typescript
import { createInputMap, getActionValue, setTouchControls, WASD_ARROWS } from "@arcane/runtime/input";

const input = createInputMap({ ...WASD_ARROWS, jump: ["Space", "GamepadA"] });
setTouchControls(input, { stick: "left", buttons: { jump: "Jump" } }); // in place of `directions`

const right = getActionValue("right", input) - getActionValue("left", input); // -1 to 1. A key is all or nothing
const down = getActionValue("down", input) - getActionValue("up", input);
const push = Math.sqrt(right * right + down * down); // under 0.6, say, the hero sneaks
```

- **For the game it is the stick of a gamepad.** Bind the actions to `LeftStickX` and `LeftStickY`, as `WASD_ARROWS` does, and keys, gamepad and thumb all work. An action that is not bound to it does not move with it.
- **It stands where the thumb comes down,** in the whole corner, and follows a thumb that slides away.
- **`isActionDown()` starts at half of the way.** Set a `threshold` in the binding for another point. A keyboard has no gentle push, so give sneaking a key too.

## Input Actions

Higher-level abstraction over raw input. Map named actions to physical inputs:

```typescript
import {
  createInputMap, isActionDown, isActionPressed, getActionValue, setActionBindings,
} from "@arcane/runtime/input";

const input = createInputMap({
  jump: ["Space", "GamepadA"],
  attack: ["x", "GamepadX", "MouseLeft"],
  moveRight: [
    { type: "key", key: "d" },
    { type: "key", key: "ArrowRight" },
    { type: "gamepadAxis", axis: "LeftStickX", direction: 1 },
    "GamepadDPadRight",
  ],
  moveLeft: [
    { type: "key", key: "a" },
    { type: "key", key: "ArrowLeft" },
    { type: "gamepadAxis", axis: "LeftStickX", direction: -1 },
    "GamepadDPadLeft",
  ],
});

// In onFrame:
if (isActionPressed("jump", input)) player.vy = -300; // In one frame for each press, also of a stick
if (isActionDown("attack", input)) swingSword();

// From 0 to 1, whatever the action is bound to. A stick that is pushed half way gives 0.5
const moveX = getActionValue("moveRight", input) - getActionValue("moveLeft", input);
player.x += moveX * speed * dt;

// Remapping at runtime
setActionBindings(input, "jump", ["w", "GamepadB"]);
```

String shorthands: `"Space"`, `"a"`-`"z"`, `"ArrowLeft"`, `"GamepadA"`, `"GamepadDPadUp"`, `"MouseLeft"`. Use an `InputSource` object for a stick, and for keys that are not in `KeyName`: `{ type: "key", key: "ç" }`. `InputBinding` in `types/input.d.ts` has all names. Any other name is an error.

## Input Buffering & Combos

```typescript
import { createInputBuffer, updateInputBuffer, checkCombo, consumeCombo } from "@arcane/runtime/input";

const buffer = createInputBuffer(1.0);  // 1s window
const fireball = { sequence: ["down", "right", "attack"], window: 0.5 };

// In onFrame:
updateInputBuffer(buffer, input, totalTime);
if (checkCombo(buffer, fireball, totalTime)) {
  consumeCombo(buffer, fireball);
  castFireball();
}
```

## Multi-Input Fallback Pattern

Check keyboard first, then gamepad, then touch:

```typescript
let dx = 0;
if (isKeyDown("ArrowRight")) dx = 1;
else if (isKeyDown("ArrowLeft")) dx = -1;
else {
  const raw = getGamepadAxis("LeftStickX");
  dx = Math.abs(raw) > 0.15 ? raw : 0;
}
```

Or use the Input Actions system above for cleaner multi-input handling.
