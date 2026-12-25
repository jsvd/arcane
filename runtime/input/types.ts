/**
 * Input system types for action mapping, gamepad, and touch.
 */

import type { KeyName } from "../rendering/types.ts";

/** Physical input source types. */
export type InputSource =
  | { type: "key"; key: string }
  | { type: "mouseButton"; button: number }
  | { type: "gamepadButton"; button: GamepadButton }
  /** `threshold`: how far it has to be pushed to count as down, from 0 to 1. Default: 0.5. */
  | { type: "gamepadAxis"; axis: GamepadAxis; direction: 1 | -1; threshold?: number }
  /** Any finger on the screen. */
  | { type: "touch" };

/**
 * A key, a button by its short name, or an InputSource. Only that can name a stick, a trigger as an axis, or a key
 * that is not in `KeyName`, such as "ç".
 */
export type InputBinding =
  | KeyName
  | "MouseLeft" | "MouseRight" | "MouseMiddle"
  | "GamepadA" | "GamepadB" | "GamepadX" | "GamepadY"
  | "GamepadLB" | "GamepadRB" | "GamepadLT" | "GamepadRT" | "GamepadLS" | "GamepadRS"
  | "GamepadDPadUp" | "GamepadDPadDown" | "GamepadDPadLeft" | "GamepadDPadRight"
  | "GamepadSelect" | "GamepadStart" | "GamepadGuide"
  | InputSource;

/** Named action mapped to one or more physical inputs. */
export interface ActionDef {
  /** Physical inputs that trigger this action. */
  bindings: readonly InputBinding[];
  /** If true, this action is analog (returns a float value, not boolean). */
  analog?: boolean;
}

/** Input map: action name -> definition. */
export type InputMapDef = Record<string, readonly InputBinding[] | ActionDef>;

/** Resolved input map (normalized). */
export interface InputMap {
  actions: Map<string, ResolvedAction>;
}

/** Fully resolved action with parsed bindings. */
export interface ResolvedAction {
  sources: InputSource[];
  analog: boolean;
}

/** Standard gamepad buttons (Xbox layout as canonical). */
export type GamepadButton =
  | "A"
  | "B"
  | "X"
  | "Y"
  | "LeftBumper"
  | "RightBumper"
  | "LeftTrigger"
  | "RightTrigger"
  | "Select"
  | "Start"
  | "LeftStick"
  | "RightStick"
  | "DPadUp"
  | "DPadDown"
  | "DPadLeft"
  | "DPadRight"
  | "Guide";

/** Standard gamepad axes. */
export type GamepadAxis =
  | "LeftStickX"
  | "LeftStickY"
  | "RightStickX"
  | "RightStickY"
  | "LeftTrigger"
  | "RightTrigger";

/** Input buffer entry for combo detection. */
export interface BufferEntry {
  action: string;
  time: number;
}

/** Combo definition: sequence of actions within a time window. */
export interface ComboDef {
  /** Ordered sequence of action names. */
  sequence: string[];
  /** Maximum time (seconds) between first and last input. */
  window: number;
}

/** Gamepad info returned from Rust. */
export interface GamepadInfo {
  id: number;
  name: string;
  connected: boolean;
}

/** Swipe gesture result. */
export interface SwipeGesture {
  direction: "up" | "down" | "left" | "right";
  distance: number;
  duration: number;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}

/** Pinch gesture result. */
export interface PinchGesture {
  scale: number;
  centerX: number;
  centerY: number;
}
