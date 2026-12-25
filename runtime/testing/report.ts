import type { Recording } from "../sim/recording.ts";
import { ENGINE_VERSION } from "./version.ts";

/**
 * How a result was reached.
 *
 * - `"example"` - One written-out game.
 * - `"random-testing"` - Games picked by a seed. Anything not picked was not looked at.
 * - `"exhaustive"` - Every case within the limits. If it did not get that far, the results are `"unknown"`.
 * - `"proof"` - Every case there is, under the listed assumptions.
 */
export type VerificationMethod = "example" | "random-testing" | "exhaustive" | "proof";

/**
 * What a result says about one property. Only the first two are good news.
 *
 * - `"proved"` - Holds in every case, under the listed assumptions. Only a proof can say this.
 * - `"passed-within-bounds"` - Held in every case that was looked at. Others may break it.
 * - `"failed"` - There is a counterexample.
 * - `"not-applicable"` - No case applied, so nothing was tested.
 * - `"unknown"` - The check did not finish. `reason` says why.
 */
export type Verdict = "proved" | "passed-within-bounds" | "failed" | "not-applicable" | "unknown";

/**
 * Why a check gave no answer. `"limit"` is a search that ran out of states or steps. `"inconclusive"`
 * is a backend that finished without an answer, such as a solver's "unknown".
 */
export type Stopped = Readonly<{
  cause: "timeout" | "limit" | "unsupported" | "error" | "inconclusive";
  detail: string;
}>;

/** A played game whose last step breaks a property. */
export type BrokenRun = Readonly<{
  /** The game up to that step. `replay` plays it. Refused actions are left out, because they change nothing. */
  recording: Recording;
  /** The actions of the step that breaks the property, refused ones included. Null when the first world does. */
  actions: readonly unknown[] | null;
  /** What the property said. */
  reason: string;
  /** The kind of failure, if the invariant gave one. */
  code?: string;
}>;

/** The shortest broken run that was found, and the one it came from. */
export type Counterexample = BrokenRun & Readonly<{
  /** True when no single step or action can be left out. A quite different, shorter game may still exist. */
  minimal: boolean;
  /** False when playing the steps again did not break the property, so a rule reads something outside the world. */
  repeats: boolean;
  original: BrokenRun;
}>;

/** What a backend found out about one property. The verdict follows from it. */
export type Finding = Readonly<{
  property: Readonly<{ id: string; revision?: number; description: string }>;
  /** Cases looked at. */
  cases: number;
  /** Cases in which the property applied. A proof needs one too: a case that satisfies its conditions. */
  applicable: number;
  counterexample?: Counterexample;
  /** For a promise that something can happen: a shortest game in which it does. `replay` plays it. */
  witness?: Recording;
  stopped?: Stopped;
}>;

/** One checked property. */
export type VerificationResult = Finding & Readonly<{
  verdict: Verdict;
  /** Why the verdict is not better. Missing for `"proved"` and `"passed-within-bounds"`. */
  reason?: string;
}>;

/** Results as plain data, for `JSON.stringify`. */
export type VerificationReport = Readonly<{
  format: "arcane.verification";
  /** Version of this format. */
  version: 1;
  game: Readonly<{ id: string; revision: number }>;
  engine: Readonly<{ version: string }>;
  method: VerificationMethod;
  /** The tool that did the work. */
  backend: Readonly<{ name: string; version: string }>;
  /** What must be true for the results to mean anything. */
  assumptions: readonly string[];
  /** The bounds that were asked for. */
  limits: Readonly<Record<string, number>>;
  /** What was covered. */
  explored: Readonly<Record<string, number>>;
  /** How often each action ran and was refused. */
  actions?: Readonly<Record<string, Readonly<{ applied: number; refused: number }>>>;
  results: readonly VerificationResult[];
}>;

function conclude(method: VerificationMethod, finding: Finding): VerificationResult {
  const { cases, applicable, counterexample, stopped } = finding;
  if (counterexample) return { ...finding, verdict: "failed", reason: counterexample.reason };
  if (stopped) return { ...finding, verdict: "unknown", reason: `${stopped.cause}: ${stopped.detail}` };
  if (!(applicable > 0)) {
    return { ...finding, verdict: "not-applicable", reason: `none of ${cases} cases applied, so nothing was tested` };
  }
  return { ...finding, verdict: method === "proof" ? "proved" : "passed-within-bounds" };
}

