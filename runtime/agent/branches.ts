// Compares other rules with the live game, and lets a person or an agent take over a branch. The live game
// waits meanwhile, and `discard` goes back to it.
import { _hashWorld } from "../sim/compare.ts";
import type { Recorder } from "../sim/recording.ts";
import { _branchScope } from "../sim/rule-scope.ts";
import type { ActionOf, AnyGame, StateOf, World } from "../sim/types.ts";
import { _errorMessage } from "../sim/values.ts";
import { branchManifests, compareBranches, resumeBranch } from "../testing/branches.ts";
import type { BranchComparison, BranchPlan, BranchRules, RuleOptions } from "../testing/branches.ts";
import { branchesText } from "../testing/branches-text.ts";
import type { Policy } from "../testing/corpus.ts";
import type { Reply } from "./ask.ts";
import { _toField } from "./queries.ts";

const LIMIT = 20;

/** Rules by name, all made by one function, so that another process can make them again from their options. */
export type RuleSets<G extends AnyGame> = Readonly<{
  /** Return the game with these options. Rules that play differently need another `id` or `revision`. */
  make(options: any): G;
  /** Options by name. Have one for the rules as they are, such as `unchanged: {}`. */
  sets: Readonly<Record<string, RuleOptions>>;
}>;

/** A branch that becomes the live game. */
export type LiveBranch<G extends AnyGame> = Readonly<{ name: string; game: G; recorder: Recorder<G> }>;

export type BranchSessionConfig<G extends AnyGame> = Readonly<{
  rules: RuleSets<G>;
  /** The game that is played now, and its recorder. */
  live(): Readonly<{ game: G; recorder: Recorder<G> }>;
  /**
   * Play this branch from now on: draw its world, commit steps to its recorder, and call `registerAgent` with its
   * game. Null: go back to the run from before, with the same recorder.
   */
  show(branch: LiveBranch<G> | null): void;
  /** Players for `policy` and `refused`. */
  policies?: readonly Policy<G>[];
  /** As in {@link BranchPlan}. */
  ended?(state: StateOf<G>): "won" | "lost" | null;
  /** Steps that a policy may play. Default: 200. */
  maxSteps?: number;
}>;

/** A name of `rules.sets`, or that with other options or another name for the branch. */
export type BranchChoice = string | Readonly<{ rules: string; options?: RuleOptions; name?: string }>;

/** What to compare, by name. */
export type BranchRequest<G extends AnyGame> = Readonly<{
  /** Two sets of rules. The second of two equal names gets a `-2`. */
  branches: readonly [BranchChoice, BranchChoice];
  /** Where both start. Default: the live tick. */
  tick?: number;
  /** The actions of each tick, the same for both. Default: what the live game did after that tick. */
  inputs?: readonly (readonly ActionOf<G>[])[];
  /** What to do when a branch refuses an input: `"stop"`, the default, `"skip"` or the ID of a policy. */
  refused?: string;
  /** Let this policy play both branches instead of fixed inputs. */
  policy?: string;
  /** The field to explain, as in `state.hero.hp`. */
  field?: string;
}>;

/** Comparisons of the live game with other rules. */
export type BranchSession<G extends AnyGame> = Readonly<{
  /** The last comparison, until the branches are discarded. */
  comparison: BranchComparison<G> | null;
  /** The name of the branch that is the live game, or null. */
  branch: string | null;
  /** Play two branches on the side. The live game does not change. */
  compare(request: BranchRequest<G>): BranchComparison<G>;
  /**
   * Make a branch the live game at a tick. Default: the first one that differs, or else the last. Calling it
   * again starts that branch or the other one anew. Until `discard`, file storage refuses to write.
   */
  resume(name: string, tick?: number): void;
  /** Drop both branches and go back to the game that was live before, which is as it was. */
  discard(): void;
}>;

/** The parameters of the three tools, already checked for their types. */
export type BranchParams = BranchRequest<any> & Readonly<{ branch: string; manifests?: boolean; limit?: number; text?: boolean }>;

/**
 * Compare the live game with other rules. Create one session when the game loads and give it to every
 * `registerAgent`, as `branches`. Keys can call the same functions as agents.
 *
 * @example
 * let branch: LiveBranch<typeof skirmish> | null = null;
 * const live = () => branch ?? main;           // main: { game: skirmish, recorder }
 * const branches = createBranchSession<typeof skirmish>({
 *   rules: { make: skirmishWith, sets: { unchanged: {}, tough: { goblinHp: 12 } } },
 *   live,
 *   show(next) { branch = next; register(); }, // registerAgent({ game: live().game, …, branches })
 * });
 * branches.compare({ branches: ["unchanged", "tough"], tick: 4 });
 * branches.resume("tough");
 * branches.discard();
 */
