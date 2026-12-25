/** Lets scripted players loose in a level and counts. `tools/measure.ts` prints it, and `levels.test.ts` holds what it says. */
import { createRng } from "../../../runtime/state/index.ts";
import type { Rng } from "../../../runtime/state/index.ts";
import { playCorpus } from "../../../runtime/testing/index.ts";
import { TICK_RATE } from "./config.ts";
import { actionsFor, playRun } from "./evidence.ts";
import { game } from "./game.ts";
import { slowly, WAYS } from "./pilot.ts";
import { careless, newcomer, watchful } from "./players.ts";
import type { Player } from "./players.ts";

/** `ticks` are those of the last try, and `all` those of all tries together. */
export type Game = Readonly<{ won: boolean; ticks: number; all: number; caught: number }>;

/** Plays a game for each seed until the level is won, the cat was caught `tries` times, or the time is up. */
const playWith = (make: (rng: Rng) => Player, tries: number, seconds: number) => (level: string, seeds: readonly number[]): readonly Game[] => playCorpus(game, {
  seeds, maxSteps: seconds * TICK_RATE,
  policies: [{
    id: make.name, version: 1,
    play(rng) {
      const player = make(rng);
      let last: readonly string[] = [];
      return (state) => { const keys = player(state), actions = actionsFor(keys, state, last); last = keys; return actions; };
    },
  }],
  start: (seed) => ({ seed, options: { level } }),
  ended: (state) => (state.phase === "won" ? "won" : state.phase === "caught" && state.tries + 1 >= tries ? "lost" : null),
  measure: (states) => { const { clock, phase, tries: before } = states.at(-1)!; return { clock, caught: before + (phase === "caught" ? 1 : 0) }; },
}).games.map(({ outcome, steps, measures }) => ({ won: outcome === "won", ticks: measures.clock!, all: steps, caught: measures.caught! }));

/** A good player who knows the level: a way of `pilot.ts` who needs up to a fifth of a second before every step. */
const playWell = (level: string, seeds: readonly number[]): readonly Game[] => seeds.map((seed) => {
  const rng = createRng(seed);
  try {
    const { clock, phase } = playRun(slowly(WAYS[level][0], () => rng.int(0, 12)), level).world.state;
    return { won: phase === "won", ticks: clock, all: clock, caught: 0 };
  } catch {
    // The way does not fit any more, which means nearly always that he was caught.
    return { won: false, ticks: 0, all: 0, caught: 1 };
  }
});

export const PLAYERS = { careless: playWith(careless, 1, 120), newcomer: playWith(newcomer, 8, 300), watchful: playWith(watchful, 8, 300), good: playWell } as const;
export type PlayerName = keyof typeof PLAYERS;

/** The value that so much of the list is below, 0.5 for the middle one. */
function quantile(list: readonly number[], part: number): number {
  const sorted = [...list].sort((a, b) => a - b);
  return sorted.length === 0 ? Number.NaN : sorted[Math.min(sorted.length - 1, Math.floor(part * sorted.length))];
}

export type Measure = Readonly<{ games: number; won: number; /** How often it was caught in a game, on average. */ caught: number; /** Seconds of the try that was won, in the middle. */ seconds: number; /** Seconds with all tries before it, in the middle, and for nine of ten. */ all: number; most: number }>;

export function measure(level: string, player: PlayerName, games: number): Measure {
  const list = PLAYERS[player](level, Array.from({ length: games }, (_, i) => i + 1));
  const won = list.filter((one) => one.won);
  return {
    games, won: won.length, caught: list.reduce((sum, one) => sum + one.caught, 0) / games,
    seconds: quantile(won.map(({ ticks }) => ticks), 0.5) / TICK_RATE, all: quantile(won.map(({ all }) => all), 0.5) / TICK_RATE, most: quantile(won.map(({ all }) => all), 0.9) / TICK_RATE,
  };
}
