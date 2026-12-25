import { _broken, _checksOf, _STEPS_COMPLETE } from "../sim/invariants.ts";
import { _hashWorld } from "../sim/compare.ts";
import { _startWorld } from "../sim/recording.ts";
import type { StartOf } from "../sim/recording.ts";
import { _runStep } from "../sim/step.ts";
import type { AnyGame, World } from "../sim/types.ts";
import type { BrokenRun, VerificationResult } from "./report.ts";
import { ENGINE_VERSION } from "./version.ts";

const FORMAT = "arcane.failure";
const VERSION = 1;

/** One saved run. */
export type FailureTrace = Readonly<{
  /** What the invariant said when the run was saved. */
  reason: string;
  /** The actions of each step. The last step is the one that broke the invariant, refused actions included. */
  steps: readonly (readonly unknown[])[];
  /** A hash of the first world, then of the world after each step. A step that threw has none. */
  hashes: readonly string[];
}>;

/** A failure of one invariant, saved so that it can be played again. See `docs/simulation.md`. */
export type Failure = Readonly<{
  format: "arcane.failure";
  version: 1;
  /** `"fails"` for a known defect, `"passes"` for a fixed one that must not come back. */
  expect: "fails" | "passes";
  /** For people. Nothing reads it. */
  note: string;
  /** `module` is a path from the project root and `export` the name of the game in it. */
  game: Readonly<{ module: string; export: string; id: string; revision: number; tickRate?: number }>;
  engine: Readonly<{ version: string }>;
  /** The `code` is the kind of failure. Without one, each trace must fail with exactly its reason. */
  invariant: Readonly<{ id: string; revision: number; code?: string }>;
  start: StartOf<AnyGame>;
  original: FailureTrace;
  shortened: FailureTrace;
}>;

const TRACES = ["original", "shortened"] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): boolean => typeof value === "string" && value !== "";
const isRevision = (value: unknown): boolean => Number.isInteger(value);

// Relative, forward slashes, no "." or ".." at the start of a part, and TypeScript.
const MODULE = /^(\w[\w.-]*\/)*\w[\w.-]*\.ts$/;

function check(ok: unknown, problem: string): asserts ok {
  if (!ok) throw new Error(`Damaged failure file: ${problem}`);
}

function checkFailure(value: unknown): asserts value is Failure {
  check(isRecord(value) && value.format === FORMAT, `"format" must be "${FORMAT}"`);
  const { version, expect, note, game, engine, invariant, start } = value;
  check(version === VERSION, `"version" is ${version}. This engine reads version ${VERSION}`);
  check(expect === "fails" || expect === "passes", '"expect" must be "fails" or "passes"');
  check(typeof note === "string", '"note" must be text');
  check(isRecord(game) && isText(game.id) && isRevision(game.revision), '"game" needs an id and a revision');
  check(typeof game.module === "string" && MODULE.test(game.module),
    `"game.module" must be a .ts path inside the project, such as "src/game.ts", not ${JSON.stringify(game.module)}`);
  check(typeof game.export === "string" && /^[A-Za-z_$][\w$]*$/.test(game.export), '"game.export" must name an export');
  check(isRecord(engine) && isText(engine.version), '"engine" needs a version');
  check(isRecord(invariant) && isText(invariant.id) && isRevision(invariant.revision) &&
    (invariant.code === undefined || isText(invariant.code)), '"invariant" needs an id and a revision');
  check(isRecord(start) && (isRecord(start.world) || Number.isFinite(start.seed)), '"start" must be a seed or a world');
  for (const name of TRACES) {
    const trace = value[name];
    check(isRecord(trace) && isText(trace.reason), `"${name}" needs a reason`);
    const { steps, hashes } = trace;
    check(Array.isArray(steps) && steps.every((actions) =>
      Array.isArray(actions) && actions.every((action) => isRecord(action) && typeof action.type === "string")),
      `"${name}.steps" must be a list of lists of actions`);
    // A step that threw left no world.
    const worlds = steps.length + (invariant.id === _STEPS_COMPLETE && expect === "fails" ? 0 : 1);
    check(Array.isArray(hashes) && hashes.length === worlds && hashes.every(isText),
      `"${name}.hashes" must have ${worlds} entries for ${steps.length} steps`);
  }
}

