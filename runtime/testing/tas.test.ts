/**
 * TAS session tests — input builder, checkpoints, branching, goal search.
 *
 * Run: node --test --experimental-strip-types runtime/testing/tas.test.ts
 * Also: cargo run -- test runtime/testing/
 */

import { describe, it, assert } from "./harness.ts";
import {
  inputSequence,
  createTASSession,
  serializeRecording,
  deserializeRecording,
} from "./tas.ts";
import type { GoalSearchResult } from "./tas.ts";
import { emptyFrame, replay } from "./replay.ts";
import type { InputFrame } from "./replay.ts";

// --- Shared test state & update function ---

type TestState = {
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  score: number;
};

const INIT: TestState = { x: 0, y: 0, hp: 100, maxHp: 100, score: 0 };

function update(state: TestState, input: InputFrame): TestState {
  let { x, y, hp, score } = state;
  if (input.keysDown.includes("ArrowRight")) x += 5;
  if (input.keysDown.includes("ArrowLeft")) x -= 5;
  if (input.keysDown.includes("ArrowUp")) y -= 5;
  if (input.keysDown.includes("ArrowDown")) y += 5;
  if (input.keysPressed.includes("h")) hp = Math.min(hp + 20, state.maxHp);
  if (input.keysPressed.includes("d")) hp = Math.max(hp - 15, 0);
  if (input.keysPressed.includes("Space")) score += 100;
  return { ...state, x, y, hp, score };
}

// =========================================================================
// InputSequenceBuilder
// =========================================================================

describe("inputSequence: press", () => {
  it("creates a single frame with key in both keysDown and keysPressed", () => {
    const frames = inputSequence().press("Space").frames();
    assert.equal(frames.length, 1);
    assert.ok(frames[0].keysDown.includes("Space"));
    assert.ok(frames[0].keysPressed.includes("Space"));
  });
});

describe("inputSequence: hold", () => {
  it("creates N frames with key held down", () => {
    const frames = inputSequence().hold("ArrowRight", 3).frames();
    assert.equal(frames.length, 3);
    for (const f of frames) {
      assert.ok(f.keysDown.includes("ArrowRight"));
      assert.equal(f.keysPressed.length, 0);
    }
  });
});

describe("inputSequence: combo", () => {
  it("creates one frame with multiple keys pressed", () => {
    const frames = inputSequence().combo(["ArrowRight", "Space"]).frames();
    assert.equal(frames.length, 1);
    assert.ok(frames[0].keysDown.includes("ArrowRight"));
    assert.ok(frames[0].keysDown.includes("Space"));
    assert.ok(frames[0].keysPressed.includes("ArrowRight"));
    assert.ok(frames[0].keysPressed.includes("Space"));
  });
});

describe("inputSequence: holdCombo", () => {
  it("holds multiple keys for N frames", () => {
    const frames = inputSequence().holdCombo(["ArrowRight", "ArrowUp"], 4).frames();
    assert.equal(frames.length, 4);
    for (const f of frames) {
      assert.ok(f.keysDown.includes("ArrowRight"));
      assert.ok(f.keysDown.includes("ArrowUp"));
    }
  });
});

describe("inputSequence: wait", () => {
  it("inserts empty frames", () => {
    const frames = inputSequence().wait(5).frames();
    assert.equal(frames.length, 5);
    for (const f of frames) {
      assert.equal(f.keysDown.length, 0);
      assert.equal(f.keysPressed.length, 0);
    }
  });
});

describe("inputSequence: click", () => {
  it("creates a mouse click frame", () => {
    const frames = inputSequence().click(200, 300).frames();
    assert.equal(frames.length, 1);
    assert.equal(frames[0].mouseX, 200);
    assert.equal(frames[0].mouseY, 300);
    assert.ok(frames[0].keysPressed.includes("MouseLeft"));
  });
});

