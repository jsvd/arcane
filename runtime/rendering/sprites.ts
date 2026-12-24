import type { SpriteOptions } from "./types.ts";
import { getCamera } from "./camera.ts";
import { _logDrawCall } from "../testing/visual.ts";
import { createSolidTexture } from "./texture.ts";
import { _warnColor } from "../ui/colors.ts";
import { resolveScreenSpace } from "./context.ts";

// Detect if the sprite batch op is available (renderer active).
const hasBatchOp =
  typeof (globalThis as any).Deno !== "undefined" &&
  typeof (globalThis as any).Deno?.core?.ops?.op_submit_sprite_batch === "function";

// --- Batch sprite buffer ---
// Pre-allocate a Float32Array for batching sprites (21 f32s per sprite, max 16384 sprites).
const SPRITE_STRIDE = 21;
const MAX_BATCH_SPRITES = 16384;
const _batchBuffer = new Float32Array(MAX_BATCH_SPRITES * SPRITE_STRIDE);
/** The same memory, for the integer fields. One shared view: a new one per sprite tripled the cost. */
const _batchInts = new Int32Array(_batchBuffer.buffer);
let _batchCount = 0;

// Bits of the flags slot. Matches render_ops.rs.
const FLAG_FLIP_X = 1;
const FLAG_FLIP_Y = 2;
const FLAG_SCREEN_SPACE = 4;

// --- Color texture cache (moved from game/color-sprite.ts) ---
/** @internal Color texture cache. Keyed by "r_g_b_a" string. */
const _colorTexCache = new Map<string, number>();

/** @internal Get or create a cached solid texture for a color. */
function getColorTex(color: { r: number; g: number; b: number; a: number }): number {
  const key = `${color.r}_${color.g}_${color.b}_${color.a ?? 1}`;
  let tex = _colorTexCache.get(key);
  if (tex !== undefined) return tex;
  tex = createSolidTexture(`_color_${key}`, { r: color.r, g: color.g, b: color.b, a: color.a ?? 1 });
  _colorTexCache.set(key, tex);
  return tex;
}

/** @internal Reset color texture cache (for tests). */
export function _resetColorTexCache(): void {
  _colorTexCache.clear();
}

/** @internal Deduplicated warning for missing textureId/color. */
const _noTexWarned = new Set<string>();

const blendModeMap: Record<string, number> = {
  alpha: 0,
  additive: 1,
  multiply: 2,
  screen: 3,
};

/**
 * Queue a sprite to be drawn this frame.
 * Must be called every frame -- sprites are not persisted between frames.
 * No-op in headless mode (safe to import in game logic).
 *
 * @param opts - Sprite rendering options (position, size, texture, layer, UV, tint).
 *
 * @example
 * drawSprite({
 *   textureId: playerTex,
 *   x: player.x, y: player.y,
 *   w: 32, h: 32,
 *   layer: 1,
 * });
 *
 * @example
 * // Draw a tinted, atlas-based sprite
 * drawSprite({
 *   textureId: atlas,
 *   x: 100, y: 200,
 *   w: 16, h: 16,
 *   uv: { x: 0.25, y: 0, w: 0.25, h: 0.5 },
 *   tint: { r: 1, g: 0.5, b: 0.5, a: 1 },
 *   layer: 5,
 * });
 */