// JSON with one short value per line, so that a file reads as a list of steps.
function layout(value: unknown, indent: string): string {
  const flat = JSON.stringify(value);
  // Hashes stay on one line. Nobody reads them one by one.
  if (Array.isArray(value) && value.every((item) => typeof item === "string")) return flat;
  if (flat.length + indent.length <= 100 || typeof value !== "object" || value === null) return flat;
  const inner = `${indent}  `;
  const [open, close] = Array.isArray(value) ? "[]" : "{}";
  const entries = Array.isArray(value)
    ? value.map((item) => layout(item, inner))
    : Object.entries(value).filter(([, item]) => item !== undefined)
      .map(([key, item]) => `${JSON.stringify(key)}: ${layout(item, inner)}`);
  return `${open}\n${entries.map((entry) => inner + entry).join(",\n")}\n${indent}${close}`;
}

/** Write a failure as readable JSON. */
export function encodeFailure(failure: Failure): string {
  checkFailure(failure);
  return `${layout(failure, "")}\n`;
}

/**
 * Read a failure file.
 *
 * @throws Error if the text is damaged or has another format or version.
 */
export function decodeFailure(text: string): Failure {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    check(false, `it is not JSON (${(error as Error).message})`);
  }
  checkFailure(value);
  return value;
}

type Why = ReturnType<typeof _broken>;

/** What playing the steps of a trace showed. */
type Played = Readonly<{
  hashes: readonly string[];
  /** The first time the invariant broke: after how many steps, and why. */
  broke: (Why & { after: number }) | null;
  applied: boolean;
}>;

function play(game: AnyGame, failure: Failure, name: string, steps: FailureTrace["steps"]): Played {
  const { id } = failure.invariant;
  const invariant = _checksOf(game).find((known) => known.id === id)!;
  let world: World<any> = _startWorld(game, failure.start);
  const hashes: string[] = [];
  let broke: Played["broke"] = null;
  let applied = false;

  function look(after: number, step?: Parameters<typeof invariant.run>[1]["step"]): void {
    hashes.push(_hashWorld(world));
    let outcome;
    try {
      outcome = invariant.run(game, { world, step });
    } catch (error) {
      throw new Error(`Invariant "${id}" could not be checked after step ${after} of the ${name} trace: ` +
        (error as Error).message, { cause: error });
    }
    applied ||= outcome !== null;
    if (outcome !== true && outcome !== null) broke ??= { after, ..._broken(outcome) };
  }

  look(0);
  for (const [index, actions] of (steps as readonly (readonly any[])[]).entries()) {
    const number = index + 1;
    const where = `step ${number} of the ${name} trace`;
    const unknown = actions.find(({ type }) => !Object.hasOwn(game.actions, type));
    if (unknown) throw new Error(`Missing action: ${where} uses "${unknown.type}", which "${game.id}" does not have`);
    const before = world;
    let result;
    try {
      result = _runStep(game, before, actions);
    } catch (error) {
      const { message } = error as Error;
      if (id === _STEPS_COMPLETE) return { hashes, broke: broke ?? { after: number, reason: message }, applied: true };
      throw new Error(`Another failure: ${where} threw instead of breaking "${id}": ${message}`, { cause: error });
    }
    // Only the breaking step is saved with the actions that were refused.
    if (number < steps.length && result.rejected.length > 0) {
      const [{ action, reason }] = result.rejected;
      throw new Error(`Refused action: ${where}, ${JSON.stringify(action)}, was refused: ${reason}`);
    }
    world = result.world;
    look(number, { before, actions, result });
  }
  return { hashes, broke, applied };
}

/** The first world that is not the saved one, as words, or null. */
function staleAt(name: string, saved: readonly string[], now: readonly string[]): string | null {
  const step = saved.findIndex((hash, i) => i < now.length && hash !== now[i]);
  if (step < 0) return null;
  const world = step === 0 ? "the first world" : `the world after step ${step}`;
  return `${world} of the ${name} trace is not the one that was saved, so setup or a rule changed without a new revision`;
}

