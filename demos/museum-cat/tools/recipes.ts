/**
 * How each sound is made: formulas and nothing else. `tools/sounds.ts` turns them into files.
 *
 * Each sound is a function of time in seconds that gives the air pressure. It is made as loud as `loud` says afterwards,
 * so only the shape matters here. A name with a number at its end is one of several that `src/sounds.ts` takes in turn.
 */

export const RATE = 32000;
const TAU = 2 * Math.PI;
export type Sound = Readonly<{ seconds: number; make: () => (t: number, i: number) => number; loud?: number }>;

/** Random numbers that are the same every time, so that the files are too. */
function noise(seed: number): () => number {
  let s = seed;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2147483648 - 1; };
}
const sin = (f: number, t: number): number => Math.sin(TAU * f * t);
/** Quick up, and then down to nothing. `fall` is the time to a third. */
const strike = (t: number, fall: number, rise = 0.003): number => (t < 0 ? 0 : Math.min(1, t / rise) * Math.exp(-t / fall));
/** Up in `a` seconds, and down in the last `r` of `long`. */
const bow = (t: number, a: number, long: number, r: number): number => Math.max(0, Math.min(1, t / a, (long - t) / r));
/** A filter that lets one pitch through. Keeps two numbers. */
function ring(f: () => number, width: number): (x: number) => number {
  let a = 0, b = 0;
  return (x) => { const r = Math.exp((-Math.PI * width) / RATE), y = x * (1 - r) + 2 * r * Math.cos((TAU * f()) / RATE) * a - r * r * b; b = a; a = y; return y; };
}
function smooth(f: number): (x: number) => number { let y = 0; const k = 1 - Math.exp((-TAU * f) / RATE); return (x) => (y += (x - y) * k); }
/** Notes one after the other or together: when, which pitch, how long. A soft music box. */
const box = (notes: readonly (readonly [at: number, pitch: number, fall: number])[]) => (t: number): number =>
  notes.reduce((sum, [at, f, fall]) => sum + (t < at ? 0 : strike(t - at, fall) * (sin(f, t - at) + 0.35 * sin(f * 2.76, t - at) * Math.exp(-(t - at) * 9) + 0.2 * sin(f * 2, t - at))), 0);

/** Porcelain: the blow, and then pieces, each with a pitch of its own. */
function porcelain(seed: number, pieces: number, seconds: number): (t: number) => number {
  const random = noise(seed), hiss = noise(seed + 1);
  const bits = Array.from({ length: pieces }, (_, i) => ({ at: i < 5 ? i * 0.006 : 0.03 + ((random() + 1) / 2) ** 1.6 * seconds * 0.7, f: 2100 + (random() + 1) * 2300, fall: 0.012 + (random() + 1) * 0.03, loud: 0.25 + (random() + 1) * 0.3 }));
  const dull = smooth(3400);
  return (t) => 0.9 * strike(t, 0.035, 0.001) * dull(hiss()) + 0.5 * strike(t, 0.05) * sin(190 - t * 300, t)
    + bits.reduce((sum, { at, f, fall, loud }) => sum + (t < at ? 0 : loud * strike(t - at, fall, 0.0008) * (sin(f, t - at) + 0.6 * sin(f * 1.53, t - at))), 0);
}

