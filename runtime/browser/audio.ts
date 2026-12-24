/** Plays the sound commands of a frame with Web Audio. */
import type { AudioBusName, AudioCommand } from "../host/types.ts";

/** Pixels to the units that distances fall off in, as SPATIAL_SCALE in core/src/audio. */
const SCALE = 0.01;

type Sound = { loop: boolean; volume: number; bus: AudioBusName; gain: any; source: any; panner?: any };

export type AudioPlayer = {
  /** Decode the bytes of a sound file. */
  add(sound: number, bytes: Promise<ArrayBuffer>, path: string): void;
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
  const buffers = new Map<number, any>();
  const sounds = new Map<number, Sound>();
  let ended: number[] = [];
  const buses: Record<AudioBusName, number> = { sfx: 1, music: 1, ambient: 1, voice: 1 };
  const master = context.createGain();
  master.connect(context.destination);
  let listener = { x: 0, y: 0 };

  const setVolume = ({ gain, volume, bus }: Sound) => { gain.gain.value = volume * buses[bus]; };
  const place = (panner: any, x: number, y: number) => {
    panner.positionX.value = (x - listener.x) * SCALE;
    panner.positionY.value = (y - listener.y) * SCALE;
  };
  const stop = (instance: number) => {
    sounds.get(instance)?.source.stop();
    sounds.delete(instance);
  };

  const start = (c: AudioCommand & { type: "play" | "playAt" }) => {
    // Before the first click a loop waits for it. A short sound would come too late
    if (context.state !== "running" && !c.loop) {
      ended.push(c.instance);
      return;
    }
    const source = context.createBufferSource();
    source.loop = c.loop;
    source.playbackRate.value = c.pitch;
    const gain = context.createGain();
    const sound: Sound = { loop: c.loop, volume: c.volume, bus: c.bus, gain, source };
    let out;
    if (c.type === "playAt") {
      listener = { x: c.listenerX, y: c.listenerY };
      out = sound.panner = context.createPanner(); // Inverse distance, equal power
      place(out, c.x, c.y);
    } else {
      out = context.createStereoPanner();
      out.pan.value = c.pan;
    }
    if (c.type === "play" && c.lowPassFreq > 0) {
      const filter = context.createBiquadFilter();
      filter.frequency.value = c.lowPassFreq;
      source.connect(filter).connect(gain);
    } else {
      source.connect(gain);
    }
    gain.connect(out).connect(master);
    setVolume(sound);
    sounds.set(c.instance, sound);
    source.onended = () => {
      if (sounds.get(c.instance) !== sound) return; // The game stopped it
      sounds.delete(c.instance);
      ended.push(c.instance);
    };
    source.buffer = buffers.get(c.sound);
    source.start();
  };

  /** Loops that the game started before their file was there, by instance. */
  const waiting = new Map<number, AudioCommand & { type: "play" | "playAt" }>();

  return {
    add(sound, bytes, path) {
      bytes.then((data) => context.decodeAudioData(data)).then((buffer) => {
        buffers.set(sound, buffer);
        for (const [instance, command] of waiting) {
          if (command.sound !== sound) continue;
          waiting.delete(instance);
          start(command);
        }
      }).catch((error: unknown) => fail(`The sound "${path}" cannot be played. ${error}`));
    },
    run(commands) {
      for (const c of commands) {
        switch (c.type) {
          case "play":
          case "playAt":
            if (buffers.has(c.sound)) start(c);
            else if (c.loop) waiting.set(c.instance, c);
            else ended.push(c.instance);
            break;
          case "move":
            listener = { x: c.listenerX, y: c.listenerY };
            for (const { instance, x, y } of c.instances) {
              const panner = sounds.get(instance)?.panner;
              if (panner) place(panner, x, y);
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