/**
 * Turn the findings of a backend into a report. The verdicts are worked out here, so a backend
 * cannot claim a pass for a check that never applied or never finished.
 */
export function createReport(
  parts: Omit<VerificationReport, "format" | "version" | "engine" | "results" | "game">
    & Readonly<{ game: Readonly<{ id: string; revision?: number }>; findings: readonly Finding[] }>,
): VerificationReport {
  const { game, findings, ...rest } = parts;
  return {
    format: "arcane.verification",
    version: 1,
    game: { id: game.id, revision: game.revision ?? 1 },
    engine: { version: ENGINE_VERSION },
    ...rest,
    results: findings.map((finding) => conclude(rest.method, finding)),
  };
}

const methodText: Record<VerificationMethod, string> = {
  "example": "one example",
  "random-testing": "random testing",
  "exhaustive": "exhaustive search",
  "proof": "proof",
};
const verdictText: Record<Verdict, string> = {
  "proved": "PROVED under the assumptions",
  "passed-within-bounds": "passed within these bounds",
  "failed": "FAILED",
  "not-applicable": "NOT TESTED",
  "unknown": "UNKNOWN",
};

const numbers = (values: Readonly<Record<string, number>>): string =>
  Object.entries(values).map(([name, value]) => `${name} ${value}`).join(", ") || "none";

function actionText(action: unknown): string {
  const { type, ...args } = action as Record<string, unknown>;
  return [type, ...Object.entries(args).map(([name, value]) => `${name}=${JSON.stringify(value)}`)].join(" ");
}

const stepsOf = ({ recording, actions }: BrokenRun): readonly (readonly unknown[])[] =>
  actions ? [...recording.ticks, actions] : [];

function counterexampleText({ original, minimal, repeats, ...run }: Counterexample): string[] {
  const { start } = run.recording;
  const from = "world" in start ? `the given world at tick ${start.world.tick}` : `seed ${start.seed}`;
  const [steps, before] = [stepsOf(run), stepsOf(original).length];
  const shortened = steps.length < before ? `, shortened from ${before}` : "";
  return [
    `  From ${from}, ${steps.length} steps${shortened}${minimal ? "" : ", may not be minimal"}:`,
    ...steps.map((actions, i) => `  ${i + 1}. ${actions.map(actionText).join(" + ") || "(no action)"}`),
    ...(repeats ? [] : ["  Playing these steps again did not break it. A rule reads something outside the world."]),
  ];
}

/** A report as short text. */
export function reportText(report: VerificationReport): string {
  const { game, engine, method, backend, limits, explored, actions = {}, assumptions, results } = report;
  const never = Object.keys(actions).filter((name) => actions[name].applied === 0);
  return [
    `${game.id} revision ${game.revision}, engine ${engine.version}: ${methodText[method]} by ${backend.name} ${backend.version}`,
    `Limits: ${numbers(limits)}. Explored: ${numbers(explored)}.`,
    ...(never.length ? [`Actions that never ran: ${never.join(", ")}`] : []),
    ...results.flatMap(({ property, verdict, reason, cases, applicable, counterexample, witness }) => [
      `${verdictText[verdict]}: ${property.id} (revision ${property.revision ?? 1}, ${applicable} of ${cases} cases). ${reason ?? property.description}`,
      ...(counterexample ? counterexampleText(counterexample) : []),
      ...(witness ? [`  A shortest game that does it has ${witness.ticks.length} steps.`] : []),
    ]),
    ...(assumptions.length ? ["Assumptions:", ...assumptions.map((assumption) => `- ${assumption}`)] : []),
  ].join("\n");
}

/**
 * Throw the report as text unless every property was proved or passed within the bounds. A check
 * that never applied or did not finish throws too.
 */
export function assertPassed(report: VerificationReport): void {
  const good = report.results.filter(({ verdict }) => verdict === "proved" || verdict === "passed-within-bounds");
  if (good.length === 0 || good.length < report.results.length) throw new Error(reportText(report));
}