/** A throat: a buzzing tone through a mouth that opens and closes. */
function voice(pitch: (t: number) => number, mouth: (t: number) => readonly [number, number, number], loud: (t: number) => number, breath: number, seed: number, strong: readonly [number, number, number] = [1, 0.8, 0.35]): (t: number) => number {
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
const slide = (points: readonly (readonly [number, number])[]) => (t: number): number => {
  const i = points.findIndex(([at]) => at > t);
  if (i < 0) return points.at(-1)![1];
  if (i === 0) return points[0][1];
  const [[t0, a], [t1, b]] = [points[i - 1], points[i]], k = (t - t0) / (t1 - t0);
  return a + (b - a) * k * k * (3 - 2 * k);
};

/** A hall with a stone floor: what bounces back from the walls, a little later and duller. Keeps what it was given. */
function hall(sound: (t: number, i: number) => number, wet = 0.25): (t: number, i: number) => number {
  const kept: number[] = [], dull = [smooth(1700), smooth(1300), smooth(900)];
  return (t, i) => {
    kept[i] = sound(t, i);
    return kept[i] + wet * [0.031, 0.053, 0.089].reduce((sum, late, k) => sum + dull[k](kept[i - Math.round(late * RATE)] ?? 0) * [1, 0.8, 0.6][k], 0);
  };
}

/** A paw or a sole on something: a dull part, and what it makes ring. */
type Ground = Readonly<{ thud: number; dull: number; soft: number; rings: readonly (readonly [pitch: number, fall: number, loud: number])[] }>;
const GROUNDS: Readonly<Record<"stone" | "wood" | "soft" | "glass", Ground>> = {
  stone: { thud: 150, dull: 900, soft: 1.6, rings: [[2350, 0.004, 0.25], [3300, 0.003, 0.16]] },
  wood: { thud: 185, dull: 700, soft: 0.9, rings: [[205, 0.03, 0.9], [430, 0.018, 0.5], [860, 0.009, 0.2]] },
  soft: { thud: 90, dull: 260, soft: 2.6, rings: [] },
  glass: { thud: 240, dull: 1200, soft: 0.5, rings: [[1830, 0.03, 0.35], [2960, 0.02, 0.22]] },
};
/** One paw. Two of them, a moment apart, are a step of a cat. */
function paws(ground: keyof typeof GROUNDS, seed: number): Sound["make"] {
  const { thud, dull, soft, rings } = GROUNDS[ground];
  return () => {
    const air = noise(seed), pad = smooth(dull), random = noise(seed * 7 + 3), off = 1 + random() * 0.07, second = 0.045 + random() * 0.012;
    const one = (t: number): number => strike(t, 0.016, 0.003) * sin(thud * off, t) * 0.6 + rings.reduce((sum, [f, fall, loud]) => sum + loud * strike(t, fall, 0.001) * sin(f * off, t), 0);
    return (t) => { const hush = pad(air()) * soft; return one(t) + one(t - second) * 0.6 + hush * (strike(t, 0.016, 0.003) + 0.6 * strike(t - second, 0.016, 0.003)); };
  };
}
/** A boot on stone: the heel, and then the rest of the sole. */
function boot(seed: number): Sound["make"] {
  return () => {
    const air = noise(seed), sole = smooth(1100), random = noise(seed * 5 + 1), off = 1 + random() * 0.09, roll = 0.075 + random() * 0.01;
    return hall((t) => {
      const hush = sole(air());
      return strike(t, 0.03, 0.002) * (sin(88 * off, t) + 0.5 * sin(176 * off, t) + hush * 1.5) + strike(t, 0.005, 0.0006) * sin(1250 * off, t) * 0.3
        + strike(t - roll, 0.022, 0.004) * (0.35 * sin(74 * off, t - roll) + hush * 1.2);
    }, 0.5);
  };
}

// --- The guard speaks: under a moustache, and never a word that one understands ---

/** What his mouth does: three pitches that it lets through. `m` is shut. */
const MOUTH: Readonly<Record<string, readonly [number, number, number]>> = {
  m: [250, 1050, 2100], n: [280, 1450, 2300], u: [330, 800, 2200], o: [430, 850, 2350], a: [650, 1150, 2400], e: [440, 1650, 2400], ö: [420, 1350, 2200],
};
/** One sound after the other: which, for how long, and the pitch at its end. A blank is a short stop. */
type Talk = readonly (readonly [mouth: string, seconds: number, pitch: number, loud?: number])[];
const talkSeconds = (talk: Talk): number => talk.reduce((sum, [, seconds]) => sum + seconds, 0);
function talk(what: Talk, seed: number, from = 108): Sound["make"] {
  let at = 0;
  const pitch: [number, number][] = [[0, from]], loud: [number, number][] = [[0, 0]];
  const shapes = [0, 1, 2].map((): [number, number][] => []);
  for (const [name, seconds, high, strong = 1] of what) {
    const shape = MOUTH[name];
    if (shape) shapes.forEach((list, k) => list.push([at + Math.min(0.05, seconds * 0.35), shape[k]], [at + seconds - 0.02, shape[k]]));
    loud.push([at + Math.min(0.04, seconds * 0.4), shape ? strong : 0], [at + seconds * 0.72, shape ? strong * 0.8 : 0], [at + seconds, shape ? strong * 0.28 : 0]);
    at += seconds;
    pitch.push([at, high]);
  }
  loud.push([at + 0.05, 0]);
  return () => {
    const tone = slide(pitch), strength = slide(loud), through = shapes.map(slide), beard = smooth(2800), chest = smooth(420), chest2 = smooth(420);
    // A voice is never quite steady.
    const throat = voice((t) => tone(t) * (1 + 0.012 * sin(5.1, t) + 0.006 * sin(11.3, t)), (t) => [through[0](t), through[1](t), through[2](t)], strength, 0.05, seed, [0.55, 1.5, 0.8]);
    // Less of the chest: the speaker of a phone cannot play it, and what is left there has to be a voice too.
    return hall((t) => { const y = throat(t), high = y - chest(y), higher = high - chest2(high); return beard(0.05 * y + higher * 2.2); }, 0.22);
  };
}
const says = (what: Talk, seed: number, { loud = 0.8, from = 108 } = {}): Sound => ({ seconds: talkSeconds(what) + 0.16, loud, make: talk(what, seed, from) });

/** A note for `src/tune.ts`: small steel tongues, as in a music box that somebody has left open. */
const tongue = (f: number, fall: number): Sound["make"] => () => {
  const air = noise(61), pluck = smooth(2600);
  return hall((t) => strike(t, fall, 0.002) * sin(f, t) + (f < 200 ? 0.3 * strike(t, fall * 0.7) * sin(f * 4, t) : 0) + 0.34 * strike(t, fall * 0.42) * sin(f * 2.003, t) + 0.12 * strike(t, fall * 0.12) * sin(f * 5.41, t) + 0.05 * strike(t, 0.006) * pluck(air()), 0.3);
};

export const SOUNDS: Readonly<Record<string, Sound>> = {
  // Menus: wood and brass, quiet.
  move: { seconds: 0.09, loud: 0.5, make: () => (t) => strike(t, 0.014, 0.001) * (sin(920, t) + 0.4 * sin(2350, t)) },
  choose: { seconds: 0.4, loud: 0.6, make: () => box([[0, 660, 0.08], [0.07, 990, 0.11]]) },
  back: { seconds: 0.35, loud: 0.5, make: () => box([[0, 740, 0.07], [0.07, 494, 0.09]]) },
  no: { seconds: 0.25, loud: 0.5, make: () => (t) => (strike(t, 0.03) + strike(t - 0.1, 0.03)) * (sin(170, t) + 0.5 * sin(260, t)) },
  label: { seconds: 0.5, loud: 0.5, make: () => { const air = noise(5), soft = smooth(1800); return (t) => bow(t, 0.05, 0.28, 0.2) * soft(air()) * 0.8 + strike(t - 0.24, 0.03) * sin(210, t); } },
  fall: { seconds: 1.3, make: () => { const crash = porcelain(77, 26, 0.7); return (t) => 0.16 * bow(t, 0.05, 0.42, 0.05) * sin(1500 - t * 1500, t) + (t < 0.48 ? 0 : crash(t - 0.48)); } },
  // The room. The paws of the cat, on what it walks on.
  "stone-1": { seconds: 0.16, loud: 0.6, make: paws("stone", 8) }, "stone-2": { seconds: 0.16, loud: 0.6, make: paws("stone", 18) }, "stone-3": { seconds: 0.16, loud: 0.6, make: paws("stone", 28) },
  "wood-1": { seconds: 0.2, loud: 0.65, make: paws("wood", 9) }, "wood-2": { seconds: 0.2, loud: 0.65, make: paws("wood", 19) }, "wood-3": { seconds: 0.2, loud: 0.65, make: paws("wood", 29) },
  "soft-1": { seconds: 0.16, loud: 0.5, make: paws("soft", 10) }, "soft-2": { seconds: 0.16, loud: 0.5, make: paws("soft", 20) },
  "glass-1": { seconds: 0.2, loud: 0.5, make: paws("glass", 11) }, "glass-2": { seconds: 0.2, loud: 0.5, make: paws("glass", 22) },
  "boot-1": { seconds: 0.34, loud: 0.7, make: boot(40) }, "boot-2": { seconds: 0.34, loud: 0.7, make: boot(41) }, "boot-3": { seconds: 0.34, loud: 0.7, make: boot(42) }, "boot-4": { seconds: 0.34, loud: 0.7, make: boot(43) },
  "crash-1": { seconds: 1.5, make: () => hall(porcelain(11, 40, 1.2)) },
  "crash-2": { seconds: 1.5, make: () => hall(porcelain(23, 46, 1.25)) },
  // For half a second, as long as a vase needs to the floor.
  falling: { seconds: 0.5, loud: 0.5, make: () => { let turns = 0; return (t) => { turns += (1500 - 1300 * t) / RATE; return bow(t, 0.04, 0.5, 0.06) * (Math.sin(TAU * turns) + 0.15 * Math.sin(2 * TAU * turns)); }; } },
  "meow-1": {
    seconds: 0.8,
    make: () => voice(slide([[0, 430], [0.16, 690], [0.4, 640], [0.72, 390]]), (t) => [slide([[0, 380], [0.2, 1050], [0.42, 900], [0.72, 420]])(t), slide([[0, 2300], [0.22, 1900], [0.72, 1000]])(t), 3300],
      (t) => bow(t, 0.06, 0.76, 0.3), 0.05, 21),
  },
  // Shorter, and it asks.
  "meow-2": {
    seconds: 0.62,
    make: () => voice(slide([[0, 470], [0.14, 610], [0.32, 660], [0.56, 820]]), (t) => [slide([[0, 360], [0.2, 900], [0.56, 620]])(t), slide([[0, 2350], [0.24, 1800], [0.56, 1500]])(t), 3400],
      (t) => bow(t, 0.05, 0.58, 0.2), 0.05, 22),
  },
  // Long, and nobody could be more hungry.
  "meow-3": {
    seconds: 1.05,
    make: () => voice(slide([[0, 400], [0.2, 640], [0.34, 600], [0.52, 700], [0.98, 340]]), (t) => [slide([[0, 340], [0.26, 1100], [0.6, 980], [0.98, 380]])(t), slide([[0, 2200], [0.26, 1800], [0.98, 900]])(t), 3200],
      (t) => bow(t, 0.08, 1, 0.42) * (1 + 0.12 * sin(7, t)), 0.06, 23),
  },
  /** One breath of a cat in bed: in, and out. */
  purr: {
    seconds: 1.9, loud: 0.5,
    make: () => { const air = noise(71), low = smooth(240); return (t) => { const breath = t < 0.95 ? bow(t, 0.25, 0.92, 0.25) * 0.75 : bow(t - 0.97, 0.2, 0.9, 0.35); const beat = Math.max(0, sin(t < 0.95 ? 25 : 22.5, t)) ** 2; return breath * beat * (low(air()) * 3 + 0.5 * sin(62, t)); }; },
  },
  snore: {
    seconds: 1.7, loud: 0.6,
    make: () => { const air = noise(72), nose = smooth(700), whistle = smooth(5000); return (t) => bow(t, 0.3, 0.8, 0.2) * (0.3 + Math.max(0, sin(31, t))) * nose(air()) * 2 + bow(t - 0.95, 0.15, 0.6, 0.35) * (whistle(air()) * 0.1 + 0.12 * sin(620 - 120 * (t - 0.95), t)); },
  },
  /** The dog gets up. */
  yawn: {
    seconds: 0.85, loud: 0.7,
    make: () => voice(slide([[0, 330], [0.18, 620], [0.4, 540], [0.8, 210]]), (t) => [slide([[0, 400], [0.25, 900], [0.8, 380]])(t), slide([[0, 1300], [0.25, 1700], [0.8, 1000]])(t), 2700], (t) => bow(t, 0.08, 0.8, 0.35), 0.16, 33),
  },
  scrape: { seconds: 0.24, loud: 0.7, make: () => { const air = noise(3), a = ring(() => 1350, 300), b = ring(() => 2700, 500); return (t, i) => { const x = air() * (i % 260 < 120 ? 1 : 0.25); return bow(t, 0.02, 0.2, 0.09) * (a(x) + b(x) * 0.6) * 4; }; } },
  click: { seconds: 0.12, loud: 0.8, make: () => { const air = noise(9); return (t) => strike(t, 0.004, 0.0005) * air() + strike(t - 0.045, 0.006, 0.0005) * air() * 0.8 + strike(t, 0.02) * sin(1900, t) * 0.4; } },
  bark: {
    seconds: 0.42,
    make: () => {
      const one = voice(slide([[0, 260], [0.05, 430], [0.16, 230]]), () => [720, 1300, 2500], (t) => bow(t, 0.012, 0.16, 0.09), 0.3, 31), two = voice(slide([[0.2, 250], [0.25, 400], [0.38, 220]]), () => [700, 1250, 2500], (t) => bow(t - 0.21, 0.012, 0.15, 0.09), 0.3, 32);
      return (t) => one(t) + two(t);
    },
  },
  jump: { seconds: 0.16, loud: 0.5, make: () => { const air = noise(12), soft = smooth(1500); return (t) => bow(t, 0.02, 0.15, 0.1) * (soft(air()) * 0.9 + 0.25 * sin(300 + t * 1400, t)); } },
  land: { seconds: 0.14, loud: 0.6, make: () => { const air = noise(13), soft = smooth(500); return (t) => strike(t, 0.025, 0.002) * (soft(air()) * 2.4 + sin(95, t)); } },
  // The guard.
  /** He heard something. */
  "hm-1": says([["m", 0.13, 104], ["m", 0.27, 168]], 81), "hm-2": says([["m", 0.1, 112], [" ", 0.05, 112], ["m", 0.3, 160]], 82), "hm-3": says([["n", 0.08, 120], ["a", 0.12, 118, 0.8], ["m", 0.25, 158]], 83),
  /** There was nothing. He is a little sorry. */
  "nothing-1": says([["m", 0.32, 96], [" ", 0.08, 100], ["n", 0.07, 122], ["a", 0.16, 116, 0.8], ["m", 0.3, 82]], 84), "nothing-2": says([["a", 0.12, 128, 0.9], ["m", 0.12, 118], ["o", 0.18, 100, 0.8], ["m", 0.34, 80]], 85),
  /** He stands before what was a vase. */
  "oh-1": says([["o", 0.2, 150], [" ", 0.09, 150], ["o", 0.17, 126], ["u", 0.12, 112], ["e", 0.32, 84, 0.8]], 86, { from: 176 }), "oh-2": says([["o", 0.42, 118], ["m", 0.16, 100], ["u", 0.14, 104, 0.9], ["m", 0.3, 80]], 87, { from: 186 }),
  /** What he says to himself on his round. */
  "mumble-1": says([["m", 0.1, 112], ["o", 0.12, 118, 0.7], ["m", 0.09, 108], ["n", 0.08, 112], ["a", 0.11, 121, 0.7], ["m", 0.1, 105], [" ", 0.12, 105], ["u", 0.12, 110, 0.7], ["m", 0.1, 100], ["e", 0.13, 104, 0.6], ["m", 0.24, 84]], 88, { loud: 0.7 }),
  "mumble-2": says([["n", 0.09, 118], ["ö", 0.11, 126, 0.7], ["m", 0.08, 114], ["o", 0.12, 108, 0.7], ["n", 0.09, 110], [" ", 0.09, 110], ["m", 0.08, 116], ["a", 0.12, 124, 0.7], ["m", 0.11, 104], ["u", 0.1, 98, 0.7], ["m", 0.26, 86]], 89, { loud: 0.7 }),
  "mumble-3": says([["m", 0.18, 122], ["m", 0.12, 104], [" ", 0.14, 104], ["o", 0.1, 116, 0.7], ["n", 0.08, 112], ["e", 0.12, 120, 0.6], ["m", 0.08, 108], ["a", 0.12, 100, 0.7], ["m", 0.22, 88]], 90, { loud: 0.7 }),
  /** The first bars of the music of the night. He is not alone here after all. */
  hum: says([["m", 0.95, 165], ["m", 0.5, 131], [" ", 0.04, 131], ["m", 0.95, 147], ["m", 0.6, 123, 0.9]], 91, { loud: 0.6, from: 162 }),
  /** He has it. He is not angry, only right. */
  "aha": says([["a", 0.14, 128, 0.9], [" ", 0.05, 140], ["a", 0.36, 112]], 92, { loud: 0.85, from: 138 }),
  "there": says([["n", 0.07, 132], ["a", 0.18, 122, 0.8], [" ", 0.05, 122], ["n", 0.07, 128], ["a", 0.2, 108, 0.8], [" ", 0.12, 108], ["u", 0.12, 118, 0.7], ["m", 0.09, 108], ["o", 0.13, 100, 0.7], ["m", 0.3, 86]], 93),
  /** Small tones that are for the player alone: something begins, and something ends. */
  spotted: { seconds: 0.42, loud: 0.7, make: () => (t) => bow(t, 0.015, 0.4, 0.15) * reed((x) => (x < 0.09 ? 349 : 523))(t) },
  caught: { seconds: 1.25, loud: 0.75, make: () => (t) => bow(t, 0.02, 1.2, 0.3) * reed((x) => (x < 0.26 ? 392 : x < 0.52 ? 370 : x < 0.78 ? 349 : 330 + 5 * Math.sin(x * 34)))(t) },
  won: { seconds: 2.2, loud: 0.8, make: () => box([[0, 523, 0.3], [0.16, 659, 0.3], [0.32, 784, 0.35], [0.5, 1047, 0.6], [0.5, 659, 0.6], [0.86, 784, 0.7], [1.04, 1047, 0.8], [1.04, 523, 0.8]]) },
  // The night. `src/tune.ts` plays these at other pitches: a high tongue at C5, a low one at C3. And the clock over the door.
  high: { seconds: 2.2, loud: 0.7, make: tongue(523.25, 0.55) },
  low: { seconds: 2.4, loud: 0.7, make: tongue(130.81, 0.8) },
  tick: { seconds: 0.1, loud: 0.5, make: () => { const air = noise(62); return hall((t) => strike(t, 0.0035, 0.0004) * (air() * 0.5 + sin(2650, t)) + strike(t, 0.012, 0.001) * sin(880, t) * 0.3); } },
  tock: { seconds: 0.1, loud: 0.5, make: () => { const air = noise(63); return hall((t) => strike(t, 0.0035, 0.0004) * (air() * 0.5 + sin(2100, t)) + strike(t, 0.014, 0.001) * sin(700, t) * 0.35); } },
};
/** Odd harmonics, as of a clarinet. The pitch may change on the way, so it counts the turns by itself. */
function reed(pitch: (t: number) => number): (t: number) => number {
  // The turns until t, in small steps. Short sounds, so this is quick enough.
  return (t) => { let turns = 0; const steps = Math.ceil(t * 400); for (let i = 0; i < steps; i++) turns += (pitch((i + 0.5) * (t / steps)) * t) / steps; return [1, 3, 5, 7].reduce((sum, k) => sum + Math.sin(TAU * turns * k) / k ** 1.6, 0) * 0.7; };
}
