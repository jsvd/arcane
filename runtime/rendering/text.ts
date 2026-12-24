import type { TextureId } from "./types.ts";
import { drawSprite } from "./sprites.ts";
import { getViewportSize } from "./input.ts";
import { resolveScreenSpace } from "./context.ts";
import { builtinMetrics, parseMetrics } from "./msdf-metrics.ts";
import type { MSDFMetrics } from "./msdf-metrics.ts";
import { drawPass } from "../host/frame.ts";
import { host } from "../host/index.ts";
import { setShaderParam } from "./shader.ts";

// --- Types ---

/** Descriptor for a bitmap font backed by a texture atlas. */
export type BitmapFont = {
  /** Texture handle containing the font glyph atlas. */
  textureId: TextureId;
  /** Width of each glyph cell in pixels. */
  glyphW: number;
  /** Height of each glyph cell in pixels. */
  glyphH: number;
  /** Number of glyph columns in the atlas. */
  columns: number;
  /** Number of glyph rows in the atlas. */
  rows: number;
  /** ASCII code of the first glyph in the atlas. Default: 32 (space). */
  firstChar: number;
};

/** RGBA color (0.0-1.0 per channel). */
type Color = { r: number; g: number; b: number; a: number };

/** Outline configuration for MSDF text. */
export type TextOutline = {
  /** Outline width in SDF distance units (0.5 = thin, 2.0 = thick). */
  width: number;
  /** Outline color. */
  color: Color;
};

/** Shadow configuration for MSDF text. */
export type TextShadow = {
  /** Horizontal shadow offset in pixels. */
  offsetX: number;
  /** Vertical shadow offset in pixels. */
  offsetY: number;
  /** Shadow color. */
  color: Color;
  /** Shadow blur/softness (1.0 = sharp, 3.0 = soft). Default: 1.0. */
  softness?: number;
};

/** Glyph metrics from an MSDF font atlas. */
export type MSDFGlyph = {
  /** Unicode codepoint. */
  char: number;
  /** UV rectangle in the atlas [x, y, w, h] (normalized 0-1). */
  uv: [number, number, number, number];
  /** Advance width in pixels (at the font's native size). */
  advance: number;
  /** Glyph pixel width at native size. */
  width: number;
  /** Glyph pixel height at native size. */
  height: number;
  /** Horizontal offset from cursor. */
  offsetX: number;
  /** Vertical offset from baseline. */
  offsetY: number;
};

/**
 * Descriptor for an MSDF (signed distance field) font.
 *
 * MSDF fonts render text as resolution-independent signed distance fields,
 * supporting outline and shadow effects. Each font owns a pool of shader
 * instances so that multiple `drawText()` calls in the same frame can use
 * different outline/shadow parameters without overwriting each other.
 */
export type MSDFFont = MSDFMetrics & {
  /** Texture handle for the MSDF atlas. */
  textureId: TextureId;
  /** First shader of the pool. */
  shaderId: number;
  /**
   * Shaders with the same code and separate parameters.
   * Each distinct outline, shadow and scale in a frame takes one, starting over every frame.
   * Beyond 8, they are shared and the last parameters win.
   */
  shaderPool: number[];
};

/** Options for {@link drawText} and {@link measureText}. */
export type TextOptions = {
  /** Bitmap font to use, such as {@link getDefaultFont}. Default: the built-in MSDF font. */
  font?: BitmapFont;
  /** MSDF font to use. When set, uses resolution-independent SDF rendering. Overrides `font`. */
  msdfFont?: MSDFFont;
  /** Scale multiplier for glyph size. Default: 1. A value of 2 draws at 16x16. */
  scale?: number;
  /** RGBA tint color for the text (0.0-1.0 per channel). Default: white. */
  tint?: Color;
  /** Draw order layer. Default: 100 (above most game sprites). */
  layer?: number;
  /** If true, position is in screen pixels (HUD): unlit and on top of the world. If false, position is in world units. Default: false. */
  screenSpace?: boolean;
  /**
   * Outline effect (MSDF fonts only). Ignored for bitmap fonts.
   * Renders a colored outline around the text at the specified width.
   */
  outline?: TextOutline;
  /**
   * Shadow effect (MSDF fonts only). Ignored for bitmap fonts.
   * Renders a colored shadow behind the text at the specified offset.
   */
  shadow?: TextShadow;
  /**
   * Horizontal text alignment relative to the given x position.
   * - `"left"` (default): text starts at x.
   * - `"center"`: text is centered on x.
   * - `"right"`: text ends at x.
   */
  align?: "left" | "center" | "right";
};

