import { tween } from "../tweening/tween.ts";
import { draft, takeSoundsEnded } from "../host/frame.ts";
import { host } from "../host/index.ts";
import { _refuseEffectInRule } from "../sim/rule-scope.ts";
import { wavFile } from "./wav-file.ts";

/**
 * Opaque handle to a loaded sound. Returned by {@link loadSound}.
 * IDs start at 1.
 */
export type SoundId = number;

/**
 * Unique identifier for a sound instance. Each call to {@link playSound} or
 * {@link playSoundAt} returns a new InstanceId.
 */
export type InstanceId = number;

/**
 * Audio bus identifier for grouping sounds.
 * - "sfx" — Sound effects (default)
 * - "music" — Background music
 * - "ambient" — Ambient loops
 * - "voice" — Dialog and voice-over
 */
export type AudioBus = "sfx" | "music" | "ambient" | "voice";

/** Options for {@link playSound}. */
export type PlayOptions = {
  /** Playback volume, 0.0 (silent) to 1.0 (full). Default: 1.0. */
  volume?: number;
  /** If true, sound loops until stopped. Default: false. */
  loop?: boolean;
  /** Audio bus to route this sound through. Default: "sfx". */
  bus?: AudioBus;
  /** From -1 (left) to 1 (right). Default: 0. {@link playSoundAt} works it out from the place. */
  pan?: number;
  /** Playback pitch multiplier. 1.0 = normal, 2.0 = double speed. Default: 1.0. */
  pitch?: number;
  /** Random pitch variation amount added/subtracted from pitch. Default: 0.0. */
  pitchVariation?: number;
  /** Low-pass filter cutoff frequency in Hz. 0 = disabled. Default: 0. */
  lowPassFreq?: number;
  /** How loud the sound comes back once, compared with the sound itself. 0 = no echo. Default: 0. */
  echo?: number;
  /** Milliseconds until the echo, at most 1000. Default: 150. */
  echoDelay?: number;
  /**
   * Milliseconds until the sound starts. Default: 0. Sounds of one frame keep time with each other, so play a
   * whole bar at once instead of each note in its frame. {@link stopInstance} also stops one that has not started.
   */
  delay?: number;
};

/** Options for {@link playSoundAt}. Distances are in world units. */
export type SpatialOptions = Omit<PlayOptions, "pan"> & {
  /** World X coordinate of the sound. */
  x: number;
  /** World Y coordinate of the sound. */
  y: number;
  /** From here on the sound is silent. Default: 500. */
  maxDistance?: number;
  /** Up to here the sound has its full volume. From here to `maxDistance` it gets evenly quieter. Default: a tenth of it. */
  refDistance?: number;
};

/** Pool configuration for limiting concurrent instances of a sound. */
export type PoolConfig = {
  /** Maximum concurrent instances. Default: unlimited. */
  maxInstances?: number;
  /** What to do when pool is full: "oldest" = stop oldest, "reject" = don't play new. Default: "oldest". */
  policy?: "oldest" | "reject";
};

/** Module state for instance tracking */
let nextInstanceId = 1;
const activeInstances = new Map<InstanceId, { soundId: SoundId; loop: boolean; startTime: number }>();
const poolConfigs = new Map<SoundId, PoolConfig>();
const busVolumes = new Map<AudioBus, number>();
let listenerX = 0;
let listenerY = 0;
type Place = { x: number; y: number; maxDistance: number; refDistance: number; volume: number };
const spatialInstances = new Map<InstanceId, Place & { loop: boolean }>();

/** How a sound at a place comes to the listener. Both hosts get the numbers, so that they cannot differ. */
function heard({ x, y, maxDistance, refDistance, volume }: Place): { volume: number; pan: number } {
  const distance = Math.hypot(x - listenerX, y - listenerY);
  const part = distance >= maxDistance ? 0 : distance <= refDistance ? 1 : (maxDistance - distance) / (maxDistance - refDistance);
  return { volume: volume * part, pan: Math.max(-1, Math.min(1, (x - listenerX) / maxDistance)) };
}

function forgetEnded(): void {
  for (const id of takeSoundsEnded()) {
    activeInstances.delete(id);
    spatialInstances.delete(id);
  }
}

