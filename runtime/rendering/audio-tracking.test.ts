import { assert, describe, it } from "../testing/harness.ts";
import { recordFrame } from "../testing/frames.ts";
import { playSoundAt, stopAll, stopInstance, updateSpatialAudio } from "./audio.ts";

/** The sounds with a place that a frame tells the host about. */
function sent(): number[] {
  return recordFrame(updateSpatialAudio).audio.flatMap((command) => command.type === "place" ? command.sounds : []).map(({ instance }) => instance);
}

describe("places of sounds", () => {
  it("are sent for the latest sounds and every loop, not for all of a long game", () => {
    const river = playSoundAt(1, { x: -5, y: 0, loop: true });
    const shots = Array.from({ length: 10_000 }, (_, i) => playSoundAt(1, { x: i, y: 0 }));
    assert.deepEqual(sent(), [river, ...shots.slice(-255)]);

    stopInstance(river);
    assert.deepEqual(sent(), shots.slice(-255));
  });

  it("are forgotten when all sounds stop", () => {
    playSoundAt(1, { x: 0, y: 0 });
    stopAll();
    const bell = playSoundAt(1, { x: 7, y: 0 });
    assert.deepEqual(sent(), [bell]);
  });
});
