/** What to show of a finished run: the games that stand for the rest, and numbers that explain the scores. */
import { recordGame } from "../../../../runtime/testing/corpus.ts";
import type { CorpusPlan, PlayedGame } from "../../../../runtime/testing/corpus.ts";
import type { EnemyRules, Level } from "../../roguelike.ts";
import type { Experiment, PolicyId } from "../experiment.ts";
import { steps } from "../trial.ts";
import type { Log, Run } from "./harness.ts";
import { corpusPlan, inContact, pursuitWith } from "./pursuit.ts";
import type { Pursuit } from "./pursuit.ts";

/** Turns from the first contact until the hero is the registered gap away, or null if that never happens. */
export function turnsToGetAway(states: readonly Level[], gapTiles: number): number | null {
  const contact = states.findIndex((level, turn) => turn > 0 && inContact(level));
  const away = states.findIndex(({ player, entities: [skeleton], phase }, turn) =>
    contact >= 0 && turn > contact && phase === "playing" && skeleton.hp > 0 && steps(player.pos, skeleton.pos) >= gapTiles);
  return away < 0 ? null : away - contact;
}

/**
 * Numbers beside the registered ones. They were chosen after the results were seen, so they explain and decide nothing.
 */
export const explainingPlan = (experiment: Experiment, seeds: readonly number[]): CorpusPlan<Pursuit> => ({
  ...corpusPlan(experiment, seeds),
  measure: (states) => {
    const [first, last] = [states[0], states.at(-1)!];
    return {
      damage: first.player.hp - last.player.hp,
      killed: Number(last.entities[0].hp <= 0),
      escaped: Number(last.phase === "won" && last.entities[0].hp > 0),
      turnsToGetAway: turnsToGetAway(states, experiment.preferences.primary.gapTiles),
    };
  },
});

export type Example = Readonly<{ kind: "win" | "loss" | "strange"; seed: number; policy: PolicyId }>;

/** The rule in README.md, which was fixed before any result: a win, a loss and a strange game of `mine`. */
export function examplesOf(mine: Run, other: Run): Example[] {
  const games = ({ seeds }: Run) => seeds.flatMap(({ seed, rows }) => rows.map(([policy, outcome, , damage]) => ({ seed, policy, outcome, damage })));
  const own = games(mine);
  const win = own.find(({ policy, outcome }) => policy === "goal-seeking" && outcome === "won");
  const loss = own.find(({ policy, outcome }) => policy === "random-legal" && outcome === "dead");
  const theirs = games(other);
  const worse = own.map((game, i) => ({ ...game, extra: game.damage - theirs[i].damage })).filter(({ policy }) => policy !== "loiter");
  const strange = worse.reduce((most, game) => game.extra > most.extra ? game : most);
  return ([["win", win], ["loss", loss], ["strange", strange]] as const)
    .flatMap(([kind, game]) => game ? [{ kind, seed: game.seed, policy: game.policy }] : []);
}

/** The two runs that the report is about: the choice and the original on the same seeds, held-out ones if there are any. */
export function reportedRuns({ runs, choice }: Log): readonly [baseline: Run, chosen: Run] {
  if (!choice?.id) throw new Error("No candidate was chosen, so there is nothing to compare");
  const done = runs.filter(({ status }) => status === "finished");
  const set = done.some((run) => run.id === choice.id && run.set === "heldOut") ? "heldOut" : "tuning";
  const find = (id: string) => done.find((run) => run.id === id && run.set === set)!;
  return [find("baseline"), find(choice.id)];
}

export const playAgain = (experiment: Experiment, rules: EnemyRules, { seed, policy }: Pick<Example, "seed" | "policy">): PlayedGame<Pursuit> =>
  recordGame(pursuitWith(experiment, rules), corpusPlan(experiment, [seed]), policy, seed);
