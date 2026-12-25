/**
 * Makes all sounds of the game: assets/sounds/*.wav, and src/sound-facts.ts, which says how long and how loud each is.
 *
 *   node demos/museum-cat/tools/sounds.ts            all of them, some seconds
 *   node demos/museum-cat/tools/sounds.ts meow-1     only some
 *
 * The formulas are in recipes.ts. A new sound is an entry there, and a line in src/sounds.ts that plays it. A sound that has
 * no formula any more loses its file. `node demos/museum-cat/tools/listen.ts` plays a whole room into one file.
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { SOUNDS } from "./recipes.ts";
import type { Sound } from "./recipes.ts";
import { decodeWav, encodeWav, measureSound, RATE } from "./wav.ts";

function make({ seconds, make, loud = 0.9 }: Sound): Buffer {
  const sound = make(), count = Math.round(seconds * RATE);
  const raw = Float64Array.from({ length: count }, (_, i) => sound(i / RATE, i));
  // The middle of the wave belongs at 0, and both ends too, or it clicks.
  const middle = raw.reduce((sum, value) => sum + value, 0) / count;
  const values = raw.map((value, i) => (value - middle) * Math.min(1, i / 16, (count - 1 - i) / 320));
  const most = values.reduce((high, value) => Math.max(high, Math.abs(value)), 1e-9);
  return encodeWav([values.map((value) => (value / most) * loud)]);
}

const only = process.argv.slice(2), folder = new URL("../assets/sounds/", import.meta.url);
const strange = only.filter((name: string) => !SOUNDS[name]);
if (strange.length > 0) throw new Error(`There is no formula for ${strange.join(", ")}. There is one for ${Object.keys(SOUNDS).join(", ")}`);
mkdirSync(folder, { recursive: true });
for (const [name, sound] of Object.entries(SOUNDS)) if (only.length === 0 || only.includes(name)) writeFileSync(new URL(`${name}.wav`, folder), make(sound));
for (const file of readdirSync(folder)) if (!SOUNDS[file.replace(/\.wav$/, "")]) rmSync(new URL(file, folder));

let bytes = 0;
console.log("name          seconds   peak  loud dB  phone dB  late ms   bright Hz");
const lines = Object.keys(SOUNDS).map((name) => {
  const file = readFileSync(new URL(`${name}.wav`, folder)), facts = measureSound(decodeWav(file));
  bytes += file.length;
  console.log(`${name.padEnd(12)}${facts.seconds.toFixed(2).padStart(9)}${facts.peak.toFixed(2).padStart(7)}${facts.loud.toFixed(1).padStart(9)}${facts.phone.toFixed(1).padStart(10)}${String(facts.late).padStart(9)}${String(facts.bright).padStart(12)}`);
  return `  ${JSON.stringify(name)}: ${JSON.stringify(facts)},`;
});
writeFileSync(new URL("../src/sound-facts.ts", import.meta.url), `/** Made by tools/sounds.ts. Do not edit: change tools/recipes.ts and run it again. tools/wav.ts says what the numbers mean. */
export const SOUND_FACTS = {
${lines.join("\n")}
} as const;
export type SoundName = keyof typeof SOUND_FACTS;
`);
console.log(`${lines.length} sounds, ${Math.round(bytes / 1024)} KB`);
