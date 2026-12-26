/**
 * What a player hears while the game runs, as one file. For whoever has ears, and with numbers for all others.
 *
 * For scripts in `tools/`, never for a running game. See docs/making-sounds.md of the game template.
 */
import type { AudioCommand } from "../host/types.ts";
import { AssetError } from "./manifest.ts";
import { decodeWav, encodeWav, loudnessOf, toDb } from "./wav.ts";
import { RATE } from "./wave.ts";

export type Listening = Readonly<{
  /** Where to write, seen from the current folder: `.arcane/room.wav`. */
  file: string;
  /** Folder of the entry file of the game, seen from the script. Default: `../src`. */
  from?: string;
  /** How many frames to play, 60 for a second. */
  frames: number;
  /** Play one: `playFrame({ keysDown: ["d"] })` for a game, or `recordFrame(() => ...)` for a part of it. */
  frame: (i: number) => Readonly<{ audio: readonly AudioCommand[] }>;
  /** The file of a sound: `soundPath` of `runtime/testing`. */
  soundPath: (sound: number) => string;
}>;

type Values = NonNullable<ReturnType<typeof decodeWav>>;
type Playing = { path: string; from: number; at: number; volume: number; pan: number; pitch: number; loop: boolean; bus: string; low: number; kept: [number, number]; echo?: { loud: number } };

/** Mixes what the frames play. Files that are not WAV with 16 bits are left out and named. */
export function mix(count: number, frame: Listening["frame"], soundPath: Listening["soundPath"], read: (path: string) => Uint8Array | null) {
  const files = new Map<string, Values | null>(), playing = new Map<number, Playing[]>();
  const buses: Record<string, number> = {}, played = new Map<string, number>(), loudest = new Map<string, Float64Array>();
  const seconds = count / 60 + 2, left = new Float64Array(Math.ceil(seconds * RATE)), right = new Float64Array(left.length);
  let master = 1;
  const file = (path: string): Values | null => {
    if (!files.has(path)) { const bytes = read(path); files.set(path, bytes && decodeWav(bytes)); }
    return files.get(path)!;
  };
  const take = (command: AudioCommand, now: number): void => {
    switch (command.type) {
      case "play": {
        const path = soundPath(command.sound);
        played.set(path, (played.get(path) ?? 0) + 1);
        const one: Playing = {
          path, from: now + Math.round((command.delay / 1000) * RATE), at: 0, volume: command.volume, pan: command.pan, pitch: command.pitch, loop: command.loop, bus: command.bus,
          low: command.lowPassFreq > 0 ? 1 - Math.exp((-2 * Math.PI * command.lowPassFreq) / RATE) : 1, kept: [0, 0],
        };
        // An echo is the same sound once more
        const echo: Playing[] = command.echo > 0 ? [{ ...one, kept: [0, 0], from: one.from + Math.round((command.echoDelay / 1000) * RATE), echo: { loud: command.echo } }] : [];
        playing.set(command.instance, [one, ...echo]);
        break;
      }
      case "place": for (const { instance, volume, pan } of command.sounds) for (const one of playing.get(instance) ?? []) Object.assign(one, { volume, pan }); break;
      case "instanceVolume": for (const one of playing.get(command.instance) ?? []) one.volume = command.volume; break;
      case "stop": playing.delete(command.instance); break;
      case "stopAll": playing.clear(); break;
      case "busVolume": buses[command.bus] = command.volume; break;
      case "masterVolume": master = command.volume; break;
    }
  };
  for (let i = 0; i < Math.ceil(seconds * 60); i++) {
    const start = Math.floor((i * RATE) / 60), end = Math.min(left.length, Math.floor(((i + 1) * RATE) / 60));
    if (i < count) for (const command of frame(i).audio) take(command, start);
    for (const [instance, parts] of playing) {
      const going = parts.filter((one) => add(one, start, end));
      if (going.length === 0) playing.delete(instance);
    }
  }
  /** Adds the values of one frame. False when the sound has ended. */
  function add(one: Playing, start: number, end: number): boolean {
    const source = file(one.path);
    if (!source) return false;
    const { values, rate } = source, step = (one.pitch * rate) / RATE, angle = ((one.pan + 1) * Math.PI) / 4;
    const loud = one.volume * (buses[one.bus] ?? 1) * master * (one.echo?.loud ?? 1), own = loudest.get(one.path) ?? new Float64Array(left.length);
    loudest.set(one.path, own);
    for (let i = Math.max(start, one.from); i < end; i++) {
      if (one.at >= values.length - 1) {
        if (!one.loop) return false;
        one.at -= values.length - 1;
      }
      const k = Math.floor(one.at);
      one.kept[0] += ((values[k] + (values[k + 1] - values[k]) * (one.at - k)) - one.kept[0]) * one.low;
      const value = one.kept[0] * loud;
      left[i] += value * Math.cos(angle);
      right[i] += value * Math.sin(angle);
      own[i] += value * Math.SQRT1_2;
      one.at += step;
    }
    return true;
  }
  const missing = [...files].filter(([, values]) => !values).map(([path]) => path);
  return { channels: [left, right] as const, played, loudest, missing };
}

