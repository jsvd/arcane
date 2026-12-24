// Node 24. Measure the baseline skeleton and the passive control of the enemy experiment.
// Run from the repository root: node scripts/measure-enemy-control.mjs
// It plays the baseline seeds only. The tuning and held-out seeds stay unplayed until #54.
import assert from "node:assert/strict";
import description from "../demos/roguelike/experiments/skeleton-disengage.json" with { type: "json" };
import { loadExperiment } from "../demos/roguelike/experiments/experiment.ts";
import { hardChecks, minimumThreat, preferences, runCorpus } from "../demos/roguelike/experiments/evaluate.ts";
import { DEFAULT_ENEMY_RULES } from "../demos/roguelike/roguelike.ts";

// The recorded measurements, also in demos/roguelike/experiments/README.md. A difference means that
// the game, a policy or the seeds changed, so the experiment must not start from this record.
const recorded = {
  "baseline": {
    trials: 128, turnsToContact: 11.7890625, escapeShare: 0.2890625, damage: 7.1875,
    breakAwayContacts: 64, disengageShare: 0,
  },
  "passive-skeleton": {
    trials: 128, turnsToContact: 43.3671875, escapeShare: 0.65625, damage: 0,
    breakAwayContacts: 59, disengageShare: 1,
  },
};

const experiment = loadExperiment(description, description.revision);
const start = performance.now();
const baseline = runCorpus(experiment, "baseline", DEFAULT_ENEMY_RULES);
const passive = runCorpus(experiment, "baseline", experiment.control.rules);

for (const [name, rules, trials] of [
  ["baseline", DEFAULT_ENEMY_RULES, baseline],
  [experiment.control.id, experiment.control.rules, passive],
]) {
  const outcomes = {};
  for (const { policy, outcome } of trials) {
    outcomes[policy] ??= { won: 0, dead: 0, "turn-limit": 0 };
    outcomes[policy][outcome]++;
  }
  const measured = preferences(experiment, trials);
  const threat = minimumThreat(experiment, baseline, trials);
  const checks = hardChecks(experiment, trials, rules);
  console.log(JSON.stringify({
    name, revision: experiment.revision, rules, outcomes, preferences: measured, threat, hardChecks: checks,
  }, null, 2));
  assert.deepEqual(measured, recorded[name]);
  assert.equal(threat.verdict, name === "baseline" ? "pass" : "fail");
  assert.ok(checks.every(({ verdict }) => verdict === "pass"));
}
console.log(`${baseline.length + passive.length} trials, ${((performance.now() - start) / 1000).toFixed(1)} s`);
