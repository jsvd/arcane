import { _hashWorld } from "../sim/compare.ts";
import { legalActions } from "../sim/candidates.ts";
import { createWorld } from "../sim/game.ts";
import { createRecorder } from "../sim/recording.ts";
import type { Recording } from "../sim/recording.ts";
import { step } from "../sim/step.ts";
import type { ActionOf, AnyGame, NewWorld, StateOf, StepResult, World } from "../sim/types.ts";
import { createRng } from "../state/rng.ts";
import type { Rng } from "../state/rng.ts";
import { _pickAction } from "./random-play.ts";
import { ENGINE_VERSION } from "./version.ts";

/** A scripted player. It knows only what `play` gives it, so that the same seed plays the same game. */
export type Policy<G extends AnyGame> = Readonly<{
  id: string;
  /** Raise it when the policy chooses differently, so that older results are not compared with new ones. */
  version: number;
  /**
   * Start one game and return the function that plays it. Whatever the policy remembers belongs in
   * here, because games are played in any order. Draw only from `rng`.
   *
   * The returned function gives the actions of the next step, or null when it does not know how to go on.
   */
  play(rng: Rng, game: AnyGame): (state: StateOf<G>) => readonly ActionOf<G>[] | null;
}>;

/**
 * How one game went.
 *
 * - `"won"`, `"lost"` - What `ended` said.
 * - `"stuck"` - The policy had no move, threw, or in a turn-based game had every action refused.
 * - `"unreachable"` - `unreachable` showed that the start cannot be won. No policy played it.
 * - `"crash"` - A rule threw, or a `checked` game broke an invariant.
 * - `"out-of-budget"` - Still going after `maxSteps`. That can be a slow policy or one that walks in circles.
 */
export type Outcome = "won" | "lost" | "stuck" | "unreachable" | "crash" | "out-of-budget";

/** Which games to play and how to judge them. */
export type CorpusPlan<G extends AnyGame> = Readonly<{
  /** Every policy plays every seed once. */
  seeds: readonly number[];
  policies: readonly Policy<G>[];
  /** The step budget of one game. There is no time limit, because results would depend on the machine. */
  maxSteps: number;
  /** How the game of a seed starts. Default: `{ seed }`. */
  start?(seed: number): NewWorld<G>;
  /** Say when a game is over. */
  ended(state: StateOf<G>): "won" | "lost" | null;
  /** Look at a first state. Return why the game cannot be won from there, or null. Return a reason only if it is certain. */
  unreachable?(state: StateOf<G>): string | null;
  /**
   * Numbers to compare, such as damage taken, from all states of a game in order. Null means that a
   * number does not apply to this game. It is not called for `"unreachable"` and `"crash"`.
   */
  measure?(states: readonly StateOf<G>[]): Readonly<Record<string, number | null>>;
}>;

/** The game that one policy played on one seed. */
export type CorpusGame = Readonly<{
  seed: number;
  policy: string;
  outcome: Outcome;
  /** Why, for `"stuck"`, `"unreachable"` and `"crash"`. */
  reason?: string;
  /** Steps played. */
  steps: number;
  /** What `measure` returned. Empty for `"unreachable"` and `"crash"`. */
  measures: Readonly<Record<string, number | null>>;
  /** A hash of the last world. Missing if nothing was played. */
  hash?: string;
}>;

/** Every game of a corpus as plain data, for `JSON.stringify`. Sorted by policy and seed. */
export type CorpusReport = Readonly<{
  format: "arcane.corpus";
  /** Version of this format. */
  version: 1;
  game: Readonly<{ id: string; revision: number }>;
  engine: Readonly<{ version: string }>;
  policies: readonly Readonly<{ id: string; version: number }>[];
  maxSteps: number;
  /** How the game of each seed started. Every policy got the same start. */
  starts: readonly Readonly<{ seed: number; start: NewWorld<AnyGame> }>[];
  games: readonly CorpusGame[];
}>;

/** One game of a corpus, to look at or to keep. */
export type PlayedGame<G extends AnyGame> = Readonly<{
  outcome: Outcome;
  reason?: string;
  /** The game up to its last complete step. `replay` plays it. */
  recording: Recording<G>;
  /** The actions of the step that crashed. To save the crash, give `[...recording.ticks, crashedOn]` to `checkExample`. */
  crashedOn?: readonly ActionOf<G>[];
}>;

