/**
 * What is heard: a sound for each event of the rules, the steps and the thoughts of guards and dogs, the notes of the music,
 * and the menus. `tools/sounds.ts` makes the files. The rules do not know that any of this exists.
 */
import { museumCat } from "../assets/sounds/museum-cat.ts";
import { loadSound, playSound, setBusVolume, setVolume, stopInstance } from "../../../runtime/rendering/index.ts";
import type { InstanceId } from "../../../runtime/rendering/index.ts";
import type { EventOf } from "../../../runtime/sim/index.ts";
import { T, TICK_RATE } from "./config.ts";
import { hearAt } from "./ears.ts";
import type { Ears } from "./ears.ts";
import type { game } from "./game.ts";
import { groundAt } from "./ground.ts";
import type { Ground } from "./ground.ts";
import { lampSpot, levelOf } from "./level.ts";
import type { Point } from "./level.ts";
import { SOUND } from "./progress.ts";
import { distance } from "./state.ts";
import type { Guard, Noise, State } from "./state.ts";

export type SoundName = keyof typeof museumCat.sounds;
const ids = new Map<SoundName, number>();
export function loadSounds(): void {
  for (const name of Object.keys(museumCat.sounds) as SoundName[]) ids.set(name, loadSound(`../assets/sounds/${name}.wav`));
}
/** For tests and tools: which sound a number stands for. */
export const nameOfSound = (id: number): SoundName => [...ids].find(([, other]) => other === id)![0];

/** Sounds of the same kind take turns, so that no two steps are alike. */
const VARIANTS = {
  stone: ["stone-1", "stone-2", "stone-3"], wood: ["wood-1", "wood-2", "wood-3"], soft: ["soft-1", "soft-2"], glass: ["glass-1", "glass-2"],
  boot: ["boot-1", "boot-2", "boot-3", "boot-4"], crash: ["crash-1", "crash-2"], meow: ["meow-1", "meow-2", "meow-1", "meow-3"],
  hm: ["hm-1", "hm-2", "hm-3"], nothing: ["nothing-1", "nothing-2"], oh: ["oh-1", "oh-2"],
  mumble: ["mumble-1", "hum", "mumble-2", "mumble-3"],
} as const satisfies Readonly<Record<string, readonly SoundName[]>>;
type Kind = keyof typeof VARIANTS;
const turns = new Map<Kind, number>();
function next(kind: Kind): SoundName {
  const turn = turns.get(kind) ?? 0;
  turns.set(kind, turn + 1);
  return VARIANTS[kind][turn % VARIANTS[kind].length];
}

/** Several loud things may happen at once. This much is left free for them, or they would be cut off. */
const FULL = 0.85;

/** Both from 0 to 10. The ear hears steps of the same size only if the lower ones are smaller. */
export function setLoudness(sound: number, music: number): void {
  setVolume(FULL * (sound / SOUND.most) ** 1.7);
  setBusVolume("music", (music / SOUND.most) ** 1.7);
}

const play = (name: SoundName, volume: number, pitchVariation = 0, pan = 0): InstanceId => playSound(ids.get(name)!, { volume, pitchVariation, pan });
/** Where it happens. With `clear`, distance takes away only half as much: what a guard thinks matters from far away too. */
function playAt(ears: Ears, at: Point, name: SoundName, loud: number, { vary = 0, clear = false } = {}): InstanceId {
  const { volume, pan } = hearAt(ears, at);
  return play(name, loud * (clear ? Math.sqrt(volume) : volume), vary, pan);
}

/** How loud each sound is at the cat. The files are not equally loud, see `loud` in assets/sounds/museum-cat.ts: this evens it out. */
const LOUD = {
  crash: 1, meow: 0.42, scrape: 0.45, click: 0.6, bark: 0.55, steps: { stone: 0.4, wood: 0.36, soft: 0.34, glass: 0.42 } satisfies Record<Ground, number>,
  falling: 0.16, boot: 0.5, claws: 0.3, thought: 0.5, mumble: 0.34, purr: 0.4, snore: 0.3,
} as const;

// --- The room ---

/** What the ears remember between ticks. A room that starts again needs a new one. */
export type Hearing = {
  /** Way since the last step of each guard and dog. */
  walked: Map<string, number>;
  /** What each guard is saying, and until which tick. */
  says: Map<string, { instance: InstanceId; until: number }>;
  /** The tick in which each of them will say something to himself, or breathe the next time. */
  due: Map<string, number>;
};
export const createHearing = (): Hearing => ({ walked: new Map(), says: new Map(), due: new Map() });

/** A guard says one thing at a time. A new thought ends the old one. */
function say(hearing: Hearing, ears: Ears, guard: Guard, name: SoundName, clock: number, loud: number = LOUD.thought): void {
  const now = hearing.says.get(guard.id);
  if (now && now.until > clock) stopInstance(now.instance);
  hearing.says.set(guard.id, { instance: playAt(ears, guard, name, loud, { vary: 0.03, clear: true }), until: clock + museumCat.sounds[name].seconds * TICK_RATE });
}

/** Way between two steps: of a guard, as in his picture, and of a dog. */
const PACE = { guard: 26, dog: 34 };
/** He talks to himself on his round about so often, in ticks, and never two at once. */
const MUTTERS = 11 * TICK_RATE;

