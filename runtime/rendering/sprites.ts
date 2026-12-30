import type { SpriteOptions } from "./types.ts";
import { getCamera } from "./camera.ts";
import { _pinkFor, createSolidTexture, PLAIN } from "./texture.ts";
import { _warnColor } from "../ui/colors.ts";
import { resolveScreenSpace } from "./context.ts";
import { clearWindowSprites, checkLayer, drawPass, useShader } from "../host/frame.ts";
import { BLEND_SHIFT, FLIP_X, FLIP_Y, HAS_DEPTH, MATERIAL_SHIFT, REPEAT, SPRITE_STRIDE } from "../host/layout.ts";

type Rgba = { r: number; g: number; b: number; a: number };
const WHITE: Rgba = { r: 1, g: 1, b: 1, a: 1 };

// --- Plain colors ---

/** Texture of all plain colors. */
let whitePixel: number | undefined;

/** A channel as one of the 256 values of a texture. */
const channel = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 255) / 255;
/** Both ways between a color and the light that shaders calculate with, as `to_linear` in color.wgsl. */
const toLight = (c: number) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
const toColor = (l: number) => l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055;

/**
 * @internal A color as a sprite shows it: one white pixel with a tint. A texture for each color would stay for good,
 * and a color that fades is a new one in every frame. It would also keep neighbors out of one draw call.
 */
export function _plain(color: Omit<Rgba, "a"> & { a?: number }, tint: Rgba = WHITE): { textureId: number; tint: Rgba } {
  whitePixel ??= createSolidTexture(PLAIN, WHITE);
  const [r, g, b, a] = [channel(color.r), channel(color.g), channel(color.b), channel(color.a ?? 1)];
  if (tint.r === 1 && tint.g === 1 && tint.b === 1) return { textureId: whitePixel, tint: { r, g, b, a: a * tint.a } };
  // A shader multiplies light, not colors
  const both = (c: number, t: number) => toColor(toLight(c) * toLight(t));
  return { textureId: whitePixel, tint: { r: both(r, tint.r), g: both(g, tint.g), b: both(b, tint.b), a: a * tint.a } };
}

/** Colors for custom shaders, which read the texture and may ignore the tint. Keyed by "r_g_b_a" string. */
const _colorTexCache = new Map<string, number>();

