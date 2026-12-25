/**
 * Plays a way of src/pilot.ts and writes what one would hear into a file, with left and right, and says how loud it is.
 *
 *   node demos/museum-cat/tools/listen.ts robTheShelves shelves                 .arcane/listen/robTheShelves.wav
 *   node demos/museum-cat/tools/listen.ts robFirstRoom first-vase 0             the last number is the music, from 0 to 10
 *
 * It asks src/sounds.ts and src/music.ts as the window does, tick by tick. For whoever has ears: listen to the file.
 * For all others there are numbers: the loudest moment, what is cut off, and how loud each kind of sound comes out.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { decodeWav, encodeWav, loudnessOf, RATE, toDb } from "./wav.ts";
import { recordFrame } from "../../../runtime/testing/index.ts";
import { createWorld, step } from "../../../runtime/sim/index.ts";
import { game } from "../src/game.ts";
import { actionsFor } from "../src/evidence.ts";
import { createPilot } from "../src/pilot.ts";
import * as pilots from "../src/pilot.ts";
import { roomBounds } from "../src/render.ts";
import { levelOf } from "../src/level.ts";
import { SOUND_FACTS } from "../src/sound-facts.ts";
import { createHearing, loadSounds, nameOfSound, setLoudness, soundsOf } from "../src/sounds.ts";
import { createMusic, moodOf, updateMusic } from "../src/music.ts";

const ways = pilots as unknown as Record<string, (pilot: unknown) => void>;
const [way = "robTheShelves", level = "shelves", loudMusic = "7"] = process.argv.slice(2);
if (!ways[way]) throw new Error(`There is no way "${way}" in src/pilot.ts`);
loadSounds();

type Played = { at: number; name: string; volume: number; pan: number; pitch: number; bus: string; until: number };
const played = new Map<number, Played>();
const buses: Record<string, number> = { sfx: 1, music: 1, ambient: 1, voice: 1 };
let master = 1, tick = 0;
/** Takes down what the game plays in a tick. */
function note(draw: () => void): void {
  for (const command of recordFrame(draw).audio) {
    if (command.type === "play") played.set(command.instance, { at: tick / 60, name: nameOfSound(command.sound), volume: command.volume * buses[command.bus], pan: command.pan, pitch: command.pitch, bus: command.bus, until: Infinity });
    else if (command.type === "stop") played.get(command.instance)!.until = tick / 60;
    else if (command.type === "busVolume") buses[command.bus] = command.volume;
    else if (command.type === "masterVolume") master = command.volume;
    else throw new Error(`listen.ts does not know ${command.type}`);
  }
}

let world = createWorld(game, { seed: 1, options: { level } }), before: readonly string[] = [];
const hearing = createHearing(), music = createMusic();
note(() => setLoudness(10, Number(loudMusic)));
function press(keys: readonly string[]): void {
  const old = world, result = step(game, world, actionsFor(keys, world.state, before));
  world = result.world;
  before = keys;
  const { x0, x1 } = roomBounds(levelOf(world.state));
  note(() => { soundsOf(hearing, result.events, old.state, world.state, { cat: world.state.cat, x0, x1 }); updateMusic(music, 1 / 60, moodOf(world.state)); });
  tick++;
}
ways[way](createPilot(() => world.state, press));
for (let i = 0; i < 240; i++) press([]);

const count = Math.ceil((tick / 60 + 2.5) * RATE);
const files = new Map(Object.keys(SOUND_FACTS).map((name) => [name, decodeWav(readFileSync(new URL(`../assets/sounds/${name}.wav`, import.meta.url)))]));
const mix = (wanted: (sound: Played) => boolean): [Float64Array, Float64Array] => {
  const left = new Float64Array(count), right = new Float64Array(count);
  for (const sound of played.values()) {
    if (!wanted(sound)) continue;
    const values = files.get(sound.name)!, start = Math.round(sound.at * RATE), angle = ((sound.pan + 1) * Math.PI) / 4;
    const stop = Math.min(count, sound.until === Infinity ? count : Math.round(sound.until * RATE));
    for (let i = start, at = 0; i < stop && at < values.length - 1; i++, at += sound.pitch) {
      const k = Math.floor(at), value = (values[k] + (values[k + 1] - values[k]) * (at - k)) * sound.volume * master;
      left[i] += value * Math.cos(angle); right[i] += value * Math.sin(angle);
    }
  }
  return [left, right];
};
const loudest = (channels: readonly Float64Array[]): number[] => { const [a, b] = channels.map((values) => loudnessOf(values)); return a.map((value, i) => Math.max(value, b[i])); };

const all = mix(() => true);
const folder = ".arcane/listen";
mkdirSync(folder, { recursive: true });
writeFileSync(`${folder}/${way}.wav`, encodeWav(all));
const peak = Math.max(...all.map((values) => values.reduce((most, value) => Math.max(most, Math.abs(value)), 0)));
const cut = all.reduce((sum, values) => sum + values.filter((value) => Math.abs(value) >= 1).length, 0);
const curve = loudest(all), top = curve.indexOf(Math.max(...curve));
console.log(`.arcane/listen/${way}.wav  ${(count / RATE).toFixed(0)} s, ${played.size} sounds. Highest value ${peak.toFixed(2)}, ${cut} values cut off`);
console.log(`Loudest at ${(top * 0.05).toFixed(1)} s with ${toDb(curve[top]).toFixed(1)} dB: ${[...played.values()].filter(({ at, name }) => at <= top * 0.05 + 0.05 && at + SOUND_FACTS[name as keyof typeof SOUND_FACTS].seconds > top * 0.05).map(({ name }) => name).join(", ")}`);
console.log("\nkind        times   loudest dB   usual dB");
const kindOf = ({ name, bus }: Played): string => (bus === "music" ? (name.startsWith("t") ? "clock" : "music") : name.replace(/-\d$/, ""));
for (const kind of [...new Set([...played.values()].map(kindOf))].sort()) {
  const own = loudest(mix((sound) => kindOf(sound) === kind)).filter((value) => value > 0.0005).sort((a, b) => a - b);
  console.log(`${kind.padEnd(12)}${String([...played.values()].filter((sound) => kindOf(sound) === kind).length).padStart(5)}${toDb(own.at(-1) ?? 0).toFixed(1).padStart(13)}${toDb(own[Math.floor(own.length / 2)] ?? 0).toFixed(1).padStart(11)}`);
}