/**
 * Remember a sound. A host need not say when one ends, so without a limit every shot of a long game
 * would stay here, and its position would be sent on each frame. Loops go on, so they are never forgotten.
 */
const MAX_REMEMBERED = 256;
function remember<T extends { loop: boolean }>(instances: Map<InstanceId, T>, id: InstanceId, instance: T): void {
  instances.set(id, instance);
  if (instances.size <= MAX_REMEMBERED) return;
  for (const [oldest, { loop }] of instances) {
    if (loop) continue;
    instances.delete(oldest);
    return;
  }
}

let currentMusicInstance: InstanceId = 0;

// Initialize bus volumes to 1.0
busVolumes.set("sfx", 1.0);
busVolumes.set("music", 1.0);
busVolumes.set("ambient", 1.0);
busVolumes.set("voice", 1.0);

/**
 * Load a sound file (WAV, OGG, MP3). Returns an opaque sound handle.
 * Caches by path -- loading the same path twice returns the same handle.
 *
 * @param path - File path to an audio file (relative to game entry file or absolute).
 * @returns Sound handle for use with playSound().
 */
export function loadSound(path: string): SoundId {
  return known(host.load({ type: "sound", path }), path);
}

/**
 * Make a sound from numbers, without a file. As with `uploadRgbaTexture()`, the name is what counts: the same one
 * gives the sound that was made first. Work out the samples once and not in every frame.
 *
 * @param name - Any name that no other sound has.
 * @param samples - From -1 to 1. For stereo, one list for the left and one for the right.
 * @param options.rate - Samples per second. Default: 44100.
 *
 * @example
 * const rate = 44100;
 * const beep = uploadSound("beep", Float32Array.from({ length: rate / 5 }, (_, i) =>
 *   Math.sin((i / rate) * 880 * Math.PI * 2) * 0.4 * (1 - i / (rate / 5))));
 * playSound(beep);
 */
export function uploadSound(
  name: string,
  samples: Float32Array | readonly [left: Float32Array, right: Float32Array],
  options?: { rate?: number },
): SoundId {
  const channels = samples instanceof Float32Array ? [samples] : samples;
  const rate = options?.rate ?? 44100;
  if (!Number.isInteger(rate) || rate < 1000 || rate > 192000) {
    throw new Error(`uploadSound("${name}"): rate is ${rate}, and has to be a whole number from 1000 to 192000`);
  }
  const lengths = channels.map(({ length }) => length);
  if (!lengths[0] || lengths.some((length) => length !== lengths[0])) {
    throw new Error(`uploadSound("${name}"): every channel needs the same number of samples, and at least one. There are ${lengths.join(" and ")}`);
  }
  const wrong = channels.map((values) => values.findIndex((value) => !Number.isFinite(value))).find((at) => at >= 0);
  if (wrong !== undefined) throw new Error(`uploadSound("${name}"): sample ${wrong} is not a finite number`);
  return known(host.load({ type: "sound-bytes", name, bytes: wavFile(channels, rate) }), name);
}

// --- Giving sounds back ---

/** What {@link unloadSound} takes, with a name for messages. */
const names = new Map<SoundId, string>();
/** Sounds that were given back. The value says whether that was reported when somebody played one. */
const released = new Map<SoundId, { name: string; reported: boolean }>();

function known(id: SoundId, name: string): SoundId {
  names.set(id, name);
  return id;
}

/**
 * Free the memory of a sound, and stop what plays of it. For music and sounds that only one part of a game needs, when
 * that part ends. A browser keeps sounds decoded: a minute of stereo takes 23 MB, however small its file is.
 *
 * **It is gone for everybody.** `loadSound()` gives the same number to all who ask for a file. Who still plays it hears
 * nothing and gets 0, and the terminal says which sound it was. Giving it back twice does nothing.
 *
 * Loading the file again gives a new number, so ask `loadSound()` again and do not keep the old one. `playMusic()` and
 * `crossfadeMusic()` do that themselves. Limits of {@link setPoolConfig} are for the old number.
 *
 * @param id - From loadSound() or uploadSound(). For all of loadSounds(), there is {@link unloadSounds}.
 *
 * @example
 * // The music of the harbor is heard only there
 * stopInstance(music);
 * unloadSound(loadSound("assets/harbor.mp3"));
 */
