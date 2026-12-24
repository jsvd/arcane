/**
 * The room of the experiment as a game for `step`, with the rules of the skeleton as a parameter. The engine's
 * tools play it: the corpus runner, branches, recordings and the playtest. The verdicts come from ../trial.ts.
 */
import { checked, defineGame } from "../../../../runtime/sim/index.ts";
import type { Rng } from "../../../../runtime/state/index.ts";
import type { CorpusPlan, Policy } from "../../../../runtime/testing/corpus.ts";
import { movePlayer, type Direction, type EnemyRules, type Level, type RoguelikeState } from "../../roguelike.ts";
import type { Experiment } from "../experiment.ts";
import { movementProblems, policies, startState, steps } from "../trial.ts";

/** The skeleton lives and stands next to the hero, and the game goes on. */
export const inContact = ({ player, entities: [skeleton], phase }: Level): boolean =>
  phase === "playing" && skeleton.hp > 0 && steps(player.pos, skeleton.pos) <= 1;

/** What the room takes from the brief. */
export type Room = Pick<Experiment, "encounter">;

/** The room with one set of rules. A seed gives the same start as a trial of the experiment. */
export function pursuitWith(room: Room, rules: EnemyRules) {
  return checked(defineGame({
    id: "pursuit",
    // One revision for each set of rules, so that a recording of one is refused by the others
    revision: 1 + rules.alertRadius * 10 + rules.restEvery,
    turnBased: true,
    setup(rng): Level {
      const { rng: _, ...level } = startState(room as Experiment, rng as Rng);
      return level;
    },
    actions: {
      move: {
        description: "Move, hit the skeleton there, or wait",
        args: { direction: ["up", "down", "left", "right", "wait"] },
        available(level, { direction }) {
          if (level.phase !== "playing") return "The game is over";
          return movePlayer(level, direction, rules) !== level || "A wall is in the way";
        },
        run: (level, { direction }) => movePlayer(level, direction, rules),
      },
    },
    invariants: [{
      id: "legal-movement",
      revision: 1,
      description: "The living move at most one step, onto a free walkable tile. The dead stay",
      step: ({ before, after }) => movementProblems(before as RoguelikeState, after as RoguelikeState)[0] ?? true,
    }],
  }));
}
export type Pursuit = ReturnType<typeof pursuitWith>;

export const ended = ({ phase }: Level): "won" | "lost" | null => phase === "playing" ? null : phase === "won" ? "won" : "lost";

/** The registered policies for the engine's corpus runner. */
export const players = Object.entries(policies).map(([id, { version, choose }]): Policy<Pursuit> => ({
  id, version,
  play(rng) {
    let contacted = false;
    return (level) => {
      contacted ||= level.turn > 0 && inContact(level);
      const direction: Direction = choose(level as RoguelikeState, contacted, rng);
      return [{ type: "move", direction }];
    };
  },
}));

/** The same trials as `runTrial`, for `playCorpus` and `recordGame`. */
export const corpusPlan = (experiment: Experiment, seeds: readonly number[]): CorpusPlan<Pursuit> => ({
  seeds, policies: players, maxSteps: experiment.budget.maxTurns, ended,
  measure: (states) => ({ damage: states[0].player.hp - states.at(-1)!.player.hp }),
});
