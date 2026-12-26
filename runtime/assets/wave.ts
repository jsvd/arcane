/**
 * Building blocks for sounds made of formulas. A sound is a function of the time in seconds that gives the air pressure.
 *
 * Two kinds: those that take `t` and only calculate (`sin`, `strike`, `swell`, `notes`), and those that are made first and
 * then called **once for each `t`, in order**, because they remember something (`noise`, `tone`, `dull`, `ring`, ...).
 */

/** Values in one second. */
export const RATE = 32000;
const TAU = 2 * Math.PI;

/** The air pressure at a time. `i` counts the values, and is only needed by blocks that look back. */
export type Wave = (t: number, i: number) => number;
/** A number, or one that changes with the time. */
export type Changing = number | ((t: number) => number);
const at = (value: Changing, t: number): number => (typeof value === "number" ? value : value(t));

/** A pure tone at the time `t`, for a pitch in Hz that stays. For one that changes take {@link tone}. */
export const sin = (pitch: number, t: number): number => Math.sin(TAU * pitch * t);

/** How strong something is after a blow: quick up in `rise`, and then down. `fall` is the time to a third, in seconds. */
export const strike = (t: number, fall: number, rise = 0.003): number => (t < 0 ? 0 : Math.min(1, t / rise) * Math.exp(-t / fall));

/** How strong something is that is blown, said or rubbed: up in `rise`, and down in the last `fall` of `long` seconds. */
export const swell = (t: number, rise: number, long: number, fall: number): number => Math.max(0, Math.min(1, t / rise, (long - t) / fall));

/** Random numbers from -1 to 1, the same ones for the same seed. Called once for each `t` they are a hiss. */
export function noise(seed: number): () => number {
  let s = seed;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2147483648 - 1; };
}

/** From one value to the next over time, softly: `slide([[0, 400], [0.2, 900]])` for a pitch that goes up. */
export const slide = (points: readonly (readonly [at: number, value: number])[]) => (t: number): number => {
  const i = points.findIndex(([at]) => at > t);
  if (i < 0) return points.at(-1)![1];
  if (i === 0) return points[0][1];
  const [[t0, a], [t1, b]] = [points[i - 1], points[i]], k = (t - t0) / (t1 - t0);
  return a + (b - a) * k * k * (3 - 2 * k);
};

/** How strong each multiple of the pitch is. */
const SHAPES = {
  sine: () => 1,
  /** Odd ones only: hollow, as a clarinet or an old game. */
  reed: (k: number) => (k % 2 ? 1 / k ** 1.6 : 0),
  square: (k: number) => (k % 2 ? 1 / k : 0),
  /** All of them: a string or brass. */
  saw: (k: number) => 1 / k,
} as const;

/** A tone whose pitch may change on the way: `tone(slide([[0, 300], [0.3, 1200]]))`. Multiples that no ear hears are left out. */
export function tone(pitch: Changing, shape: keyof typeof SHAPES = "sine"): (t: number) => number {
  let turns = 0;
  const most = shape === "sine" ? 1 : 24;
  return (t) => {
    const f = at(pitch, t);
    turns = (turns + f / RATE) % 1;
    let sum = 0;
    for (let k = 1; k <= most && (k === 1 || k * f < 12000); k++) {
      const strong = SHAPES[shape](k);
      if (strong) sum += strong * Math.sin(TAU * turns * k);
    }
    return sum;
  };
}

/** Takes away what is above a pitch: a wall, a cushion, a hand before the mouth. */
export function dull(pitch: number): (x: number) => number { let y = 0; const k = 1 - Math.exp((-TAU * pitch) / RATE); return (x) => (y += (x - y) * k); }

/** Takes away what is below a pitch: a small speaker, thin metal, air. */
export function thin(pitch: number): (x: number) => number { const low = dull(pitch); return (x) => x - low(x); }

