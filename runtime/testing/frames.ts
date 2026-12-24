/**
 * What a frame draws, for tests.
 *
 * A test runs on the headless host, which gets the same frames as a window and keeps the last one.
 * {@link recordFrame} runs some drawing code and returns that frame as readable data.
 *
 * ```ts
 * const frame = recordFrame(() => drawHud(state));
 * assertTextDrawn(frame, "HP 10/20", { screenSpace: true });
 * assert.equal(frame.sprites.length, 12);
 * ```
 */
import { headless } from "../host/index.ts";
import type { HeadlessHost } from "../host/headless.ts";
import { IDLE_INPUT } from "../host/headless.ts";
import {
  BLEND_SHIFT, FLIP_X, FLIP_Y, HAS_DEPTH, MATERIAL_SHIFT, SHAPE_STRIDE, SPRITE_STRIDE, TRANSLUCENT,
} from "../host/layout.ts";
import type { AudioCommand, Draws, FrameInput, FrameOutput, Lighting, Pass, SdfShape } from "../host/types.ts";
import { _finishFrame } from "../rendering/loop.ts";

/** Where something was drawn. */
export type DrawnIn = {
  /** True if it is in viewport pixels, unlit and on top of the world. */
  screenSpace: boolean;
  /** The render target it went into, or null for the window. */
  target: number | null;
  /** The mask that limits it. Undefined without one. */
  mask?: DrawnMask;
};

/** One call of `withMask()`. Everything that it limits refers to the same object. */
export type DrawnMask = {
  inverted: boolean;
  /** What makes the area. */
  sprites: DrawnSprite[];
  shapes: DrawnShape[];
  /** The mask that this one is nested in. */
  within?: DrawnMask;
};

/** One textured quad: a sprite, a glyph, a tile or a part of a UI widget. */
export type DrawnSprite = DrawnIn & {
  textureId: number;
  /** The color of a solid texture, 0.0-1.0. Undefined for images. */
  color?: { r: number; g: number; b: number; a: number };
  x: number;
  y: number;
  w: number;
  h: number;
  layer: number;
  /** Undefined without one. */
  depth?: number;
  translucent: boolean;
  uv: { x: number; y: number; w: number; h: number };
  tint: { r: number; g: number; b: number; a: number };
  rotation: number;
  originX: number;
  originY: number;
  flipX: boolean;
  flipY: boolean;
  opacity: number;
  blendMode: "alpha" | "additive" | "multiply" | "screen";
  shaderId: number;
  /** 0 without a material. */
  materialId: number;
  /** The channels of the material, as texture IDs or 0. Undefined without a material. */
  material?: { normal: number; emissive: number; emissiveIntensity: number };
};

/** One triangle, or one line with a thickness. Circles and other shapes are made of these. */
export type DrawnShape = DrawnIn & {
  type: "triangle" | "line";
  /** Three corners or two ends. */
  points: [number, number][];
  /** 0 for a triangle. */
  thickness: number;
  color: { r: number; g: number; b: number; a: number };
  layer: number;
};

/** One drawn text. Its glyphs are also in the frame's sprites. Characters that the font lacks are missing. */
export type DrawnText = DrawnIn & {
  content: string;
  x: number;
  y: number;
  scale: number;
  layer: number;
};

/**
 * One frame as the host received it. Lists are in submission order: render targets, then the world,
 * then screen space. In each of them, masked draws come last. Within each of them, layers decide what covers what.
 */
export type RecordedFrame = {
  sprites: DrawnSprite[];
  shapes: DrawnShape[];
  texts: DrawnText[];
  sdf: (SdfShape & DrawnIn)[];
  camera: { x: number; y: number; zoom: number };
  background: { r: number; g: number; b: number };
  lighting: Lighting;
  /** Writes to shaders and post-processing effects, in order. */
  shaderParams: DrawnParam[];
  effectParams: DrawnParam[];
  audio: readonly AudioCommand[];
};

/** One parameter write. `id` is the shader or the effect. */
export type DrawnParam = { id: number; slot: number; values: number[] };

const BLEND_MODES = ["alpha", "additive", "multiply", "screen"] as const;