export function drawSprite(opts: SpriteOptions): void {
  // --- Resolve texture from color if needed ---
  let resolvedTexId = opts.textureId;
  if (resolvedTexId === undefined && opts.color) {
    _warnColor(opts.color, "drawSprite");
    resolvedTexId = getColorTex(opts.color);
  }
  if (resolvedTexId === undefined) {
    // No texture and no color — no-op with a one-time warning
    const key = `${opts.x}_${opts.y}`;
    if (!_noTexWarned.has(key)) {
      _noTexWarned.add(key);
      console.warn("[arcane] drawSprite(): neither textureId nor color provided — call ignored.");
    }
    return;
  }

  // --- Tiling: compute UV repeat if tileW/tileH set ---
  let resolvedUV = opts.uv;
  if (opts.tileW || opts.tileH) {
    const tw = opts.tileW ?? opts.w;
    const th = opts.tileH ?? opts.h;
    resolvedUV = { x: 0, y: 0, w: opts.w / tw, h: opts.h / th };
  }

  // Draw shadow first (behind the main sprite) if requested
  if (opts.shadow) {
    const s = opts.shadow;
    const shadowOffsetX = s.offsetX ?? 2;
    const shadowOffsetY = s.offsetY ?? 4;
    const shadowColor = s.color ?? { r: 0, g: 0, b: 0, a: 0.3 };
    const shadowScaleY = s.scaleY ?? 0.5;
    const shadowLayer = (opts.layer ?? 0) - 1;
    const shadowH = opts.h * shadowScaleY;
    const shadowY = opts.y + opts.h - shadowH + shadowOffsetY;

    // Recursively call drawSprite without shadow to avoid infinite loop
    drawSprite({
      textureId: resolvedTexId,
      color: opts.color,
      x: opts.x + shadowOffsetX,
      y: shadowY,
      w: opts.w,
      h: shadowH,
      layer: shadowLayer,
      uv: resolvedUV,
      tint: shadowColor,
      rotation: opts.rotation,
      originX: opts.originX,
      originY: opts.originY,
      flipX: opts.flipX,
      flipY: opts.flipY,
      opacity: shadowColor.a,
      blendMode: opts.blendMode,
      shaderId: opts.shaderId,
      screenSpace: opts.screenSpace,
    });
  }

  const ss = resolveScreenSpace(opts.screenSpace);

  _logDrawCall({
    type: "sprite",
    textureId: resolvedTexId,
    x: opts.x,
    y: opts.y,
    w: opts.w,
    h: opts.h,
    layer: opts.layer ?? 0,
    rotation: opts.rotation ?? 0,
    flipX: opts.flipX ?? false,
    flipY: opts.flipY ?? false,
    opacity: opts.opacity ?? 1,
    blendMode: opts.blendMode ?? "alpha",
    shaderId: opts.shaderId ?? 0,
    screenSpace: ss,
  });
  if (!hasBatchOp) return;

  const uv = resolvedUV ?? { x: 0, y: 0, w: 1, h: 1 };
  const tint = opts.tint ?? { r: 1, g: 1, b: 1, a: 1 };

  // Extract ALL properties to temp variables to work around V8 object literal property access bug
  const texId = resolvedTexId;
  let x = opts.x;
  let y = opts.y;
  const w = opts.w;
  const h = opts.h;
  const layer = opts.layer ?? 0;

  // --- Parallax: offset position based on camera and factor ---
  if (opts.parallax !== undefined && opts.parallax !== 1 && !ss) {
    const cam = getCamera();
    const rawOffsetX = cam.x * (1 - opts.parallax);
    const rawOffsetY = cam.y * (1 - opts.parallax);
    x = x + Math.floor(rawOffsetX);
    y = y + Math.floor(rawOffsetY);
  }

  const uvX = uv.x;
  const uvY = uv.y;
  const uvW = uv.w;
  const uvH = uv.h;
  const tintR = tint.r;
  const tintG = tint.g;
  const tintB = tint.b;
  const tintA = tint.a;
  const rotation = opts.rotation ?? 0;
  const originX = opts.originX ?? 0.5;
  const originY = opts.originY ?? 0.5;
  const flags = (opts.flipX ? FLAG_FLIP_X : 0) | (opts.flipY ? FLAG_FLIP_Y : 0) |
    (ss ? FLAG_SCREEN_SPACE : 0);
  const opacity = opts.opacity ?? 1;
  const blendMode = blendModeMap[opts.blendMode ?? "alpha"] ?? 0;
  const shaderId = opts.shaderId ?? 0;

  // Write sprite into the batch buffer
  if (_batchCount >= MAX_BATCH_SPRITES) {
    // Buffer full — flush before writing more
    _flushSpriteBatch();
  }
  const base = _batchCount * SPRITE_STRIDE;
  // Integers go in as bits, not as floats. The Rust side reads them with f32::to_bits().
  _batchInts[base] = texId;
  _batchBuffer[base + 1] = x;
  _batchBuffer[base + 2] = y;
  _batchBuffer[base + 3] = w;
  _batchBuffer[base + 4] = h;
  _batchInts[base + 5] = layer;
  _batchBuffer[base + 6] = uvX;
  _batchBuffer[base + 7] = uvY;
  _batchBuffer[base + 8] = uvW;
  _batchBuffer[base + 9] = uvH;
  _batchBuffer[base + 10] = tintR;
  _batchBuffer[base + 11] = tintG;
  _batchBuffer[base + 12] = tintB;
  _batchBuffer[base + 13] = tintA;
  _batchBuffer[base + 14] = rotation;
  _batchBuffer[base + 15] = originX;
  _batchBuffer[base + 16] = originY;
  _batchInts[base + 17] = flags;
  _batchBuffer[base + 18] = opacity;
  _batchBuffer[base + 19] = blendMode;
  _batchInts[base + 20] = shaderId;
  _batchCount++;
}

