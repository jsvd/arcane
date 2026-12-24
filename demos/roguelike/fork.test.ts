import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { createRecorder, decodeRecording, encodeRecording, fork, replay, seek, step } from "../../runtime/sim/index.ts";
import type { Recorder, World } from "../../runtime/sim/index.ts";
import { encodeSnapshot } from "../../runtime/state/index.ts";
import { encounter, eventText, focusLeft, routes, type Action, type Encounter } from "./encounter.ts";

const [left, right, down] = (["left", "right", "down"] as const).map((direction): Action => ({ type: "move", direction }));

function play(run: Recorder<typeof encounter>, ...actions: Action[]): string[] {
  return actions.flatMap((action) => {
    const result = step(encounter, run.world, [action]);
    run.record(result);
    return result.events.map(eventText);
  });
}
const start = (...actions: readonly Action[]) => {
  const run = createRecorder(encounter, { seed: 1 }, { checkpointEvery: 2 });
  play(run, ...actions);
  return run;
};
/** Hero x and HP, skeleton x and HP, and turns of Focus left. The README has the rows of the parent. */
const row = ({ state }: World<Encounter>) => {
  const { player, entities: [enemy] } = state.game;
  return [player.pos.x, player.hp, enemy.pos.x, enemy.hp, focusLeft(state)];
};

describe("the encounter, paused just before the skeleton notices the hero", () => {
  it("forks into two futures and goes back to its own", () => {
    const parent = start(...routes.damage.slice(0, 2));
    const [paused, text] = [parent.world, encodeRecording(parent.recording())];
    assert.deepEqual(row(paused), [2, 20, 9, 10, 4]);

    const flee = createRecorder(encounter, fork(encounter, parent.recording(), 2, "flee"));
    const turn = createRecorder(encounter, fork(encounter, parent.recording(), 2, "turn back"));
    // Seven tiles are out of the skeleton's range of six. One step closer and it follows.
    assert.deepEqual(play(flee, left), ["Hero moves."]);
    assert.deepEqual(row(flee.world), [1, 20, 9, 10, 3]);
    assert.deepEqual(play(turn, right, left), ["Hero moves.", "Skeleton moves.", "Hero moves.", "Skeleton moves."]);
    assert.deepEqual(row(turn.world), [2, 20, 7, 10, 2]);

    // Back in the parent: the same state and random cursor, then the hit of the README, with the same events.
    assert.equal(parent.world, paused);
    assert.equal(encodeRecording(parent.recording()), text);
    assert.deepEqual(play(parent, ...routes.damage.slice(2)).slice(-3), [
      "You hit the skeleton for 8 damage.", "The skeleton hits you for 4 damage!", "Focus ends.",
    ]);
    assert.deepEqual(row(parent.world), [5, 16, 6, 2, 0]);
    assert.equal(encodeSnapshot(parent.world), encodeSnapshot(start(...routes.damage).world));
  });

  it("does the same from a turn without a checkpoint, long after it was played", () => {
    const parent = start(...routes.damage);
    const recording = parent.recording();
    assert.deepEqual(recording.checkpoints?.map(({ tick }) => tick), [0, 2, 4, 6]);
    const text = encodeRecording(recording);
    for (const [tick, expected] of [[2, [2, 20, 9, 10, 4]], [3, [3, 20, 8, 10, 3]], [5, [5, 20, 6, 10, 1]]] as const) {
      const world = seek(encounter, recording, tick);
      assert.deepEqual(row(world), expected);
      assert.deepEqual(recording.ticks[tick], [routes.damage[tick]]);
      assert.equal(encodeSnapshot(world), encodeSnapshot(start(...routes.damage.slice(0, tick)).world));
    }
    // Turn 5 is the last chance to take the stairs instead of the fight.
    const escape = createRecorder(encounter, fork(encounter, recording, 5, "escape"));
    play(escape, down);
    assert.deepEqual([escape.world.state.game.phase, ...row(escape.world)], ["won", 5, 20, 6, 10, 0]);
    assert.equal(encodeSnapshot(escape.world), encodeSnapshot(start(...routes.escape).world));
    assert.deepEqual([encodeRecording(parent.recording()), row(parent.world)], [text, [5, 16, 6, 2, 0]]);

    const { world, checked, divergence } = replay(encounter, decodeRecording<typeof encounter>(encodeRecording(escape.recording())));
    assert.deepEqual([checked, divergence, world.state.game.phase], [2, null, "won"]);
  });
});
