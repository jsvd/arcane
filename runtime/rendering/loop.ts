import { _flushSpriteBatch } from "./sprites.ts";
import { _refuseDeviceInRule } from "../sim/rule-scope.ts";
import { getCamera } from "./camera.ts";
import { _lighting, clearEmissives, clearLights, clearOccluders } from "./lighting.ts";

const hasRenderOps =
  typeof (globalThis as any).Deno !== "undefined" &&
  typeof (globalThis as any).Deno?.core?.ops?.op_get_delta_time === "function";

/**
 * Register a callback to be called every frame by the Arcane renderer.
 * Only one callback can be active -- calling onFrame() again replaces the previous one.
 * The callback is invoked by the Rust game loop (not by requestAnimationFrame).
 * No-op in headless mode (the callback is stored but never invoked).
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
  (globalThis as any).__frameCallback = () => {
    // Reset MSDF shader param cache at the start of each frame
    // so pool slots can be reused for different param combos.
    if (typeof (globalThis as any).__arcane_reset_msdf_cache === "function") {
      (globalThis as any).__arcane_reset_msdf_cache();
    }
    callback();
    // Flush any batched sprites to Rust before the renderer draws this frame
    _flushSpriteBatch();
    submitView();
  };
}

/** Send the camera and the lights of this frame, and start the next one without lights. */
function submitView(): void {
  if (!hasRenderOps) return;
  const ops = (globalThis as any).Deno.core.ops;
  const { x, y, zoom } = getCamera();
  ops.op_set_camera(x, y, zoom);
  const { ambient, gi } = _lighting;
  ops.op_set_ambient_light(ambient.r, ambient.g, ambient.b);
  ops.op_set_gi(gi.enabled, gi.intensity, gi.probeSpacing, gi.interval, gi.cascadeCount);
  for (const l of _lighting.pointLights) ops.op_add_point_light(l.x, l.y, l.radius, l.r, l.g, l.b, l.intensity);
  for (const l of _lighting.directionalLights) ops.op_add_directional_light(l.angle, l.r, l.g, l.b, l.intensity);
  for (const l of _lighting.spotLights) {
    ops.op_add_spot_light(l.x, l.y, l.angle, l.spread, l.range, l.r, l.g, l.b, l.intensity);
  }
  for (const e of _lighting.emissives) ops.op_add_emissive(e.x, e.y, e.width, e.height, e.r, e.g, e.b, e.intensity);
  for (const o of _lighting.occluders) ops.op_add_occluder(o.x, o.y, o.width, o.height);
  clearLights();
  clearEmissives();
  clearOccluders();
}

/**
 * Get the time elapsed since the last frame, in seconds.
 * Typical values: ~0.016 at 60fps, ~0.033 at 30fps.
 * Returns 0 in headless mode.
 *
 * @returns Delta time in seconds (fractional).
 */
export function getDeltaTime(): number {
  _refuseDeviceInRule("getDeltaTime");
  if (!hasRenderOps) return 0;
  return (globalThis as any).Deno.core.ops.op_get_delta_time();
}
