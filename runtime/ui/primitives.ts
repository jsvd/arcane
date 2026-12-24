import type { Color, RectOptions, PanelOptions, BarOptions, LabelOptions } from "./types.ts";
import { drawSprite } from "../rendering/sprites.ts";
import { createSolidTexture } from "../rendering/texture.ts";
import { drawText, measureText } from "../rendering/text.ts";
import { _logDrawCall } from "../testing/visual.ts";
import { _warnColor } from "./colors.ts";
import { resolveScreenSpace } from "../rendering/context.ts";

const hasRenderOps =
  typeof (globalThis as any).Deno !== "undefined" &&
  typeof (globalThis as any).Deno?.core?.ops?.op_submit_sprite_batch === "function";

/** Cache solid textures by color key to avoid re-creating them every frame. */
const textureCache = new Map<string, number>();

function getColorTexture(color: Color): number {
  const key = `${color.r}_${color.g}_${color.b}_${color.a}`;
  let tex = textureCache.get(key);
  if (tex !== undefined) return tex;
  tex = createSolidTexture(key, color);
  textureCache.set(key, tex);
  return tex;
}

/** Default colors. */
const WHITE: Color = { r: 1, g: 1, b: 1, a: 1 };
const DARK: Color = { r: 0.1, g: 0.1, b: 0.15, a: 0.9 };
const GRAY: Color = { r: 0.5, g: 0.5, b: 0.5, a: 1 };
const GREEN: Color = { r: 0.2, g: 0.8, b: 0.2, a: 1 };
const RED: Color = { r: 0.3, g: 0.1, b: 0.1, a: 0.8 };

/**
 * Draw a filled rectangle.
 * No-op in headless mode.
 *
 * @param x - X position (screen pixels if screenSpace, world units otherwise).
 * @param y - Y position (screen pixels if screenSpace, world units otherwise).
 * @param w - Width in pixels (screenSpace) or world units.
 * @param h - Height in pixels (screenSpace) or world units.
 * @param options - Color, layer, and screenSpace options.
 *
 * @example
 * // Draw a red rectangle in screen space (HUD)
 * drawRect(10, 10, 200, 30, {
 *   color: { r: 1, g: 0, b: 0, a: 0.8 },
 *   screenSpace: true,
 * });
 */
export function drawRect(
  x: number,
  y: number,
  w: number,
  h: number,
  options?: RectOptions,
): void {
  const ss = resolveScreenSpace(options?.screenSpace);
  _logDrawCall({
    type: "rect",
    x, y, w, h,
    layer: options?.layer ?? 90,
    screenSpace: ss,
  });
  _warnColor(options?.color, "drawRect");
  if (!hasRenderOps) return;
  const color = options?.color ?? WHITE;
  const layer = options?.layer ?? 90;
  const tex = getColorTexture(color);
  drawSprite({ textureId: tex, x, y, w, h, layer, screenSpace: ss });
}

/**
 * Draw a panel with border and fill (5 sprites: 4 border edges + 1 fill).
 * No-op in headless mode.
 *
 * @param x - X position (screen pixels if screenSpace, world units otherwise).
 * @param y - Y position (screen pixels if screenSpace, world units otherwise).
 * @param w - Total width including border.
 * @param h - Total height including border.
 * @param options - Fill color, border color, border width, layer, and screenSpace options.
 *
 * @example
 * // Draw a HUD panel
 * drawPanel(10, 10, 200, 100, {
 *   fillColor: { r: 0.1, g: 0.1, b: 0.2, a: 0.9 },
 *   borderColor: { r: 0.5, g: 0.5, b: 0.5, a: 1 },
 *   borderWidth: 2,
 *   screenSpace: true,
 * });
 */
export function drawPanel(
  x: number,
  y: number,
  w: number,
  h: number,
  options?: PanelOptions,
): void {
  const ss = resolveScreenSpace(options?.screenSpace);
  _logDrawCall({
    type: "panel",
    x, y, w, h,
    layer: options?.layer ?? 90,
    screenSpace: ss,
    borderWidth: options?.borderWidth ?? 2,
  });
  _warnColor(options?.fillColor, "drawPanel");
  _warnColor(options?.borderColor, "drawPanel");
  if (!hasRenderOps) return;
  const fillColor = options?.fillColor ?? DARK;
  const borderColor = options?.borderColor ?? GRAY;
  const bw = options?.borderWidth ?? 2;
  const layer = options?.layer ?? 90;

  const fillTex = getColorTexture(fillColor);
  const borderTex = getColorTexture(borderColor);

  // Fill (inset by border width)
  drawSprite({ textureId: fillTex, x: x + bw, y: y + bw, w: w - 2 * bw, h: h - 2 * bw, layer, screenSpace: ss });

  // Top border
  drawSprite({ textureId: borderTex, x, y, w, h: bw, layer: layer + 1, screenSpace: ss });

  // Bottom border
  drawSprite({ textureId: borderTex, x, y: y + h - bw, w, h: bw, layer: layer + 1, screenSpace: ss });

  // Left border
  drawSprite({ textureId: borderTex, x, y: y + bw, w: bw, h: h - 2 * bw, layer: layer + 1, screenSpace: ss });

  // Right border
  drawSprite({ textureId: borderTex, x: x + w - bw, y: y + bw, w: bw, h: h - 2 * bw, layer: layer + 1, screenSpace: ss });
}