/** Lets one pitch through, and `width` Hz around it. Of a hiss it makes wind or a whistle, of a buzz a vowel. */
export function ring(pitch: number | (() => number), width: number): (x: number) => number {
  let a = 0, b = 0;
  return (x) => {
    const r = Math.exp((-Math.PI * width) / RATE), f = typeof pitch === "number" ? pitch : pitch();
    const y = x * (1 - r) + 2 * r * Math.cos((TAU * f) / RATE) * a - r * r * b;
    b = a; a = y;
    return y;
  };
}

/** What a thing sings when it is hit: multiples of its pitch, how long each lasts compared with the first, and how loud. */
const BODIES = {
  wood: [[1, 1, 1], [2.57, 0.5, 0.5], [4.6, 0.25, 0.25]],
  metal: [[1, 1, 1], [2.76, 0.8, 0.6], [5.4, 0.6, 0.45], [8.93, 0.4, 0.3]],
  glass: [[1, 1, 1], [2.32, 0.8, 0.5], [4.25, 0.5, 0.35], [6.63, 0.3, 0.2]],
  stone: [[1, 1, 0.5], [2.8, 0.7, 0.4], [4.1, 0.5, 0.3]],
  skin: [[1, 1, 1], [1.59, 0.6, 0.5], [2.14, 0.4, 0.35], [2.65, 0.3, 0.25]],
} as const satisfies Readonly<Record<string, readonly (readonly [number, number, number])[]>>;
export type Material = keyof typeof BODIES;

/**
 * A thing that is hit at the time 0. A small one has a high pitch, and `fall` is the time to a third: 0.02 is a knock on a
 * table, 0.8 a bell. Add a little hiss for the blow itself. For a second blow call it with `t - 0.1`.
 */
export const body = (material: Material, pitch: number, fall: number) => (t: number): number =>
  t < 0 ? 0 : BODIES[material].reduce((sum, [times, long, loud]) => sum + loud * strike(t, fall * long, 0.001) * sin(pitch * times, t), 0);

/** Notes one after the other or together, as of a soft music box: when, which pitch, and the time to a third. */
export const notes = (list: readonly (readonly [at: number, pitch: number, fall: number])[]) => (t: number): number =>
  list.reduce((sum, [at, f, fall]) => sum + (t < at ? 0 : strike(t - at, fall) * (sin(f, t - at) + 0.35 * sin(f * 2.76, t - at) * Math.exp(-(t - at) * 9) + 0.2 * sin(f * 2, t - at))), 0);

/** Three pitches that a mouth lets through. */
export type Mouth = readonly [number, number, number];

/** A throat: a buzz through a mouth that opens and closes. For animals, and for people who say nothing that one understands. */
export function voice(pitch: (t: number) => number, mouth: (t: number) => Mouth, loud: (t: number) => number, breath: number, seed: number, strong: Mouth = [1, 0.8, 0.35]): (t: number) => number {
  let phase = 0, now = 0;
  const air = noise(seed);
  const throats = [0, 1, 2].map((k) => ring(() => mouth(now)[k], [130, 170, 260][k]));
  return (t) => {
    now = t;
    phase = (phase + pitch(t) / RATE) % 1;
    const buzz = (phase < 0.42 ? Math.sin((Math.PI * phase) / 0.42) : 0) - 0.27 + air() * breath;
    return loud(t) * throats.reduce((sum, filter, k) => sum + filter(buzz) * strong[k], 0);
  };
}

/** A room with hard walls: what comes back from them, a little later and duller. `wet` is how much. */
export function hall(sound: Wave, wet = 0.25): Wave {
  const kept: number[] = [], walls = [dull(1700), dull(1300), dull(900)];
  return (t, i) => {
    kept[i] = sound(t, i);
    return kept[i] + wet * [0.031, 0.053, 0.089].reduce((sum, late, k) => sum + walls[k](kept[i - Math.round(late * RATE)] ?? 0) * [1, 0.8, 0.6][k], 0);
  };
}
