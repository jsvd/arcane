/** The rules as a whole: a level from beginning to end, and what must hold in every game. */
import { createWorld, decodeRecording, encodeRecording, replay, step } from "../../../runtime/sim/index.ts";
import { assert, assertPassed, checkRandomPlay, describe, it } from "../../../runtime/testing/index.ts";
import { T } from "./config.ts";
import { playRun, runs } from "./evidence.ts";
import { game } from "./game.ts";
import { levelOf } from "./level.ts";
import { withCat } from "./play.ts";
import type { Cat } from "./state.ts";
import { robFirstRoom, walkIntoTheLight } from "./pilot.ts";

describe("a level", () => {
  it("is won with all vases on the floor and the cat on its cushion", () => {
    const { state } = playRun(robFirstRoom).world;
    assert.equal(state.phase, "won");
    assert.ok(state.clock > 40 * 60 && state.clock < 90 * 60, `${state.clock} ticks`);
  });

  it("is not won in bed while a vase stands", () => {
    let world = createWorld(game, { seed: 1 });
    for (let i = 0; i < 300; i++) world = step(game, world, []).world;
    assert.equal(world.state.phase, "playing");
  });

  it("starts again after the guard has carried the cat out", () => {
    const { state } = playRun((pilot) => { walkIntoTheLight(pilot); pilot.hold([], ({ tries }) => tries === 1, 600); }).world;
    assert.equal(state.phase, "playing");
    assert.deepEqual(state.cat, createWorld(game, { seed: 1 }).state.cat);
  });

  it("goes the same way when a recording is played again", () => {
    const recorder = playRun(robFirstRoom);
    const recording = decodeRecording<typeof game>(encodeRecording(recorder.recording()));
    const { world, divergence } = replay(game, recording);
    assert.equal(divergence?.message, undefined);
    assert.deepEqual(world.state, recorder.world.state);
  });

  it("refuses to walk when it is over", () => {
    const { world } = playRun(robFirstRoom);
    assert.equal(step(game, world, [{ type: "walk", x: 1, y: 0, pace: "walk" }]).rejected.length, 1);
    assert.equal(step(game, world, [{ type: "again" }]).world.state.phase, "playing");
  });
});

describe("the recorded runs", () => {
  it("still play, for arcane explain and impact", () => {
    for (const [name, { recording }] of Object.entries(runs())) assert.equal(replay(game, recording).divergence?.message, undefined, name);
  });
});

describe("the promises of the game", () => {
  it("hold in random games from the bed", () => {
    // Nobody is caught in most of these, so the promise about being caught is checked from a bad place below.
    const report = checkRandomPlay({ ...game, invariants: game.invariants!.filter(({ id }) => id !== "warned-before-caught") }, { seed: 1, runs: 12, steps: 400 });
    assertPassed(report);
  });

  /** A start with the cat awake somewhere else. */
  const from = (level: string, cat: Partial<Cat>) => {
    const world = createWorld(game, { seed: 1, options: { level } });
    return { ...world, state: withCat(world.state, cat) };
  };

  it("hold in random games in front of the guard", () => {
    assertPassed(checkRandomPlay(game, { seed: 2, world: from("first-vase", { x: 300, y: 416 }), runs: 8, steps: 200 }));
  });

  it("hold in random games from the top of the shelves", () => {
    const { area, top } = levelOf({ level: "shelves" }).things.shelf.solid;
    const world = from("shelves", { x: area.x0 + 30, y: (area.y0 + area.y1) / 2, z: top });
    // Being caught needs a longer game than these.
    const invariants = game.invariants!.filter(({ id }) => id !== "warned-before-caught");
    assertPassed(checkRandomPlay({ ...game, invariants }, { seed: 3, world, runs: 12, steps: 400 }));
  });

  it("hold in random games beside the dog and beside the lamp", () => {
    const free = { ...game, invariants: game.invariants!.filter(({ id }) => id !== "warned-before-caught") };
    assertPassed(checkRandomPlay(free, { seed: 4, world: from("sleeping-dog", { x: 5.6 * T, y: 5.5 * T }), runs: 10, steps: 300 }));
    assertPassed(checkRandomPlay(free, { seed: 5, world: from("lights-out", { x: 5.9 * T, y: 7.5 * T }), runs: 10, steps: 300 }));
  });
});
