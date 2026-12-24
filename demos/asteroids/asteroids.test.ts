import "./asteroids.ts";

import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { playFrame } from "../../runtime/testing/frames.ts";
import type { AgentProtocol } from "../../runtime/agent/index.ts";
import { createWorld, step } from "../../runtime/sim/index.ts";
import type { ActionOf } from "../../runtime/sim/index.ts";
import { asteroids } from "./rules.ts";
import type { AsteroidsState } from "./rules.ts";

type Action = ActionOf<typeof asteroids>;
const agent = (globalThis as unknown as { __arcaneAgent: AgentProtocol<AsteroidsState> }).__arcaneAgent;
const start = createWorld(asteroids, { seed: 42, options: { width: 800, height: 600 } });
const crt = () => playFrame().texts.find(({ content }) => content.startsWith("CRT"))!.content;

describe("asteroids", () => {
  it("gives the same score, lives and level as the frame callback did", () => {
    const actions: Action[] = [{ type: "turn", direction: "left" }, { type: "thrust" }, { type: "shoot" }];
    let world = start;
    const seen: number[][] = [];
    for (let tick = 1; tick <= 1800; tick++) {
      world = step(asteroids, world, actions).world;
      if (tick % 300 === 0) seen.push([world.state.score, world.state.lives, world.state.level]);
    }
    // Recorded at 60 frames per second before the rules moved to step(), with stars and particles drawing their own numbers
    assert.deepEqual(seen, [[2300, 3, 1], [5000, 2, 1], [5900, 2, 1], [6500, 2, 1], [6500, 2, 1], [8200, 2, 2]]);
  });

  it("wraps around the field and never flies faster than 400 per second", () => {
    let world = start;
    let fastest = 0;
    for (let tick = 0; tick < 110; tick++) {
      world = step(asteroids, world, [{ type: "thrust" }]).world;
      const { x, y, vx, vy } = world.state.ship;
      fastest = Math.max(fastest, Math.hypot(vx, vy));
      assert.ok(x === 400 && y >= 0 && y <= 600, `the ship is at ${x}, ${y}`);
    }
    assert.ok(fastest > 300 && fastest <= 400, `${fastest}`);
    assert.ok(world.state.ship.y > 300, "the ship flew up and did not come back from below");
  });

  it("is over when the last ship is gone, until a restart", () => {
    const ship = { ...start.state.ship, alive: false, timer: 0 };
    const over = step(asteroids, { ...start, state: { ...start.state, ship, lives: 0 } }, []).world;
    assert.equal(over.state.gameOver, true);
    const { world, rejected } = step(asteroids, over, [{ type: "shoot" }, { type: "restart" }]);
    assert.deepEqual(rejected.map(({ reason }) => reason), ["There is no ship"]);
    assert.deepEqual([world.state.lives, world.state.gameOver, world.state.level], [3, false, 1]);
  });

  it("switches the CRT effect with P, which is no action of the game", () => {
    assert.deepEqual(agent.listActions().map(({ name }) => name), ["turn", "thrust", "shoot", "restart"]);
    assert.equal(crt(), "CRT: ON");
    playFrame({ keysPressed: ["p"] });
    assert.equal(crt(), "CRT: OFF");
  });
});
