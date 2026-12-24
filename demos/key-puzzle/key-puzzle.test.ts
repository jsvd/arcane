import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { decodeRecording, encodeRecording, replay, step } from "../../runtime/sim/index.ts";
import type { ActionOf } from "../../runtime/sim/index.ts";
import { checkReachableStates } from "../../runtime/testing/explore.ts";
import { assertPassed, reportText } from "../../runtime/testing/report.ts";
import type { VerificationReport } from "../../runtime/testing/report.ts";
import { createTASSession } from "../../runtime/testing/tas.ts";
import { puzzle, type Puzzle } from "./key-puzzle.ts";

type Action = ActionOf<typeof puzzle>;
const go = (direction: "up" | "down" | "left" | "right"): Action[] => [{ type: "move", direction }];
const open = (lock: "door" | "chest"): Action[] => [{ type: "open", lock }];
const explore = (chest: Puzzle["chestHolds"], limits = {}) =>
  checkReachableStates(puzzle, { seed: 1, options: { chest }, goal: ({ escaped }) => escaped, ...limits });
const resultOf = (report: VerificationReport, id: string) => report.results.find(({ property }) => property.id === id)!;

// Tiles counted on the map. The chest is not a place to stand. The first room has the key on one of its tiles.
const FIRST_ROOM = 8, DOORWAY = 1, SECOND_ROOM = 9;
const everywhere = FIRST_ROOM + DOORWAY + SECOND_ROOM;

describe("key puzzle", () => {
  it("gives the key to the first lock that is opened", () => {
    const play = createTASSession(puzzle, { seed: 1, options: { chest: "gold" } });
    assert.equal(play.step(open("chest")).rejected[0].reason, "The chest is too far away");
    play.play([go("up"), go("right"), go("right"), go("down")]);
    assert.deepEqual([play.state.hero, play.state.keys], [{ x: 3, y: 2 }, 1]);
    // From this tile the hero reaches both locks.
    assert.equal(play.branch((branch) => branch.play([open("door"), go("right")])).state.hero.x, 4);
    play.step(open("chest"));
    assert.equal(play.step(open("door")).rejected[0].reason, "The hero has no key");
    assert.equal(play.step(go("right")).rejected[0].reason, "Something is in the way");
  });

  it("can be won, but not from every state: the chest takes the only key", () => {
    const report = explore("gold");
    // Before the key, with the key, after the chest took it, and after the door took it.
    assert.equal(report.explored.states, (FIRST_ROOM - 1) + FIRST_ROOM + FIRST_ROOM + everywhere);
    assert.equal(report.explored.frontier, 0);
    for (const { property, verdict } of report.results) {
      assert.equal(verdict, property.id === "engine.goal-stays-reachable" ? "failed" : "passed-within-bounds", property.id);
    }

    // Up for the key, three steps to the door, one to open it, four to the exit.
    const { witness } = resultOf(report, "engine.goal-reachable");
    assert.equal(witness!.ticks.length, 9);
    assert.equal(replay(puzzle, witness! as any).world.state.escaped, true);

    // Up for the key, three steps to the chest, one to open it.
    const { reason, counterexample } = resultOf(report, "engine.goal-stays-reachable");
    assert.equal(reason, `the goal cannot be reached any more. This is so in ${FIRST_ROOM} of 41 states`);
    const { recording, actions, minimal, repeats } = counterexample!;
    assert.deepEqual([recording.ticks.length, actions, minimal, repeats], [4, open("chest"), true, true]);
    const { world, divergence } = replay(puzzle, decodeRecording<typeof puzzle>(encodeRecording(recording)));
    assert.equal(divergence, null);
    assert.equal(world.state.keys, 1);
    const stuck = step(puzzle, world, actions as Action[]).world.state;
    assert.deepEqual([stuck.keys, stuck.chest, stuck.door, stuck.escaped], [0, "open", "locked", false]);
    assert.throws(() => assertPassed(report), /FAILED: engine.goal-stays-reachable[\s\S]*5\. open lock="chest"/);
  });

  it("can be won from every state with a spare key in the chest", () => {
    const report = explore("key");
    // The chest gives its key back, and the door can be opened before or after it.
    assert.equal(report.explored.states, (FIRST_ROOM - 1) + FIRST_ROOM + FIRST_ROOM + everywhere + everywhere);
    assert.equal(report.explored.frontier, 0);
    assertPassed(report);
  });

  it("does not call the fixed puzzle safe, or the broken one lost, after a search that was cut short", () => {
    for (const chest of ["key", "gold"] as const) {
      // Not even the states before the first lock fit.
      const report = explore(chest, { maxStates: 14 });
      assert.equal(report.explored.states, 14);
      assert.ok(report.explored.frontier > 0);
      assert.deepEqual([...new Set(report.results.map(({ verdict }) => verdict))], ["unknown"]);
      assert.match(reportText(report), /UNKNOWN: engine.goal-stays-reachable .* limit: the limit of 14 states was reached/);
    }
  });
});
