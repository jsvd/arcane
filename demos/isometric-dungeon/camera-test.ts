/**
 * Camera Jump Test — Debug session version
 *
 * Uses the debug session API to inject input, measure camera positions
 * after movement stops, and detect sub-pixel jumps.
 */

import { getCamera } from "../../runtime/rendering/index.ts";
import {
  createDebugSession,
  debugScript,
  detectJumps,
  isStable,
  maxDrift,
} from "../../runtime/testing/index.ts";

const debug = createDebugSession();
debug.probe("camera", () => {
  const c = getCamera();
  return { x: c.x, y: c.y };
});

debug.run(
  debugScript()
    .log("[TEST] Holding 'd' for 60 frames")
    .holdKey("d", 60)
    .log("[TEST] Released, measuring for 180 frames")
    .release()
    .measure("post-stop", 180, "camera")
    .onComplete((s) => {
      const cam = s.getMeasurement<{ x: number; y: number }>("post-stop", "camera");
      const jumps = detectJumps(cam, 0.1);
      const drift = maxDrift(cam);
      const stable = isStable(cam, 0.5);

      console.log(`[TEST] Camera log: ${cam.length} frames`);
      console.log(`[TEST] Jumps (>0.1px): ${jumps.length}`);
      jumps.slice(0, 10).forEach((j, idx) => {
        console.log(
          `  ${idx + 1}. Frame ${j.frame}: ${j.distance.toFixed(3)}px ` +
            `(dx=${j.dx.toFixed(3)}, dy=${j.dy.toFixed(3)})`,
        );
      });
      console.log(`[TEST] Max drift: ${drift.toFixed(3)}px`);
      console.log(
        stable
          ? "[TEST] Camera is stable after stop"
          : "[TEST] Camera is NOT stable after stop",
      );
    })
    .build(),
);

/**
 * Call this every frame to run the debug session.
 * Returns true when the test is complete.
 */
export function updateCameraTest(): boolean {
  debug.update();
  return !debug.running;
}