/** Result of {@link measureText}. Dimensions in pixels (before camera transform). */
export type TextMeasurement = {
  /** Total width in pixels (text.length * glyphW * scale). */
  width: number;
  /** Total height in pixels (glyphH * scale). */
  height: number;
};

// --- Module state ---

let defaultFont: BitmapFont | null = null;
let defaultMsdfFont: MSDFFont | null = null;

// --- MSDF shader pool state ---

const SHADER_POOL_SIZE = 8;

/** The same shader several times, shared by all fonts. Created with the first font. */
let msdfShaderPool: number[] = [];

/** Per-frame allocation counter into the pool. */
let msdfNextPoolSlot = 0;

/** Per-frame cache: param key → pool index. */
const msdfParamCache: Map<string, number> = new Map();

/** Build a cache key from MSDF shader params (2 decimal precision). */
function msdfParamKey(
  screenPxRange: number,
  outline: TextOutline | undefined,
  shadow: TextShadow | undefined,
): string {
  const spr = screenPxRange.toFixed(2);
  if (!outline && !shadow) return spr;
  const ow = outline ? outline.width.toFixed(2) : "0";
  const or = outline ? outline.color.r.toFixed(2) : "0";
  const og = outline ? outline.color.g.toFixed(2) : "0";
  const ob = outline ? outline.color.b.toFixed(2) : "0";
  const oa = outline ? outline.color.a.toFixed(2) : "0";
  const sx = shadow ? shadow.offsetX.toFixed(2) : "0";
  const sy = shadow ? shadow.offsetY.toFixed(2) : "0";
  const ss = shadow ? (shadow.softness ?? 1).toFixed(2) : "0";
  const sr = shadow ? shadow.color.r.toFixed(2) : "0";
  const sg = shadow ? shadow.color.g.toFixed(2) : "0";
  const sb = shadow ? shadow.color.b.toFixed(2) : "0";
  const sa = shadow ? shadow.color.a.toFixed(2) : "0";
  return `${spr}|${ow},${or},${og},${ob},${oa}|${sx},${sy},${ss},${sr},${sg},${sb},${sa}`;
}

/** @internal Free the pool slots for the next frame. */
export function _resetTextShaders(): void {
  msdfParamCache.clear();
  msdfNextPoolSlot = 0;
}

// --- Bitmap font functions ---

/**
 * Create a bitmap font descriptor from a texture atlas.
 * The atlas should contain a grid of equally-sized glyphs in ASCII order.
 *
 * @param textureId - Texture handle of the font atlas (from loadTexture()).
 * @param glyphW - Width of each glyph cell in pixels.
 * @param glyphH - Height of each glyph cell in pixels.
 * @param columns - Number of glyph columns in the atlas.
 * @param rows - Number of glyph rows in the atlas.
 * @param firstChar - ASCII code of the first glyph in the atlas. Default: 32 (space).
 * @returns BitmapFont descriptor for use with drawText().
 */
export function loadFont(
  textureId: TextureId,
  glyphW: number,
  glyphH: number,
  columns: number,
  rows: number,
  firstChar: number = 32,
): BitmapFont {
  return { textureId, glyphW, glyphH, columns, rows, firstChar };
}

/**
 * Get the default built-in 8x8 CP437 bitmap font, lazily initialized.
 *
 * @returns The built-in BitmapFont (8x8 glyphs, 16 columns, 6 rows, ASCII 32-127).
 */
export function getDefaultFont(): BitmapFont {
  if (defaultFont !== null) return defaultFont;

  defaultFont = loadFont(host.load({ type: "bitmap-font" }), 8, 8, 16, 6);
  return defaultFont;
}

