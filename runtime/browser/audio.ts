/** Plays the sound commands of a frame with Web Audio, as core/src/audio/voice.rs does it for a window. */
import type { AudioBusName, AudioCommand } from "../host/types.ts";

type Sound = { sound: number; volume: number; bus: AudioBusName; gain: any; source: any; panner: any };

export type AudioPlayer = {
  /** Decode the bytes of a sound file. */
  add(sound: number, bytes: Promise<ArrayBuffer>, path: string): void;
  /** Forget a sound, and stop what plays of it. */
  remove(sound: number): void;
  run(commands: readonly AudioCommand[]): void;
  /** Call in a handler of a click, a touch or a key. Browsers play nothing before one. */
  unlock(): void;
  /** Instances that ended since this was last asked, or that were never played. */
  takeEnded(): readonly number[];
  readonly state: string;
  /** Sounds that were started and have not ended. */
  readonly playing: number;
};

export function createAudioPlayer(context: any, fail: (message: string) => void): AudioPlayer {
  /** Decoded sounds, with 4 bytes for each sample. Undefined until the file is there. */
  const buffers = new Map<number, any>();
  const sounds = new Map<number, Sound>();
  let ended: number[] = [];
  const buses: Record<AudioBusName, number> = { sfx: 1, music: 1, ambient: 1, voice: 1 };
  const master = context.createGain();
  master.connect(context.destination);

  const setVolume = ({ gain, volume, bus }: Sound) => { gain.gain.value = volume * buses[bus]; };
  const stop = (instance: number) => {
    const sound = sounds.get(instance);
    sound?.source.stop();
    sound?.gain.disconnect(); // The echo too
    sounds.delete(instance);
  };

  const start = (c: AudioCommand & { type: "play" }, now: number) => {
    // Before the first click a loop waits for it. A short sound would come too late
    if (context.state !== "running" && !c.loop) {
      ended.push(c.instance);
      return;
    }
    const source = context.createBufferSource();
    source.loop = c.loop;
    source.playbackRate.value = c.pitch;
    const gain = context.createGain();
    const panner = context.createStereoPanner();
    panner.pan.value = c.pan;
    const sound: Sound = { sound: c.sound, volume: c.volume, bus: c.bus, gain, source, panner };
    let out = source;
    if (c.lowPassFreq > 0) {
      const filter = context.createBiquadFilter();
      filter.frequency.value = c.lowPassFreq;
      out = out.connect(filter);
    }
    if (c.echo > 0) {
      const behind = context.createDelay();
      behind.delayTime.value = c.echoDelay / 1000;
      const quiet = context.createGain();
      quiet.gain.value = c.echo;
      out.connect(behind).connect(quiet).connect(gain);
    }
    out.connect(gain).connect(panner).connect(master);
    setVolume(sound);
    sounds.set(c.instance, sound);
    source.onended = () => {
      if (sounds.get(c.instance) !== sound) return; // The game stopped it
      sounds.delete(c.instance);
      ended.push(c.instance);
    };
    source.buffer = buffers.get(c.sound);
    source.start(now + c.delay / 1000);
  };

  /** Loops that the game started before their file was there, by instance. */
  const waiting = new Map<number, AudioCommand & { type: "play" }>();

  return {
    add(sound, bytes, path) {
      buffers.set(sound, undefined);
      bytes.then((data) => context.decodeAudioData(data)).then((buffer) => {
        if (!buffers.has(sound)) return; // The game gave it back in the meantime
        buffers.set(sound, buffer);
        for (const [instance, command] of waiting) {
          if (command.sound !== sound) continue;
          waiting.delete(instance);
          start(command, context.currentTime);
        }
      }).catch((error: unknown) => fail(`The sound "${path}" cannot be played. ${error}`));
    },
    remove(sound) {
      buffers.delete(sound);
      for (const [instance, command] of waiting) if (command.sound === sound) waiting.delete(instance);
      for (const [instance, playing] of sounds) if (playing.sound === sound) stop(instance);
    },
    run(commands) {
      const now = context.currentTime; // The same for all, so that they keep time with each other
      for (const c of commands) {
        switch (c.type) {
          case "play":
            if (buffers.get(c.sound)) start(c, now);
            else if (c.loop) waiting.set(c.instance, c);
            else ended.push(c.instance);
            break;
          case "place":
            for (const { instance, volume, pan } of c.sounds) {
              const sound = sounds.get(instance);
              if (!sound) continue;
              sound.volume = volume;
              sound.panner.pan.value = pan;
              setVolume(sound);
            }
            break;
          case "stop":
            waiting.delete(c.instance);
            stop(c.instance);
            break;
          case "stopAll":
            waiting.clear();
            for (const instance of [...sounds.keys()]) stop(instance);
            break;
          case "instanceVolume": {
            const sound = sounds.get(c.instance);
            if (!sound) break;
            sound.volume = c.volume;
            setVolume(sound);
            break;
          }
          case "busVolume":
            buses[c.bus] = c.volume;
            for (const sound of sounds.values()) if (sound.bus === c.bus) setVolume(sound);
            break;
          case "masterVolume":
            master.gain.value = c.volume;
        }
      }
    },
    unlock() { if (context.state !== "running") context.resume(); },
    takeEnded() {
      const taken = ended;
      ended = [];
      return taken;
    },
    get state() { return context.state; },
    get playing() { return sounds.size; },
  };
}
