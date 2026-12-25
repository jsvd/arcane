// Arcane Engine — Input Module Declarations
// Generated from runtime source. Do not edit manually.
// Regenerate with: ./scripts/generate-declarations.sh
//
// Import from: @arcane/runtime/input

declare module "@arcane/runtime/input" {
  import type { KeyName } from "@arcane/runtime/rendering";
  /**
   * Input system types for action mapping, gamepad, and touch.
   */
  /** Physical input source types. */
  export type InputSource = {
      type: "key";
      key: string;
  } | {
      type: "mouseButton";
      button: number;
  } | {
      type: "gamepadButton";
      button: GamepadButton;
  }
  /** `threshold`: how far it has to be pushed to count as down, from 0 to 1. Default: 0.5. */
   | {
      type: "gamepadAxis";
      axis: GamepadAxis;
      direction: 1 | -1;
      threshold?: number;
  }
  /** Any finger on the screen. */
   | {
      type: "touch";
  };
  /**
   * A key, a button by its short name, or an InputSource. Only that can name a stick, a trigger as an axis, or a key
   * that is not in `KeyName`, such as "ç".
   */
  export type InputBinding = KeyName | "MouseLeft" | "MouseRight" | "MouseMiddle" | "GamepadA" | "GamepadB" | "GamepadX" | "GamepadY" | "GamepadLB" | "GamepadRB" | "GamepadLT" | "GamepadRT" | "GamepadLS" | "GamepadRS" | "GamepadDPadUp" | "GamepadDPadDown" | "GamepadDPadLeft" | "GamepadDPadRight" | "GamepadSelect" | "GamepadStart" | "GamepadGuide" | InputSource;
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
  export type GamepadButton = "A" | "B" | "X" | "Y" | "LeftBumper" | "RightBumper" | "LeftTrigger" | "RightTrigger" | "Select" | "Start" | "LeftStick" | "RightStick" | "DPadUp" | "DPadDown" | "DPadLeft" | "DPadRight" | "Guide";
  /** Standard gamepad axes. */
  export type GamepadAxis = "LeftStickX" | "LeftStickY" | "RightStickX" | "RightStickY" | "LeftTrigger" | "RightTrigger";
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

