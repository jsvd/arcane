import { beginFrame, frameInput, submitFrame } from "../host/frame.ts";
import { getCamera } from "./camera.ts";
import { _resetTextShaders } from "./text.ts";
import { _refuseDeviceInRule } from "../sim/rule-scope.ts";

/**
 * Register a callback to be called every frame.
 * Only one callback can be active -- calling onFrame() again replaces the previous one.
 * The window calls it once per displayed frame. In a test, `playFrame()` calls it.
 *
 * @param callback - Function to call each frame. Use {@link getDeltaTime} inside for timing.
 *
 * @example
 * onFrame(() => {
 *   const dt = getDeltaTime();
 *   player.x += speed * dt;
 *   drawSprite({ textureId: tex, x: player.x, y: player.y, w: 32, h: 32 });
 * });
 */
export function onFrame(callback: () => void): void {
  // Rust calls this global. So does playFrame() in tests.
  (globalThis as any).__frameCallback = () => {
    beginFrame();
    try {
      callback();
    } finally {
      // After an error, show what was drawn until then
      _finishFrame();
    }
  };
}

/** @internal Hand everything drawn since the last call to the host. */
export function _finishFrame(): void {
  submitFrame(getCamera());
  _resetTextShaders();
}

/**
 * Get the time elapsed since the last frame, in seconds.
 * Typical values: ~0.016 at 60fps, ~0.033 at 30fps.
 *
 * @returns Delta time in seconds (fractional).
 */
export function getDeltaTime(): number {
  _refuseDeviceInRule("getDeltaTime");
  return frameInput().dt;
}
