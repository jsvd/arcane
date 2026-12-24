import { _changesBetween, _fieldPath, _hashWorld } from "../sim/compare.ts";
import type { ActionOf, AnyGame, StateOf, StepResult, World } from "../sim/types.ts";
import { createRecorder, decodeRecording, encodeRecording, replay } from "../sim/recording.ts";
import type { Recorder, Recording } from "../sim/recording.ts";
import { fork, seek } from "../sim/seek.ts";
import { step } from "../sim/step.ts";
import { explainChange } from "../sim/trace.ts";
import type { Explanation } from "../sim/trace.ts";
import { _errorMessage } from "../sim/values.ts";
import { _playGame } from "./corpus.ts";
import type { Outcome, Policy } from "./corpus.ts";
import { checkExample } from "./random-play.ts";
import type { VerificationReport } from "./report.ts";
import { ENGINE_VERSION } from "./version.ts";

/** Numbers and names that a set of rules is made from, as plain JSON. */
export type RuleOptions = Readonly<Record<string, unknown>>;

/** The rules of one branch. */
export type BranchRules<G extends AnyGame> = Readonly<{
  /** Name of the branch. The other one needs another name. */
  name: string;
  /**
   * The game with these rules. Give rules that play differently another `id` or `revision`, so that a
   * recording of one is refused by the other.
   */
  game: G;
  /** What the game was made from. A manifest keeps them, so that another process can make it again. */
  options?: RuleOptions;
}>;

/** The same actions for both branches, whatever happens. */
export type FixedInputs<G extends AnyGame> = Readonly<{
  /** The actions of each tick. */
  inputs: readonly (readonly ActionOf<G>[])[];
  /**
   * What a branch does when its rules refuse an action. Default: `"stop"`.
   *
   * - `"stop"` - It ends before that tick.
   * - `"skip"` - The action is left out, and the next ones still run.
   * - A policy - It ends before that tick, and the policy plays on from there.
   */
  refused?: "stop" | "skip" | Policy<G>;
}>;

/** What to compare. */
export type BranchPlan<G extends AnyGame> = Readonly<{
  /** The tick of the parent where both branches start. */
  tick: number;
  branches: readonly [BranchRules<G>, BranchRules<G>];
  /** The same inputs for both, or a policy that looks at the state of its own branch and may act differently. */
  play: FixedInputs<G> | Readonly<{ policy: Policy<G> }>;
  /** Steps that a policy may play. Default: 200. */
  maxSteps?: number;
  /** Say when a game is over. A policy stops there. Fixed inputs go on, and the rules refuse them or not. */
  ended?(state: StateOf<G>): "won" | "lost" | null;
  /** The field to explain at the first difference, such as `state.hero.hp`. Default: the first one that differs. */
  field?: string;
}>;

/** A fixed input that the rules of a branch did not allow. */
export type RefusedInput<G extends AnyGame = AnyGame> = Readonly<{
  /** The tick it was meant for. */
  tick: number;
  action: ActionOf<G>;
  reason: string;
  /** What the plan said to do: `"stop"`, `"skip"` or the policy that played on, such as `"cautious v1"`. */
  then: string;
}>;

/** How one branch went. */
export type PlayedBranch<G extends AnyGame = AnyGame> = Readonly<{
  name: string;
  options: RuleOptions;
  /** From the shared tick to the end of the branch. It names the rules, and `replay` plays it with them. */
  recording: Recording<G>;
  refused: readonly RefusedInput<G>[];
  /** As in a corpus. `"stopped"`: at a refused input. `"played"`: every input was used, and the game goes on. */
  outcome: Outcome | "stopped" | "played";
  /** Why, for `"stuck"`, `"stopped"` and `"crash"`. */
  reason?: string;
  /** Every invariant, checked after each step of the branch. */
  contracts: VerificationReport;
}>;

/** The first tick after which the two branches are not in the same world. */
export type BranchDifference = Readonly<{
  tick: number;
  /** Each field that differs, with its value in the first branch and in the second. Empty when one branch had already ended. */
  fields: readonly Readonly<{ path: string; values: readonly [unknown, unknown] }>[];
  /** The name of a branch that ended before this tick while the other went on, or null. */
  ended: string | null;
}>;

