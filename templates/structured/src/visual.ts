/**
 * {{PROJECT_NAME}} - Visual Layer
 *
 * Entry point for `arcane dev`. It holds the live world, turns keys into actions and shows the
 * events. A key and an agent use the same `step` and the same `commit`.
 */

import { createGame, startOptions } from "@arcane/runtime/game";
import { registerAgent } from "@arcane/runtime/agent";
import { isKeyPressed } from "@arcane/runtime/rendering";
import { checked, createRecorder, step } from "@arcane/runtime/sim";
import type { ActionOf, StepResult } from "@arcane/runtime/sim";
import { evidence } from "./evidence.ts";
import { game as rules } from "./game.ts";
import { eventText, renderHud, renderWorld } from "./render.ts";

/** Every step also checks the invariants. A broken one stops the step with an error. Use `rules` for players. */
const game = checked(rules);

/** Another game for testing: `arcane dev --set seed=7`. Add a level here when there are several. */
const { seed } = startOptions({ seed: 42 });
const app = createGame({ background: { r: 0.06, g: 0.09, b: 0.13 } });

/** Holds the live world, and how it got there. */
let recorder = createRecorder(game, { seed });
let log = ["Something moves in the cellar."];
const flash = { hero: 0, enemy: 0 };

/** The only place where the live world changes. */
function commit(result: StepResult<typeof game>): void {
  const { events, rejected } = result;
  recorder.record(result);
  log.push(...events.map(eventText), ...rejected.map(({ reason }) => `${reason}.`));
  for (const event of events) {
    if (event.type === "damage") flash[event.target] = 0.12;
  }
}

const act = (action: ActionOf<typeof game>): void => commit(step(game, recorder.world, [action]));

registerAgent({
  game, world: () => recorder.world, commit, recording: () => recorder.recording(), evidence,
  // After an edit the game goes on where it was. The recording starts again from there.
  restore: (world) => { recorder = createRecorder(game, { world }); },
});

app.onFrame(({ dt, vpW, vpH }) => {
  if (isKeyPressed("Space")) act({ type: "attack" });
  recorder.world.state.inventory.forEach((item, i) => {
    if (isKeyPressed(`${i + 1}`)) act({ type: "equip", item });
  });
  if (isKeyPressed("r")) {
    recorder = createRecorder(game, { seed });
    log = [];
  }
  flash.hero -= dt;
  flash.enemy -= dt;

  const { state } = recorder.world;
  renderWorld(state, flash, vpW, vpH);
  renderHud(state, log, vpW, vpH);
});