/** The invariant must break at the last step and at no other, for the saved kind of reason. */
function mismatch(failure: Failure, trace: FailureTrace, { broke }: Played): string | null {
  const { id, code } = failure.invariant;
  const saved = code === undefined ? JSON.stringify(trace.reason) : `code "${code}"`;
  if (!broke) return `"${id}" no longer breaks`;
  if (code === undefined ? broke.reason !== trace.reason : broke.code !== code) {
    const got = code === undefined ? JSON.stringify(broke.reason) : `code "${broke.code}" (${broke.reason})`;
    return `"${id}" breaks for another reason: ${got}, not ${saved}`;
  }
  return broke.after === trace.steps.length ? null
    : `"${id}" breaks after step ${broke.after}, not after step ${trace.steps.length}`;
}

function checkContent(game: AnyGame, failure: Failure): void {
  const saved = failure.game;
  if (saved.id !== game.id) throw new Error(`Changed content: the file is from "${saved.id}", not from "${game.id}"`);
  if (saved.revision !== game.revision || saved.tickRate !== game.tickRate) {
    throw new Error(`Changed content: the file was saved at revision ${saved.revision} of "${game.id}" ` +
      `(tickRate ${saved.tickRate}), and the game is at revision ${game.revision} (tickRate ${game.tickRate}). ` +
      "Update the file on purpose, or play it with the saved revision");
  }
  const { id, revision } = failure.invariant;
  const invariant = _checksOf(game).find((known) => known.id === id);
  if (!invariant) {
    throw new Error(`Missing invariant: "${game.id}" has no "${id}". ` +
      `It has ${_checksOf(game).map((known) => known.id).join(", ")}`);
  }
  if (invariant.revision !== revision) {
    throw new Error(`Changed invariant: the file was saved at revision ${revision} of "${id}", ` +
      `which is now at revision ${invariant.revision}. Update the file on purpose`);
  }
}

/**
 * Play both traces of a failure and check them against `expect`. Returns one line that says what
 * was found.
 *
 * @throws Error if the game, its revision, the invariant or an action is not the saved one, if a
 *   saved world differs, or if the outcome is not the expected one. Any other error of the rules
 *   is never taken for the saved failure.
 *
 * @example
 * import saved from "./failures/goblin-hp.json" with { type: "json" };
 * replayFailure(skirmish, decodeFailure(JSON.stringify(saved)));
 */
export function replayFailure(game: AnyGame, failure: Failure): string {
  checkFailure(failure);
  checkContent(game, failure);
  const { expect, invariant: { id }, engine } = failure;
  const from = engine.version === ENGINE_VERSION ? "" : ` (saved by engine ${engine.version}, this is ${ENGINE_VERSION})`;
  for (const name of TRACES) {
    const trace = failure[name];
    const played = play(game, failure, name, trace.steps);
    const stale = staleAt(name, trace.hashes, played.hashes);
    if (expect === "fails") {
      const problem = mismatch(failure, trace, played);
      if (problem) {
        throw new Error(`Mismatch in the ${name} trace${from}: ${problem}${stale ? `. Also, ${stale}` : ""}. ` +
          'If this is the fix, update the file to expect "passes"');
      }
    } else if (played.broke) {
      throw new Error(`Regression${from}: "${id}" breaks again after step ${played.broke.after} ` +
        `of the ${name} trace: ${played.broke.reason}`);
    } else if (!played.applied) {
      throw new Error(`Not tested: "${id}" never applied in the ${name} trace`);
    }
    if (stale) throw new Error(`Stale checkpoint${from}: ${stale}. Raise the revision, or update the file`);
  }
  const { steps } = failure.shortened;
  return expect === "fails"
    ? `Reproduced: "${id}" breaks after ${steps.length} steps (${failure.original.steps.length} before shortening): ` +
      failure.shortened.reason
    : `Stays fixed: "${id}" holds along both traces`;
}

