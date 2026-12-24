import { assert, describe, it } from "../testing/harness.ts";
import { host } from "../host/index.ts";
import type { Physics } from "../host/physics.ts";
import { createPhysicsWorld, destroyPhysicsWorld } from "../physics/index.ts";
import { createRecorder, defineGame, fork, replay, seek, step } from "./index.ts";

// Node has no physics. This test only needs a world to exist, so a stand-in will do there.
if (!host.physics) Object.assign(host, { physics: { createWorld() {}, destroyWorld() {} } as Partial<Physics> });

describe("a game beside native physics", () => {
  it("cannot seek or fork while a physics world exists, and nothing changes", () => {
    const game = defineGame({ id: "crates", revision: 1, setup: () => ({ pushed: 0 }), actions: {
      push: { description: "Push", run: (s) => ({ pushed: s.pushed + 1 }) },
    } });
    const recorder = createRecorder(game, { seed: 1 });
    recorder.record(step(game, recorder.world, [{ type: "push" }]));
    const { world } = recorder;
    createPhysicsWorld();
    for (const attempt of [() => seek(game, recorder.recording(), 0), () => fork(game, recorder.recording(), 0, "a")]) {
      assert.throws(attempt, /Cannot go to tick 0: native physics is running.*cannot be put back.*destroyPhysicsWorld\(\)/);
    }
    assert.equal(recorder.world, world);
    // Looking at an old world is still possible, because nothing goes on from it.
    assert.equal(replay(game, recorder.recording(), { to: 0 }).world.state.pushed, 0);
    destroyPhysicsWorld();
    assert.equal(seek(game, recorder.recording(), 0).state.pushed, 0);
  });
});