// --- MSDF font functions ---

/**
 * Get the default built-in MSDF font, lazily initialized.
 * This is a signed distance field version of the CP437 bitmap font,
 * providing resolution-independent text with support for outlines and shadows.
 *
 * @returns The built-in MSDFFont.
 *
 * @example
 * const font = getDefaultMSDFFont();
 * drawText("Crisp at any size!", 10, 10, {
 *   msdfFont: font,
 *   scale: 4,
 *   screenSpace: true,
 * });
 */
export function getDefaultMSDFFont(): MSDFFont {
  if (defaultMsdfFont !== null) return defaultMsdfFont;

  defaultMsdfFont = createMSDFFont(host.load({ type: "msdf-atlas" }), builtinMetrics());
  return defaultMsdfFont;
}

function createMSDFFont(textureId: TextureId, metrics: MSDFMetrics): MSDFFont {
  if (msdfShaderPool.length === 0) {
    msdfShaderPool = Array.from({ length: SHADER_POOL_SIZE }, () => host.load({ type: "msdf-shader" }));
  }
  return { ...metrics, textureId, shaderId: msdfShaderPool[0], shaderPool: msdfShaderPool };
}

/**
 * Load an MSDF font from a pre-generated atlas image and metrics JSON file.
 * The atlas should be generated with msdf-atlas-gen or a compatible tool.
 *
 * The atlas texture is uploaded in linear format (not sRGB) so that the SDF
 * distance field values are sampled correctly by the MSDF shader.
 *
 * @param atlasPath - Path to the MSDF atlas PNG image.
 * @param metrics - The metrics JSON that msdf-bmfont or msdf-atlas-gen wrote, or the path of that file.
 * @returns MSDFFont descriptor for use with drawText(). Includes a `shaderPool` for
 *   per-draw-call outline/shadow parameters.
 *
 * @example
 * const font = loadMSDFFont("fonts/roboto-msdf.png", "fonts/roboto-msdf.json");
 * drawText("Custom font!", 10, 10, { msdfFont: font, scale: 2, screenSpace: true });
 */
export function loadMSDFFont(
  atlasPath: string,
  metrics: string,
): MSDFFont {
  const parsed = parseMetrics(metrics.trimStart().startsWith("{") ? metrics : host.readText(metrics));
  return createMSDFFont(host.load({ type: "msdf-atlas", path: atlasPath }), parsed);
}

/** Characters that the font does not have are skipped. */
function getMSDFGlyphs(font: MSDFFont, text: string): MSDFGlyph[] {
  const glyphs: MSDFGlyph[] = [];
  for (const char of text) {
    const glyph = font.glyphs.get(char.codePointAt(0)!);
    if (glyph) glyphs.push(glyph);
  }
  return glyphs;
}

/**
 * Measure the pixel dimensions of text rendered with an MSDF font.
 */
function measureMSDFTextInternal(
  text: string,
  font: MSDFFont,
  scale: number,
): TextMeasurement {
  const glyphs = getMSDFGlyphs(font, text);
  let width = 0;
  for (const g of glyphs) {
    width += g.advance * scale;
  }
  return {
    width,
    height: font.lineHeight * scale,
  };
}

// --- Combined text functions ---

/**
 * Measure the pixel dimensions of a text string without drawing it.
 * Works with both bitmap fonts and MSDF fonts.
 * Characters that the font does not have take no space.
 *
 * @param text - The string to measure.
 * @param options - Font and scale options. Default font and scale 1 if omitted.
 * @returns Width and height in pixels.
 */
export function measureText(
  text: string,
  options?: TextOptions,
): TextMeasurement {
  const msdfFont = options?.msdfFont ?? (options?.font ? undefined : getDefaultMSDFFont());
  if (msdfFont) {
    const scale = options?.scale ?? 1;
    return measureMSDFTextInternal(text, msdfFont, scale);
  }

  const font = options!.font!;
  const scale = options?.scale ?? 1;
  return {
    width: text.length * font.glyphW * scale,
    height: font.glyphH * scale,
  };
}