/** @internal Queue one tile: an unrotated, untinted world-space sprite. */
export function _drawTile(
  textureId: number, x: number, y: number, size: number, layer: number,
  uvX: number, uvY: number, uvW: number, uvH: number,
): void {
  if (!hasBatchOp) return;
  if (_batchCount >= MAX_BATCH_SPRITES) _flushSpriteBatch();
  const base = _batchCount++ * SPRITE_STRIDE;
  _batchInts[base] = textureId;
  _batchBuffer[base + 1] = x;
  _batchBuffer[base + 2] = y;
  _batchBuffer[base + 3] = size;
  _batchBuffer[base + 4] = size;
  _batchInts[base + 5] = layer;
  _batchBuffer[base + 6] = uvX;
  _batchBuffer[base + 7] = uvY;
  _batchBuffer[base + 8] = uvW;
  _batchBuffer[base + 9] = uvH;
  _batchBuffer.fill(1, base + 10, base + 14); // white
  _batchBuffer[base + 14] = 0;
  _batchBuffer[base + 15] = 0.5;
  _batchBuffer[base + 16] = 0.5;
  _batchInts[base + 17] = 0;
  _batchBuffer[base + 18] = 1;
  _batchBuffer[base + 19] = 0;
  _batchInts[base + 20] = 0;
}

/**
 * Flush the sprite batch buffer to the Rust renderer.
 * Called automatically by clearSprites() at the frame boundary.
 * Can also be called manually if needed (e.g., mid-frame flush).
 */
export function _flushSpriteBatch(): void {
  if (_batchCount === 0) return;
  if (!hasBatchOp) return;

  // Submit only the used portion of the buffer as raw bytes
  const byteLen = _batchCount * SPRITE_STRIDE * 4;
  const slice = new Uint8Array(_batchBuffer.buffer, 0, byteLen);
  (globalThis as any).Deno.core.ops.op_submit_sprite_batch(slice);
  _batchCount = 0;
}

/**
 * Clear all queued sprites for this frame.
 * Normally not needed -- the renderer clears automatically at frame start.
 * No-op in headless mode.
 *
 * When batch mode is active, flushes the accumulated batch to Rust first,
 * then clears the Rust-side sprite command list.
 */
export function clearSprites(): void {
  if (!hasBatchOp) return;

  // Flush any pending batched sprites before clearing
  _flushSpriteBatch();

  (globalThis as any).Deno.core.ops.op_clear_sprites();
}

