// Testing harness
export { describe, it, assert } from "./harness.ts";

// World Snapshots
export {
  captureWorldSnapshot,
  restoreWorldSnapshot,
  applyFSMRestore,
  serializeSnapshot,
  deserializeSnapshot,
  diffSnapshots,
  emptySnapshot,
} from "./snapshot.ts";
export type {
  AnimationSnapshot,
  BlendSnapshot,
  FSMSnapshot,
  TweenSnapshot,
  ParticleSnapshot,
  EmitterSnapshot,
  SceneStackSnapshot,
  WorldSnapshot,
  CaptureOptions,
  TweenSnapshotInput,
  EmitterSnapshotInput,
  ParticleInputData,
  SceneStackInput,
  RestoreResult,
  FSMSnapshotRestoreData,
} from "./snapshot.ts";

// Property-based testing
export {
  checkProperty,
  assertProperty,
  randomKeys,
  randomClicks,
  randomActions,
  combineGenerators,
} from "./property.ts";
export type {
  InputFrame,
  InputGenerator,
  Invariant,
  PropertyUpdateFn,
  PropertyConfig,
  RunResult,
  PropertyResult,
} from "./property.ts";

// Sessions for stepping, branching and goal search
export { createTASSession } from "./tas.ts";
export type {
  GoalSearchOptions,
  GoalSearchResult,
  GoalSearchSummary,
  TASSession,
} from "./tas.ts";

// Debug session (live input injection + frame probes)
export {
  createDebugSession,
  debugScript,
  detectJumps,
  maxDrift,
  isStable,
} from "./debug.ts";
export type {
  InputOverride,
} from "../rendering/input.ts";
export type {
  Probe,
  DebugStep,
  DebugScript,
  Jump,
  DebugSession,
  DebugScriptBuilder,
} from "./debug.ts";

// Draw call capture & visual assertions
export {
  enableDrawCallCapture,
  disableDrawCallCapture,
  getDrawCalls,
  clearDrawCalls,
  findDrawCalls,
  assertSpriteDrawn,
  assertTextDrawn,
  assertDrawCallCount,
  assertNothingDrawnAt,
  assertLayerHasDrawCalls,
  assertScreenSpaceDrawn,
  getDrawCallSummary,
} from "./visual.ts";
export type {
  DrawCall,
  SpriteDrawCall,
  TextDrawCall,
  RectDrawCall,
  PanelDrawCall,
  BarDrawCall,
  LabelDrawCall,
  TilemapDrawCall,
  CircleDrawCall,
  LineDrawCall,
  TriangleDrawCall,
  DrawCallFilter,
} from "./visual.ts";
