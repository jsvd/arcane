/**
 * The checks that CI must run, and the proofs that it reads. `node scripts/check-promises.mjs` runs
 * them and compares what they cover with the reviewed copy in promises.json.
 */

import { battler } from "../../demos/card-battler/card-battler.ts";
import { puzzle } from "../../demos/key-puzzle/key-puzzle.ts";
import { encounter } from "../../demos/roguelike/encounter.ts";
import { generatedRoguelike } from "../../demos/roguelike/generated.ts";
import { encounter as gatehouse } from "../../demos/two-storey-encounter/encounter.ts";
import { routes } from "../../demos/two-storey-encounter/routes.ts";
import type { Route } from "../../demos/two-storey-encounter/routes.ts";
import { hunt } from "../../demos/two-storey-ruin/hunt.ts";
import { bank } from "../../demos/verified-transfer/bank.ts";
import { ASSUMPTIONS, theoremText } from "../../demos/verified-transfer/prove.ts";
import { transferProperties, transferRule } from "../../demos/verified-transfer/rule.ts";
import type { AnyGame } from "../../runtime/sim/types.ts";
import { checkReachableStates } from "../../runtime/testing/explore.ts";
import { checkExample, checkRandomPlay } from "../../runtime/testing/random-play.ts";
import type { VerificationReport } from "../../runtime/testing/report.ts";

/** A check that runs each time. */
export type RequiredCheck = Readonly<{
  game: AnyGame;
  /** Where the game is written, from the root of the repository. */
  module: string;
  options: Readonly<Record<string, unknown>>;
  run(): VerificationReport;
}>;

function required<G extends AnyGame, O extends Readonly<Record<string, unknown>>>(
  module: string, game: G, check: (game: G, options: O) => VerificationReport, options: O,
): RequiredCheck {
  return { module, game, options, run: () => check(game, options) };
}

const REFUSED = { type: "leave" } as const;
/** One route of the two-storey encounter, after an action that is refused. A random hero hardly ever gets out, and then a promise about leaving has nothing to look at. */
const route = (route: Route) => required("demos/two-storey-encounter/encounter.ts", gatehouse,
  (game, options) => checkExample(game, { seed: options.seed }, [[REFUSED], ...routes[options.route].map((action) => [action])]), { seed: 1, route });

export const requiredChecks: Readonly<Record<string, RequiredCheck>> = {
  "card-battler-random-play": required("demos/card-battler/card-battler.ts", battler, checkRandomPlay<typeof battler>, { seed: 1, steps: 100 }),
  "encounter-random-play": required("demos/roguelike/encounter.ts", encounter, checkRandomPlay<typeof encounter>, { seed: 1 }),
  "generated-dungeon-random-play": required("demos/roguelike/generated.ts", generatedRoguelike,
    checkRandomPlay<typeof generatedRoguelike>, { seed: 1, runs: 10, options: { dungeon: 2 } }),
  "hunt-random-play": required("demos/two-storey-ruin/hunt.ts", hunt, checkRandomPlay<typeof hunt>, { seed: 1, runs: 15 }),
  "key-puzzle-every-state": required("demos/key-puzzle/key-puzzle.ts", puzzle, checkReachableStates<typeof puzzle>,
    { seed: 1, options: { chest: "key" }, goal: ({ escaped }) => escaped }),
  "two-storey-encounter-fight": route("fight"),
  "two-storey-encounter-trick": route("trick"),
};

/** A proof that somebody ran. CI needs no solver: it reads the evidence and checks that it is about these files. */
export type RecordedProof = Readonly<{
  game: AnyGame;
  /** The script that runs the proof. With `--write` it writes the evidence. */
  entry: string;
  /** The report, and the hash of every file that it depends on. */
  evidence: string;
  /** Files besides `entry` and what it imports. */
  inputs: readonly string[];
  assumptions: readonly string[];
  /** All that is asked of the solver. The inventory keeps its hash. */
  theorem(): string;
  /** What is promised, as the proof reads it. */
  promises: readonly Readonly<{ id: string }>[];
}>;

export const proofs: Readonly<Record<string, RecordedProof>> = {
  "bank-transfer-proof": {
    game: bank,
    entry: "scripts/prove-transfer.mjs",
    evidence: "demos/verified-transfer/evidence.json",
    inputs: ["demos/verified-transfer/theorem.smt2", "scripts/z3-requirements.txt"],
    assumptions: ASSUMPTIONS,
    theorem: () => theoremText(transferRule()),
    promises: transferProperties(),
  },
};

/** Promises that this command does not look at, and why. */
export const skipped: Readonly<Record<string, string>> = {
  "agent-testing": "The game is written inside agent-testing.test.ts, which checks it",
  "armor-and-poison": "The tests in demos/roguelike/modules play the encounter with them and check its promises and theirs",
  "two-storey-encounter-random-play": "encounter.test.ts plays it from three starts, because one start does not reach every promise",
  "structured-template": "It imports the runtime as a new project does. smoke-test.sh runs its tests in one",
};
