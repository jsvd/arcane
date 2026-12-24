import { tween } from "../tweening/tween.ts";
import { draft, takeSoundsEnded } from "../host/frame.ts";
import { host } from "../host/index.ts";
import { _refuseEffectInRule } from "../sim/rule-scope.ts";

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
  /** Stereo panning: -1.0 (left) to 1.0 (right). Default: 0.0 (center). */
  pan?: number;
  /** Playback pitch multiplier. 1.0 = normal, 2.0 = double speed. Default: 1.0. */
  pitch?: number;
  /** Random pitch variation amount added/subtracted from pitch. Default: 0.0. */
  pitchVariation?: number;
  /** Low-pass filter cutoff frequency in Hz. 0 = disabled. Default: 0. */
  lowPassFreq?: number;
  /** Reverb mix amount, 0.0 (dry) to 1.0 (fully wet). Default: 0.0. */
  reverb?: number;
  /** Reverb delay in milliseconds. Default: 50. */
  reverbDelay?: number;
};

/** Options for {@link playSoundAt} spatial audio. */
export type SpatialOptions = PlayOptions & {
  /** World X coordinate of sound source. */
  x: number;
  /** World Y coordinate of sound source. */
  y: number;
  /** Maximum audible distance from listener. Default: 500. */
  maxDistance?: number;
  /** Reference distance for volume falloff. Default: 50. */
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
const spatialInstances = new Map<InstanceId, { x: number; y: number; loop: boolean }>();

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
 * @returns Sound handle for use with playSound(), stopSound().
 */
export function loadSound(path: string): SoundId {
  return host.load({ type: "sound", path });
}

/**
 * Play a loaded sound effect and return an instance ID for later control.
 *
 * @param id - Sound handle from loadSound().
 * @param options - Volume, loop, bus, pan, pitch, effects settings.
 * @returns Unique instance ID for controlling this sound instance, or 0 if a full pool rejected it.
 */
export function playSound(id: SoundId, options?: PlayOptions): InstanceId {
  _refuseEffectInRule("playSound");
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

  const lowPassFreq = options?.lowPassFreq ?? 0;
  const reverb = options?.reverb ?? 0.0;
  const reverbDelay = options?.reverbDelay ?? 50;

  draft.audio.push({
    type: "play", sound: id, instance: instanceId, volume, loop: loop_, bus, pan, pitch, lowPassFreq, reverb, reverbDelay,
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
 * Stop a specific playing sound by sound ID.
 * Deprecated: use stopInstance() with an instance ID returned by playSound() instead.
 * This function is now a no-op; stop individual sounds using stopInstance().
 *
 * @param id - Sound handle from loadSound() (unused).
 * @deprecated Use stopInstance() with the InstanceId from playSound().
 */
export function stopSound(_id: SoundId): void {
  // Legacy sound-id-keyed stop removed. Use stopInstance(instanceId) instead.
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
 * Play a sound at a specific world position with spatial audio.
 * Volume automatically attenuates based on distance from listener.
 *
 * @param id - Sound handle from loadSound().
 * @param options - Spatial position, volume, loop, and other settings.
 * @returns Unique instance ID for controlling this sound instance.
 */
export function playSoundAt(id: SoundId, options: SpatialOptions): InstanceId {
  _refuseEffectInRule("playSoundAt");
  const instanceId = nextInstanceId++;
  const bus = options?.bus ?? "sfx";
  const loop_ = options?.loop ?? false;

  remember(activeInstances, instanceId, { soundId: id, loop: loop_, startTime: Date.now() });
  remember(spatialInstances, instanceId, { x: options.x, y: options.y, loop: loop_ });

  const volume = options?.volume ?? 1.0;
  let pitch = options?.pitch ?? 1.0;
  const pitchVariation = options?.pitchVariation ?? 0.0;

  // Apply pitch variation
  if (pitchVariation > 0) {
    pitch += (Math.random() * 2 - 1) * pitchVariation;
  }

  draft.audio.push({
    type: "playAt", sound: id, instance: instanceId, volume, loop: loop_, bus, pitch,
    x: options.x, y: options.y, listenerX, listenerY,
  });

  return instanceId;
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
 * Set the listener position for spatial audio calculations.
 * Typically this should match the camera position or player position.
 *
 * @param x - Listener X position in world coordinates.
 * @param y - Listener Y position in world coordinates.
 */
export function setListenerPosition(x: number, y: number): void {
  listenerX = x;
  listenerY = y;
}

/**
 * Update spatial audio for all active spatial instances.
 * Should be called once per frame (typically in onFrame callback) if using spatial audio.
 */
export function updateSpatialAudio(): void {
  forgetEnded();
  if (spatialInstances.size === 0) return;

  const instances = [...spatialInstances].map(([instance, { x, y }]) => ({ instance, x, y }));
  draft.audio.push({ type: "move", instances, listenerX, listenerY });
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
 * Set the volume of a specific sound instance.
 *
 * @param instanceId - Instance ID from playSound() or playSoundAt().
 * @param volume - Volume level, 0.0 (mute) to 1.0 (full).
 */
export function setInstanceVolume(instanceId: InstanceId, volume: number): void {
  draft.audio.push({ type: "instanceVolume", instance: instanceId, volume });
}
