/**
 * Input system: action mapping, gamepad, touch, and input buffering.
 *
 * @example
 * import {
 *   createInputMap,
 *   isActionDown,
 *   isActionPressed,
 *   getActionValue,
 * } from "@arcane/runtime/input/index.ts";
 *
 * const map = createInputMap({
 *   jump: ["Space", "GamepadA"],
 *   moveRight: ["d", "ArrowRight", "GamepadDPadRight"],
 * });
 *
 * // In frame loop:
 * if (isActionPressed("jump", map)) { ... }
 */

export type {
  InputSource,
  InputBinding,
  ActionDef,
  InputMapDef,
  InputMap,
  ResolvedAction,
  GamepadButton,
  GamepadAxis,
  TouchRegion,
  BufferEntry,
  ComboDef,
  GamepadInfo,
  TouchPoint,
  SwipeGesture,
  PinchGesture,
} from "./types.ts";

export type { InputPoller, InputBuffer } from "./actions.ts";

export type { DirectionMapOptions } from "./direction.ts";

export {
  parseBinding,
  createInputMap,
  setActionBindings,
  removeActionBinding,
  getActionBindings,
  getActionNames,
  isActionDown,
  isActionPressed,
  getActionValue,
  createInputBuffer,
  bufferAction,
  checkCombo,
  consumeCombo,
  updateInputBuffer,
} from "./actions.ts";

// Direction helpers (for sprite/character facing)
export {
  SpriteDirection,
  Direction, // Backwards compatibility alias
  mapScreenDirectionToSprite,
  directionName,
  oppositeDirection,
  rotateDirection,
} from "./direction.ts";

// Buttons on a touch screen
export { setTouchControls } from "./touch.ts";
export type { TouchControlsDef } from "./touch.ts";

// Presets
export { WASD_ARROWS } from "./presets.ts";
