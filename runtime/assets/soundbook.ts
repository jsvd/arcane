/** Turns recipes into values, says what ears would say about them, and writes the module that a game imports. */
import { AssetError } from "./manifest.ts";
import { encodeWav, loudnessOf, measure, toDb } from "./wav.ts";
import type { SoundFacts } from "./wav.ts";
import { RATE } from "./wave.ts";
import type { Wave } from "./wave.ts";

/** How one sound is made. */
export type Recipe = Readonly<{
  seconds: number;
  /**
   * Makes the sound: a function of the time in seconds. Only its shape matters, because it is made as loud as `loud`.
   * Blocks that remember something, such as `noise()`, are made in here and called once for each `t`.
   */
  make: (version: number) => Wave;
  /** The highest value of the wave, up to 0.95. Default: 0.9. */
  loud?: number;
  /** For what is heard often: how many versions to make. `make` gets 1, 2, 3 and so on, and the game plays them in turn. Default: 1. */
  versions?: number;
  /** For wind, an engine, a fire: the end flows into the beginning, so that `loop: true` of `playSound()` has no gap. Default: false. */
  loop?: boolean;
}>;

export type SoundBook = Readonly<{
  /** Name of the module, such as `forge`. */
  id: string;
  sounds: Readonly<Record<string, Recipe>>;
  /** Where the files go, seen from the script. Default: `../src/assets/sounds`. */
  folder?: string;
}>;

export type MadeSound = Readonly<{ name: string; file: string; bytes: Uint8Array; facts: SoundFacts; advice: readonly string[] }>;

const NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const LONGEST = 30;

/** Mistakes that need no listening. */
export function bookProblems({ id, sounds }: SoundBook): string[] {
  const problems: string[] = [];
  if (!NAME.test(id)) problems.push(`The id "${id}" must be lower case, such as "forge" or "old-forge"`);
  if (Object.keys(sounds).length === 0) problems.push("sounds has no sound");
  const files = new Map<string, string>();
  for (const [name, { seconds, loud = 0.9, versions = 1 }] of Object.entries(sounds)) {
    if (!NAME.test(name)) problems.push(`sounds.${name}: a name must be lower case, such as "step" or "door-open"`);
    if (!(seconds >= 0.02 && seconds <= LONGEST)) problems.push(`sounds.${name}.seconds must be from 0.02 to ${LONGEST}, not ${seconds}`);
    if (!(loud > 0 && loud <= 0.95)) problems.push(`sounds.${name}.loud must be above 0 and at most 0.95, not ${loud}`);
    if (!(Number.isInteger(versions) && versions >= 1 && versions <= 16)) problems.push(`sounds.${name}.versions must be a whole number from 1 to 16, not ${versions}`);
    else for (const file of filesOf(name, versions)) {
      if (files.has(file)) problems.push(`sounds.${name} and sounds.${files.get(file)} would both be ${file}`);
      files.set(file, name);
    }
  }
  return problems;
}

const filesOf = (name: string, versions = 1): string[] => versions === 1 ? [`${name}.wav`] : Array.from({ length: versions }, (_, i) => `${name}-${i + 1}.wav`);

/** Makes every version of every sound. */
export function makeSounds(book: SoundBook): MadeSound[] {
  const problems = bookProblems(book);
  if (problems.length) throw new AssetError(problems);
  const made = Object.entries(book.sounds).flatMap(([name, recipe]) => {
    const versions = filesOf(name, recipe.versions).map((file, i) => ({ file, ...render(recipe, i + 1) }));
    versions.forEach(({ problem }, i) => { if (problem) problems.push(`sounds.${name}${recipe.versions ? ` (version ${i + 1})` : ""}: ${problem}`); });
    // One high value more would make a version quieter than its brothers, so all of them become as loud as the quietest
    const louds = versions.map(({ values }) => Math.max(...loudnessOf(values))), least = Math.min(...louds);
    return versions.map(({ file, values, advice }, i) => {
      const even = versions.length > 1 && least > 0 ? values.map((value) => value * (least / louds[i])) : values;
      return { name, file, bytes: encodeWav([even]), facts: measure(even), advice };
    });
  });
  if (problems.length) throw new AssetError(problems);
  return compare(made);
}