/**
 * Draw a text string using the sprite pipeline (one sprite per character).
 * Must be called every frame.
 *
 * When `msdfFont` is specified in options, uses MSDF rendering for
 * resolution-independent text with optional outline and shadow effects.
 * When only `font` or no font is specified, uses the classic bitmap renderer.
 *
 * @param text - The string to draw.
 * @param x - X position (screen pixels if screenSpace, world units otherwise).
 * @param y - Y position (screen pixels if screenSpace, world units otherwise).
 * @param options - Font, scale, tint, layer, screenSpace, outline, and shadow options.
 *
 * @example
 * // Draw HUD text at the top-left of the screen
 * drawText("HP: 100", 10, 10, { scale: 2, screenSpace: true });
 *
 * @example
 * // Draw MSDF text with outline and shadow
 * const font = getDefaultMSDFFont();
 * drawText("Sharp Text!", 100, 100, {
 *   msdfFont: font,
 *   scale: 3,
 *   screenSpace: true,
 *   outline: { width: 1.0, color: { r: 0, g: 0, b: 0, a: 1 } },
 *   shadow: { offsetX: 2, offsetY: 2, color: { r: 0, g: 0, b: 0, a: 0.5 } },
 * });
 *
 * @example
 * // Multiple drawText calls with different params in the same frame work correctly.
 * // Each unique outline/shadow combo gets its own shader slot from the pool.
 * drawText("Red outline", 10, 10, { msdfFont: font, outline: { width: 1, color: { r: 1, g: 0, b: 0, a: 1 } } });
 * drawText("Blue outline", 10, 40, { msdfFont: font, outline: { width: 2, color: { r: 0, g: 0, b: 1, a: 1 } } });
 * drawText("No effects", 10, 70, { msdfFont: font });
 */
export function drawText(
  text: string,
  x: number,
  y: number,
  options?: TextOptions,
): void {
  // Apply horizontal alignment offset
  const align = options?.align ?? "left";
  let alignedX = x;
  if (align !== "left") {
    const measured = measureText(text, options);
    if (align === "center") {
      alignedX = x - measured.width / 2;
    } else {
      alignedX = x - measured.width;
    }
  }

  // MSDF text is crisp at any scale, so it is the default
  const effectiveOptions = options?.font || options?.msdfFont
    ? options
    : { ...options, msdfFont: getDefaultMSDFFont() };

  if (effectiveOptions.msdfFont) {
    drawMSDFTextInternal(text, alignedX, y, effectiveOptions);
    return;
  }

  const font = options!.font!;
  const scale = options?.scale ?? 1;
  const layer = options?.layer ?? 100;
  const tint = options?.tint;
  const screenSpace = resolveScreenSpace(options?.screenSpace);

  const maxChar = font.columns * font.rows;
  let content = "";

  for (let i = 0; i < text.length; i++) {
    const charCode = text.charCodeAt(i) - font.firstChar;
    if (charCode < 0 || charCode >= maxChar) continue;
    content += text[i];

    const col = charCode % font.columns;
    const row = Math.floor(charCode / font.columns);
    const uv = {
      x: col / font.columns,
      y: row / font.rows,
      w: 1 / font.columns,
      h: 1 / font.rows,
    };

    const drawX = alignedX + i * font.glyphW * scale;

    drawSprite({
      textureId: font.textureId,
      // Whole pixels keep a bitmap font crisp
      x: screenSpace ? Math.round(drawX) : drawX,
      y: screenSpace ? Math.round(y) : y,
      w: font.glyphW * scale,
      h: font.glyphH * scale,
      layer,
      uv,
      tint,
      screenSpace,
    });
  }
  noteText(content, alignedX, y, scale, layer, screenSpace);
}

/** Record what the glyphs that were just drawn say, without the characters that the font lacks. */
function noteText(content: string, x: number, y: number, scale: number, layer: number, screenSpace: boolean): void {
  if (content) drawPass(screenSpace).texts.push({ content, x, y, scale, layer });
}

// --- MSDF internal drawing ---

/**
 * Internal: draw text using MSDF rendering.
 * Allocates a shader from the pool based on param combo, sets uniforms, emits sprites.
 */
