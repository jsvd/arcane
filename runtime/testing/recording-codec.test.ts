import { createRng, type Rng } from "../state/rng.ts";
import { encodeSnapshot } from "../state/snapshot-codec.ts";
import { assert, describe, it } from "./harness.ts";
import {
  createRecording,
  diffReplays,
  emptyFrame,
  replay,
  startRecording,
  stopRecording,
  type InputFrame,
} from "./replay.ts";
import { createTASSession, deserializeRecording, serializeRecording } from "./tas.ts";

type State = { rng: Rng; alias: Rng };

function stateWithRng(): State {
  const rng = createRng(42);
  return { rng, alias: rng };
}

function advanceRng(state: State, input: InputFrame): State {
  if (input.keysPressed.includes("roll")) state.rng.int(1, 20);
  return state;
}

const rollFrame = emptyFrame({ keysPressed: ["roll"] });

const legacyRecording = `{
  "frames": [{"keysDown":["Right"],"keysPressed":[],"mouseX":5,"mouseY":10}],
  "snapshots": [{"frame":1,"timestamp":3,"state":{"x":5,"rolls":[1,2]}}],
  "frameCount":1,
  "defaultDt":0.016
}`;

describe("recordings with mutable RNG state", () => {
  it("captures a detached cursor and round-trips aliases and optional dt", () => {
    const state = stateWithRng();
    const expected = createRng(42);
    state.rng.int(1, 20);
    expected.int(1, 20);

    const session = startRecording<State>();
    session.recordFrame(rollFrame);
    session.captureSnapshot(state);
    const recording = stopRecording(session);
    state.rng.int(1, 20);
    const restored = deserializeRecording<State>(serializeRecording(recording));
    const captured = restored.snapshots[0].state;

    assert.equal(captured.rng, captured.alias);
    assert.notEqual(captured.rng, recording.snapshots[0].state.rng);
    assert.equal(captured.rng.int(1, 20), expected.int(1, 20));
    assert.ok(Object.hasOwn(restored.frames[0], "dt"));
    assert.equal(restored.frames[0].dt, undefined);
  });

  it("replays from independent cursors and identifies RNG-only divergence", () => {
    const initial = stateWithRng();
    const expected = stateWithRng();
    const start = initial.rng.snapshot();
    expected.rng.int(1, 20);
    const rolling = createRecording<State>([rollFrame]);
    const waiting = createRecording<State>([emptyFrame()]);
    const replayed = replay(rolling, advanceRng, initial, { expectedFinalState: expected });

    assert.ok(replayed.ok);
    assert.equal(replayed.finalState.rng, replayed.finalState.alias);
    assert.deepEqual(initial.rng.snapshot(), start);
    assert.ok(diffReplays(rolling, rolling, advanceRng, initial).identical);
    const difference = diffReplays(rolling, waiting, advanceRng, initial);
    assert.equal(difference.identical, false);
    assert.equal(difference.divergenceFrame, 0);
    assert.deepEqual([...difference.differingPaths].sort(), ["alias", "rng"]);
    assert.deepEqual(difference.stateA?.rng.snapshot(), expected.rng.snapshot());
    assert.deepEqual(difference.stateB?.rng.snapshot(), start);
    assert.match(replay(waiting, advanceRng, initial, { expectedFinalState: expected }).error ?? "", /rng/);
  });

  it("keeps checkpoint returns, branches, and returned history independent", () => {
    const initial = stateWithRng();
    const start = initial.rng.snapshot();
    const session = createTASSession(initial, advanceRng);
    const keysPressed = ["roll"];
    session.step(emptyFrame({ keysPressed }));
    const checkpoint = session.save("first roll");
    const cursor = checkpoint.state.rng.snapshot();
    checkpoint.state.rng.int(1, 20);
    (checkpoint.inputHistory[0].keysPressed as string[]).push("other");
    keysPressed.push("third");

    const branchCursor = session.branch((branch) => branch.step(rollFrame).rng.snapshot());
    assert.deepEqual(session.state.rng.snapshot(), cursor);
    assert.equal(session.frame, 1);
    assert.deepEqual(initial.rng.snapshot(), start);
    const loaded = session.load("first roll");
    assert.deepEqual(loaded.rng.snapshot(), cursor);
    assert.equal(loaded.rng, loaded.alias);
    loaded.rng.int(1, 20);
    (session.getInputHistory()[0].keysPressed as string[]).push("external");
    assert.deepEqual(session.getRecording().frames[0].keysPressed, ["roll"]);
    assert.deepEqual(session.step(rollFrame).rng.snapshot(), branchCursor);
    assert.deepEqual(session.load("first roll").rng.snapshot(), cursor);
  });

  it("preserves the live cursor and history when a frame produces unsupported state", () => {
    const initial = { ...stateWithRng(), action: undefined as (() => void) | undefined };
    const session = createTASSession(initial, (state) => {
      state.rng.int(1, 20);
      return { ...state, action: () => undefined };
    });

    assert.throws(() => session.step(), /action/);
    assert.equal(session.frame, 0);
    assert.deepEqual(session.getInputHistory(), []);
    assert.deepEqual(session.state.rng.snapshot(), initial.rng.snapshot());
  });
});

describe("recording format validation", () => {
  it("reads the previous raw JSON shape without rewriting it", () => {
    const recording = deserializeRecording<{ x: number; rolls: number[] }>(legacyRecording);
    assert.equal(recording.defaultDt, 0.016);
    assert.equal(recording.frames[0].dt, undefined);
    assert.deepEqual(recording.snapshots[0].state, { x: 5, rolls: [1, 2] });
  });

  it("rejects malformed legacy and versioned recordings with field paths", () => {
    assert.throws(() => deserializeRecording("null"), /\$/);
    assert.throws(() => deserializeRecording(legacyRecording.replace('"Right"', '9')), /frames\[0\]\.keysDown\[0\]/);
    assert.throws(() => deserializeRecording(legacyRecording.replace('"frameCount":1', '"frameCount":2')), /frameCount/);
    assert.throws(() => deserializeRecording(legacyRecording.replace('"frame":1', '"frame":2')), /snapshots\[0\]\.frame/);
    assert.throws(() => serializeRecording({ ...createRecording([]), frameCount: 1 }), /frameCount/);

    const malformed = { ...createRecording([]), snapshots: [{ frame: 0, timestamp: 0 }] };
    const encoded = encodeSnapshot(malformed);
    assert.throws(() => deserializeRecording(encoded), /snapshots\[0\]\.state/);
    assert.deepEqual(malformed.snapshots, [{ frame: 0, timestamp: 0 }]);
  });

  it("rejects unknown versions even when raw recording fields are present", () => {
    const future = JSON.parse(serializeRecording(createRecording([])));
    future.version = 100;
    assert.throws(() => deserializeRecording(JSON.stringify(future)), /\$\.version/);
    Object.assign(future, JSON.parse(legacyRecording));
    assert.throws(() => deserializeRecording(JSON.stringify(future)), /version/i);
  });
});
