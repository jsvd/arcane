import { describe, it, assert } from "../../../../runtime/testing/harness.ts";
import { headless } from "../../../../runtime/host/index.ts";
import { assertTextDrawn, playFrame } from "../../../../runtime/testing/index.ts";
import { DEFAULT_ENEMY_RULES } from "../../roguelike.ts";
import type { Direction } from "../../roguelike.ts";
import description from "../skeleton-disengage.json" with { type: "json" };
import { brief, proposed, rooms } from "./playtest-data.ts";
import { createPlaytest } from "./playtest.ts";
import proposals from "./proposals.json" with { type: "json" };

const open = (swapped = false) => createPlaytest({ experiment: brief, original: DEFAULT_ENEMY_RULES, proposed, rooms, swapped });
type Playtest = ReturnType<typeof open>;
const places = ({ level: { turn, player, entities: [skeleton] } }: Playtest) => [turn, player.pos.x, player.pos.y, skeleton.pos.x, skeleton.pos.y];
const walk = (test: Playtest, ...directions: Direction[]) => directions.forEach(test.act);

describe("Blind playtest", () => {
  it("uses the values of the brief and of a proposal", () => {
    assert.deepEqual([brief.encounter.startDistances, brief.encounter.minStairsDistance, brief.preferences.primary.gapTiles],
      [description.encounter.startDistances, description.encounter.minStairsDistance, description.preferences.primary.gapTiles]);
    assert.deepEqual(proposed, proposals.find(({ id }) => id === "pause-4")!.rules);
    assert.ok(rooms.every((seed) => description.seeds.heldOut.includes(seed)));
  });

  it("starts both versions in the same place, and only the rest in turn 4 differs", () => {
    // Room 1: hero at (8,4), skeleton at (5,1). It walks along the longer axis, across first
    const test = open();
    const route: Direction[] = ["wait", "right", "up"];
    walk(test, ...route);
    const three = places(test);
    assert.deepEqual(three, [3, 9, 3, 8, 1]);
    walk(test, "down");
    assert.deepEqual(places(test), [4, 9, 4, 8, 2]);
    test.other();
    assert.deepEqual(places(test), [0, 8, 4, 5, 1]);
    walk(test, ...route);
    assert.deepEqual(places(test), three);
    walk(test, "down");
    assert.deepEqual(places(test), [4, 9, 4, 8, 1]);
  });

  it("starts both versions at a turn that the player picks, whoever led to it", () => {
    const test = open();
    walk(test, "wait", "right", "up");
    test.startHere();
    const here = places(test);
    for (const letter of ["B", "A"] as const) {
      test.other();
      assert.deepEqual([test.view.letter, test.view.from, ...places(test)], [letter, 3, ...here]);
      walk(test, "down");
      assert.equal(test.level.entities[0].pos.y, letter === "B" ? 1 : 2);
      test.retry();
      assert.deepEqual(places(test), here);
    }
    test.nextRoom();
    assert.deepEqual([test.view.room, test.view.from, test.level.turn], [1, 0, 0]);
  });

  it("does not say which version is which before it is revealed", () => {
    for (const swapped of [false, true]) {
      const test = open(swapped);
      walk(test, "wait");
      assert.equal(test.ready, false);
      test.other();
      walk(test, "wait");
      assert.equal(test.ready, true);
      assert.equal(test.answer, null);
      assert.ok(!/original|proposed/.test(JSON.stringify(test.view)));
      test.reveal();
      assert.deepEqual(test.answer, swapped ? { A: "proposed", B: "original" } : { A: "original", B: "proposed" });
    }
  });

  it("counts tries, contacts, HP and getting away for each letter", () => {
    const test = open(true); // A rests in every fourth turn
    // From turn 5 the hero waits beside the skeleton and loses 4 HP in each turn
    walk(test, "wait", "wait", "wait", "wait", "wait", "wait");
    assert.deepEqual(places(test), [6, 8, 4, 8, 3]);
    assert.deepEqual(test.view.tally.A, { tries: 1, met: 1, away: 0, lostHp: 0, deaths: 0 });
    walk(test, "wait", "wait", "wait", "wait", "wait");
    assert.equal(test.level.phase, "dead");
    assert.deepEqual(test.view.tally.A, { tries: 1, met: 1, away: 0, lostHp: 20, deaths: 1 });
    // A try that starts beside the skeleton counts as a contact too
    const late = open();
    walk(late, "wait", "wait", "wait", "wait", "wait");
    late.startHere();
    late.other();
    walk(late, "right");
    assert.deepEqual([late.view.tally.A.met, late.view.tally.B.met], [1, 1]);
    test.startHere(); // too late
    test.retry();
    assert.equal(test.level.turn, 0);
    assert.deepEqual(test.view.tally.B, { tries: 0, met: 0, away: 0, lostHp: 0, deaths: 0 });
  });
});

describe("Blind playtest on the screen", () => {
  it("is played with the buttons of a phone, and tells the answer when asked", async () => {
    await import("./playtest-visual.ts");
    const press = (key: string) => playFrame({ keysPressed: [key], viewport: { width: 390, height: 684, scale: 1 } });
    press("r");
    const { touchControls } = headless!.lastFrame!;
    assert.deepEqual(touchControls.buttons.map(({ label }) => label), ["Wait", "Swap A/B", "Try again", "Start here", "New room", "Reveal"]);
    assert.deepEqual(Object.keys(touchControls.directions).sort(), ["down", "left", "right", "up"]);
    assertTextDrawn(press("ArrowLeft"), "Version A");
    assertTextDrawn(press("v"), "Play both. Again: show anyway");
    assertTextDrawn(press("Tab"), "Version B");
    press("Space");
    const { texts } = press("v");
    const said = texts.map(({ content }) => content);
    assert.equal(said.filter((text) => /^[AB]: the original$/.test(text)).length, 1);
    assert.equal(said.filter((text) => /^[AB]: rests every 4th turn$/.test(text)).length, 1);
    // Nothing is cut off at the right edge of the phone. A letter is 8 pixels wide
    assert.deepEqual(texts.filter(({ x, content, scale }) => x + content.length * 8 * scale > 390), []);
  });
});
