/**
 * Works out the sounds of all looks: assets/<look>-<name>.wav. Five for each: step, hit, hurt, take and end.
 *
 *   node demos/five-looks/tools/sounds.ts        a second
 */
import { writeFileSync } from "node:fs";

const RATE = 22050;
type Wave = Float32Array;
const TAU = 2 * Math.PI;
let seed = 1;
const chance = (): number => { seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9 | 0; return ((seed ^ (seed >>> 13)) >>> 0) / 4294967296; };
const silence = (seconds: number): Wave => new Float32Array(Math.round(seconds * RATE));
/** `f` gets the seconds since the start and returns the height of the wave. */
const made = (seconds: number, f: (t: number) => number): Wave => silence(seconds).map((_, i) => f(i / RATE));
/** Up at once and down by half in every `half` seconds. */
const fall = (t: number, half: number, rise = 0.003): number => Math.min(1, t / rise) * 2 ** (-t / half);
/** A tone whose pitch is a function of time. */
function tone(seconds: number, pitch: (t: number) => number, shape: (phase: number) => number, loud: (t: number) => number): Wave {
  let phase = 0;
  return made(seconds, (t) => { phase += pitch(t) / RATE; return shape(phase % 1) * loud(t); });
}
const sine = (p: number): number => Math.sin(p * TAU);
const pulse = (wide: number) => (p: number): number => (p < wide ? 1 : -1) * 0.5;
/** Noise around a pitch that can move. `sharp` from 0 to 1 is how narrow it is. */
function wind(seconds: number, pitch: (t: number) => number, sharp: number, loud: (t: number) => number): Wave {
  let [low, band] = [0, 0];
  return made(seconds, (t) => {
    const f = 2 * Math.sin((Math.PI * Math.min(pitch(t), RATE / 6.5)) / RATE);
    low += f * band;
    band += f * ((chance() * 2 - 1) - low - (1.6 - sharp * 1.5) * band);
    return band * loud(t);
  });
}
/** A string that is plucked. */
function string(seconds: number, pitch: number, dull: number): Wave {
  const line = Array.from({ length: Math.round(RATE / pitch) }, () => chance() * 2 - 1);
  let last = 0;
  return made(seconds, (t) => {
    const next = line.shift()!;
    last = next * (1 - dull) + last * dull;
    line.push(last * 0.996);
    return next * 0.7 * Math.min(1, (seconds - t) * 12);
  });
}
/** Many at once. Each begins at its second and is as loud as its last number. */
function mix(...parts: readonly (readonly [at: number, wave: Wave, loud?: number])[]): Wave {
  const out = silence(Math.max(...parts.map(([at, wave]) => at + wave.length / RATE)) + 0.01);
  for (const [at, wave, loud = 1] of parts) wave.forEach((value, i) => { out[Math.round(at * RATE) + i] += value * loud; });
  return out;
}
const note = (steps: number, from = 440): number => from * 2 ** (steps / 12);
/** Wood that is struck: a few tones that do not fit together. */
const wood = (pitch: number, half: number): Wave => mix([0, tone(half * 9, () => pitch, sine, (t) => fall(t, half, 0.001))], [0, tone(half * 6, () => pitch * 3.93, sine, (t) => fall(t, half * 0.4, 0.001)), 0.4]);
const bell = (pitch: number, seconds: number): Wave => mix([0, tone(seconds, () => pitch, sine, (t) => fall(t, seconds / 5, 0.001))], [0, tone(seconds, () => pitch * 5.4, sine, (t) => fall(t, seconds / 18, 0.001)), 0.25]);
/** Short cracks, as paper makes them. */
const rustle = (seconds: number, often: number, half: number): Wave => { let snap = 0; return made(seconds, (t) => { if (chance() < often / RATE) snap = 0.4 + chance() * 0.6; snap *= 0.985; return (chance() * 2 - 1) * snap * fall(t, half, 0.01); }); };

