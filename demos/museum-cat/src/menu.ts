/** What each page of the menus offers, and what choosing it does. Pure: tests go through all of it without a window. */
import type { Page } from "./layout.ts";
import { LEVEL_IDS, levelOf } from "./level.ts";
import { allWon, nextRoom, SOUND } from "./progress.ts";
import type { Progress } from "./progress.ts";

export type Item = Readonly<{
  id: string;
  label: string;
  /** `room` is a card with a picture. A `scale` goes up and down, and a `switch` is on or off. */
  kind: "button" | "room" | "scale" | "switch" | "back";
  value?: number;
}>;

/** Where the player is. On "play" there is no menu, only the room. */
export type Shell = Readonly<{
  page: Page | "play";
  /** Which item is marked. */
  focus: number;
  /** Where "Back" leads from the options and from the list of rooms. */
  from: Page;
  /** The last win was faster than ever, or it was the last room that was missing. */
  record: boolean;
  finished: boolean;
}>;

/** What the pages need to know about the game. `level` is the room in the window, `playing` whether somebody is in the middle of it. */
export type Facts = Readonly<{ progress: Progress; level: string; playing: boolean }>;

/** What a choice asks of the game. Everything else happens in the menu alone. */
export type Wish = Readonly<{ type: "enter"; level: string } | { type: "progress"; progress: Progress }>;
export type Step = Readonly<{ shell: Shell; wish?: Wish }>;

export const firstShell = (playing: boolean): Shell => ({ page: playing ? "pause" : "title", focus: 0, from: "title", record: false, finished: false });

const button = (id: string, label: string): Item => ({ id, label, kind: "button" });

/** The room after this one, or after the last the first that is not won yet. Null if the night is over. */
export function roomAfter(level: string, progress: Progress): string | null {
  const next = LEVEL_IDS[LEVEL_IDS.indexOf(level) + 1];
  if (next !== undefined) return next;
  return allWon(progress) ? null : nextRoom(progress);
}

export function itemsOf({ page, finished }: Shell, { progress, level, playing }: Facts): readonly Item[] {
  switch (page) {
    case "play": return [];
    case "title": return [playing ? button("resume", "Go on") : button("play", "Play"), button("rooms", "Rooms"), button("options", "Options")];
    case "pause": return [button("resume", "Go on"), button("again", "Start again"), button("rooms", "Rooms"), button("options", "Options")];
    case "options": return [
      { id: "sound", label: "Sound", kind: "scale", value: progress.sound },
      { id: "music", label: "Music", kind: "scale", value: progress.music },
      { id: "motion", label: "Calm camera", kind: "switch", value: progress.lessMotion ? 1 : 0 },
      button("back", "Back"),
    ];
    case "rooms": return [...LEVEL_IDS.map((id): Item => ({ id, label: levelOf({ level: id }).data.name, kind: "room" })), { id: "back", label: "Back", kind: "back" }];
    case "won": return [finished || roomAfter(level, progress) === null ? button("end", "Next") : button("next", "Next"), button("again", "Again"), button("rooms", "Rooms")];
    case "end": return [button("rooms", "Rooms"), button("title", "Good night")];
  }
}

/** Opens a page with its first item marked, or with the room that is played next. */
export function open(shell: Shell, page: Page | "play", facts: Facts): Shell {
  const from = shell.page !== "play" && shell.page !== "rooms" && shell.page !== "options" ? shell.page : shell.from;
  const focus = page === "rooms" ? LEVEL_IDS.indexOf(facts.playing ? facts.level : nextRoom(facts.progress)) : 0;
  return { ...shell, page, focus, from };
}

/** The player chose an item. */
export function choose(shell: Shell, index: number, facts: Facts): Step {
  const item = itemsOf(shell, facts)[index];
  const { progress, level } = facts;
  if (!item) return { shell };
  const marked = { ...shell, focus: index };
  const enter = (id: string): Step => ({ shell: open(marked, "play", facts), wish: { type: "enter", level: id } });
  if (item.kind === "room") return enter(item.id);
  switch (item.id) {
    case "resume": return { shell: open(marked, "play", facts) };
    case "play": return enter(nextRoom(progress));
    case "next": return enter(roomAfter(level, progress)!);
    case "again": return enter(level);
    case "sound": case "music": return change(marked, (item.value! + 1) % (SOUND.most + 1) - item.value!, facts);
    case "motion": return change(marked, 1, facts);
    case "rooms": case "options": case "end": case "title": return { shell: open(marked, item.id, facts) };
    default: return back(marked, facts);
  }
}

/** Left and right on a scale or a switch. */
export function change(shell: Shell, by: number, facts: Facts): Step {
  const item = itemsOf(shell, facts)[shell.focus];
  const { progress } = facts;
  if (item?.id === "sound" || item?.id === "music") {
    return { shell, wish: { type: "progress", progress: { ...progress, [item.id]: Math.min(SOUND.most, Math.max(0, progress[item.id] + by)) } } };
  }
  if (item?.id === "motion") return { shell, wish: { type: "progress", progress: { ...progress, lessMotion: !progress.lessMotion } } };
  return { shell };
}

/** Escape, B, or the arrow in the corner. */
export function back(shell: Shell, facts: Facts): Step {
  switch (shell.page) {
    case "pause": return { shell: open(shell, "play", facts) };
    case "options": case "rooms": {
      const opened = open(shell, shell.from, facts);
      const focus = itemsOf(opened, facts).findIndex(({ id }) => id === shell.page);
      return { shell: { ...opened, focus: Math.max(0, focus) } };
    }
    case "won": return { shell: open(shell, "rooms", facts) };
    case "end": return { shell: open(shell, "title", facts) };
    default: return { shell };
  }
}
