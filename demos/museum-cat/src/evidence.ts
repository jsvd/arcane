/** Played games, for `arcane explain`, `arcane impact` and tests. Add a run for each new action or rule. */
import { createRecorder, step } from "../../../runtime/sim/index.ts";
import type { Recorder } from "../../../runtime/sim/index.ts";
import { lampInReach, vaseInReach } from "./cat.ts";
import { toFloor } from "./controls.ts";
import type { Action } from "./controls.ts";
import { game } from "./game.ts";
import { callFromTheShelf, callTheGuard, createPilot, letTheDogSleep, restOnTheIsland, robFirstRoom, robTheShelves, switchOffTheLight, wakeTheDog, walkIntoTheLight } from "./pilot.ts";
import type { Pilot } from "./pilot.ts";
import type { State } from "./state.ts";

/** What the rules get for these keys. `controls.ts` does the same with the real ones. */
export function actionsFor(keys: readonly string[], state: State, before: readonly string[] = []): Action[] {
  const is = (key: string): number => (keys.includes(key) ? 1 : 0);
  const right = is("ArrowRight") - is("ArrowLeft"), down = is("ArrowDown") - is("ArrowUp");
  const actions: Action[] = [];
  if (right !== 0 || down !== 0) {
    const { x, y } = toFloor(right, down);
    actions.push({ type: "walk", x: x * 100, y: y * 100, pace: is("Shift") ? "sneak" : "walk" });
  }
  if (is("Space") && !state.cat.jump) actions.push({ type: "jump" });
  if (is("e") && state.cat.paw === 0 && (vaseInReach(state) || (!before.includes("e") && lampInReach(state) >= 0))) actions.push({ type: "paw" });
  if (is("m") && state.cat.voice === 0) actions.push({ type: "meow" });
  return actions;
}

/** Plays a level on the rules alone, and keeps the recording. */
export function playRun(play: (pilot: Pilot) => void, level?: string, watch: (state: State) => void = () => {}): Recorder<typeof game> {
  const recorder = createRecorder(game, { seed: 1, options: level ? { level } : undefined });
  const state = (): State => recorder.world.state;
  let last: readonly string[] = [];
  play(createPilot(state, (keys) => {
    recorder.record(step(game, recorder.world, actionsFor(keys, state(), last)));
    last = keys;
    watch(state());
  }));
  return recorder;
}

export const runs = (): Record<string, { recording: ReturnType<Recorder<typeof game>["recording"]>; test: string }> => ({
  "first-vase": { recording: playRun(robFirstRoom).recording(), test: "demos/museum-cat/src/game.test.ts" },
  caught: {
    recording: playRun((pilot) => { walkIntoTheLight(pilot); pilot.hold([], ({ tries }) => tries === 1); }).recording(),
    test: "demos/museum-cat/src/game.test.ts",
  },
  lured: {
    recording: playRun(callTheGuard).recording(),
    test: "demos/museum-cat/src/guard.test.ts",
  },
  shelves: { recording: playRun(robTheShelves, "shelves").recording(), test: "demos/museum-cat/src/levels.test.ts" },
  "shelves-meow": { recording: playRun(callFromTheShelf, "shelves").recording(), test: "demos/museum-cat/src/levels.test.ts" },
  "lights-out": { recording: playRun(switchOffTheLight, "lights-out").recording(), test: "demos/museum-cat/src/levels.test.ts" },
  "two-guards": { recording: playRun(restOnTheIsland, "two-guards").recording(), test: "demos/museum-cat/src/levels.test.ts" },
  "sleeping-dog": { recording: playRun(letTheDogSleep, "sleeping-dog").recording(), test: "demos/museum-cat/src/levels.test.ts" },
  "dog-awake": { recording: playRun(wakeTheDog, "sleeping-dog").recording(), test: "demos/museum-cat/src/dog.test.ts" },
});
