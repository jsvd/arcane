/** The game as it runs in the window: real keys, frame by frame. `night.long.ts` plays all rooms like this. */
import { assert, describe, it, playFrame } from "../../../runtime/testing/index.ts";
import { createKeys } from "./keys.ts";
import { climbTheShelves, restOnTheIsland, robFirstRoom, walkIntoTheLight } from "./pilot.ts";
import { currentProgress, currentShell, startLevel } from "./visual.ts";

const { state, press, pilot, texts, tap, waitFor } = createKeys();

describe("the title", () => {
  it("shows the name of the game, and nothing of a room goes on", () => {
    const shown = texts();
    for (const word of ["The Museum", "Cat", "Play", "Rooms", "Options"]) assert.ok(shown.includes(word), word);
    assert.equal(state().clock, 0);
  });

  it("leads into the first room when the vase has fallen", () => {
    tap("Enter");
    assert.equal(currentShell().page, "title");
    waitFor("play");
    assert.equal(state().level, "first-vase");
    assert.ok(texts().includes("First Night"));
  });
});

describe("the first room, played with keys", () => {
  it("shows the keys until they were used", () => {
    assert.ok(texts().includes("Shift"));
    pilot.hold(["ArrowRight", "ArrowUp", "Shift"], ({ cat }) => cat.pace === "sneak", 5);
    pilot.hold(["ArrowRight", "ArrowUp", "Shift"], ({ clock }) => clock > 80);
    assert.ok(!texts().includes("Shift"));
    assert.ok(!texts().includes("M"), "nobody needs a meow in this room");
  });

  it("ends in the arms of the guard when the cat walks into his light, and starts again", () => {
    pilot.walkTo(1.5, 8.5);
    walkIntoTheLight(pilot);
    pilot.hold([], ({ guards }) => guards[0].doing === "carry", 300);
    assert.equal(state().vases[0].phase, "stands");
    pilot.hold([], ({ phase }) => phase === "playing", 300);
    assert.equal(state().tries, 1);
    assert.ok(state().cat.asleep);
  });

  it("is won with the vases on the floor and the cat in bed", () => {
    robFirstRoom(pilot);
    assert.equal(state().phase, "won");
    assert.equal(state().vases[0].phase, "broken");
    assert.ok(state().cat.asleep);
    waitFor("won");
    assert.ok(/Two vases, China, about 1640 Fell over by themselves after [01]:\d\d/.test(texts()), texts());
    assert.equal(currentProgress().best["first-vase"], state().clock);
    assert.deepEqual(currentProgress().unseen, [], "it was carried out once");
  });

  it("starts again with a press of the paw", () => {
    tap("e");
    assert.equal(currentShell().page, "play");
    assert.equal(state().phase, "playing");
    assert.equal(state().level, "first-vase");
    assert.equal(state().vases[0].phase, "stands");
    assert.equal(state().tries, 0);
  });

  it("leads to the next room with a press of jump", () => {
    robFirstRoom(pilot);
    // Still on the way to the cushion when the label comes.
    for (let i = 0; i < 130; i++) press(["ArrowLeft"]);
    assert.deepEqual([currentShell().page, currentShell().focus], ["won", 0]);
    press([]);
    tap("ArrowLeft");
    assert.equal(currentShell().focus, 2, "the next press counts");
    tap("ArrowRight");
    assert.deepEqual(currentProgress().unseen, ["first-vase"]);
    assert.ok(texts().includes("Next"));
    tap("Space");
    assert.equal(state().level, "shelves");
    assert.equal(state().phase, "playing");
  });
});

describe("a pause", () => {
  it("stops the room, and Escape goes on", () => {
    pilot.hold([], ({ clock }) => clock > 30);
    tap("Escape");
    assert.equal(currentShell().page, "pause");
    const before = state();
    for (let i = 0; i < 90; i++) press([]);
    assert.equal(state(), before);
    assert.ok(texts().includes("Go on") && texts().includes("The High Road"));
    tap("Escape");
    assert.equal(currentShell().page, "play");
    assert.equal(state().clock, before.clock + 1, "the press itself did nothing in the room");
  });

  it("leads to the options and back, and what is chosen there stays", () => {
    tap("p");
    for (const key of ["ArrowDown", "ArrowDown", "ArrowDown", "Enter"]) tap(key);
    assert.equal(currentShell().page, "options");
    tap("ArrowLeft"); tap("ArrowLeft");
    assert.equal(currentProgress().sound, 5);
    const { audio } = playFrame({ keysPressed: ["ArrowLeft"], keysDown: ["ArrowLeft"] });
    assert.ok(audio.some((command) => JSON.stringify(command).toLowerCase().includes("volume")), JSON.stringify(audio));
    press([]);
    tap("ArrowDown"); tap("ArrowRight");
    assert.equal(currentProgress().music, 8);
    tap("ArrowDown"); tap("Space");
    assert.equal(currentProgress().lessMotion, true);
    tap("Space"); tap("Escape");
    assert.equal(currentShell().page, "pause");
    assert.equal(currentShell().focus, 3, "where it came from");
    tap("Escape");
  });
});

describe("the second room, played with keys", () => {
  const landings = (): number => playFrame().texts.filter(({ content }) => content === "Space").length;

  it("shows the key for a jump where there is something to jump on, until it was used", () => {
    assert.equal(landings(), 0);
    pilot.walkTo(2.3, 7);
    pilot.walkTo(2.6, 3.2);
    pilot.hold(["ArrowRight", "ArrowUp"], ({ cat }) => cat.dy === -1, 5);
    assert.equal(landings(), 1);
    climbTheShelves(pilot);
    assert.equal(state().cat.z, 120);
    pilot.hold(["ArrowLeft", "ArrowUp"], ({ cat }) => cat.dx === -1, 30);
    assert.equal(landings(), 0);
  });

  it("remembers a jump that was asked for just before the landing", () => {
    pilot.walkTo(3.7, 1.4);
    pilot.jumpTo(["ArrowLeft", "ArrowUp"], 72);
    pilot.jumpTo(["ArrowRight", "ArrowDown"], 120);
    pilot.walkTo(3.7, 1.4);
    pilot.hold(["ArrowLeft", "ArrowUp"], ({ cat }) => cat.dx === -1, 5);
    press(["Space"]);
    pilot.hold([], ({ cat: { jump } }) => jump !== null && jump.ticks - jump.tick < 6, 60);
    press(["Space"]);
    pilot.hold([], ({ cat: { z, jump } }) => jump === null && z === 72, 20);
    pilot.hold([], ({ cat: { jump } }) => jump !== null, 3);
    pilot.hold([], ({ cat: { jump } }) => jump === null, 60);
  });
});

describe("the fourth room, played with keys", () => {
  it("is won, and leads to the fifth", () => {
    startLevel("two-guards");
    restOnTheIsland(pilot);
    assert.equal(state().phase, "won");
    assert.equal(state().tries, 0);
    waitFor("won");
    assert.ok(currentProgress().unseen.includes("two-guards"));
    tap("Space");
    assert.equal(state().level, "sleeping-dog");
  });
});