/** The sounds of a tick: what has happened in it, and who has walked. */
export function soundsOf(hearing: Hearing, events: readonly EventOf<typeof game>[], before: State, state: State, ears: Ears): void {
  const level = levelOf(state), { clock, cat } = state;
  const guardOf = (id: string): Guard => state.guards.find((guard) => guard.id === id)!;
  for (const event of events) {
    switch (event.type) {
      case "noise": noise(event.what, event, state, ears); break;
      case "heard": say(hearing, ears, guardOf(event.guard), next("hm"), clock, guardOf(event.guard).doing === "nod" ? LOUD.thought * 0.6 : LOUD.thought); break;
      // For the player alone, and the same from everywhere: now it counts.
      case "spotted": play("spotted", 0.2); break;
      case "caught": say(hearing, ears, guardOf(event.guard), "aha", clock); play("caught", 0.2); break;
      case "lifted": say(hearing, ears, guardOf(event.guard), "there", clock); break;
      case "woke": playAt(ears, state.dogs.find(({ id }) => id === event.dog)!, "yawn", LOUD.bark, { clear: true }); break;
      case "won": play("won", 0.6); break;
      case "jumped": play("jump", 0.36, 0.08); break;
      case "landed": play("land", cat.z > 0 ? 0.45 : 0.36, 0.08); play(next(groundAt(level, cat)), 0.3); break;
      case "fell": playAt(ears, state.vases.find(({ id }) => id === event.vase)!, "falling", LOUD.falling); break;
      case "switched":
        // The click of the cat is a noise of its own. When a guard does it, nobody turns around.
        if (!events.some((other) => other.type === "noise" && other.what === "click")) playAt(ears, lampSpot(level.lights.find(({ id }) => id === event.light)!) ?? cat, "click", LOUD.click);
        break;
    }
  }
  if (before.clock > clock || before.level !== state.level) return;
  state.guards.forEach((guard, i) => {
    const old = before.guards[i];
    if (steps(hearing, guard.id, distance(old, guard), PACE.guard)) playAt(ears, guard, next("boot"), LOUD.boot, { vary: 0.04 });
    // At the place where something fell: he finds the pieces, or nothing at all.
    if (guard.doing === "search" && guard.path.length === 0 && old.path.length > 0 && guard.clue?.what === "crash") say(hearing, ears, guard, next("oh"), clock);
    if (guard.doing === "round" && old.doing === "search" && guard.clue === null && old.clue?.what !== "crash") say(hearing, ears, guard, next("nothing"), clock);
    mutter(hearing, ears, guard, i, state);
  });
  state.dogs.forEach((dog, i) => {
    if (steps(hearing, dog.id, distance(before.dogs[i], dog), PACE.dog)) playAt(ears, dog, next("stone"), LOUD.claws, { vary: 0.1 });
    if (dog.doing === "sleeps" && isDue(hearing, dog.id, clock, 190)) playAt(ears, dog, "snore", LOUD.snore);
  });
  if (cat.asleep && state.phase === "playing" && isDue(hearing, "cat", clock, 126)) play("purr", LOUD.purr);
}

function noise(what: Noise, at: Point, state: State, ears: Ears): void {
  switch (what) {
    case "steps": { const ground = groundAt(levelOf(state), state.cat); return void play(next(ground), LOUD.steps[ground], 0.08); }
    case "crash": return void playAt(ears, at, next("crash"), LOUD.crash, { vary: 0.05, clear: true });
    case "meow": return void play(next("meow"), LOUD.meow, 0.06);
    default: return void playAt(ears, at, what, LOUD[what], { vary: 0.08, clear: true });
  }
}

/** Whether somebody who has gone so far sets down a foot now. */
function steps({ walked }: Hearing, id: string, way: number, pace: number): boolean {
  const sum = (walked.get(id) ?? pace / 2) + (way > T ? 0 : way);
  walked.set(id, sum % pace);
  return sum >= pace;
}

/** Whether something that happens every so many ticks happens now. The first time comes soon. */
function isDue({ due }: Hearing, id: string, clock: number, every: number): boolean {
  if (clock < (due.get(id) ?? 40)) return false;
  due.set(id, clock + every);
  return true;
}

/** On his round he talks to himself, or hums. It tells where he is when he cannot be seen, and that he suspects nothing. */
function mutter(hearing: Hearing, ears: Ears, guard: Guard, which: number, { clock, phase }: State): void {
  const { due, says } = hearing;
  const when = due.get(guard.id) ?? 200 + which * 420;
  if (guard.doing !== "round" || guard.notice > 0 || phase !== "playing") { due.set(guard.id, Math.max(when, clock + 240)); return; }
  if (clock < when) return;
  // Not while a colleague speaks.
  if ([...says.values()].some(({ until }) => until > clock)) { due.set(guard.id, clock + 60); return; }
  say(hearing, ears, guard, next("mumble"), clock, LOUD.mumble);
  // Not like a clock: a little earlier or later each time, but the same in every game.
  due.set(guard.id, clock + MUTTERS + ((clock * 7 + which * 131) % 300));
}

// --- Beside the room ---

const NOTES = { high: 0.17, low: 0.145, tick: 0.9, tock: 0.9 } as const;
/** A note of the music, or the clock. They have an option of their own. */
export const playNote = (name: keyof typeof NOTES, pitch: number, loud: number): void => {
  playSound(ids.get(name)!, { volume: NOTES[name] * loud, pitch, bus: "music", pan: name === "high" ? 0.12 : name === "low" ? -0.12 : 0.3 });
};

/** The sounds of the menus. `fall` is the vase on the title page. */
export const uiSound = (name: "move" | "choose" | "back" | "no" | "fall" | "label"): void => { play(name, name === "move" ? 0.35 : 0.6); };
