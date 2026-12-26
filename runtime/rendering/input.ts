import type { MousePosition, KeyName, TouchPoint } from "./types.ts";
import { getCamera } from "./camera.ts";
import { draft, frameInput, previousInput } from "../host/frame.ts";
import type { FrameInput } from "../host/types.ts";
import { _refuseDeviceInRule } from "../sim/rule-scope.ts";

// --- Input Override Layer ---

/**
 * Synthetic input frame for input injection.
 * When active, input functions return values from this override
 * instead of reading from Rust ops.
 */
export interface InputOverride {
  /** Keys currently held down. */
  keysDown?: readonly string[];
  /** Keys newly pressed this frame. */
  keysPressed?: readonly string[];
  /** Text typed this frame, for {@link getTypedText}. */
  typedText?: string;
  /** Mouse position in screen pixels. */
  mouseX?: number;
  /** Mouse position in screen pixels. */
  mouseY?: number;
  /** Mouse button names currently held: "MouseLeft", "MouseRight", "MouseMiddle". */
  mouseButtonsDown?: readonly string[];
  /** Mouse button names newly pressed this frame. */
  mouseButtonsPressed?: readonly string[];
}

const MOUSE_BUTTON_MAP: Record<string, number> = {
  MouseLeft: 0,
  MouseRight: 1,
  MouseMiddle: 2,
};

let _inputOverride: InputOverride | null = null;

/**
 * Set synthetic input override. While active, all input query functions
 * (isKeyDown, isKeyPressed, getTypedText, getMousePosition, isMouseButtonDown, isMouseButtonPressed)
 * return values from this override instead of reading real input.
 */
export function setInputOverride(override: InputOverride): void {
  _inputOverride = override;
}

/**
 * Clear the input override, restoring real input reading.
 */
export function clearInputOverride(): void {
  _inputOverride = null;
}

/**
 * Get the current input override, or null if none is active.
 */
export function getInputOverride(): InputOverride | null {
  return _inputOverride;
}

/** The keys with a name of their own, apart from arrows and F-keys. By that name in lower case, and the character. */
const SPECIAL_KEYS: Record<string, KeyName> = {
  " ": "Space",
  "space": "Space",
  "enter": "Enter",
  "tab": "Tab",
  "escape": "Escape",
  "shift": "Shift",
  "control": "Control",
  "alt": "Alt",
  "backspace": "Backspace",
  "delete": "Delete",
  "home": "Home",
  "end": "End",
  "pageup": "PageUp",
  "pagedown": "PageDown",
};

/**
 * Normalize key name to canonical format.
 * Accepts:
 * - Lowercase letters: "a" → "a" ✓
 * - Uppercase letters: "A" → "a"
 * - DOM codes: "KeyA" → "a", "KeyR" → "r"
 * - Mixed case: "SPACE" / "space" → "Space"
 * - The space character: " " → "Space"
 */
export function normalizeKeyName(key: string): KeyName {
  // Handle DOM-style codes like "KeyA", "KeyR"
  if (key.startsWith("Key") && key.length === 4) {
    return key[3].toLowerCase() as KeyName;
  }

  // Handle digit codes like "Digit1"
  if (key.startsWith("Digit") && key.length === 6) {
    return key[5] as KeyName;
  }

  // Normalize case for special keys
  const lower = key.toLowerCase();

  // Arrow keys: arrowup → ArrowUp
  if (lower.startsWith("arrow")) {
    return ("Arrow" + lower.slice(5).charAt(0).toUpperCase() + lower.slice(6)) as KeyName;
  }

  // F-keys are case-insensitive
  if (lower.match(/^f\d+$/)) {
    return lower.toUpperCase() as KeyName;
  }

  if (lower in SPECIAL_KEYS) {
    return SPECIAL_KEYS[lower];
  }

  // Default: lowercase single characters (a-z, 0-9)
  return lower as KeyName;
}

/** @internal Whether a key can have this name. */
export function _isKeyName(key: string): boolean {
  const name = normalizeKeyName(key);
  return [...name].length === 1 || /^(Arrow(Up|Down|Left|Right)|F\d+)$/.test(name) || Object.values(SPECIAL_KEYS).includes(name);
}

