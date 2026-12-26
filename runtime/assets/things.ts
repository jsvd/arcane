/**
 * Sounds of everyday things that take more than one block: a foot on the ground, and what sticks and slips. They follow
 * recordings, because an agent cannot hear whether its own idea of a step sounds like one.
 */
import { body, burst, dull, noise, RATE, strike, swell, thin } from "./wave.ts";

/** What a foot lands on. `knock` is what rings below, `parts` are hisses: from, to, time to a third, how loud. `loose`: what moves. */
const GROUNDS = {
  boards: {
    knock: { pitch: 88, fall: 0.05, loud: 0.9 }, late: 0.105, toe: 0.45, loose: 0.006,
    parts: [[60, 260, 0.032, 1], [260, 1100, 0.012, 0.5], [1100, 3200, 0.004, 0.13]],
  },
  stone: {
    knock: null, late: 0.095, toe: 0.4, loose: 0.018,
    parts: [[90, 420, 0.014, 0.9], [420, 1700, 0.008, 0.7], [1700, 5000, 0.003, 0.32]],
  },
  earth: {
    knock: null, late: 0.11, toe: 0.5, loose: 0.02,
    parts: [[50, 220, 0.028, 1], [220, 900, 0.013, 0.4], [900, 3000, 0.006, 0.08]],
  },
  gravel: {
    knock: null, late: 0.12, toe: 0.7, loose: 0.45,
    parts: [[70, 300, 0.024, 0.6], [300, 1400, 0.012, 0.35], [1400, 6000, 0.006, 0.2]],
  },
} as const satisfies Record<string, {
  knock: { pitch: number; fall: number; loud: number } | null; late: number; toe: number; loose: number;
  parts: readonly (readonly [number, number, number, number])[];
}>;
export type Ground = keyof typeof GROUNDS;

/**
 * One step of a shoe: the heel, and a tenth of a second later the ball of the foot, softer. In between the sole rubs. Every
 * version is another step. Make the file 0.35 seconds long.
 */
export function foot(ground: Ground, version: number): (t: number) => number {
  const { knock, late, toe, loose, parts } = GROUNDS[ground], chance = noise(version * 104729 + 7);
  chance();
  const second = late * (1 + 0.12 * chance()), softer = toe * (1 + 0.3 * chance()), high = 1 + 0.12 * chance();
  const land = (seed: number, soft: number) => {
    const hisses = parts.map(([low, top, fall], k) => burst(low * high, top * high * soft, fall / soft, seed + k));
    const board = knock && body("wood", knock.pitch * high, knock.fall, seed);
    return (t: number): number => {
      const hiss = hisses.reduce((sum, one, k) => sum + one(t) * parts[k][3], 0);
      return hiss + (board ? board(t) * knock.loud : 0);
    };
  };
  const heel = land(version * 31, 1), ball = land(version * 31 + 11, 0.7);
  const grains = grit(version + 60, ground === "gravel" ? 900 : 500);
  return (t) => heel(t) + softer * ball(t - second) + loose * grains(t) * swell(t - 0.015, 0.03, second + 0.09, 0.08);
}

/** Many small hard things that knock against each other, about so many in a second: sand, gravel, a chain, coins in a bag. */
export function grit(seed: number, perSecond: number): (t: number) => number {
  const chance = noise(seed), air = noise(seed + 1), above = thin(1500), below = dull(4500), softer = dull(5500);
  let loud = 0;
  return () => {
    // Most are tiny and a few are large
    if ((chance() + 1) / 2 < perSecond / RATE) loud += Math.abs(chance()) ** 3 * 3;
    loud *= 1 - 1 / (0.0016 * RATE);
    return softer(below(above(air()))) * loud;
  };
}

/**
 * Wood or metal that sticks and slips: a door, a floor board, a rope, a chair. It is a row of clicks, and never an even one:
 * after a longer rest comes a louder click. `rate` is clicks per second: 6 to 12 a slow old door, 15 to 30 a groan. Above
 * 60 it turns into a tone and soon sounds like a balloon. A rate of 0 is a pause. A hinge is
 * small: hardly anything of it is below 400 Hz.
 */
export function creak(seconds: number, seed: number, rate: (t: number) => number, thing: (t: number) => number = body("wood", 430, 0.016, seed)): (t: number) => number {
  const chance = noise(seed * 31 + 5), length = Math.ceil(seconds * RATE), long = Math.ceil(0.18 * RATE);
  const values = new Float64Array(length), click = burst(900, 5500, 0.003, seed + 3), high = thin(700), higher = thin(500);
  const one = Float64Array.from({ length: long }, (_, i) => higher(high(thing(i / RATE) + 0.9 * click(i / RATE))));
  let full = 0.5, last = 0, wander = 0;
  for (let i = 0; i < length; i++) {
    const now = rate(i / RATE);
    if (now <= 0) { last = i; continue; }
    full += (now * (1 + wander)) / RATE;
    if (full < 1) continue;
    const rest = Math.min(2, ((i - last) / RATE) * now), loud = rest * (0.75 + 0.45 * chance());
    for (let k = 0; k < long && i + k < length; k++) values[i + k] += loud * one[k];
    last = i;
    // The next rest is a little like this one, and sometimes two clicks come close together
    wander = 0.6 * wander + 0.28 * chance();
    full = chance() > 0.8 ? 0.55 : 0;
  }
  return (t) => values[Math.round(t * RATE)] ?? 0;
}