describe("inputSequence: chaining", () => {
  it("chains multiple operations", () => {
    const frames = inputSequence()
      .hold("ArrowRight", 3)
      .press("Space")
      .wait(2)
      .press("Space")
      .frames();
    assert.equal(frames.length, 7); // 3 + 1 + 2 + 1
  });
});

describe("inputSequence: append", () => {
  it("appends another sequence", () => {
    const a = inputSequence().hold("ArrowRight", 2);
    const b = inputSequence().press("Space").wait(1);
    const frames = inputSequence().append(a).append(b).frames();
    assert.equal(frames.length, 4); // 2 + 1 + 1
  });
});

describe("inputSequence: repeat", () => {
  it("repeats the current sequence", () => {
    const frames = inputSequence().press("Space").wait(1).repeat(3).frames();
    // press + wait = 2 frames, repeated 3x = 6
    assert.equal(frames.length, 6);
  });
});

describe("inputSequence: recording", () => {
  it("builds a Recording from the sequence", () => {
    const rec = inputSequence().hold("ArrowRight", 5).recording<TestState>();
    assert.equal(rec.frameCount, 5);
    assert.equal(rec.frames.length, 5);
  });

  it("recording is compatible with replay()", () => {
    const rec = inputSequence()
      .hold("ArrowRight", 10)
      .recording<TestState>();
    const result = replay(rec, update, INIT);
    assert.ok(result.ok);
    assert.equal(result.finalState.x, 50); // 10 * 5
  });
});

// =========================================================================
// TAS Session: step
// =========================================================================

describe("TASSession: step", () => {
  it("advances one frame", () => {
    const session = createTASSession(INIT, update);
    session.step(emptyFrame({ keysDown: ["ArrowRight"] }));
    assert.equal(session.state.x, 5);
    assert.equal(session.frame, 1);
  });

  it("step with no input uses empty frame", () => {
    const session = createTASSession(INIT, update);
    session.step();
    assert.equal(session.state.x, 0);
    assert.equal(session.frame, 1);
  });
});

describe("TASSession: stepN", () => {
  it("advances multiple frames", () => {
    const session = createTASSession(INIT, update);
    const frames = inputSequence().hold("ArrowRight", 5).frames();
    session.stepN(frames);
    assert.equal(session.state.x, 25);
    assert.equal(session.frame, 5);
  });
});

describe("TASSession: fastForward", () => {
  it("repeats the same input for N frames", () => {
    const session = createTASSession(INIT, update);
    session.fastForward(10, emptyFrame({ keysDown: ["ArrowRight"] }));
    assert.equal(session.state.x, 50);
    assert.equal(session.frame, 10);
  });

  it("uses empty frame when no input provided", () => {
    const session = createTASSession(INIT, update);
    session.fastForward(5);
    assert.equal(session.state.x, 0);
    assert.equal(session.frame, 5);
  });
});

// =========================================================================
// TAS Session: checkpoints
// =========================================================================

describe("TASSession: save and load", () => {
  it("saves and restores state", () => {
    const session = createTASSession(INIT, update);
    session.fastForward(10, emptyFrame({ keysDown: ["ArrowRight"] }));
    assert.equal(session.state.x, 50);

    session.save("midpoint");
    session.fastForward(10, emptyFrame({ keysDown: ["ArrowRight"] }));
    assert.equal(session.state.x, 100);

    session.load("midpoint");
    assert.equal(session.state.x, 50);
    assert.equal(session.frame, 10);
  });

  it("throws on loading nonexistent checkpoint", () => {
    const session = createTASSession(INIT, update);
    let threw = false;
    try {
      session.load("nope");
    } catch {
      threw = true;
    }
    assert.ok(threw);
  });

  it("lists checkpoint names", () => {
    const session = createTASSession(INIT, update);
    session.save("a");
    session.step();
    session.save("b");
    const names = session.listCheckpoints();
    assert.ok(names.includes("a"));
    assert.ok(names.includes("b"));
    assert.equal(names.length, 2);
  });
});