const SOUNDS: Record<string, Record<string, () => Wave>> = {
  ink: {
    step: () => wind(0.26, (t) => 900 + 5200 * t, 0.35, (t) => 0.5 * Math.sin(Math.min(1, t / 0.24) * Math.PI) ** 2),
    hit: () => mix([0, wind(0.12, (t) => 5000 - 26000 * t, 0.3, (t) => fall(t, 0.03)), 0.7], [0.06, wood(820, 0.035)]),
    hurt: () => mix([0, tone(0.7, (t) => 62 + 60 * 2 ** (-t / 0.03), sine, (t) => fall(t, 0.11)), 1.2], [0, wind(0.1, () => 500, 0.2, (t) => fall(t, 0.02))]),
    take: () => mix([0, string(1, note(-10), 0.42)], [0.13, string(1, note(-3), 0.4)], [0.26, string(1.1, note(2), 0.36)]),
    end: () => mix([0, string(1.8, note(-22), 0.5)], [0.22, string(1.8, note(-15), 0.45)], [0.44, string(1.8, note(-10), 0.42)], [0.7, tone(2.2, () => 98, sine, (t) => fall(t, 0.5, 0.02) * (1 + 0.3 * Math.sin(t * 31))), 0.6], [0.7, tone(2, () => 98 * 2.76, sine, (t) => fall(t, 0.35, 0.02)), 0.22]),
  },
  tube: {
    step: () => tone(0.08, (t) => 210 + 900 * t, sine, (t) => fall(t, 0.025)),
    hit: () => tone(0.3, (t) => 1500 * 2 ** (-t / 0.05) + 90, (p) => Math.sin(p * TAU + 2.5 * Math.sin(p * TAU * 3)), (t) => 0.8 * fall(t, 0.06)),
    hurt: () => tone(0.5, (t) => 110 + 50 * Math.sin(t * 190), (p) => Math.sin(p * TAU + 4 * Math.sin(p * TAU * 1.5)), (t) => 0.9 * fall(t, 0.12)),
    take: () => mix([0, tone(0.5, (t) => 520 + 1500 * t, sine, (t) => fall(t, 0.09))], [0.08, tone(0.5, (t) => 784 + 2000 * t, sine, (t) => fall(t, 0.09)), 0.7]),
    end: () => mix([0, tone(1.8, (t) => 660 - 270 * t, (p) => Math.sin(p * TAU + 1.6 * Math.sin(p * TAU * 2)), (t) => 0.7 * fall(t, 0.5, 0.05))], [0.05, tone(1.8, (t) => 664 - 268 * t, sine, (t) => fall(t, 0.5, 0.05)), 0.6]),
  },
  pixels: {
    step: () => tone(0.05, (t) => (t < 0.025 ? 150 : 110), pulse(0.25), (t) => (t < 0.045 ? 0.5 : 0)),
    hit: () => mix([0, made(0.14, (t) => (Math.floor(t * 9000) % 3 ? 0.6 : -0.6) * (chance() > 0.5 ? 1 : -1) * Math.ceil((1 - t / 0.14) * 6) / 6)], [0, tone(0.1, (t) => 420 - 3400 * t, pulse(0.5), (t) => 0.7 * (1 - t / 0.1))]),
    hurt: () => tone(0.32, (t) => [330, 233, 165, 117][Math.floor(t / 0.08)] ?? 100, pulse(0.125), (t) => Math.ceil((1 - t / 0.32) * 7) / 7),
    take: () => tone(0.34, (t) => note([0, 4, 7, 12, 16, 19][Math.floor(t / 0.055)] ?? 24, 523), pulse(0.25), (t) => 0.8 * (1 - t / 0.36)),
    end: () => mix([0, tone(1.3, (t) => note([0, 0, 0, 5, 7, 5, 7, 12, 12, 12, 12][Math.floor(t / 0.12)] ?? 12, 392), pulse(0.25), (t) => (t % 0.12 < 0.1 ? 0.7 : 0.2) * Math.min(1, (1.3 - t) * 4))], [0, tone(1.3, (t) => note([0, 0, 0, 5, 7, 5, 7, 12, 12, 12, 12][Math.floor(t / 0.12)] ?? 12, 98), (p) => Math.abs(p * 4 - 2) - 1, (t) => 0.8 * Math.min(1, (1.3 - t) * 4))]),
  },
  clay: {
    step: () => tone(0.11, (t) => 190 + 3200 * t, sine, (t) => 0.9 * Math.sin(Math.min(1, t / 0.1) * Math.PI)),
    hit: () => mix([0, tone(0.16, (t) => 420 * 2 ** (-t / 0.04) + 70, sine, (t) => 1.1 * fall(t, 0.04))], [0.01, wind(0.18, (t) => 700 + 900 * Math.sin(t * 60), 0.8, (t) => 0.6 * fall(t, 0.05))]),
    hurt: () => mix([0, wind(0.4, (t) => 1100 - 2200 * t, 0.92, (t) => 0.7 * fall(t, 0.1))], [0, tone(0.4, (t) => 260 - 420 * t, sine, (t) => fall(t, 0.09))]),
    take: () => mix([0, wood(note(3), 0.07)], [0.09, wood(note(7), 0.07)], [0.18, wood(note(10), 0.07)], [0.27, wood(note(15), 0.1)]),
    end: () => mix(...[0, 4, 7, 12, 7, 12, 16].map((n, i) => [i * 0.13, wood(note(n - 5), i === 6 ? 0.2 : 0.08)] as const), [0.78, wood(note(-17), 0.2)]),
  },
  paper: {
    step: () => mix([0, rustle(0.16, 900, 0.05)], [0.1, wood(330, 0.012), 0.35]),
    hit: () => mix([0, wind(0.08, () => 2600, 0.1, (t) => 1.1 * fall(t, 0.014, 0.001))], [0.02, rustle(0.24, 1400, 0.06)], [0, wood(240, 0.02), 0.8]),
    hurt: () => mix([0, rustle(0.45, 2600, 0.12), 1.2], [0, wind(0.4, (t) => 3400 - 5200 * t, 0.4, (t) => 0.6 * fall(t, 0.1))]),
    take: () => mix(...[12, 16, 19, 24].map((n, i) => [i * 0.075, bell(note(n), 0.7), 0.8] as const)),
    end: () => mix(...[0, 5, 9, 12, 9, 12, 17].map((n, i) => [i * 0.15, bell(note(n + 5), i === 6 ? 1.4 : 0.6), 0.8] as const), [0, rustle(1.2, 700, 0.4), 0.4]),
  },
};