/**
 * Check if a key is currently held down (returns true every frame while held).
 *
 * Key names are normalized automatically, so you can use any of these formats:
 * - Letters: `"a"`, `"A"`, `"KeyA"` → all normalize to `"a"`
 * - Digits: `"1"`, `"Digit1"` → both normalize to `"1"`
 * - Arrow keys: `"arrowup"`, `"ArrowUp"`, `"ARROWUP"` → all normalize to `"ArrowUp"`
 * - Function keys: `"f1"`, `"F1"` → both normalize to `"F1"`
 * - Special keys: `"space"`, `"Space"`, `"SPACE"` → all normalize to `"Space"`
 *
 * A key keeps its name while Shift is held. One that types a different symbol with
 * Shift answers to both: on a US keyboard, Shift and `=` make `"="` and `"+"` true.
 * All keys are released when the window loses focus. For text entry, use {@link getTypedText}.
 *
 * @param key - Key name (automatically normalized to canonical format).
 * @returns true if the key is currently held down, false otherwise.
 *
 * @example
 * // All of these work:
 * if (isKeyDown("d") || isKeyDown("D") || isKeyDown("KeyD")) {
 *   player.x += speed * dt;
 * }
 */
export function isKeyDown(key: string): boolean {
  _refuseDeviceInRule("isKeyDown");
  if (_inputOverride) {
    const norm = normalizeKeyName(key);
    return _inputOverride.keysDown?.some((k) => normalizeKeyName(k) === norm) ?? false;
  }
  return frameInput().keysDown.includes(normalizeKeyName(key));
}

/**
 * Check if a key was pressed this frame (transitioned from up to down).
 * Unlike {@link isKeyDown}, this returns true only on the first frame the key is pressed.
 *
 * Valid key names are automatically normalized (see {@link isKeyDown} for details).
 *
 * @param key - Key name (automatically normalized to canonical format).
 * @returns true if the key was just pressed this frame, false otherwise.
 *
 * @example
 * // All of these work:
 * if (isKeyPressed("r") || isKeyPressed("R") || isKeyPressed("KeyR")) {
 *   restartGame();
 * }
 */
export function isKeyPressed(key: string): boolean {
  _refuseDeviceInRule("isKeyPressed");
  if (_inputOverride) {
    const norm = normalizeKeyName(key);
    return _inputOverride.keysPressed?.some((k) => normalizeKeyName(k) === norm) ?? false;
  }
  return frameInput().keysPressed.includes(normalizeKeyName(key));
}

/**
 * Get the text typed this frame, as the keyboard layout and Shift produce it:
 * `"a"`, `"A"`, `"!"`. A held key repeats. Usually empty or one character long.
 * Keys that type nothing, such as Enter, Backspace and Ctrl+C, are left out.
 *
 * @returns The text typed since the last frame.
 *
 * @example
 * name += getTypedText();
 * if (isKeyPressed("Backspace")) name = name.slice(0, -1);
 */
export function getTypedText(): string {
  _refuseDeviceInRule("getTypedText");
  if (_inputOverride) return _inputOverride.typedText ?? "";
  return frameInput().typedText;
}

/**
 * Get the current mouse position in screen/window coordinates (pixels).
 * (0, 0) is the top-left corner of the window.
 * Use {@link getMouseWorldPosition} for world-space coordinates.
 *
 * @returns Mouse position in screen pixels.
 */
export function getMousePosition(): MousePosition {
  _refuseDeviceInRule("getMousePosition");
  if (_inputOverride) {
    return { x: _inputOverride.mouseX ?? 0, y: _inputOverride.mouseY ?? 0 };
  }
  const { x, y } = frameInput().mouse;
  return { x, y };
}

/**
 * Check if a mouse button is currently held down (returns true every frame while held).
 *
 * Button numbers:
 * - 0 = Left mouse button
 * - 1 = Right mouse button
 * - 2 = Middle mouse button (wheel click)
 *
 * @param button - Mouse button number (0 = left, 1 = right, 2 = middle).
 * @returns true if the button is currently held down, false otherwise.
 *
 * @example
 * if (isMouseButtonDown(0)) {
 *   // Left mouse button is held
 * }
 */
export function isMouseButtonDown(button: number): boolean {
  _refuseDeviceInRule("isMouseButtonDown");
  if (_inputOverride) {
    return _inputOverride.mouseButtonsDown?.some(
      (name) => MOUSE_BUTTON_MAP[name] === button,
    ) ?? false;
  }
  return frameInput().mouse.down.includes(button);
}

/**
 * Check if a mouse button was pressed this frame (transitioned from up to down).
 * Unlike {@link isMouseButtonDown}, this returns true only on the first frame the button is pressed.
 *
 * Button numbers:
 * - 0 = Left mouse button
 * - 1 = Right mouse button
 * - 2 = Middle mouse button (wheel click)
 *
 * @param button - Mouse button number (0 = left, 1 = right, 2 = middle).
 * @returns true if the button was just pressed this frame, false otherwise.
 *
 * @example
 * if (isMouseButtonPressed(0)) {
 *   // Left mouse button was just clicked
 * }
 */
