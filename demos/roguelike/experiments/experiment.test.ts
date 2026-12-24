import { describe, it, assert } from "../../../runtime/testing/harness.ts";
import description from "./skeleton-disengage.json" with { type: "json" };
import { candidateProblems, experimentProblems, loadExperiment, plannedTrials, revisionOf } from "./experiment.ts";
import { policies } from "./trial.ts";

// The reviewed revision. Update it only in a change that is about the experiment.
const APPROVED = "fnv1a64-5239ca7d3d86d97f";

type Description = typeof description;

/** Edit a copy, then approve its new revision, so that only the content can be wrong. */
function problemsAfter(edit: (copy: Description) => void): string[] {
  const copy = JSON.parse(JSON.stringify(description)) as Description;
  edit(copy);
  copy.revision = revisionOf(copy);
  return experimentProblems(copy, copy.revision);
}

describe("Enemy experiment description", () => {
  it("loads at the approved revision", () => {
    assert.equal(loadExperiment(description, APPROVED).id, "skeleton-disengage");
  });

  it("hashes content with FNV-1a and ignores key order and the revision field", () => {
    // `{}` from a separate script using the published 64-bit offset basis and prime.
    assert.equal(revisionOf({}), "fnv1a64-08f44b07b5901a25");
    assert.equal(revisionOf({ a: 1, b: [2, 3] }), revisionOf({ b: [2, 3], revision: "x", a: 1 }));
    assert.notEqual(revisionOf({ b: [2, 3] }), revisionOf({ b: [3, 2] }));
  });

  it("rejects an edit that keeps the old revision", () => {
    const edited = { ...description, threat: { ...description.threat, loiterHitShare: 0.1 } };
    const problems = experimentProblems(edited, APPROVED);
    assert.equal(problems.length, 1);
    assert.ok(problems[0].includes("the content hashes to"));
  });

  it("rejects an edit that updates its own revision without approval", () => {
    const edited = { ...description, threat: { ...description.threat, loiterHitShare: 0.1 } };
    edited.revision = revisionOf(edited);
    assert.deepEqual(experimentProblems(edited, APPROVED), [
      `revision is ${edited.revision}, the approved one is ${APPROVED}`,
    ]);
    assert.throws(() => loadExperiment(edited, APPROVED));
  });

  it("rejects duplicate, overlapping, invalid and empty seed sets", () => {
    assert.deepEqual(problemsAfter(copy => copy.seeds.tuning[1] = 2001), ["seeds.tuning repeats seed 2001"]);
    assert.deepEqual(problemsAfter(copy => copy.seeds.heldOut[0] = 2001), ["seed 2001 is in both tuning and heldOut"]);
    assert.deepEqual(problemsAfter(copy => copy.seeds.tuning[0] = 1001), ["seed 1001 is in both baseline and tuning"]);
    assert.deepEqual(problemsAfter(copy => copy.seeds.tuning[0] = 1.5), ["seeds.tuning has an invalid seed: 1.5"]);
    assert.deepEqual(problemsAfter(copy => copy.seeds.heldOut = []), ["seeds.heldOut is empty"]);
  });

  it("rejects parameters that are unknown, malformed or out of step with the game", () => {
    assert.deepEqual(problemsAfter(copy => copy.parameters.alertRadius.baseline = 5), [
      "parameters.alertRadius.baseline is 5, the game uses 6",
    ]);
    assert.deepEqual(problemsAfter(copy => copy.parameters.alertRadius.permitted = [4, 5]), [
      "parameters.alertRadius.baseline is not a permitted value",
    ]);
    for (const permitted of [[0, -1], [0, 1.5], [0, 2, 2]]) {
      assert.deepEqual(problemsAfter(copy => copy.parameters.restEvery.permitted = permitted), [
        "parameters.restEvery.permitted must list distinct whole numbers, 0 or more",
      ]);
    }
    assert.deepEqual(problemsAfter(copy => Object.assign(copy.parameters, { damage: {} })), [
      "parameters.damage is not an enemy rule",
    ]);
  });

  it("rejects missing checks, thresholds, policies and limits", () => {
    assert.equal(problemsAfter(copy => copy.hardChecks = []).length, 1);
    assert.equal(problemsAfter(copy => copy.hardChecks[1].id = copy.hardChecks[0].id).length, 1);
    assert.equal(problemsAfter(copy => copy.threat.carelessDamageShare = 0).length, 1);
    assert.equal(problemsAfter(copy => copy.preferences.primary.minEffect = 0).length, 1);
    assert.equal(problemsAfter(copy => copy.policies.loiter = 0).length, 1);
    assert.equal(problemsAfter(copy => copy.budget.maxSeconds = 0).length, 1);
    assert.ok(experimentProblems(null, APPROVED).length > 0);
    assert.ok(experimentProblems({ seeds: 3, parameters: [], hardChecks: [null] }, APPROVED).length > 0);
  });

  it("rejects a plan that does not fit the trial budget", () => {
    // Baseline, control and 6 attempts on 64 seeds, then 2 variants on 128 seeds, with 4 policies.
    assert.equal(plannedTrials(loadExperiment(description, APPROVED)), (8 * 64 + 2 * 128) * 4);
    assert.deepEqual(problemsAfter(copy => copy.budget.maxAttempts = 7), [
      "the plan needs 3328 trials, budget.maxTrials is 3072",
    ]);
  });

  it("uses the policy versions in the code", () => {
    const versions = Object.fromEntries(Object.entries(policies).map(([id, { version }]) => [id, version]));
    assert.deepEqual(description.policies, versions);
  });
});

describe("Enemy experiment candidates", () => {
  const experiment = loadExperiment(description, APPROVED);

  it("accepts permitted values", () => {
    assert.deepEqual(candidateProblems(experiment, { alertRadius: 4, restEvery: 0 }), []);
    assert.deepEqual(candidateProblems(experiment, { alertRadius: 6, restEvery: 2 }), []);
  });

  it("rejects out-of-range, fractional, missing and extra parameters", () => {
    for (const alertRadius of [3, 7, 4.5, NaN, Infinity, "5", undefined]) {
      assert.deepEqual(candidateProblems(experiment, { alertRadius, restEvery: 2 }), [
        `alertRadius is ${alertRadius}, permitted values are 4, 5, 6`,
      ]);
    }
    assert.equal(candidateProblems(experiment, { alertRadius: 5, restEvery: 1 }).length, 1);
    assert.deepEqual(candidateProblems(experiment, { alertRadius: 5, restEvery: 2, attack: 1 }), [
      "attack is not an experiment parameter",
    ]);
    assert.equal(candidateProblems(experiment, null).length, 2);
  });

  it("rejects the baseline and the control as candidates", () => {
    assert.deepEqual(candidateProblems(experiment, { alertRadius: 6, restEvery: 0 }), [
      "the candidate equals the baseline",
    ]);
    assert.equal(candidateProblems(experiment, experiment.control.rules).length, 1);
  });
});