/** Two branches from one world, side by side. Plain data. */
export type BranchComparison<G extends AnyGame = AnyGame> = Readonly<{
  /** The shared start, with a hash of its world. */
  from: Readonly<{ tick: number; world: string }>;
  /** `"fixed"`: both got the same inputs. `"policy"`: each one was played by the policy, which may choose differently. */
  play: Readonly<{ kind: "fixed"; ticks: number; refused: string } | { kind: "policy"; policy: string }>;
  branches: readonly [PlayedBranch<G>, PlayedBranch<G>];
  /** Null when both played the same to the end. */
  first: BranchDifference | null;
  /** Why the field has its value in each branch at the first difference, or null where that cannot be told. */
  explanations: readonly [Explanation | null, Explanation | null];
  /** Ticks with other actions. Null: that branch did not play this tick. */
  changedActions: readonly Readonly<{ tick: number; actions: readonly [readonly unknown[] | null, readonly unknown[] | null] }>[];
  /**
   * The first branch played a second time and compared with itself. Not null: the same rules do not play the same
   * twice, so the differences above may not come from the rules.
   */
  control: BranchDifference | null;
}>;

type Worlds = readonly World<unknown>[];
type Ending = Pick<PlayedBranch, "outcome" | "reason">;
type Played<G extends AnyGame> = Readonly<{ branch: PlayedBranch<G>; worlds: Worlds }>;

const policyName = ({ id, version }: Readonly<{ id: string; version: number }>): string => `${id} v${version}`;

const pathOf = (path: string, owner: object, key: string): string =>
  Array.isArray(owner) && key !== "length" ? `${path}[${key}]` : _fieldPath(path, key);


/** Compare two runs from the same world, tick by tick. A hash decides, and the fields are looked up where it differs. */
function firstDifference(names: readonly [string, string], [a, b]: readonly [Worlds, Worlds]): BranchDifference | null {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const { tick } = a[i] ?? b[i];
    if (!a[i] || !b[i]) return { tick, fields: [], ended: names[a[i] ? 1 : 0] };
    if (_hashWorld(a[i]) === _hashWorld(b[i])) continue;
    const fields: { path: string; values: [unknown, unknown] }[] = [];
    for (const part of ["state", "rng"] as const) {
      _changesBetween(a[i][part], b[i][part], part, pathOf, (path, one, other) => { fields.push({ path, values: [one, other] }); });
    }
    return { tick, fields, ended: null };
  }
  return null;
}

function playBranch<G extends AnyGame>(parent: G, from: Recording<G>, plan: BranchPlan<G>, { name, game, options = {} }: BranchRules<G>): Played<G> {
  const { play, maxSteps = 200, ended = () => null } = plan;
  const recorder = createRecorder(game, fork(parent, from, plan.tick, name), { keep: "all" });
  const { start } = recorder.recording();
  const worlds: World<unknown>[] = [recorder.world];
  /** Every step of the branch, with the actions it skipped, and one that threw. For the invariants. */
  const tried: (readonly ActionOf<G>[])[] = [];
  const refused: RefusedInput<G>[] = [];

  function advance(result: StepResult<G>): void {
    if (result.world === recorder.world) return; // Nothing ran in a turn-based game, so no time passed
    recorder.record(result);
    worlds.push(result.world);
  }

  function playPolicy(policy: Policy<G>): Ending {
    const { outcome, reason, crashedOn } = _playGame(game, { ended, maxSteps }, policy, recorder.world, (result) => {
      tried.push([...result.applied, ...result.rejected.map(({ action }) => action)]);
      advance(result);
    });
    if (crashedOn) tried.push(crashedOn);
    return { outcome, ...(reason === undefined ? {} : { reason }) };
  }

  function playInputs({ inputs, refused: then = "stop" }: FixedInputs<G>): Ending {
    for (const actions of inputs) {
      tried.push(actions);
      let result: StepResult<G>;
      try {
        result = step(game, recorder.world, actions);
      } catch (error) {
        return { outcome: "crash", reason: _errorMessage(error) };
      }
      const what = typeof then === "string" ? then : policyName(then);
      refused.push(...result.rejected.map(({ action, reason }) => ({ tick: recorder.world.tick + 1, action, reason, then: what })));
      if (result.rejected.length > 0 && then !== "skip") {
        tried.pop(); // It is not part of the branch
        return then === "stop" ? { outcome: ended(recorder.world.state) ?? "stopped", reason: result.rejected[0].reason } : playPolicy(then);
      }
      advance(result);
    }
    return { outcome: ended(recorder.world.state) ?? "played" };
  }

  const ending = "policy" in play ? playPolicy(play.policy) : playInputs(play);
  return { worlds, branch: { name, options, recording: recorder.recording(), refused, ...ending, contracts: checkExample(game, start, tried) } };
}

