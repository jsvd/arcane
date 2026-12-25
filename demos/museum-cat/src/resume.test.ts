/** Somebody closed the page in the middle of a room, and opens it again: with a phone in the hand, and progress of an old version. */
import { createFileStorage } from "../../../runtime/persistence/index.ts";
import { createRecorder, step } from "../../../runtime/sim/index.ts";
import { assert, describe, it, playFrame } from "../../../runtime/testing/index.ts";
import { game } from "./game.ts";
import { V1_PROGRESS } from "./old-saves.ts";
import { createSaves } from "./saves.ts";

const recorder = createRecorder(game, { seed: 1, options: { level: "shelves" } });
for (let i = 0; i < 90; i++) recorder.record(step(game, recorder.world, [{ type: "walk", x: 100, y: 0, pace: "sneak" }]));
const left = recorder.world;
createFileStorage().write("museum_cat_progress_default", V1_PROGRESS);
createSaves().saveVisit(left);

// Only now, because the window reads the saves when it opens.
const { currentProgress, currentShell, currentWorld } = await import("./visual.ts");

const viewport = { width: 390, height: 763, scale: 2 };
const frame = (...places: readonly (readonly [x: number, y: number])[]) => playFrame({ viewport, touches: places.map(([x, y], id) => ({ id, x, y })) });
const texts = (): string => frame().texts.map(({ content }) => content).join(" ");

describe("a page that is opened again", () => {
  it("waits in the room where the player was, with everything as it was", () => {
    for (let i = 0; i < 30; i++) frame();
    assert.equal(currentShell().page, "pause");
    assert.deepEqual(currentWorld().state, left.state);
    assert.ok(texts().includes("The High Road"));
    assert.equal(currentProgress().best["first-vase"], 3301);
  });

  it("goes on when a finger says so", () => {
    frame([195, 488]);
    assert.equal(currentShell().page, "pause", "not before the finger is lifted");
    frame();
    assert.equal(currentShell().page, "play");
    frame();
    assert.ok(currentWorld().state.clock > left.state.clock);
    assert.deepEqual([currentWorld().state.level, currentWorld().state.cat.x], ["shelves", left.state.cat.x]);
  });

  it("names no keys to somebody who plays with fingers", () => {
    const shown = texts();
    for (const key of ["Shift", "Space", "Esc", "Enter"]) assert.ok(!shown.includes(key), shown);
    assert.ok(shown.includes("Jump") && shown.includes("Meow"), shown);
  });

  it("writes down where the player is when they go away, and waits for them", () => {
    for (let i = 0; i < 130; i++) frame([90 + Math.min(i * 9, 45), 660]);
    assert.ok(currentWorld().state.cat.x > left.state.cat.x, "the stick moves the cat");
    playFrame({ viewport, leaving: true });
    assert.equal(currentShell().page, "pause");
    assert.deepEqual(createSaves().loadVisit()!.state, currentWorld().state);
    frame([195, 488]);
    frame();
    assert.equal(currentShell().page, "play");
  });

  it("pauses at a tap in the corner, and forgets the room only when it is won or left", () => {
    frame();
    frame([364, 26]);
    assert.equal(currentShell().page, "pause");
    frame();
    assert.equal(createSaves().loadVisit()!.state.clock, currentWorld().state.clock);
  });
});
