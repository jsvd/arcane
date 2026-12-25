/** Saves of older versions, and saves that cannot be read. The texts were written by the game of their time: never make them again. */
import { createMemoryStorage } from "../../../runtime/persistence/index.ts";
import { assert, describe, it } from "../../../runtime/testing/index.ts";
import { startOf } from "./state.ts";
import { newProgress, withWin } from "./progress.ts";
import { createSaves } from "./saves.ts";
import { playOn } from "./play.ts";
import { createWorld } from "../../../runtime/sim/index.ts";
import { game } from "./game.ts";
import { V1_PROGRESS, V1_VISIT, V2_PROGRESS, V3_PROGRESS } from "./old-saves.ts";

const PROGRESS = "museum_cat_progress_default", VISIT = "museum_cat_visit_default";

describe("progress", () => {
  it("of version 1 is still there: times and sound", () => {
    const storage = createMemoryStorage();
    storage.write(PROGRESS, V1_PROGRESS);
    const progress = createSaves(storage).loadProgress();
    assert.deepEqual(progress?.best, { "first-vase": 3301, shelves: 1934 });
    assert.equal(progress?.sound, 4);
    assert.equal(progress?.lessMotion, false);
    // What version 1 did not know. Nobody can say any more whether these nights were unseen.
    assert.deepEqual(progress?.unseen, []);
    assert.ok(progress!.practice.walk > 100, "whoever has won a room is not told how to walk");
    // It is written as the new version, and comes back the same.
    const saves = createSaves(storage);
    assert.ok(saves.saveProgress(withWin(progress!, "shelves", 1500, 0).progress));
    assert.equal(createSaves(storage).loadProgress()?.best.shelves, 1500);
    assert.ok(storage.read(PROGRESS)!.includes('"version":3'));
  });

  it("of version 2 is still there, with music that nobody has heard yet", () => {
    const storage = createMemoryStorage();
    storage.write(PROGRESS, V2_PROGRESS);
    const progress = createSaves(storage).loadProgress();
    assert.deepEqual(progress?.best, { "first-vase": 3120, shelves: 1934 });
    assert.deepEqual(progress?.unseen, ["shelves"]);
    assert.deepEqual([progress?.sound, progress?.music, progress?.practice.meow], [5, 7, 3]);
  });

  it("of version 3 is all there", () => {
    const storage = createMemoryStorage();
    storage.write(PROGRESS, V3_PROGRESS);
    assert.deepEqual(createSaves(storage).loadProgress(), {
      best: { "first-vase": 2990, "lights-out": 5212 }, unseen: ["first-vase"], practice: { walk: 95, sneak: 61, paw: 9, meow: 0, jump: 0 }, sound: 8, music: 3, lessMotion: false,
    });
  });

  it("that cannot be read does not stop the game, and is kept for whoever can", () => {
    for (const text of ["{ broken", V1_PROGRESS.replace('"sound",4', '"sound",99'), V1_PROGRESS.replace('"version":1},"state"', '"version":7},"state"')]) {
      const storage = createMemoryStorage();
      storage.write(PROGRESS, text);
      const saves = createSaves(storage);
      assert.equal(saves.loadProgress(), null, text.slice(0, 80));
      assert.equal(storage.read("museum_cat_unreadable"), text);
      assert.ok(saves.saveProgress(newProgress()), "a new one can be written in its place");
    }
  });

  it("is not lost to the game if nothing can be written, as in a browser that forbids it", () => {
    const refuse = (): never => { throw new Error("forbidden"); };
    const saves = createSaves({ write: refuse, read: () => null, remove: () => {}, list: () => [] });
    assert.equal(saves.saveProgress(newProgress()), false);
    assert.equal(saves.loadProgress(), null);
  });
});

describe("the room that is played", () => {
  /** Somewhere in the middle of the last room, with a jump, a dog and two guards. */
  const world = { ...createWorld(game, { seed: 1 }), state: playOn(startOf("sleeping-dog"), 200, () => [{ type: "walk", x: 100, y: 0, pace: "walk" }]).state };

  it("comes back as it was, and goes on the same way", () => {
    const storage = createMemoryStorage();
    assert.ok(createSaves(storage).saveVisit(world));
    const back = createSaves(storage).loadVisit();
    assert.deepEqual(back, world);
    assert.deepEqual(playOn(back!.state, 300).state, playOn(world.state, 300).state);
  });

  // Fails if room four is changed, and then rightly: whoever was in it starts it again. Keep a new visit in its place.
  it("of the game before it came into this repository goes on where it was", () => {
    const storage = createMemoryStorage();
    storage.write(VISIT, V1_VISIT);
    const { state } = createSaves(storage).loadVisit()!;
    assert.deepEqual([state.level, state.clock, state.cat.x, state.cat.y, state.cat.z], ["two-guards", 900, 516, 320, 120]);
    assert.deepEqual(state.vases.map(({ phase }) => phase), ["stands", "broken"]);
    // What that game did in the next five seconds.
    const { guards } = playOn(state, 300).state;
    assert.deepEqual(guards.map(({ x, y, doing }) => [x, y, doing]), [[697.1333333333336, 352, "round"], [672, 531.8666666666666, "round"]]);
  });

  it("starts again if the room was changed since, instead of putting the cat into a wall", () => {
    const storage = createMemoryStorage();
    createSaves(storage).saveVisit(world);
    // The first bench has another place now.
    const text = storage.read(VISIT)!, changed = text.replace('\\"height\\":24', '\\"height\\":28');
    assert.notEqual(changed, text);
    storage.write(VISIT, changed);
    assert.equal(createSaves(storage).loadVisit(), null);
    assert.equal(storage.read(VISIT), null);
  });

  it("is forgotten if there is no such room any more, or if the save is broken", () => {
    for (const broken of [(text: string) => text.replaceAll("sleeping-dog", "attic"), (text: string) => text.slice(0, 500)]) {
      const storage = createMemoryStorage();
      createSaves(storage).saveVisit(world);
      storage.write(VISIT, broken(storage.read(VISIT)!));
      assert.equal(createSaves(storage).loadVisit(), null);
    }
  });
});
