/**
 * Does the camera come to rest after the player stops, and which key moved it?
 *
 * The agent plays the frames, so every camera position comes with the frame, tick and keys it belongs to.
 * docs/agent-tooling.md shows the same run over MCP, with a picture of the last frame.
 */
import "./isometric-dungeon.ts";

import type { AgentProtocol, PlayedFrame, PlayStep } from "../../runtime/agent/index.ts";
import { describe, it, assert } from "../../runtime/testing/harness.ts";
import { detectJumps, maxDrift } from "../../runtime/testing/index.ts";

const agent = (globalThis as unknown as { __arcaneAgent: AgentProtocol<unknown> }).__arcaneAgent;

type Point = { x: number; y: number };
const camera = (frame: PlayedFrame) => frame.probes.camera as Point;
const player = (frame: PlayedFrame) => frame.probes.player as Point & { walking: boolean };

function play(...steps: PlayStep[]): readonly PlayedFrame[] {
  const { ok, error, frames } = agent.play(steps);
  assert.ok(ok, error);
  return frames;
}

describe("isometric camera after the player stops", () => {
  // The first tiles of the map are floor from (1, 1) to (5, 1). One tile along x is 32 right and 16 down,
  // about 35.8 pixels. The player walks 150 per second, so 2.5 a frame and 15 frames a tile. The camera
  // shows 800 by 600 pixels, with the player in the middle, and stops at y = -100.
  const RELEASED = 40; // 10 frames into the third tile
  const ARRIVED = 45;

  it("drifts only while the last step ends, in the direction of the last held key, and then stays", () => {
    const settled = play({ frames: 90 });
    assert.deepEqual(camera(settled[89]), { x: -400, y: -100 });
    assert.equal(settled[89].lastHeld, null);

    for (const { key, direction, from, to } of [
      { key: "d", direction: 1, from: 0, to: 96 },
      { key: "a", direction: -1, from: 96, to: 0 },
    ]) {
      const before = agent.observe();
      const frames = play({ keys: [key], frames: RELEASED }, { frames: 120 });

      frames.forEach((frame, i) => {
        assert.deepEqual([frame.frame, frame.tick], [before.frame + i + 1, before.tick + i + 1]);
        assert.deepEqual(frame.input.keysDown, i < RELEASED ? [key] : []);
        // The first frame after the release still names the key and the frame it was held in
        assert.deepEqual(frame.lastHeld, { frame: before.frame + Math.min(i + 1, RELEASED), keys: [key] });
      });
      assert.ok(player(frames[0]).x !== from, `${key} does not move the player`);
      assert.equal(frames.findIndex((frame, i) => i >= RELEASED && !player(frame).walking), ARRIVED - 1);
      assert.equal(player(frames[159]).x, to);

      const after = frames.slice(RELEASED - 1).map(camera);
      const moved = after[after.length - 1].x - after[0].x;
      assert.ok(moved * direction > 1, `the camera moved ${moved} after ${key} was released`);
      // Never faster than the player walked, and never back
      assert.deepEqual(detectJumps(after, 2.5 + 1e-9), []);
      after.slice(1).forEach(({ x }, i) => assert.ok((x - after[i].x) * direction >= 0, `turned back ${i} frames after the release`));

      assert.deepEqual(after[after.length - 1], { x: to - 400, y: -100 });
      assert.equal(maxDrift(after.slice(-90)), 0);
    }
  });

  it("does not drift without a key", () => {
    const frames = play({ frames: 60 });
    assert.equal(maxDrift(frames.map(camera)), 0);
    assert.deepEqual(frames.flatMap(({ changes }) => changes), []);
  });
});
