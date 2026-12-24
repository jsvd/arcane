import { assert, describe, it } from "../testing/harness.ts";
import { recordFrame } from "../testing/frames.ts";
import { playSoundAt, stopAll, stopInstance, updateSpatialAudio } from "./audio.ts";

/** The positions that a frame sends. */
function sent(): { instance: number; x: number; y: number }[] {
  return recordFrame(updateSpatialAudio).audio.flatMap((command) => command.type === "move" ? command.instances : []);
}

describe("positions of sounds", () => {
  it("are sent for the latest sounds and every loop, not for all of a long game", () => {
    const river = playSoundAt(1, { x: -5, y: 0, loop: true });
    for (let i = 0; i < 10_000; i++) playSoundAt(1, { x: i, y: 0 });
    const moves = sent();
    assert.equal(moves.length, 256);
    assert.equal(moves[0].instance, river);
    // The loop and the last 255 of the shots.
    assert.deepEqual(moves.map(({ x }) => x), [-5, ...Array.from({ length: 255 }, (_, i) => 9_745 + i)]);

    stopInstance(river);
    assert.equal(sent().some(({ instance }) => instance === river), false);
  });

  it("are forgotten when all sounds stop", () => {
    playSoundAt(1, { x: 0, y: 0 });
    stopAll();
    playSoundAt(1, { x: 7, y: 0 });
    assert.deepEqual(sent().map(({ x }) => x), [7]);
  });
});
