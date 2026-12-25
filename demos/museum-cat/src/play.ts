/** Plays on from any state, on the rules alone. For tests that put the cat and the guards where they want them. */
import { createWorld, step } from "../../../runtime/sim/index.ts";
import type { EventOf } from "../../../runtime/sim/index.ts";
import type { Action } from "./controls.ts";
import { game } from "./game.ts";
import type { Cat, State } from "./state.ts";

/** Goes on until something is so, or for `most` ticks. Actions that the rules refuse are left out, as from a held key. */
export function playOn(state: State, most: number, actions: (state: State, tick: number) => readonly Action[] = () => [], until: (state: State) => boolean = () => false) {
  let world = { ...createWorld(game, { seed: 1 }), state };
  const events: EventOf<typeof game>[] = [];
  let ticks = 0;
  for (; ticks < most && !until(world.state); ticks++) {
    const result = step(game, world, [...actions(world.state, ticks)]);
    world = result.world;
    events.push(...result.events);
  }
  return { state: world.state, events, ticks };
}

/** The same state with the cat awake and somewhere else. */
export const withCat = (state: State, cat: Partial<Cat>): State => ({ ...state, cat: { ...state.cat, asleep: false, idle: 0, jump: null, ...cat } });