/** Fill in the revisions and the hashes from how the game plays now, then check the result. */
function record(game: AnyGame, failure: Failure): Failure {
  const invariant = _checksOf(game).find(({ id }) => id === failure.invariant.id);
  const current: Failure = {
    ...failure,
    game: { ...failure.game, revision: game.revision ?? 1, tickRate: game.tickRate },
    engine: { version: ENGINE_VERSION },
    invariant: { ...failure.invariant, revision: invariant?.revision ?? failure.invariant.revision },
  };
  const traces = Object.fromEntries(TRACES.map((name) => {
    const trace = current[name];
    if (!invariant) return [name, trace];
    const { hashes, broke } = play(game, current, name, trace.steps);
    // With a code the wording may change. Without one it says which failure this is.
    const reworded = current.expect === "fails" && current.invariant.code !== undefined && broke;
    return [name, { ...trace, reason: reworded ? broke.reason : trace.reason, hashes }];
  })) as Pick<Failure, "original" | "shortened">;
  // Through text and back, so that what is returned is what a file holds.
  const saved = decodeFailure(encodeFailure({ ...current, ...traces }));
  replayFailure(game, saved);
  return saved;
}

/**
 * Change what a saved failure expects, after a fix or a deliberate rule change. The same inputs
 * are played on the current rules, and the revisions and hashes are taken from that. The file must
 * name the same game.
 *
 * @throws Error if the inputs can no longer be played or the game does not do what `expect` says.
 *
 * @example
 * // The bug is fixed. From now on it must stay fixed.
 * const fixed = updateFailure(skirmish, decodeFailure(text), "passes");
 */
export function updateFailure(game: AnyGame, failure: Failure, expect: Failure["expect"]): Failure {
  checkFailure(failure);
  if (failure.game.id !== game.id) {
    throw new Error(`Changed content: the file is from "${failure.game.id}", not from "${game.id}"`);
  }
  return record(game, { ...failure, expect });
}

/**
 * Save what a check found, as the original run and the shortened one. The failure expects `"fails"`.
 *
 * @param result - A failed result of `checkRandomPlay`, `checkExample` or `checkReachableStates`. A file
 *   cannot hold a goal, so write a dead end as an invariant first.
 * @param source - Where the checked game is exported from, and a note for people.
 *
 * @throws Error if there is no counterexample, if it does not repeat, or if shortening changed
 *   the reason and the invariant gives no code to show that it is the same failure.
 *
 * @example
 * const result = checkRandomPlay(skirmish, { seed: 1 }).results.find(({ verdict }) => verdict === "failed")!;
 * const text = encodeFailure(createFailure(skirmish, result,
 *   { module: "src/game.ts", export: "skirmish", note: "The last hit goes below zero" }));
 */
export function createFailure(
  game: AnyGame, result: VerificationResult, source: Readonly<{ module: string; export: string; note?: string }>,
): Failure {
  const { property: { id, revision }, counterexample } = result;
  if (!counterexample) throw new Error(`"${id}" has no counterexample to save. Its verdict is ${result.verdict}`);
  if (!_checksOf(game).some((known) => known.id === id)) {
    throw new Error(`"${id}" is not an invariant of "${game.id}". A file cannot hold a goal, so write the promise as an invariant first`);
  }
  if (!counterexample.repeats) {
    throw new Error(`The counterexample of "${id}" did not break it a second time, so there is nothing to save`);
  }
  const { code } = counterexample;
  const trace = ({ recording, actions, reason }: BrokenRun): FailureTrace =>
    ({ reason, steps: actions ? [...recording.ticks, actions] : [], hashes: [] });
  const original = trace(counterexample.original);
  const shortened = trace(counterexample);
  if (code === undefined && original.reason !== shortened.reason) {
    throw new Error(`Shortening changed the reason of "${id}" from "${original.reason}" to "${shortened.reason}". ` +
      "Let the invariant return { code, reason }, so that both can be recognised as the same failure");
  }
  const { module, export: name, note = "" } = source;
  return record(game, {
    format: FORMAT,
    version: VERSION,
    expect: "fails",
    note,
    game: { module, export: name, id: game.id, revision: game.revision ?? 1 },
    engine: { version: ENGINE_VERSION },
    invariant: { id, revision: revision ?? 1, ...(code === undefined ? {} : { code }) },
    start: counterexample.recording.start,
    original,
    shortened,
  });
}
