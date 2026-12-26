import { registerAgent } from "../../runtime/agent/protocol.ts";
import {
  createRecorder, createWorld, decodeRecording, encodeRecording, explainChange, fork, replay, seek, step,
} from "../../runtime/sim/index.ts";
import type { ActionOf, Recorder } from "../../runtime/sim/index.ts";
import { assert, describe, it } from "../../runtime/testing/harness.ts";
import { getBody } from "../../runtime/physics/index.ts";
import { played, yard } from "./yard.ts";

type Yard = typeof yard;
const BODIES = 20;
const start = { seed: 1, options: { bodies: BODIES } };

function play(recorder: Recorder<Yard>, ticks: number, actions: (tick: number) => ActionOf<Yard>[] = (tick) => played(tick, BODIES)): Recorder<Yard> {
  for (let i = 0; i < ticks; i++) {
    const { rejected, ...result } = step(yard, recorder.world, actions(recorder.world.tick + 1));
    assert.deepEqual(rejected, []);
    recorder.record({ ...result, rejected });
  }
  return recorder;
}

describe("a game with physics in its world", () => {
  // 240 ticks with 12 new balls, 2 kicks and a cut rope
  const live = play(createRecorder(yard, start, { checkpointEvery: 60 }), 240);
  const text = encodeRecording(live.recording());

  it("moves: the rope falls, the stacks are hit and balls knock on the seesaw", () => {
    const { physics, dropped, knocks } = live.world.state;
    assert.equal(dropped, 7 + 12);
    assert.ok(getBody(physics, "link-0").y > 200);
    assert.ok(getBody(createWorld(yard, start).state.physics, "crate-0").x !== getBody(physics, "crate-0").x);
    assert.ok(knocks > 0 && knocks < 60);
  });

  it("replays from its actions alone, with the same world at every tick", () => {
    const { checked, divergence, world } = replay(yard, decodeRecording<Yard>(text));
    assert.equal(divergence, null);
    assert.equal(checked, 241);
    assert.deepEqual(world, live.world);
  });

  it("goes back to any tick, also between two checkpoints", () => {
    const worlds = [createWorld(yard, start)];
    for (let tick = 1; tick <= 240; tick++) worlds.push(step(yard, worlds[tick - 1], played(tick, BODIES)).world);
    for (const tick of [0, 1, 59, 60, 61, 149, 150, 240]) assert.deepEqual(seek(yard, decodeRecording<Yard>(text), tick), worlds[tick]);
  });

  it("plays two futures from one tick, and the first one is as it was", () => {
    const calm = play(createRecorder(yard, fork(yard, live.recording(), 100, "calm")), 60, () => []);
    const hard = play(createRecorder(yard, fork(yard, live.recording(), 100, "hard")), 60, (tick) => tick === 101 ? [{ type: "kick", x: 500, y: 0 }] : []);
    const crate = (recorder: Recorder<Yard>) => getBody(recorder.world.state.physics, "crate-0").x;
    assert.ok(crate(hard) > crate(calm) + 5, `${crate(hard)} and ${crate(calm)}`);
    assert.equal(encodeRecording(live.recording()), text);
  });

  it("goes on through a reload, as if there had been none", () => {
    /** What one version of the code does when it is loaded. */
    const load = () => {
      let recorder = createRecorder(yard, start);
      const agent = registerAgent({
        game: yard, world: () => recorder.world, commit: (result) => recorder.record(result),
        restore: (world) => { recorder = createRecorder(yard, { world }); },
      });
      return { agent, play: (ticks: number) => play(recorder, ticks).world };
    };
    const old = load();
    old.play(130);
    const { kept } = JSON.parse(old.agent.keepWorld());
    const next = load();
    assert.equal(JSON.parse(next.agent.restoreWorld(kept)).error, undefined);
    assert.deepEqual(next.play(110), live.world);
  });

  it("says why a body moved", () => {
    const place = live.world.state.physics.bodies.findIndex(({ id }) => id === "crate-0");
    const { attribution, writes } = explainChange(yard, live.recording(), `state.physics.bodies[${place}].vx`, 60);
    assert.equal(attribution, "complete");
    assert.deepEqual(writes.map(({ by }) => by), ["action:kick", "system:physics"]);
  });
});