export function isMouseButtonPressed(button: number): boolean {
  _refuseDeviceInRule("isMouseButtonPressed");
  if (_inputOverride) {
    return _inputOverride.mouseButtonsPressed?.some(
      (name) => MOUSE_BUTTON_MAP[name] === button,
    ) ?? false;
  }
  return frameInput().mouse.pressed.includes(button);
}

/**
 * Get the current viewport size in logical pixels (DPI-independent).
 * On a 2x Retina display with an 800x600 window, this returns `{ width: 800, height: 600 }`,
 * not the physical pixel dimensions.
 *
 * @returns Viewport dimensions in logical pixels.
 */
export function getViewportSize(): { width: number; height: number } {
  _refuseDeviceInRule("getViewportSize");
  const { width, height } = frameInput().viewport;
  return { width, height };
}

/**
 * Say how much of the game has to fit into the window, in logical pixels. Where a page has less room, such as on a phone,
 * it draws everything smaller, and {@link getViewportSize} and the mouse stay in the units of the game. A window with more
 * room shows more, as before. A native window does not do this.
 *
 * @param width - Least width. Default: 800, as a new native window has it. 0 for any.
 * @param height - Least height. Default: 600. 0 for any.
 *
 * @example
 * setMinViewport(480, 320); // This game has large pictures, and is easier to see if it is not made that small
 */
export function setMinViewport(width: number, height: number): void {
  if (!(width >= 0 && height >= 0 && width + height < Infinity)) throw new Error(`setMinViewport(): ${width} x ${height} is not a size`);
  draft.minViewport = { width, height };
}

/**
 * Fill the whole screen, or go back to a window. Players can also switch on their own, in a window with F11 or
 * Alt+Enter, so ask {@link isFullscreen} and do not remember what you set. It takes a few frames, and the size of the
 * viewport changes with it.
 *
 * Browsers only allow it right after a key, a click or a tap, and those of an iPhone not at all. Then nothing happens.
 *
 * @example
 * if (isKeyPressed("f")) setFullscreen(!isFullscreen());
 */
export function setFullscreen(on: boolean): void {
  _refuseDeviceInRule("setFullscreen");
  draft.fullscreen = on;
}

/** Whether the game fills the whole screen now, whoever asked for it. */
export function isFullscreen(): boolean {
  _refuseDeviceInRule("isFullscreen");
  return frameInput().fullscreen ?? false;
}

/**
 * Limit how many pixels of the screen one logical pixel gets along a side. A phone has 1.5 to 3, so it draws two to nine
 * times as many pixels as the game has, and light and effects cost that much more. With 1 the page draws the picture in the
 * size of the game and the browser makes it larger, with softer edges for text too. Screens that do not have more pixels
 * than the game show the same as before. A native window does not do this.
 *
 * @param most - 1 or more. `Infinity`, the default, is as sharp as the screen allows.
 *
 * @example
 * setMaxPixelRatio(shadows ? 1 : Infinity); // A quality setting of the player
 */
export function setMaxPixelRatio(most: number): void {
  if (!(most >= 1)) throw new Error(`setMaxPixelRatio(): ${most} is not 1 or more`);
  draft.maxPixelRatio = most === Infinity ? null : most;
}

/**
 * Get the display scale factor (e.g. 2.0 on Retina/HiDPI, 1.0 on standard displays).
 */
export function getScaleFactor(): number {
  _refuseDeviceInRule("getScaleFactor");
  return frameInput().viewport.scale;
}

/**
 * Set the background/clear color for the render pass.
 * Default is blue-gray (0.35, 0.35, 0.425). A page has it around the picture too.
 *
 * Accepts any object with r, g, b properties (0.0-1.0 floats), including
 * the Color type returned by `rgb()`. Alpha is ignored.
 *
 * @param color - Background color. Use `rgb(r, g, b)` or `{ r, g, b }` with 0.0-1.0 values.
 */
export function setBackgroundColor(color: { r: number; g: number; b: number }): void {
  draft.background = { r: color.r, g: color.g, b: color.b };
}

/**
 * Convert screen/window coordinates to world coordinates using the current camera.
 * Accounts for camera position and zoom.
 *
 * @param screenX - X position in screen pixels (0 = left edge).
 * @param screenY - Y position in screen pixels (0 = top edge).
 * @returns Corresponding world-space position.
 */
export function screenToWorld(screenX: number, screenY: number): MousePosition {
  const camera = getCamera();
  const worldX = camera.x + screenX / camera.zoom;
  const worldY = camera.y + screenY / camera.zoom;
  return { x: worldX, y: worldY };
}

/**
 * Get the mouse position in world coordinates (accounting for camera transform).
 * Convenience function combining {@link getMousePosition} and {@link screenToWorld}.
 *
 * @returns Mouse position in world units.
 */
