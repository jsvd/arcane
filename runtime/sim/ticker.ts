import type { ActionOf, AnyGame } from "./types.ts";

/**
 * What a ticker needs to know of a game whose rules are plain functions, without `defineGame`: how often
 * they run, and the names of what the player does once, such as `["jump", "strike"]`.
 */
export type TickRules = Readonly<{ tickRate: number; actions?: readonly string[] }>;

/** What waits for the next tick: an action of the game, or one of the names in `actions`. */
export type QueuedAction<G> = G extends AnyGame ? ActionOf<G>
  : G extends { readonly actions: readonly (infer Name)[] } ? Name : never;

/** Turns measured frame time into whole ticks. */
export type Ticker<G extends AnyGame | TickRules> = Readonly<{
  /**
   * Add the time of one frame, in seconds, and call `tick` once for each whole tick that is due.
   * `once` holds the actions queued since the last tick. Put them into the step with the held keys.
   * Returns the number of ticks that ran, which is often 0 on a fast screen. Then the picture shows no new
   * tick, so do not start effects, or 120 pictures a second have twice as many of them as 60.
   */
  advance(dt: number, tick: (once: QueuedAction<G>[]) => void): number;
  /** Do something once, on the next tick. Use it for key presses, which last one frame. Ignored while paused. */
  queue(action: QueuedAction<G>): void;
  /** Stop time, also in the middle of a frame that has more ticks to run. */
  pause(): void;
  /** Continue. Time spent paused is not made up. */
  resume(): void;
  paused: boolean;
  /**
   * How far the current time is past the last tick, from 0 up to 1. To move smoothly on a fast screen,
   * draw at `previous + (current - previous) * fraction`. {@link mixPlaces} does so for a list.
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
 * @param game - A game with a `tickRate`. If your rules are plain functions, only the rate and the names of
 *   what the player does once.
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
 *
 * @example
 * // Rules in plain functions, without defineGame
 * const ticker = createTicker({ tickRate: 60, actions: ["jump"] });
 * app.onFrame(({ dt }) => {
 *   if (isKeyPressed("Space")) ticker.queue("jump");
 *   ticker.advance(dt, (once) => tick(state, { right: isKeyDown("ArrowRight"), once }));
 * });
 */
export function createTicker<const G extends AnyGame | TickRules>(
  game: G, options: Readonly<{ maxCatchUp?: number }> = {},
): Ticker<G> {
  const { maxCatchUp = 5 } = options;
  const { tickRate } = game;
  if (tickRate === undefined && "id" in game) throw new Error(`Game "${game.id}" has no tickRate. Add one, such as 60, to defineGame`);
  if (tickRate === undefined || !(tickRate > 0 && tickRate < Infinity)) {
    throw new Error(`tickRate must be a number of ticks per second, such as 60, not ${tickRate}`);
  }
  if (!(Number.isInteger(maxCatchUp) && maxCatchUp > 0)) {
    throw new Error(`maxCatchUp must be a whole number from 1, not ${maxCatchUp}`);
  }
  let due = 0;
  let paused = false;
  let queued: QueuedAction<G>[] = [];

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
