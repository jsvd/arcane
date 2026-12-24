// Testing harness
export { describe, it, assert } from "./harness.ts";

// Invariants of games made with defineGame, and what a check of them says
export { checkRandomPlay, checkExample } from "./random-play.ts";
export type { RandomPlayOptions } from "./random-play.ts";
export { checkReachableStates } from "./explore.ts";
export type { ReachableStatesOptions } from "./explore.ts";
export { createReport, reportText, assertPassed } from "./report.ts";
export type {
  BrokenRun,
  Counterexample,
  Finding,
  Stopped,
  VerificationMethod,
  VerificationReport,
  VerificationResult,
  Verdict,
} from "./report.ts";
export { ENGINE_VERSION } from "./version.ts";

// Failures saved as files and played again
export { createFailure, decodeFailure, encodeFailure, replayFailure, updateFailure } from "./failure.ts";
export type { Failure, FailureTrace } from "./failure.ts";

// Many games by scripted players, and what a rule change does to them
export { mergeCorpora, playCorpus, randomLegal, recordGame } from "./corpus.ts";
export type { CorpusGame, CorpusPlan, CorpusReport, Outcome, PlayedGame, Policy } from "./corpus.ts";
export { compareCorpora, comparisonText, corpusText, summarizeCorpus } from "./corpus-summary.ts";
export type { Change, Pair, PolicyComparison, PolicySummary } from "./corpus-summary.ts";
export { estimateMean, estimateShare } from "./estimate.ts";
export type { Estimate } from "./estimate.ts";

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
