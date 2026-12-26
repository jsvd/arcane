import { assert, describe, it } from "../../runtime/testing/harness.ts";
import { assertPassed, checkRandomPlay } from "../../runtime/testing/index.ts";
import { getBody } from "../../runtime/physics/index.ts";
import { createWorld, step } from "../../runtime/sim/index.ts";
import type { ActionOf, World } from "../../runtime/sim/index.ts";
import { LANE_X, pinball, START } from "./pinball.ts";
import type { PinballState } from "./pinball.ts";

type Action = ActionOf<typeof pinball>;
const run = (world: World<PinballState>, ticks: number, actions: readonly Action[] = []) => {
  const events = [];
  for (let i = 0; i < ticks; i++) {
    const result = step(pinball, world, [...actions]);
    world = result.world;
    events.push(...result.events);
  }
  return { world, events };
};
const launch = (pulled: number) => run(run(createWorld(pinball, { seed: 1 }), pulled, [{ type: "pull" }]).world, 1).world;

describe("pinball", () => {
  it("shoots the ball as hard as the spring was pulled", () => {
    const [weak, strong] = [launch(10), launch(60)].map(({ state }) => -getBody(state.physics, "ball").vy);
    assert.ok(weak > 400 && strong > weak + 300, `${weak} and ${strong}`);
  });

  it("gives a ball back that did not get out of its lane", () => {
    const { world: { state } } = run(launch(3), 240);
    assert.equal(state.phase, "ready");
    assert.equal(state.balls, 3);
    const { x, y } = getBody(state.physics, "ball");
    assert.ok(x > LANE_X && Math.abs(y - START[1]) < 12, `${x}, ${y}`);
  });

  it("shuts the lane behind a ball that got out, and hits something with it", () => {
    const { world: { state }, events } = run(launch(35), 180);
    assert.ok(state.physics.bodies.some(({ id }) => id === "gate"));
    assert.ok(events.some((event) => event.type === "hit" && event.id === "lane-1"), "it went past the middle lane");
  });

  it("turns a flipper up while its button is held, and down again", () => {
    const start = createWorld(pinball, { seed: 1 });
    const playing = run(launch(60), 60).world;
    const rest = getBody(start.state.physics, "left").angle;
    const up = run(playing, 12, [{ type: "flip", side: "left" }]).world;
    assert.ok(getBody(up.state.physics, "left").angle < rest - 0.7, "up");
    assert.ok(Math.abs(getBody(up.state.physics, "right").angle - getBody(start.state.physics, "right").angle) < 0.01, "the other one stays");
    assert.ok(Math.abs(getBody(run(up, 20).world.state.physics, "left").angle - rest) < 0.01, "down");
  });

  it("goes on in the same way from any tick, which is what going back rests on", () => {
    const kept = run(launch(60), 90).world;
    const buttons: Action[] = [{ type: "flip", side: "left" }, { type: "flip", side: "right" }];
    const [once, again] = [run(kept, 300, buttons), run(JSON.parse(JSON.stringify(kept)), 300, buttons)];
    assert.deepEqual(again.world, once.world);
  });

  it("keeps its promises when buttons are pressed at random", () => {
    assertPassed(checkRandomPlay(pinball, { seed: 1, runs: 4, steps: 900 }));
  });
});
