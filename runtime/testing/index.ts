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
  replayWithSnapshots,
  compareReplaySnapshots,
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
  SnapshotCaptureFn,
  ReplayWithSnapshotsOptions,
  ReplayWithSnapshotsResult,
} from "./replay.ts";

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

// Invariants of games made with defineGame, and what a check of them says
export { checkRandomPlay, checkExample } from "./random-play.ts";
export type { RandomPlayOptions } from "./random-play.ts";
export { createReport, reportText, assertPassed } from "./report.ts";
export type {
  Counterexample,
  Finding,
  Stopped,
  VerificationMethod,
  VerificationReport,
  VerificationResult,
  Verdict,
} from "./report.ts";
export { ENGINE_VERSION } from "./version.ts";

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
