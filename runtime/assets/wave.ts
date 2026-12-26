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

/**
 * What a thing is made of. A plate has many tones, and they are no multiples of each other. `grain`: how much stiffer it is
 * one way than the other. `loss`: how much sooner high tones die than the first. `edge`: above this pitch in Hz a blow
 * wakes little, because the thing is soft. `twins`: each tone is two that are nearly the same, so that it shimmers.
 */
const MATTER = {
  wood: { grain: 3.7, loss: 0.12, edge: 1500, twins: 0 },
  metal: { grain: 1.45, loss: 0.02, edge: 6500, twins: 0.0025 },
  glass: { grain: 1.3, loss: 0.05, edge: 9000, twins: 0 },
  stone: { grain: 1.7, loss: 0.05, edge: 3500, twins: 0 },
  skin: { grain: 1.2, loss: 0.5, edge: 500, twins: 0 },
} as const;
export type Material = keyof typeof MATTER;

/**
 * A thing that is hit at the time 0. A small one has a high pitch, and `fall` is the time to a third of its lowest tone:
 * 0.02 is a knock on a table, 0.8 a bell. `spot` says where it is hit, and another one wakes other tones: take the version.
 * Add a little hiss for the blow itself. For a second blow call it with `t - 0.1`.
 */
export function body(material: Material, pitch: number, fall: number, spot = 1): (t: number) => number {
  const { grain, loss, edge, twins } = MATTER[material], chance = noise(spot * 7919 + 13);
  chance();
  const x = 0.31 + 0.13 * chance(), y = 0.36 + 0.12 * chance();
  const tones: { f: number; loud: number; fall: number }[] = [];
  for (let m = 1; m <= 12; m++) {
    for (let n = 1; n <= 12; n++) {
      // Tones of a plate that is held at its edges. No board is perfect, so each is a little off
      const times = (m * m + grain * n * n) / (1 + grain), f = pitch * times * (m + n > 2 ? 1 + 0.03 * chance() : 1);
      if (f > 12000) continue;
      const loud = Math.abs(Math.sin(m * Math.PI * x) * Math.sin(n * Math.PI * y)) / (1 + (f / edge) ** 2);
      const last = fall / (1 + loss * (f / pitch - 1));
      if (twins) tones.push({ f: f * (1 - twins), loud: loud * 0.55, fall: last }, { f: f * (1 + twins), loud: loud * 0.45, fall: last * 0.9 });
      else tones.push({ f, loud, fall: last });
    }
  }
  const most = tones.reduce((sum, tone) => sum + tone.loud, 0) / 3;
  return (t) => t < 0 ? 0 : tones.reduce((sum, one) => (t > one.fall * 9 ? sum : sum + one.loud * Math.exp(-t / one.fall) * sin(one.f, t)), 0) / most;
}

/** A blow without a tone: a hiss from `low` to `high` Hz that is gone in `fall`. Several of them make a thud, a step or a crack. */
export function burst(low: number, high: number, fall: number, seed: number): (t: number) => number {
  const air = noise(seed), under = [dull(high), dull(high)], over = [thin(low), thin(low)];
  // As loud as a hiss with all pitches, however narrow it is
  const louder = Math.sqrt(RATE / 2 / Math.max(50, high - low));
  return (t) => louder * over[1](over[0](under[1](under[0](air())))) * strike(t, fall, 0.0006);
}

/**
 * A boot on boards: the heel, and a tenth of a second later the ball of the foot, softer. Every version is another step.
 * Make the file 0.35 seconds long and put it into a `hall()` with 0.18. It was fitted to recordings, and a person who did
 * not know what it was heard boots on boards. The same for stone, earth and gravel did not sound real.
 */
export function step(version: number): (t: number) => number {
  const chance = noise(version * 104729 + 7);
  chance();
  const later = 0.105 * (1 + 0.12 * chance()), softer = 0.45 * (1 + 0.3 * chance()), high = 1 + 0.12 * chance();
  const land = (seed: number, soft: number) => {
    const low = burst(60 * high, 260 * high * soft, 0.032 / soft, seed), middle = burst(260 * high, 1100 * high * soft, 0.012 / soft, seed + 1);
    const click = burst(1100 * high, 3200 * high * soft, 0.004 / soft, seed + 2), board = body("wood", 88 * high, 0.05, seed);
    return (t: number): number => low(t) + 0.5 * middle(t) + 0.13 * click(t) + 0.9 * board(t);
  };
  const heel = land(version * 31, 1), ball = land(version * 31 + 11, 0.7);
  return (t) => heel(t) + softer * ball(t - later);
}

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