describe("TASSession: framesSince", () => {
  it("returns frames elapsed since checkpoint", () => {
    const session = createTASSession(INIT, update);
    session.fastForward(5);
    session.save("mark");
    session.fastForward(7);
    assert.equal(session.framesSince("mark"), 7);
  });

  it("throws for unknown checkpoint", () => {
    const session = createTASSession(INIT, update);
    let threw = false;
    try {
      session.framesSince("unknown");
    } catch {
      threw = true;
    }
    assert.ok(threw);
  });
});

// =========================================================================
// TAS Session: branching
// =========================================================================

describe("TASSession: branch", () => {
  it("explores without affecting parent", () => {
    const session = createTASSession(INIT, update);
    session.fastForward(5, emptyFrame({ keysDown: ["ArrowRight"] }));
    assert.equal(session.state.x, 25);

    const branchX = session.branch((alt) => {
      alt.fastForward(10, emptyFrame({ keysDown: ["ArrowRight"] }));
      return alt.state.x;
    });

    assert.equal(branchX, 75); // 25 + 10*5
    assert.equal(session.state.x, 25); // parent unchanged
    assert.equal(session.frame, 5); // parent frame unchanged
  });

  it("supports nested branching", () => {
    const session = createTASSession(INIT, update);
    session.step(emptyFrame({ keysDown: ["ArrowRight"] }));

    const result = session.branch((a) => {
      a.step(emptyFrame({ keysDown: ["ArrowRight"] }));
      return a.branch((b) => {
        b.step(emptyFrame({ keysDown: ["ArrowRight"] }));
        return b.state.x;
      });
    });

    assert.equal(result, 15); // 5 + 5 + 5
    assert.equal(session.state.x, 5); // parent at frame 1
  });
});

// =========================================================================
// TAS Session: goal search (BFS)
// =========================================================================

function foundInputs(result: GoalSearchResult): InputFrame[] {
  if (result.status !== "found") throw new Error(`Expected a solution, got ${result.status}`);
  return result.inputs;
}

describe("TASSession: findInput", () => {
  it("finds shortest input to reach goal", () => {
    const session = createTASSession(INIT, update);
    const result = session.findInput({
      goal: (s) => s.x >= 15,
      maxFrames: 10,
      inputs: [
        emptyFrame({ keysDown: ["ArrowRight"] }),
        emptyFrame({ keysDown: ["ArrowLeft"] }),
        emptyFrame(),
      ],
    });

    const inputs = foundInputs(result);
    assert.equal(inputs.length, 3); // 3 right presses to reach x=15
    // Verify all inputs move right
    for (const f of inputs) {
      assert.ok(f.keysDown.includes("ArrowRight"));
    }
  });

  it("reports a goal that needs more frames than allowed", () => {
    const session = createTASSession(INIT, update);
    const result = session.findInput({
      goal: (s) => s.x >= 1000,
      maxFrames: 3, // Only 3 frames: max reachable x=15
      inputs: [emptyFrame({ keysDown: ["ArrowRight"] })],
    });

    assert.equal(result.status, "not-within-frames");
  });

  it("returns no inputs when the goal is already satisfied", () => {
    const session = createTASSession(INIT, update);
    const result = session.findInput({
      goal: (s) => s.x === 0,
      maxFrames: 10,
      inputs: [emptyFrame({ keysDown: ["ArrowRight"] })],
    });

    const inputs = foundInputs(result);
    assert.equal(inputs.length, 0);
  });

  it("finds input using multiple available actions", () => {
    const session = createTASSession(INIT, update);
    const result = session.findInput({
      goal: (s) => s.score >= 100,
      maxFrames: 5,
      inputs: [
        emptyFrame({ keysDown: ["ArrowRight"] }),
        emptyFrame({ keysPressed: ["Space"] }),
        emptyFrame(),
      ],
    });

    const inputs = foundInputs(result);
    assert.equal(inputs.length, 1); // Just one Space press
    assert.ok(inputs[0].keysPressed.includes("Space"));
  });
});

// =========================================================================
// TAS Session: recording
// =========================================================================

