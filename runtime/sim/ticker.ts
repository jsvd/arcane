import type { ActionOf, AnyGame } from "./types.ts";

/** Turns measured frame time into whole ticks. */
export type Ticker<G extends AnyGame> = Readonly<{
  /**
   * Add the time of one frame, in seconds, and call `tick` once for each whole tick that is due.
   * `once` holds the actions queued since the last tick. Put them into the step with the held keys.
   * Returns the number of ticks that ran, which is often 0 on a fast screen.
   */
  advance(dt: number, tick: (once: ActionOf<G>[]) => void): number;
  /** Do something once, on the next tick. Use it for key presses, which last one frame. Ignored while paused. */
  queue(action: ActionOf<G>): void;
  /** Stop time, also in the middle of a frame that has more ticks to run. */
  pause(): void;
  /** Continue. Time spent paused is not made up. */
  resume(): void;
  paused: boolean;
  /**
   * How far the current time is past the last tick, from 0 up to 1. To move smoothly on a fast screen,
   * draw at `previous + (current - previous) * fraction`.
   */
  fraction: number;
}>;

/**
 * Run a real-time game at its `tickRate`, whatever the frame rate. The rules never see frame time,
 * so the same actions in the same ticks give the same worlds on every machine.
 *
 * If frames take too long, at most `maxCatchUp` ticks run per frame and the rest of the time is
 * dropped. The game then slows down instead of falling further behind.
 *
 * @param options.maxCatchUp - Most ticks in one frame. Default: 5.
 *
 * @example
 * const ticker = createTicker(breakout);
 * app.onFrame(({ dt }) => {
 *   if (isKeyPressed("Space")) ticker.queue({ type: "launch" });
 *   ticker.advance(dt, (once) => {
 *     const held = isKeyDown("ArrowLeft") ? [{ type: "move", direction: "left" } as const] : [];
 *     commit(step(breakout, world, [...held, ...once]));
 *   });
 *   draw(previous, world, ticker.fraction);
 * });
 */
export function createTicker<G extends AnyGame>(
  game: G, options: Readonly<{ maxCatchUp?: number }> = {},
): Ticker<G> {
  const { maxCatchUp = 5 } = options;
  const { id, tickRate } = game;
  if (tickRate === undefined) throw new Error(`Game "${id}" has no tickRate. Add one, such as 60, to defineGame`);
  if (!(Number.isInteger(maxCatchUp) && maxCatchUp > 0)) {
    throw new Error(`maxCatchUp must be a whole number from 1, not ${maxCatchUp}`);
  }
  let due = 0;
  let paused = false;
  let queued: ActionOf<G>[] = [];

  return {
    advance(dt, tick) {
      if (!(dt >= 0 && dt < Infinity)) throw new Error(`dt must be a time in seconds, not ${dt}`);
      if (paused) return 0;
      due += dt * tickRate;
      let ran = 0;
      while (due >= 1 && ran < maxCatchUp && !paused) {
        due--;
        ran++;
        const once = queued;
        queued = [];
        tick(once);
      }
      // Keep the part of a tick, so that motion stays smooth. Drop the ticks that will not run.
      due %= 1;
      return ran;
    },
    queue(action) {
      if (!paused) queued.push(action);
    },
    pause() {
      paused = true;
    },
    resume() {
      paused = false;
    },
    get paused() {
      return paused;
    },
    get fraction() {
      return due;
    },
  };
}
