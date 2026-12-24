import { _differentPlan } from "./corpus.ts";
import type { CorpusGame, CorpusReport, Outcome } from "./corpus.ts";
import { estimateMean, estimateShare } from "./estimate.ts";
import type { Estimate } from "./estimate.ts";

/** How one policy did on a corpus. */
export type PolicySummary = Readonly<{
  policy: string;
  version: number;
  /** All games, blocked levels and crashes included. */
  games: number;
  outcomes: Readonly<Record<Outcome, number>>;
  /** Games won as a share of all games. */
  completion: Estimate;
  /** Steps of the games that were won. */
  stepsToWin: Estimate;
  /** The mean of each number that `measure` gave, over the games where it applies. */
  measures: Readonly<Record<string, Estimate>>;
  /** How often each reason was given, for outcomes that have one. */
  reasons: Readonly<Record<string, number>>;
}>;

/** One seed, played by the same policy in two versions of a game. */
export type Pair = Readonly<{ seed: number; before: number; after: number }>;

/** The mean of the paired differences, after minus before, and the pair with the largest one. */
export type Change = Estimate & Readonly<{ outlier: Pair | null }>;

/** What changed for one policy between two corpora. */
export type PolicyComparison = Readonly<{
  policy: string;
  version: number;
  /** Seeds played in both. */
  pairs: number;
  /** Seeds by how they ended before and after, for example `"lost to won": 5`. */
  outcomes: Readonly<Record<string, number>>;
  wonOnlyBefore: readonly number[];
  wonOnlyAfter: readonly number[];
  /** The change in the share of games won. */
  completion: Estimate;
  /** Over the seeds won in both. */
  stepsToWin: Change;
  /** For each number, over the seeds where it applies in both. */
  measures: Readonly<Record<string, Change>>;
}>;

/** Two versions of a game, compared on the same seeds. */
export type CorpusComparison = Readonly<{
  before: Pick<CorpusReport, "game" | "engine">;
  after: Pick<CorpusReport, "game" | "engine">;
  policies: readonly PolicyComparison[];
}>;

const OUTCOMES: readonly Outcome[] = ["won", "lost", "stuck", "out-of-budget", "unreachable", "crash"];

const gamesOf = ({ games }: CorpusReport, id: string) => games.filter(({ policy }) => policy === id);
const isWon = ({ outcome }: CorpusGame): boolean => outcome === "won";
const isNumber = (value: unknown): value is number => typeof value === "number";

function count(names: readonly string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const name of names) counts[name] = (counts[name] ?? 0) + 1;
  return counts;
}

const measureNames = (games: readonly CorpusGame[]): string[] =>
  [...new Set(games.flatMap(({ measures }) => Object.keys(measures)))].sort();

/** Work out rates and means for each policy. See {@link estimateShare} and {@link estimateMean} for the intervals. */
export function summarizeCorpus(report: CorpusReport): readonly PolicySummary[] {
  return report.policies.map(({ id, version }) => {
    const games = gamesOf(report, id);
    const outcomes = count(games.map(({ outcome }) => outcome));
    return {
      policy: id, version, games: games.length,
      outcomes: Object.fromEntries(OUTCOMES.map((name) => [name, outcomes[name] ?? 0])) as Record<Outcome, number>,
      completion: estimateShare(outcomes.won ?? 0, games.length),
      stepsToWin: estimateMean(games.filter(isWon).map(({ steps }) => steps)),
      measures: Object.fromEntries(measureNames(games).map((name) =>
        [name, estimateMean(games.map(({ measures }) => measures[name]).filter(isNumber))])),
      reasons: count(games.flatMap(({ reason }) => reason ?? [])),
    };
  });
}

function changeOf(pairs: readonly Pair[]): Change {
  const size = ({ before, after }: Pair) => Math.abs(after - before);
  const outlier = pairs.reduce<Pair | null>((most, pair) => (most && size(most) >= size(pair) ? most : pair), null);
  return { ...estimateMean(pairs.map(({ before, after }) => after - before)), outlier };
}

/**
 * Compare two versions of a game seed by seed. Both corpora must have the same seeds, starts,
 * policies and budget. The interval of a difference is about the seeds: what another sample of them
 * could have given. It says nothing about players. There is one interval for each number, so with
 * many of them expect some to miss.
 *
 * @throws Error if the corpora were not played with the same plan.
 */
