/** Plays the whole window with keys, frame by frame. For tests, as `thumbs.ts` for fingers. */
import { playFrame } from "../../../runtime/testing/index.ts";
import { createPilot } from "./pilot.ts";
import type { State } from "./state.ts";
import { currentShell, currentWorld } from "./visual.ts";

export function createKeys() {
  const state = (): State => currentWorld().state;
  let last: readonly string[] = [];
  /** One frame with these keys down. */
  const press = (keys: readonly string[]): void => {
    playFrame({ keysDown: [...keys], keysPressed: keys.filter((key) => !last.includes(key)) });
    last = keys;
  };
  return {
    state, press, pilot: createPilot(state, press),
    texts: (): string => playFrame().texts.map(({ content }) => content).join(" "),
    tap(key: string): void { press([key]); press([]); },
    /** Frames without a key until a page is shown. */
    waitFor(page: string): void {
      for (let i = 0; i < 200 && currentShell().page !== page; i++) press([]);
      if (currentShell().page !== page) throw new Error(`The page is "${currentShell().page}" and not "${page}"`);
    },
  };
}