describe("TASSession: getRecording", () => {
  it("captures all inputs as a recording", () => {
    const session = createTASSession(INIT, update);
    session.step(emptyFrame({ keysDown: ["ArrowRight"] }));
    session.step(emptyFrame({ keysDown: ["ArrowRight"] }));
    session.step(emptyFrame({ keysPressed: ["Space"] }));

    const rec = session.getRecording();
    assert.equal(rec.frameCount, 3);

    // Replay should produce same state
    const result = replay(rec, update, INIT);
    assert.ok(result.ok);
    assert.equal(result.finalState.x, 10);
    assert.equal(result.finalState.score, 100);
  });

  it("getInputHistory returns copy of inputs", () => {
    const session = createTASSession(INIT, update);
    session.step(emptyFrame({ keysDown: ["ArrowRight"] }));
    const history = session.getInputHistory();
    assert.equal(history.length, 1);
    assert.ok(history[0].keysDown.includes("ArrowRight"));
  });
});

// =========================================================================
// Recording serialization
// =========================================================================

describe("serializeRecording / deserializeRecording", () => {
  it("round-trips a recording through JSON", () => {
    const rec = inputSequence()
      .hold("ArrowRight", 3)
      .press("Space")
      .recording<TestState>();

    const json = serializeRecording(rec);
    const restored = deserializeRecording<TestState>(json);
    assert.equal(restored.frameCount, 4);
    assert.equal(restored.frames.length, 4);
  });

  it("deserialized recording replays identically", () => {
    const rec = inputSequence()
      .hold("ArrowRight", 5)
      .press("Space")
      .wait(2)
      .recording<TestState>();

    const json = serializeRecording(rec);
    const restored = deserializeRecording<TestState>(json);

    const r1 = replay(rec, update, INIT);
    const r2 = replay(restored, update, INIT);
    assert.deepEqual(r1.finalState, r2.finalState);
  });

  it("throws on invalid JSON", () => {
    let threw = false;
    try {
      deserializeRecording("{}");
    } catch {
      threw = true;
    }
    assert.ok(threw);
  });
});

// =========================================================================
// Integration: TAS workflow
// =========================================================================

describe("TAS workflow: checkpoint + branch exploration", () => {
  it("compares branching strategies to find best approach", () => {
    const session = createTASSession(INIT, update);

    // Move right for 5 frames
    session.fastForward(5, emptyFrame({ keysDown: ["ArrowRight"] }));
    session.save("junction");

    // Strategy A: keep moving right
    const scoreA = session.branch((alt) => {
      alt.fastForward(5, emptyFrame({ keysDown: ["ArrowRight"] }));
      alt.step(emptyFrame({ keysPressed: ["Space"] }));
      return alt.state.score;
    });

    // Strategy B: press Space immediately
    const scoreB = session.branch((alt) => {
      alt.step(emptyFrame({ keysPressed: ["Space"] }));
      return alt.state.score;
    });

    // Both should score 100 (Space gives +100)
    assert.equal(scoreA, 100);
    assert.equal(scoreB, 100);

    // Parent session unchanged at junction
    assert.equal(session.state.x, 25);
    assert.equal(session.state.score, 0);
  });
});

describe("TAS workflow: input builder + session + replay", () => {
  it("builds sequence, plays through session, replays recording", () => {
    const seq = inputSequence()
      .hold("ArrowRight", 10)
      .press("Space")
      .hold("ArrowLeft", 5)
      .frames();

    const session = createTASSession(INIT, update);
    session.stepN(seq);

    // Session matches expected state
    assert.equal(session.state.x, 25); // 10*5 - 5*5
    assert.equal(session.state.score, 100);
    assert.equal(session.frame, 16);

    // Recording replays to same state
    const rec = session.getRecording();
    const result = replay(rec, update, INIT);
    assert.ok(result.ok);
    assert.equal(result.finalState.x, session.state.x);
    assert.equal(result.finalState.score, session.state.score);
  });
});