export function unloadSound(id: SoundId): void {
  if (released.has(id)) return;
  const name = names.get(id);
  if (name === undefined) throw new Error(`unloadSound(): ${id} is not from loadSound() or uploadSound()`);
  names.delete(id);
  released.set(id, { name, reported: false });
  poolConfigs.delete(id);
  for (const [instance, { soundId }] of activeInstances) {
    if (soundId !== id) continue;
    activeInstances.delete(instance);
    spatialInstances.delete(instance);
  }
  // The host frees it at once, and hears only at the end of the frame what was played in it
  draft.audio = draft.audio.filter((command) => command.type !== "play" || command.sound !== id);
  host.release("sound", id);
}

/** Whether a sound was given back. The first time, the terminal says so. */
function isGone(id: SoundId): boolean {
  const sound = released.get(id);
  if (sound && !sound.reported) {
    sound.reported = true;
    console.warn(`[arcane] Sound ${id}, "${sound.name}", is played after unloadSound(), so nothing is heard. ` +
      "Load it again, and use the number that this gives");
  }
  return !!sound;
}

/**
 * Play a loaded sound effect and return an instance ID for later control.
 *
 * @param id - Sound handle from loadSound().
 * @param options - Volume, loop, bus, pan, pitch, effects settings.
 * @returns Unique instance ID for controlling this sound instance, or 0 if a full pool rejected it or {@link unloadSound} freed it.
 */
export function playSound(id: SoundId, options?: PlayOptions): InstanceId {
  _refuseEffectInRule("playSound");
  if (isGone(id)) return 0;
  forgetEnded();
  const instanceId = nextInstanceId++;
  const bus = options?.bus ?? "sfx";
  const loop_ = options?.loop ?? false;

  remember(activeInstances, instanceId, { soundId: id, loop: loop_, startTime: Date.now() });

  // Check pool limits
  const poolCfg = poolConfigs.get(id);
  if (poolCfg?.maxInstances !== undefined) {
    const currentCount = Array.from(activeInstances.values()).filter(
      (inst) => inst.soundId === id
    ).length;

    if (currentCount > poolCfg.maxInstances) {
      if (poolCfg.policy === "reject") {
        activeInstances.delete(instanceId);
        return 0;
      } else {
        // Stop oldest instance
        let oldestId: InstanceId | null = null;
        let oldestTime = Infinity;
        for (const [instId, inst] of activeInstances) {
          if (inst.soundId === id && inst.startTime < oldestTime) {
            oldestTime = inst.startTime;
            oldestId = instId;
          }
        }
        if (oldestId !== null) {
          activeInstances.delete(oldestId);
          spatialInstances.delete(oldestId);
          draft.audio.push({ type: "stop", instance: oldestId });
        }
      }
    }
  }

  const volume = options?.volume ?? 1.0;
  const pan = options?.pan ?? 0.0;
  let pitch = options?.pitch ?? 1.0;
  const pitchVariation = options?.pitchVariation ?? 0.0;

  // Apply pitch variation
  if (pitchVariation > 0) {
    pitch += (Math.random() * 2 - 1) * pitchVariation;
  }

  draft.audio.push({
    type: "play", sound: id, instance: instanceId, volume, loop: loop_, bus, pan, pitch,
    lowPassFreq: options?.lowPassFreq ?? 0, echo: options?.echo ?? 0, echoDelay: Math.min(options?.echoDelay ?? 150, 1000),
    delay: Math.max(0, options?.delay ?? 0),
  });

  return instanceId;
}

/**
 * Load and play a sound file as looping background music.
 * Convenience function combining loadSound() + playSound() with loop: true and bus: "music".
 *
 * @param path - File path to an audio file.
 * @param volume - Playback volume, 0.0-1.0. Default: 1.0.
 * @returns Instance ID for controlling this music instance.
 */
export function playMusic(path: string, volume: number = 1.0): InstanceId {
  const id = loadSound(path);
  const instanceId = playSound(id, { volume, loop: true, bus: "music" });
  currentMusicInstance = instanceId;
  return instanceId;
}

/**
 * Stop all currently playing sounds and music.
 */
