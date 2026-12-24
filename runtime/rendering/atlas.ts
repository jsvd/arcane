/**
 * Sprite Atlas - Load Asset Palace JSON definitions and draw sprites by name.
 * Handles UV normalization automatically.
 */

import { loadTexture } from "./texture.ts";
import { drawSprite } from "./sprites.ts";
import type { MaterialId, TextureId, SpriteOptions } from "./types.ts";
import type { Color } from "../ui/types.ts";

// --- Asset Palace JSON Types ---

/** A collision box, or a circle around (x, y), in pixels from the top-left corner of the frame. */
export type FrameShape =
  | { x: number; y: number; w: number; h: number }
  | { x: number; y: number; radius: number };

/** One picture in a sheet. `x`, `y`, `w` and `h` are pixels in the sheet, everything else is pixels in the frame. */
export type FrameDef = {
  x: number;
  y: number;
  w?: number;
  h?: number;
  /** The point that lands on the position of the sprite. Default: the center. */
  pivot?: { x: number; y: number };
  /** Named places, such as the hand that holds a weapon. */
  points?: Record<string, { x: number; y: number }>;
  /** Named collision shapes. */
  shapes?: Record<string, FrameShape>;
};

/** Static sprite definition (pixel coordinates). */
export type StaticSpriteDef = FrameDef & {
  file?: string;
};

/** Animated sprite definition (multiple frames). */
export type AnimatedSpriteDef = {
  frames: FrameDef[];
  fps?: number;
  loop?: boolean;
  file?: string;
};

/** Either static or animated sprite. */
export type SpriteDef = StaticSpriteDef | AnimatedSpriteDef;

/** Asset Palace pack definition. */
export type PackDefinition = {
  id: string;
  name?: string;
  source?: string;
  license?: string;
  downloadUrl?: string;
  primarySheet: string;
  /**
   * Sheets with the same layout as `primarySheet` and other properties of the same pixels. Drawing ignores them.
   * `normal`: red to the right, green up, blue toward the viewer, 128 is zero. `emissive`: light that a pixel gives off.
   */
  channels?: { normal?: string; emissive?: string };
  tileSize?: number;
  /** Sheet dimensions in pixels (required for UV normalization). */
  sheetWidth: number;
  sheetHeight: number;
  sprites: Record<string, SpriteDef>;
  tags?: Record<string, string[]>;
};

/** Options for loading an atlas. */
export type LoadAtlasOptions = {
  /** Base path to prepend to sheet paths. */
  basePath?: string;
};

/** Options for drawing a sprite from an atlas. */
export type AtlasSpriteOptions = {
  /** World X position of the pivot. Without a pivot in the definition, the sprite is centered here. */
  x: number;
  /** World Y position of the pivot. Without a pivot in the definition, the sprite is centered here. */
  y: number;
  /** Uniform scale (1 = original pixel size). */
  scale?: number;
  /** Override width (in pixels, pre-scale). */
  w?: number;
  /** Override height (in pixels, pre-scale). */
  h?: number;
  /** Draw order layer. */
  layer?: number;
  /** Rotation in radians. */
  rotation?: number;
  /** Rotation origin X (0-1). Default: the pivot, or 0.5. */
  originX?: number;
  /** Rotation origin Y (0-1). Default: the pivot, or 0.5. */
  originY?: number;
  /** Mirror horizontally. */
  flipX?: boolean;
  /** Mirror vertically. */
  flipY?: boolean;
  /** Opacity (0-1). */
  opacity?: number;
  /** Tint color. */
  tint?: Color;
  /** Blend mode. */
  blendMode?: "alpha" | "additive" | "multiply" | "screen";
  /** Screen-space rendering (for HUD). */
  screenSpace?: boolean;
  /** Material from createMaterial(). Its images have the layout of the sheet. */
  materialId?: MaterialId;
  /** Order within the layer, as in drawSprite(). Greater is nearer. */
  depth?: number;
  /** With a `depth`: the sheet has pixels to look through. */
  translucent?: boolean;
  /** For animated sprites: frame index (0-based). */
  frame?: number;
};

