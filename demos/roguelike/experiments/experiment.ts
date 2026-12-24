import { DEFAULT_ENEMY_RULES, type EnemyRules } from "../roguelike.ts";

export type PolicyId = "random-legal" | "goal-seeking" | "break-away" | "loiter";
export type SeedSet = "baseline" | "tuning" | "heldOut";
type Registered = { id: string; version: number; statement: string };

/** The parts of a description that code reads. The JSON file is the full record. */
export type Experiment = {
  id: string;
  revision: string;
  encounter: { startDistances: number[]; minStairsDistance: number };
  parameters: Record<keyof EnemyRules, { baseline: number; permitted: number[] }>;
  control: { id: string; rules: EnemyRules };
  policies: Record<PolicyId, number>;
  seeds: Record<SeedSet, number[]>;
  budget: { maxAttempts: number; maxTurns: number; maxTrials: number; maxSeconds: number };
  hardChecks: Registered[];
  threat: { loiterHitShare: number; carelessDamageShare: number };
  preferences: { primary: { gapTiles: number; minEffect: number; minContactShare: number } };
};

type Fields = Record<string, unknown>;
const RULES = ["alertRadius", "restEvery"] as const;
const POLICIES = ["random-legal", "goal-seeking", "break-away", "loiter"] as const;
const SEED_SETS = ["baseline", "tuning", "heldOut"] as const;

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const fields = value as Fields;
    return `{${Object.keys(fields).sort().map(key => `${JSON.stringify(key)}:${canonical(fields[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/**
 * Content hash of a description, ignoring its `revision` field and key order.
 * FNV-1a (64 bit) catches edits. It does not protect against a deliberate collision.
 */
export function revisionOf(description: object): string {
  const { revision: _, ...content } = description as Fields;
  let hash = 0xcbf29ce484222325n;
  for (const char of canonical(content)) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(char.codePointAt(0)!)) * 0x100000001b3n);
  }
  return `fnv1a64-${hash.toString(16).padStart(16, "0")}`;
}

const fields = (value: unknown): Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Fields : {};
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const isPositive = (value: unknown): value is number => isCount(value) && value > 0;
const isShare = (value: unknown) => typeof value === "number" && value > 0 && value <= 1;

function parameterProblems(parameters: Fields): string[] {
  const problems: string[] = [];
  for (const name of Object.keys(parameters)) {
    if (!RULES.some(rule => rule === name)) problems.push(`parameters.${name} is not an enemy rule`);
  }
  for (const name of RULES) {
    const { baseline, permitted } = fields(parameters[name]);
    const values = list(permitted);
    if (!values.length || !values.every(isCount) || new Set(values).size !== values.length) {
      problems.push(`parameters.${name}.permitted must list distinct whole numbers, 0 or more`);
    }
    if (baseline !== DEFAULT_ENEMY_RULES[name]) {
      problems.push(`parameters.${name}.baseline is ${baseline}, the game uses ${DEFAULT_ENEMY_RULES[name]}`);
    }
    if (!values.includes(baseline)) problems.push(`parameters.${name}.baseline is not a permitted value`);
  }
  return problems;
}

function seedProblems(seeds: Fields): string[] {
  const problems: string[] = [];
  const owner = new Map<unknown, string>();
  for (const name of Object.keys(seeds)) {
    if (!SEED_SETS.some(set => set === name)) problems.push(`seeds.${name} is not a known set`);
  }
  for (const name of SEED_SETS) {
    const set = list(seeds[name]);
    if (!set.length) problems.push(`seeds.${name} is empty`);
    for (const seed of set) {
      const other = owner.get(seed);
      if (!isCount(seed) || seed > 0xffffffff) problems.push(`seeds.${name} has an invalid seed: ${seed}`);
      else if (other === name) problems.push(`seeds.${name} repeats seed ${seed}`);
      else if (other) problems.push(`seed ${seed} is in both ${other} and ${name}`);
      owner.set(seed, name);
    }
  }
  return problems;
}