/**
 * Draw a progress/health bar with background, fill, and optional border.
 * No-op in headless mode.
 *
 * @param x - X position (screen pixels if screenSpace, world units otherwise).
 * @param y - Y position (screen pixels if screenSpace, world units otherwise).
 * @param w - Total width.
 * @param h - Total height.
 * @param fillRatio - Fill amount, 0.0 (empty) to 1.0 (full). Clamped to this range.
 * @param options - Colors, border, layer, and screenSpace options.
 */
export function drawBar(
  x: number,
  y: number,
  w: number,
  h: number,
  fillRatio: number,
  options?: BarOptions,
): void {
  const ss = resolveScreenSpace(options?.screenSpace);
  _logDrawCall({
    type: "bar",
    x, y, w, h,
    fillRatio: Math.max(0, Math.min(1, fillRatio)),
    layer: options?.layer ?? 90,
    screenSpace: ss,
  });
  _warnColor(options?.fillColor, "drawBar");
  _warnColor(options?.bgColor, "drawBar");
  if (!hasRenderOps) return;
  const ratio = Math.max(0, Math.min(1, fillRatio));
  const bgColor = options?.bgColor ?? RED;
  const fillColor = options?.fillColor ?? GREEN;
  const borderColor = options?.borderColor;
  const bw = options?.borderWidth ?? 0;
  const layer = options?.layer ?? 90;

  // Background
  const bgTex = getColorTexture(bgColor);
  drawSprite({ textureId: bgTex, x, y, w, h, layer, screenSpace: ss });

  // Fill (inset by border if present)
  const inset = bw;
  const fillW = (w - 2 * inset) * ratio;
  if (fillW > 0) {
    const fillTex = getColorTexture(fillColor);
    drawSprite({ textureId: fillTex, x: x + inset, y: y + inset, w: fillW, h: h - 2 * inset, layer: layer + 1, screenSpace: ss });
  }

  // Optional border
  if (borderColor && bw > 0) {
    const borderTex = getColorTexture(borderColor);
    drawSprite({ textureId: borderTex, x, y, w, h: bw, layer: layer + 2, screenSpace: ss });
    drawSprite({ textureId: borderTex, x, y: y + h - bw, w, h: bw, layer: layer + 2, screenSpace: ss });
    drawSprite({ textureId: borderTex, x, y: y + bw, w: bw, h: h - 2 * bw, layer: layer + 2, screenSpace: ss });
    drawSprite({ textureId: borderTex, x: x + w - bw, y: y + bw, w: bw, h: h - 2 * bw, layer: layer + 2, screenSpace: ss });
  }
}

/**
 * Draw a text label with an automatic background panel.
 * Panel size is computed from the text measurement + padding.
 * No-op in headless mode.
 *
 * @param text - The text string to display.
 * @param x - X position (screen pixels if screenSpace, world units otherwise).
 * @param y - Y position (screen pixels if screenSpace, world units otherwise).
 * @param options - Text color, background, border, padding, scale, layer, and screenSpace.
 */
export function drawLabel(
  text: string,
  x: number,
  y: number,
  options?: LabelOptions,
): void {
  const ss = resolveScreenSpace(options?.screenSpace);
  _logDrawCall({
    type: "label",
    content: text,
    x, y,
    scale: options?.scale ?? 1,
    layer: options?.layer ?? 90,
    screenSpace: ss,
  });
  if (!hasRenderOps) return;
  const padding = options?.padding ?? 4;
  const scale = options?.scale ?? 1;
  const layer = options?.layer ?? 90;
  const align = options?.align ?? "left";

  const measurement = measureText(text, { scale });
  const panelW = measurement.width + padding * 2;
  const panelH = measurement.height + padding * 2;

  // Apply alignment offset
  let panelX = x;
  if (align === "center") {
    panelX = x - panelW / 2;
  } else if (align === "right") {
    panelX = x - panelW;
  }

  // Background panel
  drawPanel(panelX, y, panelW, panelH, {
    fillColor: options?.bgColor ?? DARK,
    borderColor: options?.borderColor ?? GRAY,
    borderWidth: options?.borderWidth ?? 1,
    layer,
    screenSpace: ss,
  });

  // Text
  drawText(text, panelX + padding, y + padding, {
    scale,
    tint: options?.textColor ?? WHITE,
    layer: layer + 3,
    screenSpace: ss,
  });
}