/** Where to place a sprite with {@link placeSprite}. The same fields as for drawing it. */
export type PlaceOptions = Pick<AtlasSpriteOptions, "x" | "y" | "scale" | "flipX" | "flipY" | "frame">;

/** A sprite in the world. Everything is in world units. */
export type PlacedSprite = {
  /** Top-left corner of the picture. */
  x: number;
  y: number;
  w: number;
  h: number;
  points: Record<string, { x: number; y: number }>;
  shapes: Record<string, FrameShape>;
};

/** Sprite info returned by atlas.info(). */
export type SpriteInfo = {
  /** Width in pixels. */
  w: number;
  /** Height in pixels. */
  h: number;
  /** Number of animation frames (1 for static sprites). */
  frames: number;
  /** Frames per second (for animated sprites). */
  fps?: number;
  /** Whether animation loops (for animated sprites). */
  loop?: boolean;
};

/** Loaded sprite atlas with texture and normalized UVs. */
export type SpriteAtlas = {
  /** Pack ID from the JSON. */
  readonly id: string;
  /** Loaded texture handle. */
  readonly textureId: TextureId;
  /** Sheet dimensions in pixels. */
  readonly sheetWidth: number;
  readonly sheetHeight: number;
  /** Default tile size from pack. */
  readonly tileSize: number;
  /** Raw sprite definitions. */
  readonly sprites: Record<string, SpriteDef>;
  /** Tag index for lookup. */
  readonly tags: Record<string, string[]>;

  /** Get sprite names matching a tag. */
  getByTag(tag: string): string[];

  /** Check if a sprite exists. */
  has(name: string): boolean;

  /** Get sprite info (dimensions, frame count). */
  info(name: string): SpriteInfo | null;

  /** Build SpriteOptions for drawing (handles UV normalization). */
  sprite(name: string, opts: AtlasSpriteOptions): SpriteOptions;

  /** Draw a sprite directly (convenience). */
  draw(name: string, opts: AtlasSpriteOptions): void;

  /** Get all sprite names in this atlas. */
  getSpriteNames(): string[];

  /** Get all tags in this atlas. */
  getTagNames(): string[];
};

/** Check if a sprite def is animated. */
function isAnimated(def: SpriteDef): def is AnimatedSpriteDef {
  return "frames" in def;
}

/** The picture of a sprite, by name and frame. */
function findFrame(def: Pick<PackDefinition, "id" | "sprites">, name: string, frame: number = 0): FrameDef {
  const spriteDef = Object.hasOwn(def.sprites, name) ? def.sprites[name] : undefined;
  if (!spriteDef) throw new Error(`Atlas "${def.id}": sprite "${name}" not found`);
  return isAnimated(spriteDef) ? spriteDef.frames[frame % spriteDef.frames.length] : spriteDef;
}

/** Where the pivot is in the picture as it is drawn, as a fraction of its size. */
function pivotFraction(frame: FrameDef, w: number, h: number, flipX = false, flipY = false): { x: number; y: number } {
  const x = frame.pivot ? frame.pivot.x / w : 0.5;
  const y = frame.pivot ? frame.pivot.y / h : 0.5;
  return { x: flipX ? 1 - x : x, y: flipY ? 1 - y : y };
}

/**
 * Where a sprite, its points and its collision shapes are in the world. Needs no window and no texture, so
 * rules and tests can use it. A flipped sprite is mirrored around its pivot. Rotation is not supported.
 *
 * @param def - The definition that the atlas was loaded from.
 * @param name - Name of the sprite.
 * @param opts - Position of the pivot, and the same scale, flip and frame as for drawing.
 *
 * @example
 * const { points, shapes } = placeSprite(knight, "attack", { x: 100, y: 200, frame: 1, flipX: true });
 * drawSword(points.hand);
 * if ("w" in shapes.blade && aabbOverlap(shapes.blade, enemy)) hit(enemy);
 */