  /**
   * Input action mapping system.
   *
   * Maps named actions ("jump", "attack") to physical inputs (keyboard, gamepad, touch).
   * Pure TS, headless-testable. No Rust dependencies.
   *
   * @example
   * const map = createInputMap({
   *   jump: ["Space", "GamepadA"],
   *   attack: ["x", "GamepadX"],
   *   moveRight: [{ type: "key", key: "d" }, { type: "gamepadAxis", axis: "LeftStickX", direction: 1 }],
   * });
   *
   * // In frame loop:
   * if (isActionPressed("jump", map)) { ... }
   * const moveX = getActionValue("moveRight", map);
   */
  /** Input polling interface. Allows mocking for tests. */
  export interface InputPoller {
      isKeyDown(key: string): boolean;
      isKeyPressed(key: string): boolean;
      isMouseButtonDown(button: number): boolean;
      isMouseButtonPressed(button: number): boolean;
      isGamepadButtonDown(button: GamepadButton): boolean;
      isGamepadButtonPressed(button: GamepadButton): boolean;
      getGamepadAxis(axis: GamepadAxis): number;
      /** Where the axis was in the frame before. */
      getPreviousGamepadAxis(axis: GamepadAxis): number;
      isTouchActive(): boolean;
      /** Whether a finger came down in this frame. */
      isTouchPressed(): boolean;
  }
  /**
   * Parse a string or InputSource binding into a resolved InputSource. Throws for a name that nothing has.
   */
  export declare function parseBinding(binding: InputBinding): InputSource;
  /**
   * Create an input map from a definition object.
   *
   * @param def - Map of action names to bindings.
   * @returns Resolved input map.
   *
   * @example
   * const map = createInputMap({
   *   jump: ["Space", "GamepadA"],
   *   attack: ["x", "GamepadX"],
   * });
   */
  export declare function createInputMap(def: InputMapDef): InputMap;
  /**
   * Add or replace a binding for an action in an existing input map.
   *
   * @param map - The input map to modify.
   * @param action - Action name.
   * @param bindings - New bindings to set.
   */
  export declare function setActionBindings(map: InputMap, action: string, bindings: readonly InputBinding[]): void;
  /**
   * Remove a specific binding from an action.
   *
   * @param map - The input map to modify.
   * @param action - Action name.
   * @param binding - The binding to remove.
   * @returns true if a binding was removed.
   */
  export declare function removeActionBinding(map: InputMap, action: string, binding: InputBinding): boolean;
  /**
   * Get the list of bindings for an action.
   */
  export declare function getActionBindings(map: InputMap, action: string): InputSource[];
  /**
   * List all action names in an input map.
   */
  export declare function getActionNames(map: InputMap): string[];
  /**
   * Check if an action is currently held down (any bound input is active).
   *
   * @param action - Action name.
   * @param map - Input map.
   * @param poller - Optional custom input poller (defaults to engine ops).
   * @returns true if any binding for the action is active.
   */
  export declare function isActionDown(action: string, map: InputMap, poller?: InputPoller): boolean;
  /**
   * Check if an action was pressed this frame (any bound input transitioned to down).
   * A stick is pressed once, when it is pushed as far as the `threshold` of its binding, and again after it came back.
   *
   * @param action - Action name.
   * @param map - Input map.
   * @param poller - Optional custom input poller.
   * @returns true if any binding for the action was just pressed.
   */
  export declare function isActionPressed(action: string, map: InputMap, poller?: InputPoller): boolean;
  /**
   * Get how far an action is pushed, from 0 to 1. A key or a button gives 0 or 1. A stick gives how far it is
   * pushed in the direction of the binding, also if that is to the left or up. Of several bindings, the strongest counts.
   *
   * @param action - Action name.
   * @param map - Input map.
   * @param poller - Optional custom input poller.
   * @returns A value from 0 to 1. 0 if no binding is active.
   *
   * @example
   * const moveX = getActionValue("right", map) - getActionValue("left", map); // -1 to 1
   */
  export declare function getActionValue(action: string, map: InputMap, poller?: InputPoller): number;
  /** Buffered input state. */
  export interface InputBuffer {
      entries: BufferEntry[];
      maxAge: number;
  }
  /**
   * Create an input buffer for combo detection.
   *
   * @param maxAge - Maximum age (seconds) before entries expire. Default 1.0.
   */
  export declare function createInputBuffer(maxAge?: number): InputBuffer;
  /**
   * Record an action press into the buffer.
   *
   * @param buffer - The input buffer.
   * @param action - Action name that was pressed.
   * @param time - Current time in seconds.
   */
  export declare function bufferAction(buffer: InputBuffer, action: string, time: number): void;
  /**
   * Check if a combo was completed in the buffer.
   *
   * @param buffer - The input buffer.
   * @param combo - The combo definition to check.
   * @param time - Current time in seconds.
   * @returns true if the combo sequence was completed within the time window.
   */
  export declare function checkCombo(buffer: InputBuffer, combo: ComboDef, time: number): boolean;
  /**
   * Consume (clear) matched combo entries from the buffer to prevent re-triggering.
   */
  export declare function consumeCombo(buffer: InputBuffer, combo: ComboDef): void;
  /**
   * Update the buffer: auto-detect pressed actions from the map and buffer them.
   *
   * @param buffer - The input buffer.
   * @param map - The input map.
   * @param time - Current time in seconds.
   * @param poller - Optional custom input poller.
   */
  export declare function updateInputBuffer(buffer: InputBuffer, map: InputMap, time: number, poller?: InputPoller): void;

  /**
   * Direction helpers for game development.
   * Provides utilities for mapping input to character facing directions,
   * supporting both screen-aligned (WASD) and grid-aligned (isometric) controls.
   */
  /**
   * Standard 8-directional enum for character/sprite facing.
   * Useful for sprite animation selection and AI pathfinding.
   *
   * Note: Distinct from procgen's `Direction` (cardinal directions for WFC adjacency).
   */
  export declare const SpriteDirection: {
      readonly NW: 0;
      readonly N: 1;
      readonly NE: 2;
      readonly W: 3;
      readonly E: 4;
      readonly SW: 5;
      readonly S: 6;
      readonly SE: 7;
  };
  export type SpriteDirection = (typeof SpriteDirection)[keyof typeof SpriteDirection];
  /**
   * Backwards compatibility alias: Direction = SpriteDirection
   * Exported as both value (so Direction.N works) and type.
   */
  export declare const Direction: {
      readonly NW: 0;
      readonly N: 1;
      readonly NE: 2;
      readonly W: 3;
      readonly E: 4;
      readonly SW: 5;
      readonly S: 6;
      readonly SE: 7;
  };
  export type Direction = SpriteDirection;
  /**
   * Direction mapping options
   */
  export type DirectionMapOptions = {
      /** 'screen-aligned': WASD follows arrow key directions (W=up, S=down, A=left, D=right)
       *  'grid-aligned': WASD follows isometric grid directions (W=NE, D=SE, etc.)
       *  Default: 'screen-aligned'
       */
      style?: 'screen-aligned' | 'grid-aligned';
      /** Optional current direction to return if no input. Default: Direction.S */
      defaultDir?: Direction;
  };
  /**
   * Map input movement to a character facing direction.
   * Useful for isometric games, top-down games, or any game with 8-directional sprites.
   *
   * @param moveX - Input X (-1 = left, 0 = none, 1 = right)
   * @param moveY - Input Y (-1 = up, 0 = none, 1 = down)
   * @param options - Mapping style and defaults
   * @returns Direction enum value for sprite selection
   *
   * @example
   * // Screen-aligned (WASD follows keyboard directions)
   * const dir = mapScreenDirectionToSprite(moveX, moveY, { style: 'screen-aligned' });
   * // W (up) → Direction.N, D (right) → Direction.E, etc.
   *
   * @example
   * // Grid-aligned (for isometric tile-based games)
   * const dir = mapScreenDirectionToSprite(moveX, moveY, { style: 'grid-aligned' });
   * // W (up) → Direction.NE, D (right) → Direction.SE, etc.
   *
   * @example
   * // Use with animation system
   * const spriteDir = mapScreenDirectionToSprite(input.moveX, input.moveY);
   * const animFrame = getAnimationFrame(spriteDir, isMoving);
   */
  export declare function mapScreenDirectionToSprite(moveX: number, moveY: number, options?: DirectionMapOptions): SpriteDirection;
  /**
   * Convert a SpriteDirection to a readable name.
   * @param dir - SpriteDirection enum value
   * @returns Human-readable direction name
   */
  export declare function directionName(dir: SpriteDirection): string;
  /**
   * Get the opposite direction.
   * @param dir - SpriteDirection to reverse
   * @returns The opposite direction
   *
   * @example
   * const opposite = oppositeDirection(SpriteDirection.N); // SpriteDirection.S
   */
  export declare function oppositeDirection(dir: SpriteDirection): SpriteDirection;
  /**
   * Rotate a direction clockwise in 45-degree steps.
   * @param dir - SpriteDirection to rotate
   * @param steps - Whole number of steps, negative for counter-clockwise (default: 1)
   * @returns The rotated direction
   *
   * @example
   * const rotated = rotateDirection(SpriteDirection.N, 2); // SpriteDirection.E
   */
  export declare function rotateDirection(dir: SpriteDirection, steps?: number): SpriteDirection;

