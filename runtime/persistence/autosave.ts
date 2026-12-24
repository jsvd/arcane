/**
 * Auto-save functionality.
 */

import type { SaveOptions, SaveResult, SaveStore } from "./types.ts";

/** Saves at a fixed interval. */
export type AutoSave = {
  /** Advance the timer. Returns the result of a save, or undefined if none was due. */
  update: (dt: number) => SaveResult | undefined;
};

/**
 * Create a timer that saves at a fixed interval. Call `update(dt)` each frame, and drop it to stop.
 * For a save at a given moment, call `store.save()`.
 *
 * A failed save returns its result and is tried again after the next interval.
 */
export function createAutoSave<S>(config: {
  store: SaveStore<S>;
  getState: () => S;
  /** Seconds between saves. Default: 60. */
  interval?: number;
  options?: SaveOptions;
}): AutoSave {
  const { store, getState, interval = 60, options } = config;
  let elapsed = 0;
  return {
    update(dt) {
      elapsed += dt;
      if (elapsed < interval) return undefined;
      elapsed = 0;
      return store.save(getState(), options);
    },
  };
}