export function placeSprite(def: PackDefinition, name: string, opts: PlaceOptions): PlacedSprite {
  const frame = findFrame(def, name, opts.frame);
  const scale = opts.scale ?? 1;
  const width = frame.w ?? def.tileSize ?? 16;
  const height = frame.h ?? def.tileSize ?? 16;
  const pivot = pivotFraction(frame, width, height, opts.flipX, opts.flipY);
  const x = opts.x - pivot.x * width * scale;
  const y = opts.y - pivot.y * height * scale;
  // `size` is the extent of a box, because its mirrored left edge is its old right edge.
  const placeX = (px: number, size = 0) => x + (opts.flipX ? width - px - size : px) * scale;
  const placeY = (py: number, size = 0) => y + (opts.flipY ? height - py - size : py) * scale;

  const points: PlacedSprite["points"] = {};
  for (const [key, point] of Object.entries(frame.points ?? {})) points[key] = { x: placeX(point.x), y: placeY(point.y) };
  const shapes: PlacedSprite["shapes"] = {};
  for (const [key, shape] of Object.entries(frame.shapes ?? {})) {
    shapes[key] = "radius" in shape
      ? { x: placeX(shape.x), y: placeY(shape.y), radius: shape.radius * scale }
      : { x: placeX(shape.x, shape.w), y: placeY(shape.y, shape.h), w: shape.w * scale, h: shape.h * scale };
  }
  return { x, y, w: width * scale, h: height * scale, points, shapes };
}

/**
 * Load a sprite atlas from a parsed Asset Palace definition.
 *
 * @param def - Pack definition object with sprite coordinates.
 * @param options - Loading options (base path for textures).
 * @returns Loaded atlas with sprite lookup methods.
 *
 * @example
 * const atlas = loadAtlasFromDef({
 *   id: "space-shooter",
 *   primarySheet: "Spritesheet/sheet.png",
 *   sheetWidth: 1024,
 *   sheetHeight: 1024,
 *   sprites: {
 *     "player-ship": { x: 211, y: 941, w: 99, h: 75 },
 *     "enemy-ufo": { x: 444, y: 0, w: 91, h: 91 },
 *   },
 * }, { basePath: "assets/space-shooter-redux/" });
 *
 * atlas.draw("player-ship", { x: 100, y: 200, scale: 0.5 });
 */
