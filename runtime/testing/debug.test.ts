import { describe, it, assert } from "./harness.ts";
import {
  createDebugSession,
  debugScript,
  detectJumps,
  maxDrift,
  isStable,
} from "./debug.ts";
import { clearInputOverride, getInputOverride } from "../rendering/input.ts";

describe("debug session", () => {
  describe("probes", () => {
    it("collects probe history each frame", () => {
      const session = createDebugSession();
      let counter = 0;
      session.probe("counter", () => counter++);

      session.update();
      session.update();
      session.update();

      const history = session.getHistory<number>("counter");
      assert.ok(history.length === 3, `expected 3 entries, got ${history.length}`);
      assert.ok(history[0] === 0, `expected 0, got ${history[0]}`);
      assert.ok(history[1] === 1, `expected 1, got ${history[1]}`);
      assert.ok(history[2] === 2, `expected 2, got ${history[2]}`);
    });

    it("returns empty array for unknown probe", () => {
      const session = createDebugSession();
      const history = session.getHistory("nope");
      assert.ok(history.length === 0, "should be empty");
    });
  });

  describe("frame counter", () => {
    it("increments each update", () => {
      const session = createDebugSession();
      assert.ok(session.frame === 0, "should start at 0");
      session.update();
      assert.ok(session.frame === 1, "should be 1 after first update");
      session.update();
      session.update();
      assert.ok(session.frame === 3, "should be 3 after three updates");
    });
  });

  describe("script execution", () => {
    it("executes inject + wait steps", () => {
      clearInputOverride();
      const session = createDebugSession();

      session.run(debugScript()
        .holdKey("d", 3)
        .release()
        .build());

      assert.ok(session.running === true, "should be running");

      // Frame 1: inject with keysDown+keysPressed, then inject keysDown-only, then wait starts
      session.update();
      const ov = getInputOverride();
      assert.ok(ov !== null, "override should be set");
      assert.ok(ov!.keysDown!.includes("d"), "d should be in keysDown");

      // Frame 2: still waiting
      session.update();

      // Frame 3: wait finishes, release clears override
      session.update();
      assert.ok(getInputOverride() !== null, "override should be set (cleared values)");
      assert.ok(getInputOverride()!.keysDown!.length === 0, "keysDown should be empty after release");

      // Script should be done now
      assert.ok(session.running === false, "should not be running after completion");
      clearInputOverride();
    });

    it("executes pressKey (1 frame then release)", () => {
      clearInputOverride();
      const session = createDebugSession();

      let pressed = false;
      session.probe("pressed", () => {
        const ov = getInputOverride();
        return ov?.keysPressed?.includes("r") ?? false;
      });

      session.run(debugScript()
        .pressKey("r")
        .build());

      session.update(); // inject pressed, wait 1 frame
      const hist = session.getHistory<boolean>("pressed");
      assert.ok(hist[hist.length - 1] === true, "r should be pressed on first frame");

      session.update(); // release injected
      assert.ok(session.running === false, "should complete after pressKey");
      clearInputOverride();
    });

    it("executes click", () => {
      clearInputOverride();
      const session = createDebugSession();

      session.run(debugScript()
        .click(100, 200)
        .build());

      session.update();
      const ov = getInputOverride();
      assert.ok(ov !== null, "override should be set");
      assert.ok(ov!.mouseX === 100, "mouseX should be 100");
      assert.ok(ov!.mouseY === 200, "mouseY should be 200");
      assert.ok(ov!.mouseButtonsDown!.includes("MouseLeft"), "MouseLeft should be down");

      session.update(); // release
      assert.ok(session.running === false, "should complete after click");
      clearInputOverride();
    });

    it("calls onComplete when script finishes", () => {
      clearInputOverride();
      const session = createDebugSession();
      let completed: boolean = false;

      session.run(debugScript()
        .wait(2)
        .onComplete(() => { completed = true; })
        .build());

      session.update(); // frame 1
      assert.ok(!completed, "should not be complete yet");
      session.update(); // frame 2, wait finishes, onComplete fires
      assert.ok(completed, "should be complete");
      clearInputOverride();
    });

    it("log step executes immediately", () => {
      clearInputOverride();
      const session = createDebugSession();
      const logs: string[] = [];
      const origLog = console.log;
      console.log = (...args: any[]) => { logs.push(args.join(" ")); };

      session.run(debugScript()
        .log("hello")
        .log("world")
        .wait(1)
        .build());

      session.update();
      console.log = origLog;

      assert.ok(logs.includes("hello"), "should have logged hello");
      assert.ok(logs.includes("world"), "should have logged world");
      clearInputOverride();
    });
  });

  describe("measurement windows", () => {
    it("getMeasurement returns probe slice for measurement window", () => {
      clearInputOverride();
      const session = createDebugSession();
      let val = 0;
      session.probe("pos", () => ({ x: val++, y: 0 }));

      session.run(debugScript()
        .wait(3) // 3 frames before measurement
        .measure("test", 3, "pos")
        .build());

      // Run through all frames
      for (let i = 0; i < 6; i++) {
        session.update();
      }

      const slice = session.getMeasurement<{ x: number; y: number }>("test", "pos");
      assert.ok(slice.length === 3, `expected 3, got ${slice.length}`);
      // First 3 updates (wait) produce values 0,1,2
      // Measurement starts on frame after wait, captures values 2,3,4
      assert.ok(slice[0].x === 2, `expected x=2, got ${slice[0].x}`);
      assert.ok(slice[1].x === 3, `expected x=3, got ${slice[1].x}`);
      assert.ok(slice[2].x === 4, `expected x=4, got ${slice[2].x}`);
      clearInputOverride();
    });

    it("getMeasurement returns empty for unknown label", () => {
      const session = createDebugSession();
      const slice = session.getMeasurement("nope", "nope");
      assert.ok(slice.length === 0, "should be empty");
    });
  });

  describe("holdKeys builder", () => {
    it("holds multiple keys", () => {
      clearInputOverride();
      const session = createDebugSession();

      session.run(debugScript()
        .holdKeys(["a", "d"], 2)
        .build());

      session.update();
      const ov = getInputOverride();
      assert.ok(ov !== null, "override should be set");
      assert.ok(ov!.keysDown!.includes("a"), "a should be down");
      assert.ok(ov!.keysDown!.includes("d"), "d should be down");

      session.update(); // second frame of hold
      session.update(); // script completes (clears override)
      assert.ok(session.running === false, "should be done");
      clearInputOverride();
    });
  });
});

