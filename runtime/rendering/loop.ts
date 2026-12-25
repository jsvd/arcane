import { beginFrame, endFrame, frameInput, skipFrame, submitFrame } from "../host/frame.ts";
import type { FrameInput } from "../host/types.ts";
import { getCamera } from "./camera.ts";
import { _resetTextShaders } from "./text.ts";
import { _leaveStoppedRule, _refuseDeviceInRule } from "../sim/rule-scope.ts";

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
  // Rust calls this global. So do playFrame() in tests, and agents, which give the input
  // and hide every frame but the last.
  (globalThis as any).__frameCallback = (scripted?: FrameInput, hidden = false) => {
    _leaveStoppedRule();
    beginFrame(scripted);
    try {
      callback();
    } finally {
      // After an error, show what was drawn until then
      _finishFrame(hidden);
      endFrame(hidden);
    }
  };
}

/** @internal Hand everything drawn since the last call to the host, or drop it if the frame is hidden. */
export function _finishFrame(hidden = false): void {
  if (hidden) skipFrame();
  else submitFrame(getCamera());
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

/**
 * Check if the player goes away in this frame: the page is hidden or closed, or the window is closed. It may be the
 * last frame, so save in it. If the player comes back, the next frame goes on, so pause in it too.
 *
 * It is true in one frame, which takes no time. A window that is minimized or behind another one goes on as before.
 *
 * @example
 * if (isLeaving()) {
 *   saves.save(world, { slot: "auto" });
 *   paused = true;
 * }
 */
export function isLeaving(): boolean {
  _refuseDeviceInRule("isLeaving");
  return frameInput().leaving ?? false;
}
