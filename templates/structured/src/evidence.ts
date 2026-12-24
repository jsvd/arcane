/**
 * {{PROJECT_NAME}} - Evidence for agents
 *
 * `arcane explain` and `arcane impact` play these runs to see which rule reads and writes which field.
 * A rule that no run reaches is reported as unknown, so add a run for each new action or effect, and
 * name the test that plays it.
 */

import { createRecorder, step } from "@arcane/runtime/sim";
import type { ActionOf, ManifestOptions } from "@arcane/runtime/sim";
import { game } from "./game.ts";

type Action = ActionOf<typeof game>;

const attack: Action = { type: "attack" };

/** Clears the cellar with seed 1. */
export const winningRun: readonly Action[] = [
  { type: "equip", item: "dagger" }, attack, attack, attack, { type: "equip", item: "sword" }, attack, attack, attack,
];

function record(actions: readonly Action[]) {
  const recorder = createRecorder(game, { seed: 1 });
  for (const action of actions) recorder.record(step(game, recorder.world, [action]));
  return recorder.recording();
}

export const evidence = (): ManifestOptions<typeof game> => ({
  runs: { win: { recording: record(winningRun), test: "src/game.test.ts" } },
  // What render.ts draws. Written by hand, because drawing only runs in a frame.
  views: {
    screen: ["state.hero.hp", "state.hero.maxHp", "state.enemy.id", "state.enemy.hp", "state.inventory[*]", "state.weapon"],
  },
});