export function createBranchSession<G extends AnyGame>(config: BranchSessionConfig<G>): BranchSession<G> {
  const { rules: { make, sets }, live, show, policies = [], ended, maxSteps } = config;
  let comparison: BranchComparison<G> | null = null;
  let games: readonly BranchRules<G>[] = [];
  /** The game that waits while a branch is live. */
  let parent: Readonly<{ recorder: Recorder<G>; world: World<StateOf<G>> }> | null = null;
  let branch: string | null = null;

  function rulesOf(choice: BranchChoice): BranchRules<G> {
    const { rules, options, name = rules }: Exclude<BranchChoice, string> = typeof choice === "string" ? { rules: choice } : choice;
    if (!Object.hasOwn(sets, rules)) throw new Error(`Unknown rules "${rules}". Use ${Object.keys(sets).join(", ")}`);
    const all = { ...sets[rules], ...options };
    return { name, options: all, game: make(all) };
  }

  function policyOf(id: string): Policy<G> {
    const found = policies.find((policy) => policy.id === id);
    if (!found) throw new Error(`Unknown policy "${id}". Use ${policies.map((policy) => policy.id).join(", ") || "fixed inputs, because the game has none"}`);
    return found;
  }

  function goBack(): void {
    if (!parent) return;
    const { recorder, world } = parent;
    show(null);
    if (live().recorder !== recorder) throw new Error("The game from before the branch did not become the live one. show(null) has to put the same recorder back");
    parent = null;
    branch = _branchScope.live = null;
    if (recorder.world === world) return;
    recorder.rewind(world);
    throw new Error("Steps of the branch went into the game that waited. They were taken back. commit has to use the recorder of the live branch");
  }

  return {
    get comparison() {
      return comparison;
    },
    get branch() {
      return branch;
    },

    compare({ branches, tick, inputs, refused = "stop", policy, field }) {
      if (branch !== null) throw new Error(`The branch "${branch}" is live. Discard the branches before another comparison`);
      const { game, recorder } = live();
      const at = tick ?? recorder.world.tick;
      if (policy !== undefined && inputs) throw new Error('Give "inputs" or a "policy", not both');
      const [one, other] = branches.map(rulesOf);
      const recording = recorder.recording();
      let play: BranchPlan<G>["play"];
      if (policy !== undefined) play = { policy: policyOf(policy) };
      else {
        const rest = inputs ?? recording.ticks.slice(Math.max(0, at - recorder.first));
        if (rest.length === 0) throw new Error(`The live game has nothing after tick ${at} to play. Name an earlier tick, or give inputs or a policy`);
        play = { inputs: rest, refused: refused === "stop" || refused === "skip" ? refused : policyOf(refused) };
      }
      const pair = [one, other.name === one.name ? { ...other, name: `${other.name}-2` } : other] as const;
      const found = compareBranches(game, recording, { tick: at, branches: pair, play, maxSteps, ended, field });
      games = pair;
      return comparison = found;
    },

    resume(name, tick) {
      if (!comparison) throw new Error("There is nothing to resume. Compare two branches first");
      const index = games.findIndex((rules) => rules.name === name);
      if (index < 0) throw new Error(`No branch "${name}". The last comparison has ${games.map((rules) => rules.name).join(" and ")}`);
      const { game } = games[index];
      const { recording } = comparison.branches[index];
      const last = comparison.from.tick + recording.ticks.length;
      const next = { name, game, recorder: resumeBranch(game, recording, tick ?? Math.min(last, comparison.first?.tick ?? last)) };
      if (!parent) {
        const { recorder } = live();
        parent = { recorder, world: recorder.world };
      }
      branch = _branchScope.live = name;
      try {
        show(next);
        if (live().recorder !== next.recorder) throw new Error("The branch did not become the live game. show(branch) has to put its recorder in place");
      } catch (error) {
        goBack();
        throw error;
      }
    },

    discard() {
      goBack();
      comparison = null;
      games = [];
    },
  };
}

const cut = <T>(list: readonly T[], limit: number): Readonly<{ list: readonly T[]; more?: number }> =>
  list.length > limit ? { list: list.slice(0, limit), more: list.length - limit } : { list };

/** A comparison without its recordings, cut to a length that an agent can read. */
function summary(comparison: BranchComparison, limit: number) {
  const { from, play, branches, first, explanations, changedActions, control } = comparison;
  const fields = first && cut(first.fields, limit);
  const changed = cut(changedActions, limit);
  return {
    format: "arcane.branches", version: 1, from, play,
    first: first && { ...first, fields: fields!.list, ...(fields!.more ? { more: fields!.more } : {}) },
    explanations,
    changedActions: changed.list, ...(changed.more ? { more: { changedActions: changed.more } } : {}),
    branches: branches.map(({ name, options, recording, refused, outcome, reason, contracts }) => {
      const some = cut(refused, limit);
      return {
        name, game: { id: recording.game, revision: recording.revision }, options, ticks: recording.ticks.length,
        world: recording.hashes!.at(-1), outcome, ...(reason === undefined ? {} : { reason }),
        refused: some.list, ...(some.more ? { more: { refused: some.more } } : {}),
        contracts: contracts.results.map(({ property: { id, revision }, verdict, reason }) => ({ id, revision, verdict, ...(reason === undefined ? {} : { reason }) })),
      };
    }),
    control: control && { tick: control.tick, field: control.fields[0]?.path ?? null },
  };
}

// Answer one of the three tools.
export function _answerBranches(session: BranchSession<any>, live: () => World<unknown>, method: string, params: BranchParams): Reply {
  try {
    if (method === "compare_branches") {
      const { manifests, limit = LIMIT, text, branch: _, field, ...request } = params;
      const comparison = session.compare({ ...request, ...(field === undefined ? {} : { field: _toField(field, live().state) }) });
      const body = text ? { text: branchesText(comparison) } : summary(comparison, limit);
      return { status: 200, body: manifests ? { ...body, manifests: branchManifests(comparison) } : body };
    }
    if (method === "resume_branch") session.resume(params.branch, params.tick);
    else session.discard();
    const { branch } = session;
    return { status: 200, body: { status: branch === null ? "discarded" : "resumed", branch, tick: live().tick, world: _hashWorld(live()) } };
  } catch (error) {
    return { status: 422, body: { code: "refused", error: _errorMessage(error) } };
  }
}