function requireHeadless(): HeadlessHost {
  if (!headless) throw new Error("Frames are only recorded in tests. In a window, capture the frame instead.");
  return headless;
}

/**
 * Run drawing code and return the frame it makes. What was drawn before the call is not in it.
 *
 * @example
 * const frame = recordFrame(() => drawSprite({ textureId: hero, x: 10, y: 20, w: 16, h: 16 }));
 * assertSpriteDrawn(frame, { x: 10, y: 20 });
 */
export function recordFrame(draw: () => void): RecordedFrame {
  const host = requireHeadless();
  _finishFrame();
  draw();
  _finishFrame();
  return decode(host, host.lastFrame!);
}

/**
 * Run one frame of the game that was registered with `onFrame()`, and return what it draws.
 *
 * @param input - What the frame reads. By default 1/60 s pass and no key is held or pressed.
 *
 * @example
 * await import("./my-game.ts");
 * playFrame({ keysPressed: ["Enter"] });
 * assertTextDrawn(playFrame(), "Level 1");
 */
export function playFrame(input: Partial<FrameInput> = {}): RecordedFrame {
  const host = requireHeadless();
  const frame = (globalThis as any).__frameCallback;
  if (!frame) throw new Error("No game is running. Import one that calls onFrame() first.");
  host.input = { ...IDLE_INPUT, dt: 1 / 60, ...input };
  try {
    frame();
  } finally {
    host.input = IDLE_INPUT;
  }
  return decode(host, host.lastFrame!);
}

function decode(host: HeadlessHost, frame: FrameOutput): RecordedFrame {
  const { camera, background, lighting, audio } = frame;
  const groups = frame.passes.flatMap((pass) => decodeMasks(host, pass));
  const all = <T>(read: (draws: Draws) => T[]) =>
    groups.flatMap(({ draws, ...drawnIn }) => read(draws).map((item) => ({ ...item, ...drawnIn })));
  const params = (flat: readonly number[]) =>
    Array.from({ length: flat.length / 6 }, (_, i): DrawnParam => {
      const [id, slot, ...values] = flat.slice(i * 6, i * 6 + 6);
      return { id, slot, values };
    });
  return {
    camera, background, lighting, audio,
    shaderParams: params(frame.shaderParams),
    effectParams: params(frame.effectParams),
    sprites: all((draws) => decodeSprites(host, draws.sprites)),
    shapes: all((draws) => decodeShapes(draws.shapes)),
    texts: all((draws) => [...draws.texts]),
    sdf: all((draws) => [...draws.sdf]),
  };
}

/** The draws of a pass without a mask, and then those of each mask. */
function decodeMasks(host: HeadlessHost, pass: Pass): (DrawnIn & { draws: Draws })[] {
  const { target } = pass;
  const masks: DrawnMask[] = [];
  for (const { inverted, within, area } of pass.masks) {
    const spaces = [{ draws: area.world, screenSpace: false }, { draws: area.screen, screenSpace: true }];
    masks.push({
      inverted,
      sprites: spaces.flatMap(({ draws, screenSpace }) =>
        decodeSprites(host, draws.sprites).map((sprite) => ({ ...sprite, screenSpace, target }))),
      shapes: spaces.flatMap(({ draws, screenSpace }) =>
        decodeShapes(draws.shapes).map((shape) => ({ ...shape, screenSpace, target }))),
      ...(within !== null && { within: masks[within] }),
    });
  }
  const screenSpace = pass.space === "screen";
  return [
    { draws: pass, screenSpace, target },
    ...pass.masks.map(({ draws }, index) => ({ draws, screenSpace, target, mask: masks[index] })),
  ];
}

