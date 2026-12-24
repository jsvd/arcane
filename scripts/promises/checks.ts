/**
 * The checks that CI must run, and the proofs that it reads. `node scripts/check-promises.mjs` runs
 * them and compares what they cover with the reviewed copy in promises.json.
 */

import { battler } from "../../demos/card-battler/card-battler.ts";
import { puzzle } from "../../demos/key-puzzle/key-puzzle.ts";
import { encounter } from "../../demos/roguelike/encounter.ts";
import { generatedRoguelike } from "../../demos/roguelike/generated.ts";
import { hunt } from "../../demos/two-storey-ruin/hunt.ts";
import type { AnyGame } from "../../runtime/sim/index.ts";
import { checkReachableStates } from "../../runtime/testing/explore.ts";
import { checkRandomPlay } from "../../runtime/testing/random-play.ts";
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

export const requiredChecks: Readonly<Record<string, RequiredCheck>> = {
  "card-battler-random-play": required("demos/card-battler/card-battler.ts", battler, checkRandomPlay<typeof battler>, { seed: 1, steps: 100 }),
  "encounter-random-play": required("demos/roguelike/encounter.ts", encounter, checkRandomPlay<typeof encounter>, { seed: 1 }),
  "generated-dungeon-random-play": required("demos/roguelike/generated.ts", generatedRoguelike,
    checkRandomPlay<typeof generatedRoguelike>, { seed: 1, runs: 10, options: { dungeon: 2 } }),
  "hunt-random-play": required("demos/two-storey-ruin/hunt.ts", hunt, checkRandomPlay<typeof hunt>, { seed: 1, runs: 15 }),
  "key-puzzle-every-state": required("demos/key-puzzle/key-puzzle.ts", puzzle, checkReachableStates<typeof puzzle>,
    { seed: 1, options: { chest: "key" }, goal: ({ escaped }) => escaped }),
};

/** Promises that this command does not look at, and why. */
export const skipped: Readonly<Record<string, string>> = {
  "agent-testing": "The game is written inside agent-testing.test.ts, which checks it",
  "structured-template": "It imports the runtime as a new project does. smoke-test.sh runs its tests in one",
};
