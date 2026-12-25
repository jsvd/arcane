/** Which room is next, and what a win changes. */
import { assert, describe, it } from "../../../runtime/testing/index.ts";
import { LEVEL_IDS } from "./level.ts";
import { allWon, newProgress, nextRoom, withWin } from "./progress.ts";
import type { Progress } from "./progress.ts";

const won = (...ids: string[]): Progress => ids.reduce((progress, id) => withWin(progress, id, 1000, 1).progress, newProgress());
const [first, second, third] = LEVEL_IDS;

describe("the rooms", () => {
  it("are played in order, and one that is left out comes again", () => {
    assert.equal(nextRoom(won()), first);
    assert.equal(nextRoom(won(first)), second);
    assert.equal(nextRoom(won(first, third)), second);
  });
  it("begin with the first again when all are won", () => {
    const all = won(...LEVEL_IDS);
    assert.ok(allWon(all));
    assert.equal(nextRoom(all), first);
  });
});

describe("a win", () => {
  it("keeps the fewest ticks, and says when it was faster than ever", () => {
    const one = withWin(newProgress(), first, 900, 0);
    assert.deepEqual([one.progress.best[first], one.record], [900, false]);
    const slower = withWin(one.progress, first, 1200, 0);
    assert.deepEqual([slower.progress.best[first], slower.record], [900, false]);
    const faster = withWin(slower.progress, first, 700, 0);
    assert.deepEqual([faster.progress.best[first], faster.record], [700, true]);
  });
  it("remembers a night on which nobody saw the cat, also after a worse one", () => {
    const caught = withWin(newProgress(), first, 900, 2).progress;
    assert.deepEqual(caught.unseen, []);
    const unseen = withWin(caught, first, 1900, 0).progress;
    assert.deepEqual(withWin(unseen, first, 800, 3).progress.unseen, [first]);
  });
  it("finishes the game once: when the last room that was missing is won", () => {
    const most = won(...LEVEL_IDS.slice(1));
    const last = withWin(most, first, 900, 0);
    assert.equal(last.finished, true);
    assert.equal(withWin(last.progress, first, 800, 0).finished, false);
  });
});
