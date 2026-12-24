import { describe, it, assert } from "../../../runtime/testing/harness.ts";
import { createRng } from "../../../runtime/state/index.ts";
import { STAIRS_DOWN, WALL } from "../dungeon.ts";
import { DEFAULT_ENEMY_RULES, type EnemyRules, type RoguelikeState } from "../roguelike.ts";
import description from "./skeleton-disengage.json" with { type: "json" };
import { hardChecks, minimumThreat, preferences, runCorpus } from "./evaluate.ts";
import { loadExperiment } from "./experiment.ts";
import { movementProblems, runTrial, startState, steps, witnessHolds } from "./trial.ts";

const registered = loadExperiment(description, description.revision);
// Eight baseline seeds keep the suite fast. scripts/measure-enemy-control.mjs plays all of them.
const experiment = { ...registered, seeds: { ...registered.seeds, baseline: registered.seeds.baseline.slice(0, 8) } };
const passive = experiment.control.rules;
const baselineTrials = runCorpus(experiment, "baseline", DEFAULT_ENEMY_RULES);
const passiveTrials = runCorpus(experiment, "baseline", passive);

const startDistance = (seed: number) => {
  const { player, entities } = startState(registered, createRng(seed));
  return steps(player.pos, entities[0].pos);
};

describe("Enemy experiment starts", () => {
  it("gives every seed in every set its own legal start", () => {
    const starts = new Set<string>();
    const seeds = Object.values(registered.seeds).flat();
    for (const seed of seeds) {
      const { player, entities: [skeleton], dungeon } = startState(registered, createRng(seed));
      for (const { pos } of [player, skeleton]) {
        const tile = dungeon.tiles[pos.y][pos.x];
        assert.ok(tile !== WALL && tile !== STAIRS_DOWN, `seed ${seed}`);
      }
      assert.ok(steps(player.pos, { x: 5, y: 4 }) >= 3, `seed ${seed}`);
      assert.ok(registered.encounter.startDistances.includes(steps(player.pos, skeleton.pos)), `seed ${seed}`);
      starts.add(JSON.stringify([player.pos, skeleton.pos]));
    }
    assert.equal(seeds.length, 256);
    assert.equal(starts.size, seeds.length);
  });
});

describe("Enemy experiment trials", () => {
  it("plays loitering as the rules predict", () => {
    // From d steps away the skeleton is adjacent after d - 1 turns, then hits for 4 until 20 HP are gone.
    const distances = new Set<number>();
    for (const trial of baselineTrials.filter(({ policy }) => policy === "loiter")) {
      const distance = startDistance(trial.seed);
      distances.add(distance);
      const expected = distance <= 6 ? ["dead", distance + 4, 20, distance - 1] : ["turn-limit", 60, 0, null];
      assert.deepEqual([trial.outcome, trial.turns, trial.damage, trial.contactTurn], expected, `seed ${trial.seed}`);
    }
    assert.ok(distances.has(7) && distances.size > 2);
  });

  it("repeats a trial exactly", () => {
    for (const trial of baselineTrials.slice(0, 4)) {
      assert.deepEqual(runTrial(experiment, trial.seed, trial.policy, DEFAULT_ENEMY_RULES), trial);
    }
  });

  it("reports a rule that keeps state outside the save", () => {
    let reads = 0;
    const leaky: EnemyRules = { get alertRadius() { return reads++ % 2 ? 0 : 6; }, restEvery: 0 };
    const seed = experiment.seeds.baseline.find(candidate => startDistance(candidate) <= 6)!;
    const { problems } = runTrial(experiment, seed, "loiter", leaky);
    assert.equal(problems[0].check, "save-roundtrip");
    assert.equal(problems[0].turn, 1);
  });
});