/** Trials needed when every permitted attempt is used and one candidate reaches the held-out seeds. */
export function plannedTrials({ budget, policies, seeds }: Experiment): number {
  const tuningVariants = 2 + budget.maxAttempts; // the baseline and the control run too
  return (tuningVariants * seeds.tuning.length + 2 * seeds.heldOut.length) * Object.keys(policies).length;
}

/** Everything wrong with a description. `approved` is the revision a reviewer accepted. */
export function experimentProblems(value: unknown, approved: string): string[] {
  const input = fields(value);
  const problems: string[] = [];
  const actual = revisionOf(input);
  if (input.revision !== actual) problems.push(`revision is ${input.revision}, the content hashes to ${actual}`);
  if (input.revision !== approved) problems.push(`revision is ${input.revision}, the approved one is ${approved}`);
  if (typeof input.id !== "string" || !input.id) problems.push("id is missing");

  problems.push(...parameterProblems(fields(input.parameters)), ...seedProblems(fields(input.seeds)));

  const encounter = fields(input.encounter);
  const distances = list(encounter.startDistances);
  if (!distances.length || !distances.every(isPositive) || !isPositive(encounter.minStairsDistance)) {
    problems.push("encounter needs positive startDistances and minStairsDistance");
  }
  const control = fields(input.control);
  const controlRules = fields(control.rules);
  if (typeof control.id !== "string" || !RULES.every(name => isCount(controlRules[name]))) {
    problems.push("control needs an id and a whole number for each enemy rule");
  }
  const policies = fields(input.policies);
  if (Object.keys(policies).length !== POLICIES.length || !POLICIES.every(id => isPositive(policies[id]))) {
    problems.push(`policies must give a version for exactly ${POLICIES.join(", ")}`);
  }
  const hardChecks = list(input.hardChecks).map(fields);
  if (!hardChecks.length || new Set(hardChecks.map(check => check.id)).size !== hardChecks.length ||
      !hardChecks.every(check => typeof check.id === "string" && isPositive(check.version))) {
    problems.push("hardChecks must have distinct ids and a version each");
  }
  const threat = fields(input.threat);
  if (!isShare(threat.loiterHitShare) || !isShare(threat.carelessDamageShare)) {
    problems.push("threat shares must be above 0 and at most 1");
  }
  const primary = fields(fields(input.preferences).primary);
  if (!isPositive(primary.gapTiles) || !isShare(primary.minEffect) || !isShare(primary.minContactShare)) {
    problems.push("preferences.primary needs a positive gapTiles, and shares for minEffect and minContactShare");
  }
  const budget = fields(input.budget);
  if (!["maxAttempts", "maxTurns", "maxTrials", "maxSeconds"].every(name => isPositive(budget[name]))) {
    problems.push("budget limits must be positive whole numbers");
  }
  if (!problems.length) {
    const planned = plannedTrials(input as Experiment);
    if (planned > (budget.maxTrials as number)) {
      problems.push(`the plan needs ${planned} trials, budget.maxTrials is ${budget.maxTrials}`);
    }
  }
  return problems;
}

/** Return a description that matches the approved revision, or throw with every problem found. */
export function loadExperiment(value: unknown, approved: string): Experiment {
  const problems = experimentProblems(value, approved);
  if (problems.length) throw new Error(`Experiment rejected:\n- ${problems.join("\n- ")}`);
  return value as Experiment;
}

/** Why proposed rules may not be tried. Empty when they are a legal candidate. */
export function candidateProblems({ parameters }: Experiment, proposed: unknown): string[] {
  const rules = fields(proposed);
  const problems = Object.keys(rules)
    .filter(name => !RULES.some(rule => rule === name))
    .map(name => `${name} is not an experiment parameter`);
  for (const name of RULES) {
    const { permitted } = parameters[name];
    if (!list(permitted).includes(rules[name])) {
      problems.push(`${name} is ${rules[name]}, permitted values are ${permitted.join(", ")}`);
    }
  }
  if (RULES.every(name => rules[name] === parameters[name].baseline)) problems.push("the candidate equals the baseline");
  return problems;
}