type Ending<G extends AnyGame> = Omit<PlayedGame<G>, "recording">;

const message = (error: unknown): string => error instanceof Error ? error.message : String(error);

/** Random legal actions: one per step in a turn-based game, otherwise up to two. */
export const randomLegal: Policy<any> = {
  id: "random-legal",
  version: 1,
  play: (rng, game) => (state): any => {
    const legal = legalActions(game, state);
    if (game.turnBased) return legal.length > 0 ? [_pickAction(rng, legal)] : null;
    return Array.from({ length: legal.length > 0 ? rng.int(0, 2) : 0 }, () => _pickAction(rng, legal));
  },
};

/** @internal Play one game to its end. `advance` is told about each step. */
export function _playGame<G extends AnyGame>(
  game: G, plan: Pick<CorpusPlan<G>, "ended" | "maxSteps">, policy: Policy<G>, first: World<StateOf<G>>, advance: (result: StepResult<G>) => void,
): Ending<G> {
  const stuck = (reason: string): Ending<G> => ({ outcome: "stuck", reason });
  let world = first;
  let choose: ReturnType<Policy<G>["play"]> | undefined;
  // A stream of its own. Sharing the game's would tie the choices to the dice.
  const rng = createRng(first.rng).fork();
  for (let steps = 0; ; steps++) {
    const outcome = plan.ended(world.state);
    if (outcome) return { outcome };
    if (steps === plan.maxSteps) return { outcome: "out-of-budget" };
    let actions: readonly ActionOf<G>[] | null;
    try {
      choose ??= policy.play(rng, game);
      actions = choose(world.state);
    } catch (error) {
      return stuck(`the policy threw: ${message(error)}`);
    }
    if (!actions) return stuck("the policy has no move");
    let result;
    try {
      result = step(game, world, actions);
    } catch (error) {
      return { outcome: "crash", reason: message(error), crashedOn: actions };
    }
    // Time stands still, so the policy would be asked the same question again.
    if (result.world === world) return stuck(result.rejected[0]?.reason ?? "the policy chose nothing in a turn-based game");
    world = result.world;
    advance(result);
  }
}

const startOf = <G extends AnyGame>(plan: CorpusPlan<G>, seed: number): NewWorld<G> =>
  plan.start?.(seed) ?? { seed } as NewWorld<G>;

