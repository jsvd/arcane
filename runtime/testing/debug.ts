/**
 * Live debug session — input injection + frame probes + analysis.
 *
 * Provides programmatic input injection into a live game loop and
 * per-frame probe sampling with analysis helpers.
 *
 * @example
 * const debug = createDebugSession();
 * debug.probe("camera", () => { const c = getCamera(); return { x: c.x, y: c.y }; });
 *
 * debug.run(debugScript()
 *   .holdKey("d", 60)
 *   .release()
 *   .measure("post-stop", 180, "camera")
 *   .onComplete((s) => {
 *     const cam = s.getMeasurement("post-stop", "camera");
 *     console.log(`Jumps: ${detectJumps(cam, 0.5).length}`);
 *   })
 *   .build());
 */

import {
  setInputOverride,
  clearInputOverride,
} from "../rendering/input.ts";
import type { InputOverride } from "../rendering/input.ts";

// --- Types ---

/** A named per-frame sampler that captures a value each frame. */
export interface Probe<T = any> {
  name: string;
  sampler: () => T;
  history: T[];
}

/** A single step in a debug script. */
export type DebugStep =
  | { type: "inject"; override: InputOverride }
  | { type: "wait"; frames: number }
  | { type: "measure"; label: string; frames: number; probeName?: string }
  | { type: "log"; message: string }
  | { type: "callback"; fn: (session: DebugSession) => void };

/** A complete debug script: ordered steps + completion callback. */
export interface DebugScript {
  steps: DebugStep[];
  onComplete?: (session: DebugSession) => void;
}

/** A detected position jump between consecutive frames. */
export interface Jump {
  frame: number;
  distance: number;
  dx: number;
  dy: number;
}

/** Measurement window: start/end indices into a probe's history. */
interface MeasurementWindow {
  probeName: string;
  startIndex: number;
  endIndex: number;
}

// --- Debug Session ---

/** Live debug session with frame probes and scripted input injection. */
export interface DebugSession {
  /** Register a per-frame probe sampler. */
  probe<T>(name: string, sampler: () => T): void;
  /** Get full history for a named probe. */
  getHistory<T = any>(name: string): T[];
  /** Get the probe slice captured during a measurement window. */
  getMeasurement<T = any>(label: string, probeName: string): T[];
  /** Start executing a debug script. */
  run(script: DebugScript): void;
  /** Advance one frame: sample probes, advance script. Call from onFrame. */
  update(): void;
  /** Whether a script is currently running. */
  readonly running: boolean;
  /** Current frame count since session creation. */
  readonly frame: number;
}

/**
 * Create a new debug session.
 */
