import { describe, it, assert } from "../testing/harness.ts";
import {
  screenToWorld,
  isKeyDown,
  isKeyPressed,
  getTypedText,
  getMousePosition,
  isMouseButtonDown,
  isMouseButtonPressed,
  setInputOverride,
  clearInputOverride,
  getInputOverride,
  normalizeKeyName,
} from "./input.ts";

describe("input", () => {
  describe("normalizeKeyName", () => {
    it("normalizes lowercase letters", () => {
      assert.ok(normalizeKeyName("a") === "a", `expected "a", got "${normalizeKeyName("a")}"`);
    });

    it("normalizes uppercase letters", () => {
      assert.ok(normalizeKeyName("A") === "a", `expected "a", got "${normalizeKeyName("A")}"`);
    });

    it("normalizes DOM-style KeyA codes", () => {
      assert.ok(normalizeKeyName("KeyA") === "a", `expected "a"`);
      assert.ok(normalizeKeyName("KeyR") === "r", `expected "r"`);
    });

    it("normalizes Digit codes", () => {
      assert.ok(normalizeKeyName("Digit1") === "1", `expected "1"`);
    });

    it("normalizes special keys", () => {
      assert.ok(normalizeKeyName("space") === "Space", `expected "Space"`);
      assert.ok(normalizeKeyName("SPACE") === "Space", `expected "Space"`);
      assert.ok(normalizeKeyName("escape") === "Escape", `expected "Escape"`);
    });

    it("normalizes the space character, which KeyName lists", () => {
      assert.equal(normalizeKeyName(" "), "Space");
    });

    it("normalizes arrow keys", () => {
      assert.ok(normalizeKeyName("arrowup") === "ArrowUp", `expected "ArrowUp"`);
      assert.ok(normalizeKeyName("ArrowDown") === "ArrowDown", `expected "ArrowDown"`);
    });

    it("normalizes F-keys", () => {
      assert.ok(normalizeKeyName("f1") === "F1", `expected "F1"`);
      assert.ok(normalizeKeyName("F12") === "F12", `expected "F12"`);
    });
  });

  describe("input override", () => {
    it("starts with no override", () => {
      clearInputOverride(); // ensure clean state
      assert.ok(getInputOverride() === null, "should be null initially");
    });

    it("setInputOverride / getInputOverride round-trip", () => {
      const override = { keysDown: ["d"], keysPressed: ["d"] };
      setInputOverride(override);
      assert.ok(getInputOverride() !== null, "should not be null after set");
      assert.ok(getInputOverride()!.keysDown![0] === "d", "keysDown should be 'd'");
      clearInputOverride();
      assert.ok(getInputOverride() === null, "should be null after clear");
    });

    it("isKeyDown returns override values", () => {
      setInputOverride({ keysDown: ["d", "Space"], keysPressed: [] });
      assert.ok(isKeyDown("d") === true, "d should be down");
      assert.ok(isKeyDown("D") === true, "D (normalized) should be down");
      assert.ok(isKeyDown("KeyD") === true, "KeyD (normalized) should be down");
      assert.ok(isKeyDown("Space") === true, "Space should be down");
      assert.ok(isKeyDown("a") === false, "a should not be down");
      clearInputOverride();
    });

    it("getTypedText returns override text unchanged", () => {
      assert.equal(getTypedText(), "");
      setInputOverride({ keysPressed: ["a"], typedText: "A!" });
      assert.equal(getTypedText(), "A!");
      setInputOverride({ keysPressed: ["a"] });
      assert.equal(getTypedText(), "");
      clearInputOverride();
    });

    it("isKeyPressed returns override values", () => {
      setInputOverride({ keysDown: ["d"], keysPressed: ["d"] });
      assert.ok(isKeyPressed("d") === true, "d should be pressed");
      assert.ok(isKeyPressed("a") === false, "a should not be pressed");
      clearInputOverride();
    });

    it("getMousePosition returns override values", () => {
      setInputOverride({ mouseX: 100, mouseY: 200 });
      const pos = getMousePosition();
      assert.ok(pos.x === 100, `expected x=100, got ${pos.x}`);
      assert.ok(pos.y === 200, `expected y=200, got ${pos.y}`);
      clearInputOverride();
    });

    it("getMousePosition defaults to 0,0 when override has no mouse", () => {
      setInputOverride({ keysDown: [] });
      const pos = getMousePosition();
      assert.ok(pos.x === 0, `expected x=0, got ${pos.x}`);
      assert.ok(pos.y === 0, `expected y=0, got ${pos.y}`);
      clearInputOverride();
    });

    it("isMouseButtonDown maps MouseLeft to button 0", () => {
      setInputOverride({ mouseButtonsDown: ["MouseLeft"] });
      assert.ok(isMouseButtonDown(0) === true, "button 0 should be down");
      assert.ok(isMouseButtonDown(1) === false, "button 1 should not be down");
      clearInputOverride();
    });

    it("isMouseButtonDown maps MouseRight to button 1", () => {
      setInputOverride({ mouseButtonsDown: ["MouseRight"] });
      assert.ok(isMouseButtonDown(1) === true, "button 1 should be down");
      assert.ok(isMouseButtonDown(0) === false, "button 0 should not be down");
      clearInputOverride();
    });

    it("isMouseButtonPressed maps MouseMiddle to button 2", () => {
      setInputOverride({ mouseButtonsPressed: ["MouseMiddle"] });
      assert.ok(isMouseButtonPressed(2) === true, "button 2 should be pressed");
      assert.ok(isMouseButtonPressed(0) === false, "button 0 should not be pressed");
      clearInputOverride();
    });

    it("clearInputOverride restores headless defaults", () => {
      setInputOverride({ keysDown: ["d"] });
      assert.ok(isKeyDown("d") === true, "d should be down during override");
      clearInputOverride();
      // In headless mode, isKeyDown returns false
      assert.ok(isKeyDown("d") === false, "d should not be down after clear");
    });
  });

  describe("screenToWorld", () => {
    it("converts screen top-left to camera position (headless defaults)", () => {
      // In headless mode: camera at (0, 0), zoom 1.0, viewport 800x600
      // Camera (0,0) = top-left, so screen (0,0) maps to world (0,0)
      const world = screenToWorld(0, 0);

      const epsilon = 0.01;
      if (Math.abs(world.x - 0) > epsilon || Math.abs(world.y - 0) > epsilon) {
        throw new Error(`Expected ~(0, 0), got (${world.x}, ${world.y})`);
      }
    });

    it("converts screen positions correctly (headless defaults)", () => {
      // In headless mode: camera at (0, 0), zoom 1.0
      // Camera position is top-left, so screen coords map 1:1 to world coords
      const center = screenToWorld(400, 300);
      const bottomRight = screenToWorld(800, 600);

      const epsilon = 0.01;
      if (Math.abs(center.x - 400) > epsilon || Math.abs(center.y - 300) > epsilon) {
        throw new Error(`Center: expected ~(400, 300), got (${center.x}, ${center.y})`);
      }
      if (Math.abs(bottomRight.x - 800) > epsilon || Math.abs(bottomRight.y - 600) > epsilon) {
        throw new Error(`Bottom-right: expected ~(800, 600), got (${bottomRight.x}, ${bottomRight.y})`);
      }
    });

    it("converts arbitrary screen position correctly", () => {
      // In headless mode: camera at (0, 0), zoom 1.0
      // With top-left origin: worldX = cam.x + screenX / zoom = 0 + 600 = 600
      const world = screenToWorld(600, 450);

      const epsilon = 0.01;
      if (Math.abs(world.x - 600) > epsilon || Math.abs(world.y - 450) > epsilon) {
        throw new Error(`Expected ~(600, 450), got (${world.x}, ${world.y})`);
      }
    });

    it("handles edge cases", () => {
      // Test negative coordinates (should still work mathematically)
      // worldX = 0 + (-100) / 1 = -100
      const negativeScreen = screenToWorld(-100, -50);
      const epsilon = 0.01;
      if (Math.abs(negativeScreen.x - (-100)) > epsilon || Math.abs(negativeScreen.y - (-50)) > epsilon) {
        throw new Error(`Negative coords: expected ~(-100, -50), got (${negativeScreen.x}, ${negativeScreen.y})`);
      }

      // Test large coordinates (beyond viewport)
      // worldX = 0 + 1600 / 1 = 1600
      const largeScreen = screenToWorld(1600, 1200);
      if (Math.abs(largeScreen.x - 1600) > epsilon || Math.abs(largeScreen.y - 1200) > epsilon) {
        throw new Error(`Large coords: expected ~(1600, 1200), got (${largeScreen.x}, ${largeScreen.y})`);
      }
    });
  });
});
