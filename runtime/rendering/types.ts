import type { Box } from "../spatial/types.ts";

/**
 * Opaque handle to a loaded texture. Returned by {@link loadTexture} or {@link createSolidTexture}.
 * IDs start at 1.
 */
export type TextureId = number;

/** Opaque handle to a material. Returned by {@link createMaterial}. IDs start at 1. */
export type MaterialId = number;

/**
 * Options for drawing a sprite via {@link drawSprite}.
 *
 * Positions are in **world space**. The camera position represents the
 * viewport's top-left corner in world space. Camera (0, 0) means the
 * top-left of the screen shows world (0, 0) — web-like coords by default.
 *
 * Y increases downward. The sprite's (x, y) is its top-left corner.
 */
export type SpriteOptions = {
  /** Texture handle from loadTexture() or createSolidTexture(). Optional if `color` is set. */
  textureId?: TextureId;
  /** World X position (top-left corner of sprite). See type docs for coordinate system. */
  x: number;
  /** World Y position (top-left corner of sprite). Y increases downward. */
  y: number;
  /** Width in world units (pixels at zoom 1). */
  w: number;
  /** Height in world units (pixels at zoom 1). */
  h: number;
  /**
   * Plain color in place of a texture. Changing it in every frame costs nothing. With a `shaderId`, each color makes
   * a 1×1 texture that stays, so give a color that changes to such a shader as a parameter.
   * Ignored if `textureId` is also set (textureId takes priority).
   * Safe to combine with `tileW`/`tileH` (tiling a solid color is a no-op visually).
   */
  color?: { r: number; g: number; b: number; a: number };
  /**
   * Parallax scroll factor relative to the camera.
   * - 0: fixed to screen (e.g., distant stars)
   * - 0.5: half speed (midground)
   * - 1.0: normal speed (same as no parallax)
   * Values > 1.0 create a foreground parallax effect (scrolls faster).
   * Ignored when `screenSpace` is true.
   */
  parallax?: number;
  /** Width of one tile. The whole texture repeats `w / tileW` times horizontally, and `uv` is ignored. */
  tileW?: number;
  /** Height of one tile. The whole texture repeats `h / tileH` times vertically, and `uv` is ignored. */
  tileH?: number;
  /**
   * A whole number. Lower ones are behind. Default: 0. Use 100+ for HUD elements. Sprites, text, tiles and meshes of one layer are
   * drawn in the order of the calls, so the last one is on top. Shapes are above them.
   */
  layer?: number;
  /**
   * Order within the layer: greater is nearer. Any finite numbers work, such as the y of the feet. Sprites
   * with a depth cover those without one. Of two with the same depth, the one that is drawn later is on top.
   * Shapes are always on top.
   *
   * Holes and soft edges of a texture show what is behind them.
   * Default: none, which keeps the order of drawing. Not used for the `shadow`.
   */
  depth?: number;
  /**
   * UV sub-rectangle for atlas/sprite-sheet textures.
   * All values are normalized 0.0-1.0 (fraction of full texture).
   * Default: full texture `{ x: 0, y: 0, w: 1, h: 1 }`.
   */
  uv?: { x: number; y: number; w: number; h: number };
  /**
   * RGBA tint color multiplied with the texture color. On white it shows as it is.
   * Each channel is 0.0-1.0. Default: white `{ r: 1, g: 1, b: 1, a: 1 }` (no tint).
   */
  tint?: { r: number; g: number; b: number; a: number };
  /** Rotation angle in radians. Default: 0 (no rotation). Positive = clockwise. */
  rotation?: number;
  /** X origin for rotation, 0-1 relative to sprite width. Default: 0.5 (center). */
  originX?: number;
  /** Y origin for rotation, 0-1 relative to sprite height. Default: 0.5 (center). */
  originY?: number;
  /** Mirror the sprite horizontally. Default: false. */
  flipX?: boolean;
  /** Mirror the sprite vertically. Default: false. */
  flipY?: boolean;
  /** Opacity 0-1, multiplied with tint alpha. Default: 1 (fully opaque). */
  opacity?: number;
  /**
   * Blend mode for compositing. Default: "alpha".
   * - "alpha": standard transparency (src * srcA + dst * (1 - srcA))
   * - "additive": glow/fire/particles (src * srcA + dst)
   * - "multiply": shadows/darkening (src * dst)
   * - "screen": highlights/lightening (src + dst * (1 - src))
   */
  blendMode?: "alpha" | "additive" | "multiply" | "screen";
  /**
   * If true, x/y/w/h are screen pixels (HUD). The sprite ignores the camera, lighting
   * and GI, and draws on top of the whole world. If false, they are world units.
   * Default: false.
   */
  screenSpace?: boolean;
  /** Custom shader handle from createShaderFromSource(). Default: 0 (built-in shader). */
  shaderId?: number;
  /**
   * Material from createMaterial(): a normal map for point lights, an emissive map, or both.
   * Not used with a `shaderId`, which decides the whole look, or for the `shadow`.
   */
  materialId?: MaterialId;
  /**
   * Where the pixels are in space, for `lightSpace()`: the box that this sprite shows, drawn where `spaceToPixels()`
   * puts it. Each pixel is then a point on its top or on one of its two sides. `upright: true` is for a figure that
   * stands in the box instead: a flat picture on its middle, facing the viewer. Not used by a `shaderId`.
   * Without `lightSpace()` it changes nothing.
   */
  inSpace?: Box & { readonly upright?: boolean };
  /**
   * Simple 2D shadow: draws a squashed, tinted duplicate beneath the sprite.
   * No GPU changes — pure sprite duplication with transform.
   */
  shadow?: {
    /** Horizontal shadow offset in world units. Default: 2. */
    offsetX?: number;
    /** Vertical shadow offset in world units. Default: 4. */
    offsetY?: number;
    /** Shadow tint color. Default: black with 0.3 alpha. */
    color?: { r: number; g: number; b: number; a: number };
    /** Vertical scale for the shadow (0.5 = squashed). Default: 0.5. */
    scaleY?: number;
  };
};