export function createDebugSession(): DebugSession {
  const probes = new Map<string, Probe>();
  const measurements = new Map<string, MeasurementWindow>();
  let currentScript: DebugScript | null = null;
  let stepIndex = 0;
  let stepFramesRemaining = 0;
  let currentMeasureLabel: string | null = null;
  let frameCounter = 0;
  let isRunning = false;

  function sampleProbes(): void {
    for (const probe of probes.values()) {
      probe.history.push(probe.sampler());
    }
  }

  function advanceScript(): void {
    if (!currentScript) return;

    // Process all instant steps (log, callback) until we hit a frame-consuming step
    while (stepIndex < currentScript.steps.length) {
      const step = currentScript.steps[stepIndex];

      switch (step.type) {
        case "inject":
          // Set override — visible to probes this frame
          setInputOverride(step.override);
          stepIndex++;
          if (stepIndex >= currentScript!.steps.length) {
            // Last step — don't consume an extra frame, just return
            // Completion will fire on this frame after probes sample
            break;
          }
          return; // Frame consumed — probes will sample with this override

        case "wait":
          if (stepFramesRemaining <= 0) {
            stepFramesRemaining = step.frames;
          }
          stepFramesRemaining--;
          if (stepFramesRemaining <= 0) {
            stepIndex++;
            continue; // Step done, check next step
          }
          return; // Frame consumed

        case "measure": {
          if (stepFramesRemaining <= 0) {
            // Starting measurement — record start index, set counter
            stepFramesRemaining = step.frames + 1; // +1 because first decrement is init frame
            currentMeasureLabel = step.label;
            const probeName = step.probeName ?? step.label;
            const probe = probes.get(probeName);
            if (probe) {
              measurements.set(step.label, {
                probeName,
                startIndex: probe.history.length,
                endIndex: -1,
              });
            }
          }
          stepFramesRemaining--;
          if (stepFramesRemaining <= 0) {
            // End measurement
            const probeName = step.probeName ?? step.label;
            const probe = probes.get(probeName);
            const mw = measurements.get(step.label);
            if (probe && mw) {
              mw.endIndex = probe.history.length;
            }
            currentMeasureLabel = null;
            stepIndex++;
            continue; // Step done, check next step
          }
          return; // Frame consumed
        }

        case "log":
          console.log(step.message);
          stepIndex++;
          continue; // Instant — process next step

        case "callback":
          step.fn(session);
          stepIndex++;
          continue; // Instant — process next step
      }
    }

    // All steps exhausted — script complete, restore real input
    clearInputOverride();
    const script = currentScript;
    isRunning = false;
    currentScript = null;
    script.onComplete?.(session);
    return;
  }

  const session: DebugSession = {
    probe<T>(name: string, sampler: () => T): void {
      probes.set(name, { name, sampler, history: [] });
    },

    getHistory<T = any>(name: string): T[] {
      return (probes.get(name)?.history ?? []) as T[];
    },

    getMeasurement<T = any>(label: string, probeName: string): T[] {
      const mw = measurements.get(label);
      if (!mw) return [];
      const probe = probes.get(probeName);
      if (!probe) return [];
      const end = mw.endIndex < 0 ? probe.history.length : mw.endIndex;
      return probe.history.slice(mw.startIndex, end) as T[];
    },

    run(script: DebugScript): void {
      currentScript = script;
      stepIndex = 0;
      stepFramesRemaining = 0;
      currentMeasureLabel = null;
      isRunning = true;
    },

    update(): void {
      frameCounter++;
      if (isRunning) {
        advanceScript();
      }
      sampleProbes();
    },

    get running(): boolean {
      return isRunning;
    },

    get frame(): number {
      return frameCounter;
    },
  };

  return session;
}

// --- Script Builder ---

/** Fluent builder for debug scripts. */
export interface DebugScriptBuilder {
  /** Hold a key for N frames (injects keysDown + keysPressed on first frame, then keysDown only). */
  holdKey(key: string, frames: number): DebugScriptBuilder;
  /** Hold multiple keys for N frames. */
  holdKeys(keys: string[], frames: number): DebugScriptBuilder;
  /** Press a key for exactly 1 frame (keysDown + keysPressed), then release. */
  pressKey(key: string): DebugScriptBuilder;
  /** Click at a screen position (MouseLeft press for 1 frame, then release). */
  click(x: number, y: number): DebugScriptBuilder;
  /** Clear all input overrides. */
  release(): DebugScriptBuilder;
  /** Wait N frames with no input changes. */
  wait(frames: number): DebugScriptBuilder;
  /** Wait N frames while recording a measurement window for a probe. */
  measure(label: string, frames: number, probeName?: string): DebugScriptBuilder;
  /** Log a message (advances immediately). */
  log(message: string): DebugScriptBuilder;
  /** Register a completion callback. */
  onComplete(fn: (session: DebugSession) => void): DebugScriptBuilder;
  /** Build the final DebugScript. */
  build(): DebugScript;
}

/**
 * Create a debug script builder with a fluent DSL.
 */