/**
 * Play two sets of rules from the same tick of a recording, and find out where they part. The parent recording
 * does not change, and nothing is drawn, played or saved.
 *
 * With fixed inputs, both branches get the same actions, so only the rules can make a difference. An action that
 * one of them refuses is reported with its reason, and the plan says how that branch goes on. With a policy, each
 * branch is played by a player that reacts to it, so later differences come from the rules and from other choices.
 *
 * The first branch is played twice, as a `control`.
 *
 * @throws Error if the tick cannot be reached, as in {@link fork}, or if both branches have the same name.
 *
 * @example
 * const { first, explanations } = compareBranches(skirmish, recorder.recording(), {
 *   tick: 4,
 *   branches: [{ name: "now", game: skirmish }, { name: "armor", game: armored }],
 *   play: { inputs: recorder.recording().ticks.slice(4) },
 * });
 * first?.fields[0]; // { path: "state.goblin.hp", values: [1, 2] }
 */
export function compareBranches<G extends AnyGame>(parent: G, recording: Recording<G>, plan: BranchPlan<G>): BranchComparison<G> {
  const [one, other] = plan.branches;
  if (one.name === other.name) throw new Error(`Both branches are named "${one.name}". Give each its own name`);
  const { play } = plan;
  const [a, b, again] = [one, other, one].map((rules) => playBranch(parent, recording, plan, rules));
  const names = [one.name, other.name] as const;
  const first = firstDifference(names, [a.worlds, b.worlds]);
  const control = firstDifference([one.name, one.name], [a.worlds, again.worlds]);
  const field = plan.field ?? first?.fields.find(({ path }) => path.startsWith("state"))?.path;

  function explain({ game }: BranchRules<G>, { branch, worlds }: Played<G>): Explanation | null {
    // Rules that do not repeat themselves cannot be played again to look for a cause
    if (!first || field === undefined || control || !worlds.some(({ tick }) => tick === first.tick)) return null;
    return explainChange(game, branch.recording, field, first.tick);
  }

  const actionsAt = ({ branch: { recording: { ticks } } }: Played<G>, i: number): readonly unknown[] | null => ticks[i] ?? null;
  const steps = Math.max(a.worlds.length, b.worlds.length) - 1;
  return {
    from: { tick: plan.tick, world: _hashWorld(a.worlds[0]) },
    play: "policy" in play ? { kind: "policy", policy: policyName(play.policy) } : {
      kind: "fixed", ticks: play.inputs.length,
      refused: typeof play.refused === "object" ? policyName(play.refused) : play.refused ?? "stop",
    },
    branches: [a.branch, b.branch],
    first,
    explanations: [explain(one, a), explain(other, b)],
    changedActions: Array.from({ length: steps }, (_, i) => ({ tick: plan.tick + i + 1, actions: [actionsAt(a, i), actionsAt(b, i)] as const }))
      .filter(({ actions: [mine, theirs] }) => JSON.stringify(mine) !== JSON.stringify(theirs)),
    control,
  };
}

/**
 * Go on from a tick of a branch, with its rules. The recorder holds the branch from the shared tick on, so
 * `explainChange` can still say how it got there.
 *
 * @throws Error in the same cases as {@link seek}.
 */
