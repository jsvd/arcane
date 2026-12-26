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

// Two sets of rules from one shared tick
export { branchManifests, compareBranches, replayBranches, resumeBranch } from "./branches.ts";
export type {
  BranchComparison, BranchDifference, BranchManifest, BranchPlan, BranchRules, FixedInputs, PlayedBranch, RefusedInput, RuleOptions,
} from "./branches.ts";
export { branchesText } from "./branches-text.ts";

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

// What a frame draws
export {
  recordFrame,
  playFrame,
  soundPath,
  assertSpriteDrawn,
  assertTextDrawn,
  assertNothingDrawnAt,
} from "./frames.ts";
export type {
  RecordedFrame,
  DrawnSprite,
  DrawnShape,
  DrawnText,
  DrawnIn,
  DrawnParam,
  DrawnFilter,
} from "./frames.ts";