export function stopAll(): void {
  activeInstances.clear();
  spatialInstances.clear();
  draft.audio.push({ type: "stopAll" });
}

/**
 * Set the master volume for all audio output.
 *
 * @param volume - Master volume level, 0.0 (mute) to 1.0 (full). Values outside this range are not clamped.
 */
export function setVolume(volume: number): void {
  draft.audio.push({ type: "masterVolume", volume });
}

/**
 * Play a sound at a place in the world. Its volume falls with the distance from the listener, and it comes from the
 * side on which it is: at `maxDistance` beside the listener, all from there.
 *
 * Call {@link updateSpatialAudio} in each frame if the listener moves while sounds play. For other rules, such as ears
 * on the player and left and right on the screen, work out `volume` and `pan` yourself and use {@link playSound}.
 *
 * @param id - Sound handle from loadSound().
 * @param options - Place, distances, and what playSound() takes.
 * @returns Unique instance ID for controlling this sound instance, or 0 if a full pool rejected it.
 */
export function playSoundAt(id: SoundId, options: SpatialOptions): InstanceId {
  _refuseEffectInRule("playSoundAt");
  const { x, y, maxDistance = 500, refDistance = maxDistance / 10, volume = 1, loop = false } = options;
  const place = { x, y, maxDistance, refDistance, volume, loop };
  const instanceId = playSound(id, { ...options, ...heard(place) });
  if (instanceId) remember(spatialInstances, instanceId, place);
  return instanceId;
}

/** Sounds by name, as `sounds()` of `runtime/assets/sound.ts` writes them. One name may have several files. */
export type SoundSetDef = Readonly<{ id: string; sounds: Readonly<Record<string, Readonly<{ files: readonly string[]; seconds: number }>>> }>;

/** Loaded by {@link loadSounds}. */
export type SoundSet<Name extends string = string> = Readonly<{
  /** Play a sound as {@link playSound} does. If it has several files, they take turns, so that steps do not repeat like a machine. */
  play(name: Name, options?: PlayOptions): InstanceId;
  /** The same at a place in the world, as {@link playSoundAt} does. */
  playAt(name: Name, options: SpatialOptions): InstanceId;
}>;

/**
 * Load all sounds of a module that `sounds()` made. A wrong name is a type error.
 *
 * @param def - From the module.
 * @param options - `basePath` is the folder of the files, relative to the game entry file.
 *
 * @example
 * const forgeSounds = loadSounds({
 *   id: "forge",
 *   sounds: { hammer: { files: ["hammer-1.wav", "hammer-2.wav"], seconds: 0.7 } },
 * }, { basePath: "assets/sounds/" });
 *
 * forgeSounds.play("hammer", { volume: 0.6 });
 */
export function loadSounds<Def extends SoundSetDef>(def: Def, options: { basePath?: string } = {}): SoundSet<keyof Def["sounds"] & string> {
  const loaded = new Map(Object.entries(def.sounds).map(([name, { files }]) => [name, { turn: 0, ids: files.map((file) => loadSound((options.basePath ?? "") + file)) }]));
  const next = (name: string): SoundId => {
    const sound = loaded.get(name);
    if (!sound) throw new Error(`"${def.id}" has no sound "${name}". It has ${[...loaded.keys()].join(", ")}`);
    return sound.ids[sound.turn++ % sound.ids.length];
  };
  const set: SoundSet<keyof Def["sounds"] & string> = {
    play: (name, how) => playSound(next(name), how),
    playAt: (name, how) => playSoundAt(next(name), how),
  };
  idsOf.set(set, [...loaded.values()].flatMap(({ ids }) => ids));
  return set;
}

const idsOf = new WeakMap<SoundSet, readonly SoundId[]>();

/**
 * Free the memory of all sounds of a set, for example between two levels, and stop what plays of them. To use them
 * again, call {@link loadSounds} again. A file that another set has too is gone there as well. See {@link unloadSound}.
 *
 * @example
 * const harbor = loadSounds(harborSounds, { basePath: "assets/harbor/" });
 * // When the harbor is left
 * unloadSounds(harbor);
 */
export function unloadSounds(set: SoundSet): void {
  const ids = idsOf.get(set);
  if (!ids) throw new Error("unloadSounds(): this set is not from loadSounds()");
  ids.forEach(unloadSound);
}