function drawMSDFTextInternal(
  text: string,
  x: number,
  y: number,
  options: TextOptions,
): void {
  const msdfFont = options.msdfFont!;
  const scale = options.scale ?? 1;
  const layer = options.layer ?? 100;
  const tint = options.tint ?? { r: 1, g: 1, b: 1, a: 1 };
  const screenSpace = resolveScreenSpace(options.screenSpace);
  const outline = options.outline;
  const shadow = options.shadow;

  // Compute screen pixel range for SDF rendering.
  // The atlas stores: sd = 0.5 + signedDist / (2 * distanceRange)
  // So signedDist = (sd - 0.5) * 2 * distanceRange (in atlas pixels)
  // Screen distance = signedDist * scale (since each atlas pixel = scale screen pixels)
  // Therefore screenPxRange = 2 * distanceRange * scale
  const screenPxRange = 2 * msdfFont.distanceRange * scale;

  // Resolve which shader to use from the pool
  const pool = msdfFont.shaderPool.length > 0 ? msdfFont.shaderPool : [msdfFont.shaderId];
  const key = msdfParamKey(screenPxRange, outline, shadow);
  let poolIndex = msdfParamCache.get(key);
  if (poolIndex === undefined) {
    poolIndex = msdfNextPoolSlot++ % pool.length;
    msdfParamCache.set(key, poolIndex);
    setTextShaderParams(pool[poolIndex], msdfFont, screenPxRange, outline, shadow);
  }
  const sid = pool[poolIndex];

  // Get glyph metrics
  const glyphs = getMSDFGlyphs(msdfFont, text);

  // Draw each glyph as a sprite with the allocated MSDF shader
  let cursorX = x;

  // For uniform-cell fonts (built-in): use fontSize * cellScale
  // For variable-cell fonts (bmfont): use per-glyph dimensions
  const uniformCellSize = msdfFont.fontSize + 2 * msdfFont.distanceRange;

  for (let i = 0; i < glyphs.length; i++) {
    const g = glyphs[i];

    // Use per-glyph dimensions if they differ significantly from uniform cell
    // (bmfont format provides actual atlas cell size including padding)
    const isVariableCell = Math.abs(g.width - msdfFont.fontSize) > 1 ||
                          Math.abs(g.height - msdfFont.fontSize) > 1;

    let spriteW: number;
    let spriteH: number;

    if (isVariableCell) {
      // bmfont: width/height are the actual atlas cell dimensions
      spriteW = g.width * scale;
      spriteH = g.height * scale;
    } else {
      // Built-in font: uniform cells
      spriteW = uniformCellSize * scale;
      spriteH = uniformCellSize * scale;
    }

    // Offset to account for SDF padding around the visual glyph
    const padOffset = msdfFont.distanceRange * scale;

    const drawX = cursorX - padOffset + g.offsetX * scale;
    const drawY = y - padOffset + g.offsetY * scale;

    drawSprite({
      textureId: msdfFont.textureId,
      x: drawX,
      y: drawY,
      w: spriteW,
      h: spriteH,
      layer,
      uv: { x: g.uv[0], y: g.uv[1], w: g.uv[2], h: g.uv[3] },
      tint,
      shaderId: sid,
      screenSpace,
    });

    cursorX += g.advance * scale;
  }
  noteText(String.fromCodePoint(...glyphs.map((g) => g.char)), x, y, scale, layer, screenSpace);
}

/** The slots that shaders/msdf.wgsl reads. A width or color of 0 turns an effect off. */
function setTextShaderParams(
  shader: number,
  font: MSDFFont,
  screenPxRange: number,
  outline: TextOutline | undefined,
  shadow: TextShadow | undefined,
): void {
  const off: Color = { r: 0, g: 0, b: 0, a: 0 };
  const o = outline ?? { width: 0, color: off };
  const s = shadow ?? { offsetX: 0, offsetY: 0, softness: 0, color: off };
  setShaderParam(shader, 0, font.distanceRange, font.fontSize, Math.max(screenPxRange, 1));
  setShaderParam(shader, 1, o.width, o.color.r, o.color.g, o.color.b);
  setShaderParam(shader, 2, o.color.a);
  setShaderParam(shader, 3, s.offsetX, s.offsetY, s.softness ?? 1);
  setShaderParam(shader, 4, s.color.r, s.color.g, s.color.b, s.color.a);
}

