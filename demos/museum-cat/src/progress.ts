/** What is kept from one night to the next: best times and options. Plain data. All rooms are open from the start. */
import { LEVEL_IDS } from "./level.ts";

/** Ticks that the player has already done each thing. */
export type Practice = Readonly<Record<"walk" | "sneak" | "paw" | "meow" | "jump", number>>;

export type Progress = Readonly<{
  /** The fewest ticks in which each room was won. A room that is not in here was never won. */
  best: Readonly<Record<string, number>>;
  /** Rooms that were won once without being carried out. */
  unseen: readonly string[];
  /** How often the player has done each thing, so that no key is shown again that they know. See `KNOWN` in hud.ts. */
  practice: Practice;
  /** From 0, silent, to 10. The music is quieter than the sounds already, and `sound` is for both. */
  sound: number;
  music: number;
  /** No shaking, no flying camera, and light that fades instead of a circle that closes. It changes nothing in the rules. */
  lessMotion: boolean;
}>;

export const SOUND = { most: 10, usual: 7 } as const;
export const newProgress = (lessMotion = false): Progress => ({
  best: {}, unseen: [], practice: { walk: 0, sneak: 0, paw: 0, meow: 0, jump: 0 }, sound: SOUND.usual, music: SOUND.usual, lessMotion,
});

export const isWon = ({ best }: Progress, id: string): boolean => Object.hasOwn(best, id);
export const allWon = (progress: Progress): boolean => LEVEL_IDS.every((id) => isWon(progress, id));

/** The room for a player who only says "play": the first that is not won yet, or the first of all. */
export const nextRoom = (progress: Progress): string => LEVEL_IDS.find((id) => !isWon(progress, id)) ?? LEVEL_IDS[0];

/** After a win. Says too whether it was faster than ever, and whether it was the last room that was missing. */
export function withWin(progress: Progress, id: string, ticks: number, tries: number): { progress: Progress; record: boolean; finished: boolean } {
  const before = progress.best[id];
  const next: Progress = {
    ...progress, best: { ...progress.best, [id]: Math.min(ticks, before ?? ticks) },
    unseen: tries > 0 || progress.unseen.includes(id) ? progress.unseen : [...progress.unseen, id],
  };
  return { progress: next, record: before !== undefined && ticks < before, finished: !allWon(progress) && allWon(next) };
}
