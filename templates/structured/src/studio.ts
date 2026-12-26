/**
 * {{PROJECT_NAME}} - What a person can point at on the shared page
 *
 * Only `arcane studio` reads it, and it works without this file too: see docs/studio.md. Things have
 * the names of their fields in the state. Add one here when the picture shows something new.
 */

import { getViewportSize } from "@arcane/runtime/rendering";
import { eventText, placesOf } from "./render.ts";
import type { State } from "./rules.ts";

const places = (state: State) => {
  const { width, height } = getViewportSize();
  return placesOf(state, width, height);
};

export const goal = "Clear the cellar. Two enemies wait in the dark, and they hit back after every turn.";

export const things = {
  hero: { name: "The hero", fields: ["hero", "weapon", "inventory"], at: (state: State) => places(state).hero },
  enemy: { name: "The enemy", at: (state: State) => (state.enemy.hp > 0 ? places(state).enemy : null) },
};

/** What happened in a turn, in the words of the log. */
export const event = eventText;
