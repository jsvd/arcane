/**
 * Evidence for agents
 *
 * `arcane explain` and `arcane impact` play these runs to see which rule reads and writes which field.
 * A rule that no run reaches is reported as unknown, so add a run for each new action or effect, and
 * name the test that plays it.
 */

import { createRecorder, step } from "@arcane/runtime/sim";
import type { ActionOf, ManifestOptions } from "@arcane/runtime/sim";
import { routes, statusText } from "./encounter.ts";
import { hardEncounter } from "./modules/game.ts";

type Action = ActionOf<typeof hardEncounter>;

/** The damage route, then a wait, the antidote and a last blow. */
export const fight: readonly Action[] = [
  ...routes.damage, { type: "equip" }, { type: "drink" }, { type: "move", direction: "right" },
];

function record(actions: readonly Action[]) {
  const recorder = createRecorder(hardEncounter, { seed: 1 });
  for (const action of actions) recorder.record(step(hardEncounter, recorder.world, [action]));
  return recorder.recording();
}

export const evidence = (): ManifestOptions<typeof hardEncounter> => ({
  runs: {
    fight: { recording: record(fight), test: "modules/game.test.ts" },
    escape: { recording: record(routes.escape), test: "encounter.test.ts" },
  },
  views: { status: statusText },
});