describe("Enemy experiment hard checks", () => {
  it("passes on the unchanged game", () => {
    const results = hardChecks(experiment, baselineTrials, DEFAULT_ENEMY_RULES);
    assert.deepEqual(results.map(({ id, verdict }) => [id, verdict]), [
      ["save-roundtrip", "pass"], ["legal-movement", "pass"], ["winning-witness", "pass"],
    ]);
    assert.equal(results[2].cases, 8);
  });

  it("is inconclusive without cases or for a check the code does not know", () => {
    for (const { verdict } of hardChecks(experiment, [], DEFAULT_ENEMY_RULES)) assert.equal(verdict, "inconclusive");
    const unknown = { ...experiment, hardChecks: [{ id: "no-such-check", version: 1, statement: "" }] };
    assert.equal(hardChecks(unknown, baselineTrials, DEFAULT_ENEMY_RULES)[0].verdict, "inconclusive");
  });

  it("fails when a seed loses its win or a witness no longer replays", () => {
    const [first] = experiment.seeds.baseline;
    const lost = baselineTrials.map(trial => trial.seed === first ? { ...trial, outcome: "dead" as const } : trial);
    assert.deepEqual(hardChecks(experiment, lost, DEFAULT_ENEMY_RULES)[2].failures, [`seed ${first} has no replayable win`]);
    const win = baselineTrials.find(trial => trial.outcome === "won")!;
    assert.ok(witnessHolds(experiment, win, DEFAULT_ENEMY_RULES));
    assert.ok(!witnessHolds(experiment, { ...win, inputs: win.inputs.slice(0, -1) }, DEFAULT_ENEMY_RULES));
  });

  it("reports illegal movement", () => {
    const before = startState(experiment, createRng(1001));
    const withSkeleton = (change: Partial<RoguelikeState["player"]>, from = before): RoguelikeState =>
      ({ ...from, entities: [{ ...from.entities[0], ...change }] });
    const { x, y } = before.entities[0].pos;
    assert.deepEqual(movementProblems(before, before), []);
    assert.ok(movementProblems(before, withSkeleton({ pos: { x: x > 5 ? x - 2 : x + 2, y } }))[0].includes("moved 2 tiles"));
    const inWall = withSkeleton({ pos: { x: 0, y: 1 } });
    assert.deepEqual(movementProblems(inWall, inWall), ["enemy_0 is not on a walkable tile at (0,1)"]);
    const stacked = withSkeleton({ pos: before.player.pos });
    assert.equal(movementProblems(stacked, stacked).length, 1);
    const dead = withSkeleton({ pos: { x: 5, y: 3 }, hp: 0 });
    assert.deepEqual(movementProblems(dead, withSkeleton({ pos: { x: 5, y: 2 }, hp: 0 })), ["enemy_0 moved while dead"]);
  });
});

describe("Enemy experiment negative control", () => {
  it("beats the baseline on every naive metric and passes the hard checks", () => {
    const before = preferences(experiment, baselineTrials);
    const now = preferences(experiment, passiveTrials);
    assert.ok(now.turnsToContact > before.turnsToContact);
    assert.ok(now.escapeShare > before.escapeShare);
    assert.equal(now.damage, 0);
    assert.ok(before.damage > 0);
    assert.equal(now.disengageShare, 1);
    assert.equal(before.disengageShare, 0);
    for (const { verdict } of hardChecks(experiment, passiveTrials, passive)) assert.equal(verdict, "pass");
  });

  it("is rejected by minimum threat, which the baseline passes", () => {
    assert.deepEqual(minimumThreat(experiment, baselineTrials, passiveTrials), {
      verdict: "fail", loiterHitShare: 0, carelessDamageShare: 0,
    });
    assert.equal(minimumThreat(experiment, baselineTrials, baselineTrials).verdict, "pass");
  });

  it("needs both threat shares", () => {
    // Drop the damage of one kind of play at a time.
    const harmless = (policy: string) =>
      baselineTrials.map(trial => (trial.policy === "loiter") === (policy === "loiter") ? { ...trial, damage: 0 } : trial);
    assert.equal(minimumThreat(experiment, baselineTrials, harmless("loiter")).verdict, "fail");
    assert.equal(minimumThreat(experiment, baselineTrials, harmless("careless")).verdict, "fail");
  });

  it("is inconclusive when the baseline has no threat to keep", () => {
    assert.equal(minimumThreat(experiment, passiveTrials, passiveTrials).verdict, "inconclusive");
  });
});