function checkDistinct(name: string, values: readonly unknown[]): void {
  const twice = values.find((value, i) => values.indexOf(value) !== i);
  // A game that counts twice makes a sample look larger than it is.
  if (twice !== undefined) throw new Error(`${name} ${twice} is listed twice`);
  if (values.length === 0) throw new Error(`A corpus needs at least one ${name.toLowerCase()}`);
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Put a report in an order that does not depend on who played what first. */
function sorted(parts: Omit<CorpusReport, "format" | "version" | "engine">): CorpusReport {
  const { game, policies, maxSteps, starts, games } = parts;
  return {
    format: "arcane.corpus",
    version: 1,
    game,
    engine: { version: ENGINE_VERSION },
    policies: [...policies].sort((a, b) => byText(a.id, b.id)),
    maxSteps,
    starts: [...starts].sort((a, b) => a.seed - b.seed),
    games: [...games].sort((a, b) => byText(a.policy, b.policy) || a.seed - b.seed),
  };
}

/**
 * Play every policy on every seed and note how each game went. The rules are run by `step`, as in
 * the live game. The same plan gives the same report, whatever the order of its seeds. So a large
 * corpus can be split by seed, played in parallel and joined with {@link mergeCorpora}.
 *
 * @throws Error if a seed or a policy is listed twice, or if a function of the plan throws.
 *
 * @example
 * const report = playCorpus(skirmish, {
 *   seeds: [1, 2, 3, 4, 5, 6, 7, 8], policies: [randomLegal, headsOn], maxSteps: 200,
 *   ended: ({ hero, goblin }) => (goblin.hp <= 0 ? "won" : hero.hp <= 0 ? "lost" : null),
 *   measure: (states) => ({ damage: states[0].hero.hp - states.at(-1)!.hero.hp }),
 * });
 * console.log(corpusText(report));
 */
export function playCorpus<G extends AnyGame>(game: G, plan: CorpusPlan<G>): CorpusReport {
  const { seeds, policies, maxSteps } = plan;
  checkDistinct("Seed", seeds);
  checkDistinct("Policy", policies.map(({ id }) => id));
  if (!(Number.isInteger(maxSteps) && maxSteps > 0)) throw new Error(`maxSteps must be a whole number from 1, got ${maxSteps}`);

  function playSeed(seed: number, start: NewWorld<G>): CorpusGame[] {
    const unplayed = (outcome: Outcome, reason: string) =>
      policies.map(({ id }) => ({ seed, policy: id, outcome, reason, steps: 0, measures: {} }));
    let first: World<StateOf<G>>;
    try {
      first = createWorld(game, start);
    } catch (error) {
      return unplayed("crash", message(error));
    }
    const blocked = plan.unreachable?.(first.state) ?? null;
    if (blocked !== null) return unplayed("unreachable", blocked);
    return policies.map((policy) => {
      const states = [first.state];
      let last = first;
      const { outcome, reason } = _playGame(game, plan, policy, first, ({ world }) => {
        last = world;
        states.push(world.state);
      });
      return {
        seed, policy: policy.id, outcome, ...(reason === undefined ? {} : { reason }),
        steps: states.length - 1,
        measures: outcome === "crash" ? {} : plan.measure?.(states) ?? {},
        hash: _hashWorld(last),
      };
    });
  }

  const starts = seeds.map((seed) => ({ seed, start: startOf(plan, seed) }));
  return sorted({
    game: { id: game.id, revision: game.revision ?? 1 },
    policies: policies.map(({ id, version }) => ({ id, version })),
    maxSteps, starts,
    games: starts.flatMap(({ seed, start }) => playSeed(seed, start)),
  });
}

/**
 * Play one game of a corpus again and record it, for example an outlier that a comparison names.
 *
 * @example
 * const { recording } = recordGame(skirmish, plan, "heads-on", 7);
 * replay(skirmish, decodeRecording(encodeRecording(recording)));
 */
export function recordGame<G extends AnyGame>(game: G, plan: CorpusPlan<G>, policy: string, seed: number): PlayedGame<G> {
  const player = plan.policies.find(({ id }) => id === policy);
  if (!player) throw new Error(`No policy "${policy}". The plan has ${plan.policies.map(({ id }) => id).join(", ")}`);
  const recorder = createRecorder(game, startOf(plan, seed), { keep: "all" });
  const blocked = plan.unreachable?.(recorder.world.state) ?? null;
  const ending: Ending<G> = blocked !== null ? { outcome: "unreachable", reason: blocked }
    : _playGame(game, plan, player, recorder.world, recorder.record);
  return { ...ending, recording: recorder.recording() };
}

/** @internal What two reports must have in common to be joined or compared, or why they cannot be. */
export function _differentPlan(a: CorpusReport, b: CorpusReport): string | null {
  const text = ({ game, policies, maxSteps }: CorpusReport) => [
    `game ${game.id}`, `policies ${policies.map(({ id, version }) => `${id} v${version}`).join(", ")}`,
    `a budget of ${maxSteps} steps`,
  ];
  const theirs = text(b);
  const i = text(a).findIndex((part, i) => part !== theirs[i]);
  return i < 0 ? null : `one has ${text(a)[i]}, the other ${theirs[i]}`;
}

/**
 * Join reports about different seeds, such as those of several workers. The result is the report
 * that one call of {@link playCorpus} with all the seeds gives.
 *
 * @throws Error if the parts differ in more than their seeds, or share a seed.
 */
export function mergeCorpora(parts: readonly CorpusReport[]): CorpusReport {
  const [first, ...others] = parts;
  if (!first) throw new Error("There is nothing to merge");
  for (const other of others) {
    const problem = _differentPlan(first, other)
      ?? (first.game.revision !== other.game.revision ? "their revisions differ" : null)
      ?? (first.engine.version !== other.engine.version ? "their engine versions differ" : null);
    if (problem) throw new Error(`These corpora do not belong together: ${problem}`);
  }
  checkDistinct("Seed", parts.flatMap(({ starts }) => starts.map(({ seed }) => seed)));
  return sorted({ ...first, starts: parts.flatMap(({ starts }) => starts), games: parts.flatMap(({ games }) => games) });
}