function getColorTex(color: Rgba): number {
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
  let tint = opts.tint ?? WHITE;
  if (resolvedTexId === undefined && opts.color) {
    _warnColor(opts.color, "drawSprite");
    if (opts.shaderId) resolvedTexId = getColorTex(opts.color);
    else ({ textureId: resolvedTexId, tint } = _plain(opts.color, tint));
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

  const pink = _pinkFor(resolvedTexId);
  if (pink !== undefined) return drawSprite({ ...opts, textureId: pink, shaderId: undefined, materialId: undefined, tint: undefined });

  // --- Tiling: compute UV repeat if tileW/tileH set ---
  let resolvedUV = opts.uv;
  const tiled = Boolean(opts.tileW || opts.tileH);
  if (tiled) {
    const tw = opts.tileW ?? opts.w;
    const th = opts.tileH ?? opts.h;
    resolvedUV = { x: 0, y: 0, w: opts.w / tw, h: opts.h / th };
  }

  const layer = checkLayer(opts.layer ?? 0);

  // Draw shadow first (behind the main sprite) if requested
  if (opts.shadow) {
    const s = opts.shadow;
    const shadowOffsetX = s.offsetX ?? 2;
    const shadowOffsetY = s.offsetY ?? 4;
    const shadowColor = s.color ?? { r: 0, g: 0, b: 0, a: 0.3 };
    const shadowScaleY = s.scaleY ?? 0.5;
    const shadowLayer = layer - 1;
    const shadowH = opts.h * shadowScaleY;
    const shadowY = opts.y + opts.h - shadowH + shadowOffsetY;

    // Recursively call drawSprite without shadow to avoid infinite loop
    drawSprite({
      textureId: opts.textureId,
      color: opts.color,
      x: opts.x + shadowOffsetX,
      y: shadowY,
      w: opts.w,
      h: shadowH,
      layer: shadowLayer,
      uv: opts.uv,
      tileW: opts.tileW,
      tileH: opts.tileH && opts.tileH * shadowScaleY,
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

  const uv = resolvedUV ?? { x: 0, y: 0, w: 1, h: 1 };

  let x = opts.x;
  let y = opts.y;

  // --- Parallax: offset position based on camera and factor ---
  if (opts.parallax !== undefined && opts.parallax !== 1 && !ss) {
    const cam = getCamera();
    const rawOffsetX = cam.x * (1 - opts.parallax);
    const rawOffsetY = cam.y * (1 - opts.parallax);
    x = x + Math.floor(rawOffsetX);
    y = y + Math.floor(rawOffsetY);
  }

  const { sprites, places } = drawPass(ss);
  const base = sprites.add();
  const { floats, ints } = sprites;
  // parse_sprite in render_ops.rs reads this layout. Integers go in as bits, not as floats.
  ints[base] = resolvedTexId;
  floats[base + 1] = x;
  floats[base + 2] = y;
  floats[base + 3] = opts.w;
  floats[base + 4] = opts.h;
  ints[base + 5] = layer;
  floats[base + 6] = uv.x;
  floats[base + 7] = uv.y;
  floats[base + 8] = uv.w;
  floats[base + 9] = uv.h;
  floats[base + 10] = tint.r;
  floats[base + 11] = tint.g;
  floats[base + 12] = tint.b;
  floats[base + 13] = tint.a;
  floats[base + 14] = opts.rotation ?? 0;
  floats[base + 15] = opts.originX ?? 0.5;
  floats[base + 16] = opts.originY ?? 0.5;
  const materialId = opts.shaderId ? 0 : opts.materialId ?? 0;
  const blend = blendModeMap[opts.blendMode ?? "alpha"] ?? 0;
  ints[base + 17] = (opts.flipX ? FLIP_X : 0) | (opts.flipY ? FLIP_Y : 0) | (opts.depth === undefined ? 0 : HAS_DEPTH)
    | (tiled ? REPEAT : 0) | (blend << BLEND_SHIFT) | (materialId << MATERIAL_SHIFT);
  floats[base + 18] = opts.opacity ?? 1;
  floats[base + 19] = opts.depth ?? 0;
  ints[base + 20] = useShader(opts.shaderId);

  if (!opts.inSpace || ss || opts.shaderId) return;
  const { area, bottom, top, upright } = opts.inSpace;
  const place = places.add();
  places.ints[place] = base / SPRITE_STRIDE;
  places.ints[place + 1] = upright ? 1 : 0;
  places.floats.set([area.x0, area.y0, bottom, area.x1, area.y1, top], place + 2);
}

/** @internal Draw one tile: an unrotated, untinted world-space sprite. */
export function _drawTile(
  textureId: number, x: number, y: number, size: number, layer: number,
  uvX: number, uvY: number, uvW: number, uvH: number, opacity: number, materialId: number,
): void {
  checkLayer(layer);
  textureId = _pinkFor(textureId) ?? textureId;
  const { sprites } = drawPass(false);
  const base = sprites.add();
  const { floats, ints } = sprites;
  ints[base] = textureId;
  floats[base + 1] = x;
  floats[base + 2] = y;
  floats[base + 3] = size;
  floats[base + 4] = size;
  ints[base + 5] = layer;
  floats[base + 6] = uvX;
  floats[base + 7] = uvY;
  floats[base + 8] = uvW;
  floats[base + 9] = uvH;
  floats[base + 10] = 1;
  floats[base + 11] = 1;
  floats[base + 12] = 1;
  floats[base + 13] = 1;
  floats[base + 14] = 0;
  floats[base + 15] = 0.5;
  floats[base + 16] = 0.5;
  ints[base + 17] = materialId << MATERIAL_SHIFT;
  floats[base + 18] = opacity;
  floats[base + 19] = 0;
  ints[base + 20] = 0;
}

/**
 * Take back the sprites, tiles and text drawn so far in this frame. Shapes stay.
 * Every frame starts empty, so this is rarely needed.
 */
export function clearSprites(): void {
  clearWindowSprites();
}