export function resumeBranch<G extends AnyGame>(game: G, recording: Recording<G>, tick: number): Recorder<G> {
  seek(game, recording, tick);
  const recorder = createRecorder(game, recording.start);
  for (const actions of recording.ticks.slice(0, tick - recorder.world.tick)) recorder.record(step(game, recorder.world, actions));
  return recorder;
}

/** One branch as a file, for another process. It has everything but the code of the rules. */
export type BranchManifest = Readonly<{
  format: "arcane.branch";
  version: 1;
  name: string;
  engine: Readonly<{ version: string }>;
  game: Readonly<{ id: string; revision: number }>;
  /** What the rules are made from. */
  options: RuleOptions;
  /** How the actions were chosen. The recording has the ones that ran. */
  play: BranchComparison["play"];
  refused: readonly RefusedInput[];
  outcome: PlayedBranch["outcome"];
  /** The other branch, and where the two part. Null: nowhere. */
  other: string;
  first: Readonly<{ tick: number; field: string | null }> | null;
  /** The text of `encodeRecording` as JSON. It starts with the shared world and has a hash for every tick. */
  recording: unknown;
}>;

const place = (first: BranchDifference | null): BranchManifest["first"] => first && { tick: first.tick, field: first.fields[0]?.path ?? null };

/** Write both branches as plain data, each for a file of its own. {@link replayBranches} plays them again. */
export function branchManifests(comparison: BranchComparison): readonly [BranchManifest, BranchManifest] {
  const { branches, first, play } = comparison;
  const manifest = (i: 0 | 1): BranchManifest => {
    const { name, options, recording, refused, outcome } = branches[i];
    return {
      format: "arcane.branch", version: 1, name, engine: { version: ENGINE_VERSION },
      game: { id: recording.game, revision: recording.revision }, options, play, refused, outcome,
      other: branches[1 - i].name, first: place(first), recording: JSON.parse(encodeRecording(recording)),
    };
  };
  return [manifest(0), manifest(1)];
}

/**
 * Play two manifests again and check that every tick and the place where they part are the same.
 *
 * @param make - Makes the rules of a branch from its options.
 * @returns Where the branches part, or null if they are the same.
 * @throws Error if a file is damaged or belongs to another comparison, if the rules changed, or if the branches part elsewhere.
 *
 * @example
 * const [a, b] = files.map((file) => JSON.parse(readFileSync(file, "utf8")));
 * replayBranches(encounterWith, [a, b]);
 */
export function replayBranches<G extends AnyGame>(
  make: (options: any) => G, manifests: readonly [BranchManifest, BranchManifest],
): BranchDifference | null {
  const [a, b] = manifests.map((manifest): Worlds => {
    if (manifest?.format !== "arcane.branch" || manifest.version !== 1) throw new Error('A branch manifest has the format "arcane.branch" and version 1');
    const { name, options, recording: json } = manifest;
    const recording = decodeRecording<G>(JSON.stringify(json));
    const game = make(options);
    const { divergence, checked } = replay(game, recording);
    if (divergence) throw new Error(`Branch "${name}" does not play the same any more. ${divergence.message}`);
    if (checked !== recording.ticks.length + 1) throw new Error(`Branch "${name}" has no hash for every tick, so nothing shows that it plays the same`);
    const recorder = createRecorder(game, recording.start, { keep: "all" });
    return [recorder.world, ...recording.ticks.map((actions) => {
      recorder.record(step(game, recorder.world, actions));
      return recorder.world;
    })];
  });
  const [one, other] = manifests;
  if (one.other !== other.name || other.other !== one.name || _hashWorld(a[0]) !== _hashWorld(b[0])) {
    throw new Error(`Branches "${one.name}" and "${other.name}" are not from the same comparison`);
  }
  const first = firstDifference([one.name, other.name], [a, b]);
  for (const { name, first: saved } of manifests) {
    if (JSON.stringify(saved) !== JSON.stringify(place(first))) {
      throw new Error(`Branch "${name}" says that they part at ${JSON.stringify(saved)}, but it is ${JSON.stringify(place(first))}`);
    }
  }
  return first;
}