// --- Text layout ---

/** Horizontal text alignment. */
export type TextAlign = "left" | "center" | "right";

/** Options for {@link drawTextWrapped}. */
export type TextLayoutOptions = TextOptions & {
  /** Maximum width in pixels before wrapping. Required for wrapping to take effect. */
  maxWidth?: number;
  /** Line height multiplier. Default: 1.2. */
  lineHeight?: number;
  /** Horizontal alignment within the wrapped area. Default: "left". */
  layoutAlign?: TextAlign;
};

/**
 * Split text into lines that fit within maxWidth pixels.
 * Word-wraps at space boundaries. Words longer than maxWidth are placed on their own line.
 *
 * @param text - The text to wrap.
 * @param maxWidth - Maximum line width in pixels.
 * @param scale - Text scale multiplier. Default: 1.
 * @param options - Font options for measuring. Default: built-in bitmap font.
 * @returns Array of lines.
 */
export function wrapText(
  text: string,
  maxWidth: number,
  scale?: number,
  options?: TextOptions,
): string[] {
  if (!text) return [""];
  if (maxWidth <= 0) return [text];

  const measureOpts = { ...options, scale: scale ?? options?.scale ?? 1 };
  const words = text.split(" ");
  const lines: string[] = [];
  let currentLine = "";

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const testLine = currentLine ? currentLine + " " + word : word;
    const measured = measureText(testLine, measureOpts);

    if (measured.width <= maxWidth || !currentLine) {
      // Fits, or it's the first word on the line (don't create empty lines)
      currentLine = testLine;
    } else {
      // Doesn't fit, push current line and start new one
      lines.push(currentLine);
      currentLine = word;
    }
  }

  lines.push(currentLine);
  return lines;
}

/**
 * Draw text with automatic word wrapping and optional alignment.
 * Wraps text at maxWidth pixels, drawing each line at the appropriate y offset.
 *
 * @param text - The text to draw.
 * @param x - X position (screen pixels if screenSpace, world units otherwise).
 * @param y - Y position of the first line.
 * @param opts - Layout and text options (maxWidth, lineHeight, layoutAlign, plus all TextOptions).
 */
export function drawTextWrapped(
  text: string,
  x: number,
  y: number,
  opts?: TextLayoutOptions,
): void {
  const maxWidth = opts?.maxWidth ?? 200;
  const lineHeightMult = opts?.lineHeight ?? 1.2;
  const layoutAlign = opts?.layoutAlign ?? "left";
  const scale = opts?.scale ?? 1;

  const lines = wrapText(text, maxWidth, scale, opts);
  const lineH = measureText("M", opts).height * lineHeightMult;

  for (let i = 0; i < lines.length; i++) {
    let lineX = x;
    if (layoutAlign !== "left") {
      const lineWidth = measureText(lines[i], opts).width;
      if (layoutAlign === "center") {
        lineX = x + (maxWidth - lineWidth) / 2;
      } else {
        lineX = x + (maxWidth - lineWidth);
      }
    }
    drawText(lines[i], lineX, y + i * lineH, opts);
  }
}

/**
 * Draw text aligned within a fixed-width box.
 * Unlike drawTextWrapped, this does NOT wrap -- it only adjusts horizontal position.
 *
 * @param text - The text to draw.
 * @param x - Left edge X position of the alignment box.
 * @param y - Y position.
 * @param width - Width of the alignment box in pixels.
 * @param opts - TextOptions plus optional align.
 */
export function drawTextAligned(
  text: string,
  x: number,
  y: number,
  width: number,
  opts?: TextOptions & { layoutAlign?: TextAlign },
): void {
  const align = opts?.layoutAlign ?? "left";
  const measured = measureText(text, opts);

  let drawX = x;
  if (align === "center") {
    drawX = x + (width - measured.width) / 2;
  } else if (align === "right") {
    drawX = x + width - measured.width;
  }

  drawText(text, drawX, y, opts);
}
