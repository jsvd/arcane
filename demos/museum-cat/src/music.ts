/**
 * Plays the tune note by note, so that it can listen to the game: it holds its breath when a guard does, and then only the
 * clock over the door is heard, twice as fast. It goes on with the bar in which it stopped.
 */
import { NOTICE, TICK_RATE } from "./config.ts";
import { playNote } from "./sounds.ts";
import type { State } from "./state.ts";
import { BAR, EIGHTH, notesAt } from "./tune.ts";

/** - `night`: the tune and the clock. `alert`: the clock alone, quick, and a low beat. `hush`: nothing, something else is to be heard. */
export type Mood = Readonly<{ kind: "night" } | { kind: "hush" } | { kind: "alert"; danger: number }>;
export type Music = { /** Half beat that comes next. */ at: number; /** Seconds until then. */ wait: number; kind: Mood["kind"] };

export const createMusic = (): Music => ({ at: 0, wait: 0.6, kind: "night" });

/** Ticks after a win in which its own sound is heard. */
const FANFARE = 170;

export function moodOf({ phase, guards, after }: State): Mood {
  if (phase === "caught" || (phase === "won" && after < FANFARE)) return { kind: "hush" };
  if (phase === "won") return { kind: "night" };
  const danger = guards.reduce((most, { doing, notice }) =>
    Math.max(most, notice / NOTICE.full, doing === "search" || doing === "listen" || doing === "stare" ? 0.3 : 0), 0);
  return danger > 0 ? { kind: "alert", danger } : { kind: "night" };
}

const HALF_BEAT = EIGHTH / TICK_RATE;

export function updateMusic(music: Music, dt: number, mood: Mood): void {
  if (mood.kind !== music.kind) {
    // The notes that still ring end by themselves. Afterwards the bar begins again, after a breath.
    if (mood.kind === "night") { music.at -= music.at % BAR; music.wait = 1.1; }
    if (mood.kind === "alert") music.wait = Math.min(music.wait, HALF_BEAT / 2);
    music.kind = mood.kind;
  }
  if (mood.kind === "hush") return;
  music.wait -= dt;
  // After a frame that took long, it goes on from here and does not play all that it has missed at once.
  if (music.wait < -2 * HALF_BEAT) music.wait = 0;
  while (music.wait <= 0) {
    const beat = music.at % 2 === 0;
    if (mood.kind === "night") {
      for (const { sound, pitch, loud } of notesAt(music.at)) playNote(sound, pitch, loud);
      if (beat) playNote(music.at % 4 === 0 ? "tick" : "tock", 1, 0.4);
    } else {
      playNote(beat ? "tick" : "tock", 1, 0.8 + 0.2 * mood.danger);
      if (beat) playNote("low", music.at % 4 === 0 ? 0.63 : 0.6, 0.35 + 0.65 * mood.danger);
    }
    music.at++;
    music.wait += HALF_BEAT;
  }
}