/** A square wave sounds much louder than others that are as high. */
const LOUD: Readonly<Record<string, number>> = { pixels: 10000 };
function wav(wave: Wave, loud: number): Buffer {
  const most = wave.reduce((max, value) => Math.max(max, Math.abs(value)), 1e-6);
  const file = Buffer.alloc(44 + wave.length * 2);
  file.write("RIFF", 0); file.writeUInt32LE(36 + wave.length * 2, 4); file.write("WAVEfmt ", 8);
  file.writeUInt32LE(16, 16); file.writeUInt16LE(1, 20); file.writeUInt16LE(1, 22); file.writeUInt32LE(RATE, 24); file.writeUInt32LE(RATE * 2, 28); file.writeUInt16LE(2, 32); file.writeUInt16LE(16, 34);
  file.write("data", 36); file.writeUInt32LE(wave.length * 2, 40);
  // The last hundredth of a second goes to nothing, so that it does not click
  wave.forEach((value, i) => file.writeInt16LE(Math.round((value / most) * loud * Math.min(1, (wave.length - i) / (RATE / 100))), 44 + i * 2));
  return file;
}
for (const [look, sounds] of Object.entries(SOUNDS)) for (const [name, make] of Object.entries(sounds)) {
  const file = wav(make(), LOUD[look] ?? 26000);
  if (file.includes("NaN")) throw new Error(`${look}-${name} is broken`);
  writeFileSync(new URL(`../assets/${look}-${name}.wav`, import.meta.url), file);
}
console.log("25 sounds");