  /**
   * Input map presets for common control schemes.
   *
   * Presets are {@link InputMapDef} objects that can be passed directly
   * to {@link createInputMap}, extended via spread, or used as a base
   * for custom input maps.
   *
   * @example
   * import { createInputMap } from "@arcane/runtime/input";
   * import { WASD_ARROWS } from "@arcane/runtime/input";
   *
   * // Use as-is
   * const input = createInputMap(WASD_ARROWS);
   *
   * // Or extend with extra actions
   * const input = createInputMap({
   *   ...WASD_ARROWS,
   *   shoot: ["x", "GamepadX"],
   * });
   */
  /**
   * Standard WASD + arrow keys + left gamepad stick + action button preset.
   *
   * Actions:
   * - `left`: ArrowLeft, "a", gamepad left stick left
   * - `right`: ArrowRight, "d", gamepad left stick right
   * - `up`: ArrowUp, "w", gamepad left stick up
   * - `down`: ArrowDown, "s", gamepad left stick down
   * - `action`: Space, Enter, GamepadA
   */
  export declare const WASD_ARROWS: InputMapDef;

  /** Buttons for players without a keyboard, by the names of the actions in an {@link InputMap}. */
  export interface TouchControlsDef {
      /** The text on the button of each action, in the order to show them. */
      buttons?: Record<string, string>;
      /** Actions whose buttons light up now, for example because there is something to pick up. Default: none. */
      lit?: readonly string[];
      /** Actions of a cross for the thumb. Leave out directions that the game does not use. */
      directions?: {
          left?: string;
          right?: string;
          up?: string;
          down?: string;
      };
      /** Between two directions of the cross, both are held. Default: false, so that only the nearer one is. */
      diagonals?: boolean;
      /**
       * A stick for the thumb in place of the cross. It is the left or right stick of a gamepad for the game, so a gentle
       * push is a small number of `getActionValue()`. It stands where the thumb comes down.
       */
      stick?: "left" | "right";
  }
  /**
   * Show buttons on a touch screen that do what keys do. A page shows them beside or below the picture where touch is
   * used, and never over it. In a native window they do nothing.
   *
   * A button presses the first key of its action, and the stick pushes the stick of a gamepad. So everything that reads
   * the key, the gamepad or the action works without a change, and a recording does not tell a button from a key. They stay until they are set again. It can be called in every frame.
   *
   * @param map - From `createInputMap()`. Each action of a button or the cross needs a key among its bindings. For a
   * stick, some action has to be bound to it, as those of `WASD_ARROWS` are.
   * @param controls - What to show. `{}` shows nothing.
   *
   * @example
   * const input = createInputMap({ left: ["ArrowLeft"], right: ["ArrowRight"], jump: ["Space", "GamepadA"] });
   * setTouchControls(input, { directions: { left: "left", right: "right" }, buttons: { jump: "Jump" } });
   *
   * @example
   * const input = createInputMap(WASD_ARROWS);
   * setTouchControls(input, { stick: "left", buttons: { action: "Open" } });
   * const right = getActionValue("right", input) - getActionValue("left", input); // -1 to 1, also in between
   */
  export declare function setTouchControls(map: InputMap, controls: TouchControlsDef): void;

}
