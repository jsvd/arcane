import type { EnemyRules } from "../roguelike.ts";
import type { Experiment, PolicyId, SeedSet } from "./experiment.ts";
import { policies, runTrial, witnessHolds, type Trial } from "./trial.ts";

export type Verdict = "pass" | "fail" | "inconclusive";
export type CheckResult = { id: string; version: number; verdict: Verdict; cases: number; failures: string[] };

const CARELESS: PolicyId[] = ["random-legal", "goal-seeking"];

export function runCorpus(experiment: Experiment, set: SeedSet, rules: EnemyRules): Trial[] {
  const ids = Object.keys(policies) as PolicyId[];
  return experiment.seeds[set].flatMap(seed => ids.map(policy => runTrial(experiment, seed, policy, rules)));
}

/** The registered hard checks. A check without applicable cases is inconclusive, never a pass. */
export function hardChecks(experiment: Experiment, trials: Trial[], rules: EnemyRules): CheckResult[] {
  return experiment.hardChecks.map(({ id, version }) => {
    let cases = 0;
    let failures: string[] = [];
    if (id === "winning-witness") {
      const seeds = [...new Set(trials.map(trial => trial.seed))];
      cases = seeds.length;
      failures = seeds
        .filter(seed => !trials.some(trial =>
          trial.seed === seed && trial.outcome === "won" && witnessHolds(experiment, trial, rules)))
        .map(seed => `seed ${seed} has no replayable win`);
    } else if (id === "save-roundtrip" || id === "legal-movement") {
      cases = trials.reduce((sum, trial) => sum + trial.turns, 0);
      failures = trials.flatMap(({ seed, policy, problems }) => problems
        .filter(problem => problem.check === id)
        .map(({ turn, detail }) => `seed ${seed}, ${policy}, turn ${turn}: ${detail}`));
    }
    return { id, version, cases, failures, verdict: failures.length ? "fail" : cases ? "pass" : "inconclusive" };
  });
}

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const only = (trials: Trial[], ids: PolicyId[]) => trials.filter(trial => ids.includes(trial.policy));

/** Proxy metrics. The first three are naive: a skeleton that never acts gets the best score on each. */
export function preferences(experiment: Experiment, trials: Trial[]) {
  const careless = only(trials, CARELESS);
  const contacted = only(trials, ["break-away"]).filter(trial => trial.contactTurn !== null);
  return {
    trials: careless.length,
    /** A trial without contact counts as the turn limit. */
    turnsToContact: mean(careless.map(trial => trial.contactTurn ?? experiment.budget.maxTurns)),
    escapeShare: mean(careless.map(trial => Number(trial.outcome === "won" && trial.skeletonAlive))),
    damage: mean(careless.map(trial => trial.damage)),
    breakAwayContacts: contacted.length,
    disengageShare: contacted.length ? mean(contacted.map(trial => Number(trial.disengaged))) : null,
  };
}

/** Compare the danger a candidate keeps with the baseline on the same seeds. */
export function minimumThreat({ threat }: Experiment, baseline: Trial[], candidate: Trial[]) {
  const hitSeeds = (trials: Trial[]) =>
    new Set(only(trials, ["loiter"]).filter(trial => trial.damage > 0).map(trial => trial.seed));
  const damage = (trials: Trial[]) => only(trials, CARELESS).reduce((sum, trial) => sum + trial.damage, 0);
  const before = hitSeeds(baseline), now = hitSeeds(candidate);
  if (!before.size || !damage(baseline)) {
    return { verdict: "inconclusive" as Verdict, loiterHitShare: null, carelessDamageShare: null };
  }
  const loiterHitShare = [...before].filter(seed => now.has(seed)).length / before.size;
  const carelessDamageShare = damage(candidate) / damage(baseline);
  const enough = loiterHitShare >= threat.loiterHitShare && carelessDamageShare >= threat.carelessDamageShare;
  return { verdict: (enough ? "pass" : "fail") as Verdict, loiterHitShare, carelessDamageShare };
}