/**
 * Crossfade from current music to a new track.
 * Tweens the old music volume down and new music volume up over the specified duration.
 *
 * @param path - File path to the new music file.
 * @param duration - Crossfade duration in milliseconds. Default: 2000.
 * @param volume - Target volume for the new music. Default: 1.0.
 * @returns Instance ID of the new music track.
 */
export function crossfadeMusic(path: string, duration: number = 2000, volume: number = 1.0): InstanceId {
  const oldMusicId = currentMusicInstance;

  // Start new music at volume 0
  const newMusicId = playMusic(path, 0.0);
  currentMusicInstance = newMusicId;

  const durationSec = duration / 1000;

  // Tween old music volume down
  if (oldMusicId !== 0) {
    const oldVolume = { value: 1.0 };
    tween(oldVolume, { value: 0.0 }, durationSec, {
      onUpdate: (progress: number) => {
        setInstanceVolume(oldMusicId, oldVolume.value);
      },
      onComplete: () => {
        stopInstance(oldMusicId);
      },
    });
  }

  // Tween new music volume up
  const newVolume = { value: 0.0 };
  tween(newVolume, { value: volume }, durationSec, {
    onUpdate: (progress: number) => {
      setInstanceVolume(newMusicId, newVolume.value);
    },
  });

  return newMusicId;
}

/**
 * Stop a specific sound instance.
 *
 * @param instanceId - Instance ID from playSound() or playSoundAt().
 */
export function stopInstance(instanceId: InstanceId): void {
  activeInstances.delete(instanceId);
  spatialInstances.delete(instanceId);

  draft.audio.push({ type: "stop", instance: instanceId });
}

/**
 * Set the volume of a specific audio bus.
 * Affects all sounds currently playing or that will play on this bus.
 *
 * @param bus - Audio bus identifier.
 * @param volume - Bus volume level, 0.0 (mute) to 1.0 (full).
 */
export function setBusVolume(bus: AudioBus, volume: number): void {
  busVolumes.set(bus, volume);

  draft.audio.push({ type: "busVolume", bus, volume });
}

/**
 * Get the current volume of a specific audio bus.
 *
 * @param bus - Audio bus identifier.
 * @returns Current bus volume, 0.0 to 1.0.
 */
export function getBusVolume(bus: AudioBus): number {
  return busVolumes.get(bus) ?? 1.0;
}

/**
 * Set where {@link playSoundAt} is heard from: usually the player, or the camera.
 * Sounds that play already change with the next {@link updateSpatialAudio}.
 *
 * @param x - Listener X position in world coordinates.
 * @param y - Listener Y position in world coordinates.
 */
export function setListenerPosition(x: number, y: number): void {
  listenerX = x;
  listenerY = y;
}

/**
 * Work out again how the sounds of {@link playSoundAt} are heard. Call it once in each frame in which the listener moves.
 */
export function updateSpatialAudio(): void {
  forgetEnded();
  if (spatialInstances.size === 0) return;

  const sounds = [...spatialInstances].map(([instance, place]) => ({ instance, ...heard(place) }));
  draft.audio.push({ type: "place", sounds });
}

/**
 * Configure pooling limits for a sound.
 * When maxInstances is reached, either the oldest instance is stopped (policy: "oldest")
 * or new play requests are rejected (policy: "reject").
 * A sound that has ended makes room. In a test, sounds end when `playFrame({ soundsEnded: [id] })` says so.
 *
 * @param id - Sound handle from loadSound().
 * @param config - Pool configuration.
 */
export function setPoolConfig(id: SoundId, config: PoolConfig): void {
  poolConfigs.set(id, config);
}

/**
 * Set the volume of a specific sound instance. For one of playSoundAt() this is its volume near the listener.
 *
 * @param instanceId - Instance ID from playSound() or playSoundAt().
 * @param volume - Volume level, 0.0 (mute) to 1.0 (full).
 */
export function setInstanceVolume(instanceId: InstanceId, volume: number): void {
  const place = spatialInstances.get(instanceId);
  if (place) place.volume = volume;
  draft.audio.push({ type: "instanceVolume", instance: instanceId, volume: place ? heard(place).volume : volume });
}
