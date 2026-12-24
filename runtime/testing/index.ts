// Testing harness
export { describe, it, assert } from "./harness.ts";

// Snapshot-Replay testing
export {
  startRecording,
  stopRecording,
  replay,
  diffReplays,
  createRecording,
  emptyFrame,
} from "./replay.ts";
export type {
  InputFrame,
  StateSnapshot,
  Recording,
  RecordingSession,
  FrameAssertion,
  ReplayOptions,
  ReplayResult,
  DiffResult,
  UpdateFn,
} from "./replay.ts";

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
  InputGenerator,
  Invariant,
  PropertyUpdateFn,
  PropertyConfig,
  RunResult,
  PropertyResult,
} from "./property.ts";

// TAS (Tool-Assisted Speedrun) session
export {
  inputSequence,
  createTASSession,
  serializeRecording,
  deserializeRecording,
} from "./tas.ts";
export type {
  InputSequenceBuilder,
  Checkpoint,
  TASSessionOptions,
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
