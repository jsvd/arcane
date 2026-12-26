import { assert, describe, it } from "../../runtime/testing/harness.ts";
import { assertPassed, checkRandomPlay } from "../../runtime/testing/index.ts";
import { getBody } from "../../runtime/physics/index.ts";
import { createRecorder, createWorld, decodeRecording, encodeRecording, replay, step } from "../../runtime/sim/index.ts";
import type { ActionOf, World } from "../../runtime/sim/index.ts";
import { MOST_BODIES, playground, THINGS } from "./playground.ts";
import type { PlaygroundState } from "./playground.ts";

type Action = ActionOf<typeof playground>;
const room = { seed: 1, options: { width: 800, height: 600 } };
const spawn = (thing: (typeof THINGS)[number], x: number, y: number): Action => ({ type: "spawn", thing, x, y });
const bodies = ({ state }: World<PlaygroundState>) => state.physics.bodies.filter(({ kind }) => kind.type !== "fixed");

function play(first: readonly Action[], ticks: number, world = createWorld(playground, room)): World<PlaygroundState> {
  for (let i = 0; i < ticks; i++) world = step(playground, world, i === 0 ? first : []).world;
  return world;
}

describe("the physics playground", () => {
  it("lets a tower stand until everything sleeps", () => {
    const world = play([spawn("tower", 400, 590)], 120);
    const bricks = bodies(world);
    assert.equal(bricks.length, 15);
    assert.ok(bricks.every(({ asleep, angle }) => asleep && Math.abs(angle) < 0.01));
    assert.ok(Math.abs(bricks[14].y - 490) < 1, `The highest one is at ${bricks[14].y}`);
  });

  it("knocks it down with a kick, and empties the room", () => {
    const hit = play([{ type: "kick", x: 330, y: 560 }], 120, play([spawn("tower", 400, 590)], 60));
    assert.ok(bodies(hit)[14].y > 500);
    assert.equal(bodies(play([{ type: "clear" }], 1, hit)).length, 0);
  });

  it("lets a lift go to and fro and takes along what lies on it", () => {
    let world = play([spawn("lift", 400, 300), spawn("box", 400, 250)], 60);
    const ways: number[] = [];
    for (let i = 0; i < 6; i++) ways.push(Math.round(getBody((world = play([], 40, world)).state.physics, "lift-0").x));
    assert.ok(Math.min(...ways) >= 319 && Math.max(...ways) <= 481 && Math.max(...ways) - Math.min(...ways) > 60, `${ways}`);
    assert.ok(Math.abs(bodies(world)[1].x - bodies(world)[0].x) < 50 && bodies(world)[1].y < 300);
  });

  it("wakes what sleeps when gravity goes, and takes out the body under a finger", () => {
    const resting = play([spawn("ball", 400, 560)], 180);
    assert.ok(bodies(resting)[0].asleep);
    const off = play([{ type: "gravity" }], 1, resting);
    assert.ok(!bodies(off)[0].asleep);
    assert.equal(bodies(play([{ type: "take", x: bodies(off)[0].x, y: bodies(off)[0].y }], 1, off)).length, 0);
    assert.equal(step(playground, off, [{ type: "take", x: 5, y: 5 }]).rejected[0].reason, "There is nothing to take out");
  });

  it("is full at some point, and says so", () => {
    let world = createWorld(playground, room);
    let refused: string | undefined;
    for (let i = 0; !refused && i < 100; i++) {
      const result = step(playground, world, [spawn("marbles", 100 + i * 13 % 600, 100)]);
      refused = result.rejected[0]?.reason;
      world = result.world;
    }
    assert.match(refused ?? "", /room is full/);
    assert.ok(bodies(world).length >= MOST_BODIES);
  });

  it("plays the same again from a text, with everything at once", () => {
    const recorder = createRecorder(playground, room);
    for (let tick = 0; tick < 300; tick++) {
      const actions: Action[] = tick % 12 === 0 && tick < 96 ? [spawn(THINGS[tick / 12], 100 + tick * 6, 150)] : tick === 200 ? [{ type: "launch" }] : tick === 230 ? [{ type: "kick", x: 400, y: 500 }] : [];
      recorder.record(step(playground, recorder.world, actions));
    }
    const { checked, divergence } = replay(playground, decodeRecording<typeof playground>(encodeRecording(recorder.recording())));
    assert.deepEqual({ checked, divergence }, { checked: 301, divergence: null });
  });

  it("keeps everything in the room, whatever somebody does", () => {
    assertPassed(checkRandomPlay(playground, { ...room, runs: 4, steps: 200 }));
  });
});
