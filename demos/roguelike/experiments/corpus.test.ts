// The trials of the experiment and the engine's corpus runner share no loop. They must agree.
import { describe, it, assert } from "../../../runtime/testing/harness.ts";
import { defineGame } from "../../../runtime/sim/index.ts";
import { playCorpus } from "../../../runtime/testing/corpus.ts";
import type { Policy } from "../../../runtime/testing/corpus.ts";
import type { Rng } from "../../../runtime/state/index.ts";
import { DEFAULT_ENEMY_RULES, movePlayer, type Direction, type EnemyRules, type Level, type RoguelikeState } from "../roguelike.ts";
import { runCorpus } from "./evaluate.ts";
import { loadExperiment } from "./experiment.ts";
import description from "./skeleton-disengage.json" with { type: "json" };
import { policies, startState, steps } from "./trial.ts";

const registered = loadExperiment(description, description.revision);
const seeds = registered.seeds.baseline.slice(0, 4);
const experiment = { ...registered, seeds: { ...registered.seeds, baseline: seeds } };

const inContact = ({ player, entities: [skeleton], phase }: Level) =>
  phase === "playing" && skeleton.hp > 0 && steps(player.pos, skeleton.pos) <= 1;

const pursuit = (rules: EnemyRules) => defineGame({
  id: "pursuit",
  revision: 1,
  turnBased: true,
  setup(rng): Level {
    const { rng: _, ...level } = startState(experiment, rng as Rng);
    return level;
  },
  actions: {
    move: {
      description: "Move, hit or wait",
      args: { direction: ["up", "down", "left", "right", "wait"] },
      run: (level, { direction }) => movePlayer(level, direction, rules),
    },
  },
});

const players = Object.entries(policies).map(([id, { version, choose }]): Policy<ReturnType<typeof pursuit>> => ({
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

describe("The corpus runner on the baseline seeds of the experiment", () => {
  for (const [name, rules] of Object.entries({ baseline: DEFAULT_ENEMY_RULES, passive: experiment.control.rules })) {
    it(`gives the trials of the ${name} skeleton`, () => {
      const { games } = playCorpus(pursuit(rules), {
        seeds, policies: players, maxSteps: experiment.budget.maxTurns,
        ended: ({ phase }) => (phase === "playing" ? null : phase === "won" ? "won" : "lost"),
        measure: (states) => ({
          damage: states[0].player.hp - states.at(-1)!.player.hp,
          contact: states.findIndex((level, turn) => turn > 0 && inContact(level)),
        }),
      });
      const outcomes = { won: "won", dead: "lost", "turn-limit": "out-of-budget" };
      const row = (policy: string, seed: number, ...rest: unknown[]) => JSON.stringify([policy, seed, ...rest]);
      assert.deepEqual(
        games.map(({ policy, seed, outcome, steps, measures }) => row(policy, seed, outcome, steps, measures.damage, measures.contact)).sort(),
        runCorpus(experiment, "baseline", rules).map(({ policy, seed, outcome, turns, damage, contactTurn }) =>
          row(policy, seed, outcomes[outcome], turns, damage, contactTurn ?? -1)).sort(),
      );
      assert.equal(games.length, 16);
    });
  }
});