describe("analysis helpers", () => {
  describe("detectJumps", () => {
    it("finds jumps exceeding threshold", () => {
      const samples = [
        { x: 0, y: 0 },
        { x: 0.1, y: 0 },  // 0.1 — below threshold
        { x: 0.1, y: 0 },  // 0 — no jump
        { x: 2.1, y: 0 },  // 2.0 — above threshold
        { x: 2.1, y: 0 },  // 0 — no jump
      ];
      const jumps = detectJumps(samples, 0.5);
      assert.ok(jumps.length === 1, `expected 1 jump, got ${jumps.length}`);
      assert.ok(jumps[0].frame === 3, `expected frame 3, got ${jumps[0].frame}`);
      assert.ok(Math.abs(jumps[0].dx - 2.0) < 0.01, `expected dx=2.0`);
    });

    it("returns empty for stable samples", () => {
      const samples = [
        { x: 10, y: 20 },
        { x: 10.01, y: 20 },
        { x: 10, y: 20.01 },
      ];
      const jumps = detectJumps(samples, 0.5);
      assert.ok(jumps.length === 0, `expected 0 jumps, got ${jumps.length}`);
    });

    it("handles empty and single-element arrays", () => {
      assert.ok(detectJumps([], 0.5).length === 0, "empty should return no jumps");
      assert.ok(detectJumps([{ x: 0, y: 0 }], 0.5).length === 0, "single should return no jumps");
    });

    it("detects diagonal jumps", () => {
      const samples = [
        { x: 0, y: 0 },
        { x: 3, y: 4 }, // distance = 5
      ];
      const jumps = detectJumps(samples, 1.0);
      assert.ok(jumps.length === 1, `expected 1 jump`);
      assert.ok(Math.abs(jumps[0].distance - 5) < 0.01, `expected distance=5`);
    });
  });

  describe("maxDrift", () => {
    it("returns max distance from first sample", () => {
      const samples = [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 3, y: 4 }, // distance = 5 from origin
        { x: 1, y: 0 },
      ];
      const drift = maxDrift(samples);
      assert.ok(Math.abs(drift - 5) < 0.01, `expected 5, got ${drift}`);
    });

    it("returns 0 for empty array", () => {
      assert.ok(maxDrift([]) === 0, "should be 0");
    });

    it("returns 0 for single sample", () => {
      assert.ok(maxDrift([{ x: 5, y: 5 }]) === 0, "should be 0");
    });
  });

  describe("isStable", () => {
    it("returns true for stable samples", () => {
      const samples = [
        { x: 10, y: 20 },
        { x: 10.1, y: 20 },
        { x: 10, y: 20.1 },
        { x: 10.05, y: 19.95 },
      ];
      assert.ok(isStable(samples, 0.5) === true, "should be stable");
    });

    it("returns false when samples exceed threshold", () => {
      const samples = [
        { x: 0, y: 0 },
        { x: 0, y: 0 },
        { x: 5, y: 0 }, // drifted 5 from origin
      ];
      assert.ok(isStable(samples, 1.0) === false, "should not be stable");
    });

    it("returns true for empty array", () => {
      assert.ok(isStable([], 0.5) === true, "empty should be stable");
    });
  });
});