/** What was mixed, in numbers. */
export function reportOf({ channels, played, loudest, missing }: ReturnType<typeof mix>): string {
  const curves = channels.map((values) => loudnessOf(values)), curve = curves[0].map((value, i) => Math.max(value, curves[1][i]));
  const top = curve.reduce((best, value, i) => (value > curve[best] ? i : best), 0);
  const cut = channels.reduce((sum, values) => sum + values.reduce((many, value) => many + (Math.abs(value) >= 1 ? 1 : 0), 0), 0);
  const total = [...played.values()].reduce((a, b) => a + b, 0);
  const rows = [...played].map(([path, times]) => ({ path, times, loud: toDb(Math.max(0, ...loudnessOf(loudest.get(path) ?? new Float64Array(1)))) })).sort((a, b) => b.loud - a.loud);
  const wide = Math.max(8, ...rows.map(({ path }) => path.length)) + 2;
  return [
    `${total} sounds. The loudest moment is at ${(top * 0.05).toFixed(1)} s with ${toDb(curve[top]).toFixed(1)} dB`,
    cut > 0 ? `${cut} values are cut off, which rattles. Turn something down` : "Nothing is cut off",
    `${"file".padEnd(wide)}times       loudest dB`,
    ...rows.map(({ path, times, loud }) => `${path.padEnd(wide)}${String(times).padStart(5)}${(missing.includes(path) ? "not in the file" : loud.toFixed(1)).padStart(17)}`),
    ...(missing.length ? ["Only WAV files with 16 bits are mixed. A browser or `arcane dev` plays the others too"] : []),
  ].join("\n");
}

/**
 * Play some frames of a game and write what one would hear, left and right.
 *
 * @param script - `import.meta.url`
 */
export async function listen(script: string, { file, from = "../src", frames, frame, soundPath }: Listening): Promise<void> {
  // Only Node has files. The names are not for the type check
  const [{ existsSync, mkdirSync, readFileSync, writeFileSync }, { dirname, resolve }, { fileURLToPath }] =
    await Promise.all(["node:fs", "node:path", "node:url"].map((name) => import(name)));
  const folder = resolve(fileURLToPath(script), "..", from);
  const mixed = mix(frames, frame, soundPath, (path) => {
    const at = resolve(folder, path);
    if (!existsSync(at)) throw new AssetError([`There is no ${at}. The option \`from\` is the folder of the entry file of the game, seen from the script`]);
    return readFileSync(at);
  });
  mkdirSync(dirname(resolve(file)), { recursive: true });
  writeFileSync(file, encodeWav(mixed.channels));
  console.log(`${file}\n${reportOf(mixed)}`);
}
