import { describe, it, assert } from "../../../../runtime/testing/harness.ts";
import { createRecorder, replay, step } from "../../../../runtime/sim/index.ts";
import { playCorpus } from "../../../../runtime/testing/corpus.ts";
import { DEFAULT_ENEMY_RULES } from "../../roguelike.ts";
import description from "../skeleton-disengage.json" with { type: "json" };
import { loadExperiment } from "../experiment.ts";
import { playSeed } from "./harness.ts";
import { corpusPlan, pursuitWith } from "./pursuit.ts";

const brief = loadExperiment(description, description.revision);
const usual = pursuitWith(brief, DEFAULT_ENEMY_RULES);

describe("The room as a game for step", () => {
  it("plays the trials of the experiment", () => {
    const seeds = brief.seeds.baseline.slice(0, 2);
    const experiment = { ...brief, seeds: { ...brief.seeds, tuning: seeds } };
    const outcomes = { won: "won", dead: "lost", "turn-limit": "out-of-budget" };
    for (const rules of [DEFAULT_ENEMY_RULES, brief.control.rules]) {
      const { games } = playCorpus(pursuitWith(brief, rules), corpusPlan(brief, seeds));
      const trials = seeds.flatMap((seed) => playSeed(experiment, "tuning", seed, rules));
      assert.deepEqual(
        games.map(({ policy, seed, outcome, steps, measures }) => `${policy} ${seed} ${outcome} ${steps} ${measures.damage}`).sort(),
        trials.map(({ policy, seed, outcome, turns, damage }) => `${policy} ${seed} ${outcomes[outcome]} ${turns} ${damage}`).sort(),
      );
      assert.equal(games.length, 8);
    }
  });

  it("refuses walls without using a turn, and recordings of other rules", () => {
    const recorder = createRecorder(usual, { seed: brief.seeds.baseline[0] });
    let refused = 0;
    for (let i = 0; i < 12; i++) {
      const { world } = recorder;
      const result = step(usual, world, [{ type: "move", direction: "left" }]);
      if (result.rejected.length) {
        assert.equal(result.world, world);
        assert.equal(result.rejected[0].reason, "A wall is in the way");
        refused++;
      }
      recorder.record(result);
    }
    assert.ok(refused > 0);
    assert.throws(() => replay(pursuitWith(brief, brief.control.rules), recorder.recording()));
  });
});
