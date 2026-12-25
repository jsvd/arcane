/** The menus without a window: where each choice leads, and that there is a way back from everywhere. */
import { assert, describe, it } from "../../../runtime/testing/index.ts";
import { LEVEL_IDS } from "./level.ts";
import { back, change, choose, firstShell, itemsOf, open, roomAfter } from "./menu.ts";
import type { Facts, Shell } from "./menu.ts";
import { newProgress, withWin } from "./progress.ts";
import type { Progress } from "./progress.ts";

const [first, second, third] = LEVEL_IDS;
const won = (...ids: string[]): Progress => ids.reduce((progress, id) => withWin(progress, id, 1000, 0).progress, newProgress());
const at = (progress: Progress, level = first, playing = false): Facts => ({ progress, level, playing });
const pick = (shell: Shell, id: string, facts: Facts) => choose(shell, itemsOf(shell, facts).findIndex((item) => item.id === id), facts);

describe("the menus", () => {
  it("begin with the title, or with a pause if the player was in the middle of a room", () => {
    assert.equal(firstShell(false).page, "title");
    assert.equal(firstShell(true).page, "pause");
  });

  it("play the first room that is not won yet", () => {
    assert.deepEqual(pick(firstShell(false), "play", at(newProgress())).wish, { type: "enter", level: first });
    assert.deepEqual(pick(firstShell(false), "play", at(won(first))).wish, { type: "enter", level: second });
  });

  it("open every room from the start", () => {
    const facts = at(newProgress()), rooms = open(firstShell(false), "rooms", facts);
    for (const id of LEVEL_IDS) assert.deepEqual(pick(rooms, id, facts).wish, { type: "enter", level: id });
  });

  it("lead back to where the player came from, with the same item marked", () => {
    for (const [page, playing] of [["title", false], ["pause", true]] as const) for (const id of ["rooms", "options"]) {
      const facts = at(won(first), second, playing), start = open(firstShell(playing), page, facts);
      const there = pick(start, id, facts).shell;
      assert.equal(there.page, id);
      const here = back(there, facts).shell;
      assert.equal(here.page, page);
      assert.equal(itemsOf(here, facts)[here.focus].id, id);
      assert.equal(pick(there, "back", facts).shell.page, page);
    }
  });

  it("go on after a win: to the next room, to one that was left out, or to the end", () => {
    assert.equal(roomAfter(first, won(first)), second);
    assert.equal(roomAfter(third, won(first, third)), LEVEL_IDS[3]);
    const last = LEVEL_IDS[LEVEL_IDS.length - 1];
    assert.equal(roomAfter(last, won(first, last)), second, "the last room does not end the game while others are missing");
    assert.equal(roomAfter(last, won(...LEVEL_IDS)), null);
    const facts = at(won(...LEVEL_IDS), last), label = open({ ...firstShell(false), page: "play" }, "won", facts);
    assert.equal(choose(label, 0, facts).shell.page, "end");
    // The missing room was in the middle: its win ends the game too.
    assert.equal(choose({ ...label, finished: true }, 0, at(won(...LEVEL_IDS), second)).shell.page, "end");
  });

  it("change sound and motion with arrows, within what there is", () => {
    const facts = at(newProgress()), options = open(firstShell(false), "options", facts);
    const sound = (by: number, progress: Progress): Progress => { const { wish } = change(options, by, at(progress)); return wish?.type === "progress" ? wish.progress : progress; };
    assert.equal(sound(-1, newProgress()).sound, 6);
    assert.equal(sound(-1, { ...newProgress(), sound: 0 }).sound, 0);
    assert.equal(sound(1, { ...newProgress(), sound: 10 }).sound, 10);
    const music = change({ ...options, focus: 1 }, -1, facts).wish;
    assert.ok(music?.type === "progress" && music.progress.music === 6 && music.progress.sound === 7);
    const { wish } = change({ ...options, focus: 2 }, 1, facts);
    assert.ok(wish?.type === "progress" && wish.progress.lessMotion);
  });

  it("have no page without a choice, and none without a way out", () => {
    for (const page of ["title", "rooms", "options", "pause", "won", "end"] as const) {
      const facts = at(won(first), second, page === "pause"), shell = open(firstShell(page === "pause"), page, facts);
      assert.ok(itemsOf(shell, facts).length >= 2, page);
      if (page !== "title") assert.notEqual(back(shell, facts).shell.page, page);
    }
  });
});