export function loadAtlasFromDef(
  def: PackDefinition,
  options: LoadAtlasOptions = {}
): SpriteAtlas {
  const basePath = options.basePath ?? "";
  const sheetPath = basePath + def.primarySheet;
  const textureId = loadTexture(sheetPath);

  const sheetWidth = def.sheetWidth;
  const sheetHeight = def.sheetHeight;

  if (!sheetWidth || !sheetHeight) {
    throw new Error(
      `Atlas "${def.id}": sheetWidth and sheetHeight are required for UV normalization.`
    );
  }

  const tileSize = def.tileSize ?? 16;
  const sprites = def.sprites;
  const tags = def.tags ?? {};

  // Build the atlas object
  const atlas: SpriteAtlas = {
    id: def.id,
    textureId,
    sheetWidth,
    sheetHeight,
    tileSize,
    sprites,
    tags,

    getByTag(tag: string): string[] {
      return tags[tag] ?? [];
    },

    has(name: string): boolean {
      return name in sprites;
    },

    info(name: string): SpriteInfo | null {
      const spriteDef = sprites[name];
      if (!spriteDef) return null;

      if (isAnimated(spriteDef)) {
        const frame = spriteDef.frames[0];
        return {
          w: frame.w ?? tileSize,
          h: frame.h ?? tileSize,
          frames: spriteDef.frames.length,
          fps: spriteDef.fps,
          loop: spriteDef.loop,
        };
      } else {
        return {
          w: spriteDef.w ?? tileSize,
          h: spriteDef.h ?? tileSize,
          frames: 1,
        };
      }
    },

    sprite(name: string, opts: AtlasSpriteOptions): SpriteOptions {
      const frame = findFrame(def, name, opts.frame);
      const px = frame.x;
      const py = frame.y;
      const pw = frame.w ?? tileSize;
      const ph = frame.h ?? tileSize;

      // Apply overrides
      const w = opts.w ?? pw;
      const h = opts.h ?? ph;
      const scale = opts.scale ?? 1;

      // Normalize UV coordinates
      const uv = {
        x: px / sheetWidth,
        y: py / sheetHeight,
        w: pw / sheetWidth,
        h: ph / sheetHeight,
      };

      const pivot = pivotFraction(frame, pw, ph, opts.flipX, opts.flipY);
      const result: SpriteOptions = {
        textureId,
        x: opts.x - pivot.x * w * scale,
        y: opts.y - pivot.y * h * scale,
        w: w * scale,
        h: h * scale,
        uv,
        layer: opts.layer ?? 0,
      };

      if (opts.rotation !== undefined) {
        result.rotation = opts.rotation;
        result.originX = opts.originX ?? pivot.x;
        result.originY = opts.originY ?? pivot.y;
      }
      if (opts.flipX) result.flipX = true;
      if (opts.flipY) result.flipY = true;
      if (opts.opacity !== undefined) result.opacity = opts.opacity;
      if (opts.tint) {
        result.tint = {
          r: opts.tint.r,
          g: opts.tint.g,
          b: opts.tint.b,
          a: opts.tint.a ?? 1,
        };
      }
      if (opts.blendMode) result.blendMode = opts.blendMode;
      if (opts.screenSpace !== undefined) result.screenSpace = opts.screenSpace;
      if (opts.materialId !== undefined) result.materialId = opts.materialId;
      if (opts.depth !== undefined) result.depth = opts.depth;
      if (opts.translucent !== undefined) result.translucent = opts.translucent;

      return result;
    },

    draw(name: string, opts: AtlasSpriteOptions): void {
      drawSprite(atlas.sprite(name, opts));
    },

    getSpriteNames(): string[] {
      return Object.keys(sprites);
    },

    getTagNames(): string[] {
      return Object.keys(tags);
    },
  };

  return atlas;
}

/**
 * Create an empty atlas builder for defining sprites programmatically.
 * Useful when you don't have Asset Palace JSON but want the atlas API.
 *
 * @param textureId - Loaded texture handle.
 * @param sheetWidth - Sheet width in pixels.
 * @param sheetHeight - Sheet height in pixels.
 * @returns Atlas builder with addSprite() method.
 *
 * @example
 * const tex = loadTexture("my-sheet.png");
 * const builder = createAtlasBuilder(tex, 256, 256);
 * builder.addSprite("player", { x: 0, y: 0, w: 32, h: 32 });
 * builder.addSprite("enemy", { x: 32, y: 0, w: 32, h: 32 });
 * const atlas = builder.build();
 */
export function createAtlasBuilder(
  textureId: TextureId,
  sheetWidth: number,
  sheetHeight: number
) {
  const sprites: Record<string, SpriteDef> = {};
  const tags: Record<string, string[]> = {};

  return {
    addSprite(name: string, def: StaticSpriteDef): void {
      sprites[name] = def;
    },

    addAnimatedSprite(name: string, def: AnimatedSpriteDef): void {
      sprites[name] = def;
    },

    addTag(tag: string, spriteNames: string[]): void {
      tags[tag] = spriteNames;
    },

    build(id: string = "custom"): SpriteAtlas {
      return loadAtlasFromDef(
        {
          id,
          primarySheet: "", // Not used, texture already loaded
          sheetWidth,
          sheetHeight,
          sprites,
          tags,
        },
        {}
      );
    },
  };
}