/** Camera state returned by {@link getCamera}. */
export type CameraState = {
  /** Camera center X position in world units. */
  x: number;
  /** Camera center Y position in world units. */
  y: number;
  /** Zoom level. 1.0 = default, >1.0 = zoomed in, <1.0 = zoomed out. */
  zoom: number;
};

/**
 * Valid key name for {@link isKeyDown} and {@link isKeyPressed}.
 *
 * Arcane names keys by what they type in the current layout, NOT by DOM KeyboardEvent.code.
 * - Letters are **lowercase single characters**, also with Shift held: `"a"`, `"b"`, ..., `"z"`
 * - Digits are **single characters**: `"0"`, `"1"`, ..., `"9"`
 * - Named keys: `"Space"`, `"Enter"`, `"Escape"`, `"ArrowUp"`, etc.
 *
 * **Common mistake:** Do NOT use DOM-style codes like `"KeyA"`, `"Digit1"`, `"KeyT"`.
 * Use `"a"`, `"1"`, `"t"` instead.
 */
export type KeyName =
  | "a" | "b" | "c" | "d" | "e" | "f" | "g" | "h" | "i" | "j" | "k" | "l" | "m"
  | "n" | "o" | "p" | "q" | "r" | "s" | "t" | "u" | "v" | "w" | "x" | "y" | "z"
  | "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I" | "J" | "K" | "L" | "M"
  | "N" | "O" | "P" | "Q" | "R" | "S" | "T" | "U" | "V" | "W" | "X" | "Y" | "Z"
  | "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9"
  | "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight"
  | "Space" | "Enter" | "Escape" | "Backspace" | "Tab"
  | "Shift" | "Control" | "Alt"
  | "Delete" | "Home" | "End" | "PageUp" | "PageDown"
  | "F1" | "F2" | "F3" | "F4" | "F5" | "F6" | "F7" | "F8" | "F9" | "F10" | "F11" | "F12"
  | " " | "," | "." | "/" | ";" | "'" | "[" | "]" | "\\" | "-" | "=" | "`"
  | ">" | "<" | "?" | ":" | "\"" | "{" | "}" | "|" | "+" | "_" | "~"
  | "!" | "@" | "#" | "$" | "%" | "^" | "&" | "*" | "(" | ")";

/** Mouse position in screen or world coordinates. */
export type MousePosition = {
  /** X position in pixels (screen) or world units (world). */
  x: number;
  /** Y position in pixels (screen) or world units (world). */
  y: number;
};

/** A finger on the screen. */
export type TouchPoint = {
  /** No other finger ever has the same one, also when this one is gone. */
  id: number;
  /** Position in screen pixels, as that of the mouse. */
  x: number;
  y: number;
  /**
   * `start` in the frame in which the finger came down, and `hold` as long as it stays. `end` in one frame after it was
   * lifted, at its last position. So a short tap has two frames, and nothing gets lost.
   */
  phase: "start" | "hold" | "end";
};

/**
 * Opaque handle to a tilemap. Returned by {@link createTilemap}.
 * IDs start at 1.
 */
export type TilemapId = number;

/** Options for creating a tilemap via {@link createTilemap}. */
export type TilemapOptions = {
  /** Texture atlas handle from loadTexture(). Must be a valid TextureId. */
  textureId: number;
  /** Grid width in tiles. Must be a positive integer. */
  width: number;
  /** Grid height in tiles. Must be a positive integer. */
  height: number;
  /** Size of each tile in world units (pixels at zoom 1). Must be positive. */
  tileSize: number;
  /** Number of tile columns in the texture atlas. Must be a positive integer. */
  atlasColumns: number;
  /** Number of tile rows in the texture atlas. Must be a positive integer. */
  atlasRows: number;
  /** Material from createMaterial() for all tiles. Its images have the layout of the atlas. */
  materialId?: MaterialId;
};
