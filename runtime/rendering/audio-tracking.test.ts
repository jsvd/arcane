import { assert, describe, it } from "../testing/harness.ts";

// The module looks for the ops when it loads, so the stand-ins must exist first.
let sent: { instanceIds: number[]; sourceXs: number[] } = { instanceIds: [], sourceXs: [] };
const deno = ((globalThis as any).Deno ??= {});
Object.assign((deno.core ??= {}).ops ??= {}, {
  op_load_sound: () => 1,
  op_play_sound_ex: () => {},
  op_play_sound_spatial: () => {},
  op_stop_all_sounds: () => {},
  op_stop_instance: () => {},
  op_update_spatial_positions: (json: string) => { sent = JSON.parse(json); },
});
const { playSoundAt, stopAll, stopInstance, updateSpatialAudio } = await import("./audio.ts");

describe("positions of sounds", () => {
  it("are sent for the latest sounds and every loop, not for all of a long game", () => {
    const river = playSoundAt(1, { x: -5, y: 0, loop: true });
    for (let i = 0; i < 10_000; i++) playSoundAt(1, { x: i, y: 0 });
    updateSpatialAudio();
    assert.equal(sent.instanceIds.length, 256);
    assert.equal(sent.instanceIds[0], river);
    // The loop and the last 255 of the shots.
    assert.deepEqual(sent.sourceXs, [-5, ...Array.from({ length: 255 }, (_, i) => 9_745 + i)]);

    stopInstance(river);
    updateSpatialAudio();
    assert.equal(sent.instanceIds.includes(river), false);
  });

  it("are forgotten when all sounds stop", () => {
    playSoundAt(1, { x: 0, y: 0 });
    stopAll();
    playSoundAt(1, { x: 7, y: 0 });
    updateSpatialAudio();
    assert.deepEqual(sent.sourceXs, [7]);
  });
});