export function debugScript(): DebugScriptBuilder {
  const steps: DebugStep[] = [];
  let completionFn: ((session: DebugSession) => void) | undefined;

  const builder: DebugScriptBuilder = {
    holdKey(key: string, frames: number): DebugScriptBuilder {
      return builder.holdKeys([key], frames);
    },

    holdKeys(keys: string[], frames: number): DebugScriptBuilder {
      if (frames <= 1) {
        // Single frame: keysDown + keysPressed
        steps.push({
          type: "inject",
          override: { keysDown: keys, keysPressed: keys },
        });
      } else {
        // First frame: keysDown + keysPressed (inject consumes one frame)
        steps.push({
          type: "inject",
          override: { keysDown: keys, keysPressed: keys },
        });
        // Remaining frames: keysDown only (inject consumes one frame, then wait the rest)
        steps.push({
          type: "inject",
          override: { keysDown: keys, keysPressed: [] },
        });
        if (frames > 2) {
          steps.push({ type: "wait", frames: frames - 2 });
        }
      }
      return builder;
    },

    pressKey(key: string): DebugScriptBuilder {
      // Press frame: keysDown + keysPressed (inject consumes one frame)
      steps.push({
        type: "inject",
        override: { keysDown: [key], keysPressed: [key] },
      });
      // Release frame: clear everything (inject consumes one frame)
      steps.push({
        type: "inject",
        override: { keysDown: [], keysPressed: [] },
      });
      return builder;
    },

    click(x: number, y: number): DebugScriptBuilder {
      // Click frame: button down + pressed (inject consumes one frame)
      steps.push({
        type: "inject",
        override: {
          mouseX: x,
          mouseY: y,
          mouseButtonsDown: ["MouseLeft"],
          mouseButtonsPressed: ["MouseLeft"],
        },
      });
      // Release frame: button up (inject consumes one frame)
      steps.push({
        type: "inject",
        override: {
          mouseX: x,
          mouseY: y,
          mouseButtonsDown: [],
          mouseButtonsPressed: [],
        },
      });
      return builder;
    },

    release(): DebugScriptBuilder {
      steps.push({
        type: "inject",
        override: {
          keysDown: [],
          keysPressed: [],
          mouseButtonsDown: [],
          mouseButtonsPressed: [],
        },
      });
      return builder;
    },

    wait(frames: number): DebugScriptBuilder {
      steps.push({ type: "wait", frames });
      return builder;
    },

    measure(label: string, frames: number, probeName?: string): DebugScriptBuilder {
      steps.push({ type: "measure", label, frames, probeName });
      return builder;
    },

    log(message: string): DebugScriptBuilder {
      steps.push({ type: "log", message });
      return builder;
    },

    onComplete(fn: (session: DebugSession) => void): DebugScriptBuilder {
      completionFn = fn;
      return builder;
    },

    build(): DebugScript {
      return { steps: [...steps], onComplete: completionFn };
    },
  };

  return builder;
}

// --- Analysis Helpers ---

/**
 * Detect frame-to-frame position jumps in a series of {x, y} samples.
 * Returns all jumps where distance exceeds the threshold.
 */
export function detectJumps(
  samples: readonly { x: number; y: number }[],
  threshold: number,
): Jump[] {
  const jumps: Jump[] = [];
  for (let i = 1; i < samples.length; i++) {
    const dx = samples[i].x - samples[i - 1].x;
    const dy = samples[i].y - samples[i - 1].y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    if (distance > threshold) {
      jumps.push({ frame: i, distance, dx, dy });
    }
  }
  return jumps;
}

/**
 * Maximum distance any sample drifted from the first sample.
 */
export function maxDrift(samples: readonly { x: number; y: number }[]): number {
  if (samples.length === 0) return 0;
  const origin = samples[0];
  let max = 0;
  for (let i = 1; i < samples.length; i++) {
    const dx = samples[i].x - origin.x;
    const dy = samples[i].y - origin.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d > max) max = d;
  }
  return max;
}

/**
 * Check if all samples remain within threshold distance of the first sample.
 */
export function isStable(
  samples: readonly { x: number; y: number }[],
  threshold: number,
): boolean {
  return maxDrift(samples) <= threshold;
}