export function getMouseWorldPosition(): MousePosition {
  const screenPos = getMousePosition();
  return screenToWorld(screenPos.x, screenPos.y);
}

// --- Gamepad API ---

/**
 * Get the number of connected gamepads.
 */
export function getGamepadCount(): number {
  _refuseDeviceInRule("getGamepadCount");
  return frameInput().gamepad.count;
}

/**
 * Get the name of the primary (first connected) gamepad.
 */
export function getGamepadName(): string {
  _refuseDeviceInRule("getGamepadName");
  return frameInput().gamepad.name;
}

/**
 * Check if a gamepad is connected.
 */
export function isGamepadConnected(): boolean {
  return getGamepadCount() > 0;
}

/**
 * Check if a gamepad button is currently held down.
 *
 * Button names (Xbox layout as canonical):
 * - Face buttons: `"A"`, `"B"`, `"X"`, `"Y"`
 * - Bumpers: `"LeftBumper"`, `"RightBumper"`
 * - Triggers: `"LeftTrigger"`, `"RightTrigger"`
 * - Sticks: `"LeftStick"`, `"RightStick"`
 * - D-Pad: `"DPadUp"`, `"DPadDown"`, `"DPadLeft"`, `"DPadRight"`
 * - System: `"Select"`, `"Start"`, `"Guide"`
 *
 * @param button - Gamepad button name string.
 * @returns true if the button is held down.
 */
export function isGamepadButtonDown(button: string): boolean {
  _refuseDeviceInRule("isGamepadButtonDown");
  return frameInput().gamepad.down.includes(button);
}

/**
 * Check if a gamepad button was pressed this frame.
 *
 * @param button - Gamepad button name string (same as {@link isGamepadButtonDown}).
 * @returns true if the button was just pressed this frame.
 */
export function isGamepadButtonPressed(button: string): boolean {
  _refuseDeviceInRule("isGamepadButtonPressed");
  return frameInput().gamepad.pressed.includes(button);
}

/**
 * Get a gamepad axis value.
 *
 * Axis names:
 * - `"LeftStickX"` — Left stick horizontal (-1 = left, 1 = right)
 * - `"LeftStickY"` — Left stick vertical (-1 = up, 1 = down)
 * - `"RightStickX"` — Right stick horizontal
 * - `"RightStickY"` — Right stick vertical
 * - `"LeftTrigger"` — Left trigger (0 = released, 1 = fully pressed)
 * - `"RightTrigger"` — Right trigger (0 = released, 1 = fully pressed)
 *
 * @param axis - Axis name string.
 * @returns Axis value (-1.0 to 1.0 for sticks, 0.0 to 1.0 for triggers).
 */
export function getGamepadAxis(axis: string): number {
  _refuseDeviceInRule("getGamepadAxis");
  return frameInput().gamepad.axes[axis] ?? 0;
}

// --- Touch API ---

/**
 * Check if the player uses fingers: on a phone or tablet from the start, elsewhere from the first touch on.
 * That is when a page shows the buttons of `setTouchControls()`. Use it to name buttons and not keys, and to make
 * things large enough for a finger.
 */
export function isTouchDevice(): boolean {
  _refuseDeviceInRule("isTouchDevice");
  return frameInput().touchDevice ?? false;
}

/**
 * Check if the player asked the system for less motion. Leave out what shakes, flashes and slides then.
 * A page knows it. A native window does not, and says no, so offer a setting in the game too.
 */
export function prefersReducedMotion(): boolean {
  _refuseDeviceInRule("prefersReducedMotion");
  return frameInput().reducedMotion ?? false;
}

/**
 * Check if a finger is on the screen.
 */
export function isTouchActive(): boolean {
  _refuseDeviceInRule("isTouchActive");
  return frameInput().touches.length > 0;
}

/**
 * Get the fingers on the screen, oldest first, and after them those that were just lifted.
 * Use {@link screenToWorld} for their place in the world.
 *
 * @example
 * // A thumb keeps moving the player while other fingers come and go
 * for (const { id, x, phase } of getTouches()) {
 *   if (phase === "start" && x < width / 2) thumb = id;
 *   if (phase === "end" && id === thumb) thumb = null;
 * }
 */
export function getTouches(): readonly TouchPoint[] {
  _refuseDeviceInRule("getTouches");
  const now = frameInput().touches;
  const before = previousInput().touches;
  const isIn = (list: FrameInput["touches"], id: number) => list.some((touch) => touch.id === id);
  return [
    ...now.map((touch): TouchPoint => ({ ...touch, phase: isIn(before, touch.id) ? "hold" : "start" })),
    ...before.filter(({ id }) => !isIn(now, id)).map((touch): TouchPoint => ({ ...touch, phase: "end" })),
  ];
}
