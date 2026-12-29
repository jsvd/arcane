import "./parallax-scroller.ts";

import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { playFrame } from "../../runtime/testing/frames.ts";
import type { AgentProtocol } from "../../runtime/agent/index.ts";
import { PLAYER_H, PLAYER_W, TICK_RATE } from "./rules.ts";

type Seen = { player: { x: number; y: number; coins: number }; camera: { x: number; y: number }; bursts: number };
const agent = (globalThis as unknown as { __arcaneAgent: AgentProtocol<Seen> }).__arcaneAgent;

/** Run to the right for some seconds, and jump at the same ticks at every rate. What each picture shows. */
function play(rate: number, seconds: number) {
  playFrame({ dt: 0, keysPressed: ["r"] });
  const perTick = rate / TICK_RATE;
  const pictures = [];
  let highest = Infinity;
  for (let i = 0; i < rate * seconds; i++) {
    const jumps = i % perTick === 0 && [25, 80, 150, 210].includes(i / perTick);
    const { sprites, camera } = playFrame({ dt: 1 / rate, keysDown: ["ArrowRight"], keysPressed: jumps ? ["ArrowUp"] : [] });
    const player = sprites.find(({ w, h, layer }) => w === PLAYER_W && h === PLAYER_H && layer === 7)!;
    highest = Math.min(highest, agent.getState().player.y);
    pictures.push({ x: player.x, y: player.y, camera: camera.x });
  }
  return { pictures, highest, end: agent.getState() };
}
/** How far something moves from each picture to the next. */
const steps = (places: readonly number[]) => places.slice(1).map((place, i) => place - places[i]);
/** One second of running on the ground, after the last jump and before the end of the map. */
const running = <T>(pictures: readonly T[], rate: number) => pictures.slice(rate * 5, rate * 6);

describe("the parallax scroller, a game without defineGame", () => {
  const usual = play(60, 6);

  it("comes to the same place with the same dust and coins on a faster screen", () => {
    assert.ok(usual.end.bursts > 30, `${usual.end.bursts} bursts`);
    assert.ok(usual.end.player.coins > 0, "no coin was collected");
    for (const rate of [120, 240]) {
      const { end, highest } = play(rate, 6);
      assert.deepEqual(end.player, usual.end.player, `at ${rate}`);
      assert.equal(end.bursts, usual.end.bursts, `at ${rate}`);
      assert.equal(highest, usual.highest, `at ${rate}`);
    }
  });

  it("moves in every picture, by half as much at 120 as at 60", () => {
    for (const [rate, way] of [[60, 5], [120, 2.5]]) {
      const moved = steps(running(play(rate, 6).pictures, rate).map(({ x }) => x));
      assert.ok(moved.every((step) => Math.abs(step - way) < 1e-6), `at ${rate}: ${moved.slice(0, 6)}`);
    }
  });

  it("has a camera that is as quick at 120 as at 60, and smooth", () => {
    const { pictures } = play(120, 6);
    // Picture 2 n + 1 at 120 comes at the same time as picture n at 60
    const apart = usual.pictures.map(({ camera }, i) => Math.abs(camera - pictures[i * 2 + 1].camera));
    assert.ok(Math.max(...apart) < 3, `up to ${Math.max(...apart)} apart`);
    const moved = steps(running(pictures, 120).map(({ camera }) => camera));
    assert.ok(moved.every((step) => Math.abs(step - 2.5) < 0.2), `${Math.min(...moved)} to ${Math.max(...moved)}`);
  });
});
