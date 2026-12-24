/**
 * Arcane Runtime — unified API export
 *
 * This barrel export allows importing from a single "arcane" namespace:
 * ```typescript
 * import { drawSprite, step, onFrame } from "arcane";
 * ```
 *
 * Instead of individual submodule imports:
 * ```typescript
 * import { drawSprite } from "@arcane/runtime/rendering";
 * import { step } from "@arcane/runtime/sim";
 * ```
 */

// State management
export * from "./state/index.ts";

// Simulation
export * from "./sim/index.ts";

// Rendering
export * from "./rendering/index.ts";

// UI components
export * from "./ui/index.ts";

// Physics
export * from "./physics/index.ts";

// Height and stacked surfaces
export * from "./spatial/index.ts";

// Meshes, bones and poses
export * from "./rig/index.ts";

// Pathfinding
export * from "./pathfinding/index.ts";

// Tweening & animation
export * from "./tweening/index.ts";

// Particles
export * from "./particles/index.ts";

// Scenes
export * from "./scenes/index.ts";

// Persistence
export * from "./persistence/index.ts";

// Procedural generation
export * from "./procgen/index.ts";

// Agent protocol
export * from "./agent/index.ts";

// Testing harness
export * from "./testing/index.ts";

// Game helpers (convenience layer)
export * from "./game/index.ts";

// Input (explicit re-export to avoid Direction naming conflict with procgen)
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
} from "./input/actions.ts";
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
} from "./input/types.ts";
export type { InputPoller, InputBuffer } from "./input/actions.ts";
export type { DirectionMapOptions } from "./input/direction.ts";
export {
  SpriteDirection,
  mapScreenDirectionToSprite,
  directionName,
  oppositeDirection,
  rotateDirection,
} from "./input/direction.ts";
export { WASD_ARROWS } from "./input/presets.ts";