export function compareCorpora(before: CorpusReport, after: CorpusReport): CorpusComparison {
  const problem = _differentPlan(before, after)
    ?? (JSON.stringify(before.starts) === JSON.stringify(after.starts) ? null : "their seeds or starts differ");
  if (problem) throw new Error(`These corpora cannot be compared: ${problem}`);
  const policies = before.policies.map(({ id, version }) => {
    const now = gamesOf(after, id); // Both are sorted by seed.
    const both = gamesOf(before, id).map((was, i) => ({ seed: was.seed, was, is: now[i] }));
    const seeds = (keep: (pair: (typeof both)[number]) => boolean) => both.filter(keep).map(({ seed }) => seed);
    const pairsOf = (value: (game: CorpusGame) => number | null | undefined) =>
      both.flatMap(({ seed, was, is }): Pair[] => {
        const [a, b] = [value(was), value(is)];
        return isNumber(a) && isNumber(b) ? [{ seed, before: a, after: b }] : [];
      });
    return {
      policy: id, version, pairs: both.length,
      outcomes: count(both.map(({ was, is }) => `${was.outcome} to ${is.outcome}`)),
      wonOnlyBefore: seeds(({ was, is }) => isWon(was) && !isWon(is)),
      wonOnlyAfter: seeds(({ was, is }) => !isWon(was) && isWon(is)),
      completion: estimateMean(both.map(({ was, is }) => Number(isWon(is)) - Number(isWon(was)))),
      stepsToWin: changeOf(pairsOf((game) => (isWon(game) ? game.steps : null))),
      measures: Object.fromEntries(measureNames(both.flatMap(({ was, is }) => [was, is]))
        .map((name) => [name, changeOf(pairsOf(({ measures }) => measures[name]))])),
    };
  });
  const rules = ({ game, engine }: CorpusReport) => ({ game, engine });
  return { before: rules(before), after: rules(after), policies };
}

const round = (value: number): string => String(Number(value.toFixed(2)));
const percent = (value: number): string => `${round(value * 100)}%`;

function estimateText({ value, interval, n }: Estimate, format: (value: number) => string, cases: string): string {
  if (value === null) return `no ${cases}`;
  const range = interval ? `95% interval ${interval.map(format).join(" to ")}` : "no interval";
  return `${format(value)} (${range}, ${n} ${cases})`;
}

const LIMITS = "Scripted policies played these games. Their results do not measure whether the game is fun or fair for people.";

/** A report as short text. */
export function corpusText(report: CorpusReport): string {
  const { game, engine, maxSteps, starts } = report;
  return [
    `${game.id} revision ${game.revision}, engine ${engine.version}: ${starts.length} seeds, up to ${maxSteps} steps per game`,
    ...summarizeCorpus(report).flatMap(({ policy, version, outcomes, completion, stepsToWin, measures, reasons }) => [
      `${policy} v${version}: won ${estimateText(completion, percent, "games")}`,
      `  outcomes: ${OUTCOMES.filter((name) => outcomes[name] > 0).map((name) => `${name} ${outcomes[name]}`).join(", ")}`,
      `  steps to win: ${estimateText(stepsToWin, round, "games")}`,
      ...Object.entries(measures).map(([name, value]) => `  ${name}: ${estimateText(value, round, "games")}`),
      ...Object.entries(reasons).map(([reason, times]) => `  ${times} × ${reason}`),
    ]),
    LIMITS,
  ].join("\n");
}

/** A comparison as short text. */
export function comparisonText({ before, after, policies }: CorpusComparison): string {
  const signed = (format: (value: number) => string) => (value: number) => (value > 0 ? "+" : "") + format(value);
  const change = (name: string, { outlier, ...estimate }: Change) =>
    `  ${name}: ${estimateText(estimate, signed(round), "pairs")}` +
    (outlier && outlier.before !== outlier.after ? `. Most on seed ${outlier.seed}, ${round(outlier.before)} to ${round(outlier.after)}` : "");
  const rules = ({ game, engine }: typeof before) => `revision ${game.revision} on engine ${engine.version}`;
  return [
    `${before.game.id}: from ${rules(before)} to ${rules(after)}`,
    ...policies.flatMap(({ policy, version, completion, outcomes, stepsToWin, measures }) => [
      `${policy} v${version}: games won ${estimateText(completion, signed(percent), "pairs")}`,
      `  outcomes: ${Object.entries(outcomes).sort(([, a], [, b]) => b - a).map(([name, times]) => `${name} ${times}`).join(", ")}`,
      change("steps to win", stepsToWin),
      ...Object.entries(measures).map(([name, value]) => change(name, value)),
    ]),
    LIMITS,
  ].join("\n");
}
