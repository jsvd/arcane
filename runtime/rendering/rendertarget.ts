import type { TextureId } from "./types.ts";
import { beginTarget, dropTarget, endTarget } from "../host/frame.ts";
import { host } from "../host/index.ts";

/**
 * Opaque handle for an off-screen render target.
 * The same value can be used as a `TextureId` in `drawSprite()`.
 */
export type RenderTargetId = number;

const sizes = new Map<RenderTargetId, { width: number; height: number }>();
let active: RenderTargetId | null = null;

/** @internal Size of the target that is being drawn into, or null for the window. */
export function _activeTargetSize(): { width: number; height: number } | null {
  return active === null ? null : sizes.get(active)!;
}

/**
 * Create an off-screen RGBA render target of the given pixel dimensions.
 * Returns an ID that can be used both as a `RenderTargetId` (with `beginRenderTarget`)
 * and as a `TextureId` (with `drawSprite`, `createTilemap`, etc.).
 *
 * The render target is cleared to transparent black before each render pass.
 *
 * @param width  Width in pixels
 * @param height Height in pixels
 * @param options.filtering - How it looks when it is drawn at another size. `"linear"` (default) is soft. `"nearest"`
 *   keeps pixels crisp: draw a small game into a small target, and the target four times as large into the window.
 * @returns Handle usable as both RenderTargetId and TextureId
 *
 * @example
 * // Draw a minimap into an off-screen texture, then display it
 * const minimap = createRenderTarget(128, 128);
 *
 * onFrame((dt) => {
 *   beginRenderTarget(minimap);
 *     drawSprite({ textureId: mapTex, x: 0, y: 0, w: 128, h: 128 });
 *   endRenderTarget();
 *
 *   // Render minimap in the corner
 *   drawSprite({ textureId: minimap, x: 10, y: 10, w: 128, h: 128 });
 * });
 */
export function createRenderTarget(
  width: number,
  height: number,
  options?: { filtering?: "nearest" | "linear" },
): RenderTargetId {
  const size = { width: width | 0, height: height | 0 };
  const id = host.load({ type: "target", ...size, filtering: options?.filtering ?? "linear" });
  sizes.set(id, size);
  return id;
}

/**
 * Draw into this render target from here until `endRenderTarget()`: sprites, tilemaps, text and shapes.
 *
 * Coordinate system inside the target: `(0, 0)` = top-left corner.
 * Unlike the main surface, the camera transform is not applied inside a render target.
 *
 * Calls must be balanced: every `beginRenderTarget()` needs a matching `endRenderTarget()`.
 * Nesting is not supported.
 *
 * @param id Handle returned by `createRenderTarget()`
 *
 * @example
 * beginRenderTarget(myTarget);
 *   drawSprite({ textureId: tex, x: 0, y: 0, w: 64, h: 64 });
 * endRenderTarget();
 */
export function beginRenderTarget(id: RenderTargetId): void {
  if (!sizes.has(id)) throw new Error(`There is no render target ${id}. createRenderTarget() returns the IDs to use.`);
  beginTarget(id);
  active = id;
}

/**
 * End the current render target pass and return to rendering on the main surface.
 *
 * @example
 * beginRenderTarget(myTarget);
 *   drawSprite({ textureId: tex, x: 0, y: 0, w: 64, h: 64 });
 * endRenderTarget();
 */
export function endRenderTarget(): void {
  endTarget();
  active = null;
}

/**
 * Get the `TextureId` for sampling a render target in `drawSprite()`.
 * The returned value is the same as the `RenderTargetId` — they are identical.
 * This function exists for clarity; you can use the ID directly as a `textureId`.
 *
 * @param id Handle returned by `createRenderTarget()`
 * @returns TextureId for use with drawSprite, createTilemap, etc.
 *
 * @example
 * const rt = createRenderTarget(256, 256);
 * // Both are equivalent:
 * drawSprite({ textureId: rt, x: 0, y: 0, w: 256, h: 256 });
 * drawSprite({ textureId: getRenderTargetTextureId(rt), x: 0, y: 0, w: 256, h: 256 });
 */
export function getRenderTargetTextureId(id: RenderTargetId): TextureId {
  return id; // RenderTargetId IS the TextureId
}

/**
 * Free the GPU resources for a render target.
 * After this call, using the ID as a TextureId will produce a transparent sprite.
 * Do not call `beginRenderTarget()` on a destroyed target.
 *
 * @param id Handle returned by `createRenderTarget()`
 */
export function destroyRenderTarget(id: RenderTargetId): void {
  if (!sizes.delete(id)) return;
  if (active === id) active = null;
  dropTarget(id);
  host.release("target", id);
}