/** The values of one version, from -1 to 1. */
function render({ seconds, make, loud = 0.9, loop = false }: Recipe, version: number): { values: Float64Array; advice: string[]; problem?: string } {
  const sound = make(version), count = Math.round(seconds * RATE), more = loop ? Math.round(count / 4) : 0;
  const raw = Float64Array.from({ length: count + more }, (_, i) => sound(i / RATE, i));
  const wrong = raw.findIndex((value) => !Number.isFinite(value));
  if (wrong >= 0) return { values: raw.fill(0), advice: [], problem: `make() gave ${sound(wrong / RATE, wrong)} at ${(wrong / RATE).toFixed(3)} s, which is no pressure` };
  // The middle of the wave belongs at 0, and both ends too, or it clicks
  const middle = raw.reduce((sum, value) => sum + value, 0) / raw.length;
  // What would come after the end of a loop fades out over its beginning, which fades in. A hiss keeps its strength so
  const values = loop
    ? raw.slice(0, count).map((value, i) => (i < more ? (value - middle) * Math.sin((Math.PI * i) / (2 * more)) + (raw[count + i] - middle) * Math.cos((Math.PI * i) / (2 * more)) : value - middle))
    : raw.map((value, i) => (value - middle) * Math.min(1, i / 16, (count - 1 - i) / 320));
  const most = values.reduce((high, value) => Math.max(high, Math.abs(value)), 0);
  if (most < 1e-6) return { values, advice: [], problem: "it is silent" };
  return { values: values.map((value) => (value / most) * loud), advice: loop ? [] : shapeAdvice(raw.map((value) => value - middle), seconds) };
}

const QUIET = 0.001;
/** What is wrong with the beginning and the end. */
function shapeAdvice(raw: Float64Array, seconds: number): string[] {
  const advice: string[] = [], parts = loudnessOf(raw, 0.01), most = Math.max(...parts);
  // The end was cut if it is still strong right before
  const end = toDb(parts.at(-2)! / most);
  if (parts.length > 4 && end > -20) advice.push(`it is cut off: ${Math.round(-end)} dB below its loudest moment at the end. Make it longer, or let it fall sooner`);
  const heard = parts.reduce((last, value, i) => (value > most * QUIET ? i : last), 0);
  const long = (heard + 2) / 100;
  if (seconds - long > 0.25) advice.push(`nothing is heard after ${long.toFixed(2)} s. \`seconds: ${long.toFixed(2)}\` is enough`);
  return advice;
}

/** What only the numbers of all of them tell. */
function compare(made: readonly MadeSound[]): MadeSound[] {
  const sorted = made.map(({ facts }) => facts.loud).sort((a, b) => a - b), usual = sorted[Math.floor(sorted.length / 2)];
  return made.map((sound) => {
    const { late, loud, phone } = sound.facts, advice = [...sound.advice];
    if (late > 60) advice.push(`it begins ${late} ms late, which feels slow if it answers a key`);
    if (phone < loud - 20) advice.push(`a phone plays almost nothing of it, because it is so deep. Add something above 500 Hz`);
    if (made.length > 2 && loud > usual + 10) advice.push(`it is ${Math.round(loud - usual)} dB louder than the others usually are`);
    return { ...sound, advice };
  });
}

/** What the script prints: a line for each file, and then what to look at. */
export function tableOf(made: readonly MadeSound[]): string {
  const wide = Math.max(12, ...made.map(({ file }) => file.length));
  const lines = made.map(({ file, facts: { seconds, loud, phone, late, bright } }) =>
    `${file.padEnd(wide)}${seconds.toFixed(2).padStart(8)}${loud.toFixed(1).padStart(9)}${phone.toFixed(1).padStart(10)}${String(late).padStart(9)}${String(bright).padStart(11)}`);
  const advice = made.flatMap(({ file, advice }) => advice.map((text) => `  ${file}: ${text}`));
  return [`${"".padEnd(wide)} seconds  loud dB  phone dB  late ms  bright Hz`, ...lines, ...(advice.length ? ["Look at:", ...advice] : [])].join("\n");
}

/** The module for the game. */
export function moduleOf({ id }: SoundBook, made: readonly MadeSound[], script: string): string {
  const names = [...new Set(made.map(({ name }) => name))];
  const entry = (name: string): string => {
    const own = made.filter((sound) => sound.name === name), facts = own.map((sound) => sound.facts);
    const files = own.map(({ file }) => JSON.stringify(file)).join(", ");
    return `    ${JSON.stringify(name)}: { files: [${files}], seconds: ${Math.max(...facts.map(({ seconds }) => seconds))}, loud: ${Math.max(...facts.map(({ loud }) => loud))} },`;
  };
  const variable = id.replace(/-(\w)/g, (_, letter) => letter.toUpperCase());
  return `// Made by ${script}. Do not edit: change the script and run it again.
// \`loud\` is in dB below the most that a file can hold. For loadSounds() of @arcane/runtime/rendering.
export const ${variable} = {
  id: ${JSON.stringify(id)},
  sounds: {
${names.map(entry).join("\n")}
  },
} as const;
`;
}