function decodeSprites(host: HeadlessHost, floats: Float32Array): Omit<DrawnSprite, keyof DrawnIn>[] {
  const ints = new Uint32Array(floats.buffer, floats.byteOffset, floats.length);
  return Array.from({ length: floats.length / SPRITE_STRIDE }, (_, index) => {
    const i = index * SPRITE_STRIDE;
    const asset = host.texture(ints[i]);
    const color = asset?.type === "color"
      ? { r: asset.r / 255, g: asset.g / 255, b: asset.b / 255, a: asset.a / 255 }
      : undefined;
    const flags = ints[i + 17];
    const materialId = flags >>> MATERIAL_SHIFT;
    const material = host.material(materialId);
    return {
      textureId: ints[i],
      ...(color && { color }),
      x: floats[i + 1], y: floats[i + 2], w: floats[i + 3], h: floats[i + 4],
      layer: ints[i + 5] | 0,
      uv: { x: floats[i + 6], y: floats[i + 7], w: floats[i + 8], h: floats[i + 9] },
      tint: { r: floats[i + 10], g: floats[i + 11], b: floats[i + 12], a: floats[i + 13] },
      rotation: floats[i + 14], originX: floats[i + 15], originY: floats[i + 16],
      flipX: (flags & FLIP_X) !== 0, flipY: (flags & FLIP_Y) !== 0,
      ...(flags & HAS_DEPTH && { depth: floats[i + 19] }), translucent: (flags & TRANSLUCENT) !== 0,
      opacity: floats[i + 18], blendMode: BLEND_MODES[(flags >>> BLEND_SHIFT) & 3], shaderId: ints[i + 20], materialId,
      ...(material && {
        material: {
          normal: material.normal, emissive: material.emissive, emissiveIntensity: material.emissiveIntensity,
        },
      }),
    };
  });
}

function decodeShapes(floats: Float32Array): Omit<DrawnShape, keyof DrawnIn>[] {
  return Array.from({ length: floats.length / SHAPE_STRIDE }, (_, index) => {
    const [kind, layer, r, g, b, a, x1, y1, x2, y2, p, q] = floats.subarray(index * SHAPE_STRIDE);
    const ends: [number, number][] = [[x1, y1], [x2, y2]];
    return {
      ...(kind === 0
        ? { type: "triangle" as const, points: [...ends, [p, q] as [number, number]], thickness: 0 }
        : { type: "line" as const, points: ends, thickness: p }),
      color: { r, g, b, a }, layer,
    };
  });
}

// --- Assertions ---

/** Fields that have to match. Numbers match within 0.001, because sprites hold 32-bit numbers. */
export type DrawnFilter = {
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  layer?: number;
  scale?: number;
  textureId?: number;
  screenSpace?: boolean;
  target?: number | null;
};

function matches(item: object, filter: DrawnFilter): boolean {
  return Object.entries(filter).every(([key, wanted]) => {
    const value = (item as Record<string, unknown>)[key];
    return typeof wanted === "number" && typeof value === "number"
      ? Math.abs(value - wanted) <= 0.001
      : value === wanted;
  });
}

const show = (filter: DrawnFilter) => Object.keys(filter).length ? ` with ${JSON.stringify(filter)}` : "";

/**
 * Throw unless a sprite matches the filter.
 *
 * @example
 * assertSpriteDrawn(frame, { textureId: playerTexture, layer: 1 });
 */
export function assertSpriteDrawn(frame: RecordedFrame, filter: DrawnFilter = {}): void {
  if (frame.sprites.some((sprite) => matches(sprite, filter))) return;
  throw new Error(`No sprite${show(filter)} among the ${frame.sprites.length} drawn`);
}

/**
 * Throw unless a drawn text contains `content` and matches the filter.
 *
 * @example
 * assertTextDrawn(frame, "HP 10", { screenSpace: true });
 */
export function assertTextDrawn(frame: RecordedFrame, content: string, filter: DrawnFilter = {}): void {
  if (frame.texts.some((text) => text.content.includes(content) && matches(text, filter))) return;
  const drawn = frame.texts.map((text) => JSON.stringify(text.content)).join(", ") || "none";
  throw new Error(`No text contains ${JSON.stringify(content)}${show(filter)}. Drawn: ${drawn}`);
}

/**
 * Throw if a sprite covers a point. The point is in the units of the sprites: world units, or
 * viewport pixels for those in screen space. Rotation is ignored.
 *
 * @example
 * assertNothingDrawnAt(frame, 500, 500);
 */
export function assertNothingDrawnAt(frame: RecordedFrame, x: number, y: number): void {
  const hit = frame.sprites.find((s) => x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h);
  if (hit) throw new Error(`A sprite covers (${x}, ${y}): at (${hit.x}, ${hit.y}), ${hit.w} by ${hit.h}`);
}
