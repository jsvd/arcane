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
  BLEND_SHIFT, ELLIPSE, FLIP_X, FLIP_Y, HAS_DEPTH, HAS_MESH, MATERIAL_SHIFT, PLACE_STRIDE, SHAPE_STRIDE, SPRITE_STRIDE, TRIANGLE,
} from "../host/layout.ts";
import type { AudioCommand, Draws, FrameInput, FrameOutput, Lighting, Mist, Pass, SdfShape } from "../host/types.ts";
import { _finishFrame } from "../rendering/loop.ts";
import { PLAIN } from "../rendering/texture.ts";
import type { Box } from "../spatial/types.ts";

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
  meshes: DrawnMesh[];
  shapes: DrawnShape[];
  /** The mask that this one is nested in. */
  within?: DrawnMask;
};

/** One textured quad: a sprite, a glyph, a tile or a part of a UI widget. */
export type DrawnSprite = DrawnIn & {
  textureId: number;
  /** What `drawSprite()` or a widget got as its color, times its tint, or the color of a solid texture. 0.0-1.0. Undefined for images. */
  color?: { r: number; g: number; b: number; a: number };
  x: number;
  y: number;
  w: number;
  h: number;
  layer: number;
  /** Undefined without one. */
  depth?: number;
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
  /** What the shader reads in this sprite, four numbers for each slot. Undefined without a shader. */
  shaderParams?: readonly (readonly number[])[];
  /** 0 without a material. */
  materialId: number;
  /** The channels of the material, as texture IDs or 0. Undefined without a material. */
  material?: { normal: number; emissive: number; emissiveIntensity: number };
  /** Where it is in space. Undefined without a place. */
  inSpace?: Box & { upright: boolean };
};

/** One mesh of `drawMesh()`, where it ended up: turned, scaled, mirrored and deformed. */
export type DrawnMesh = Omit<DrawnSprite, "w" | "h" | "uv" | "originX" | "originY" | "flipX" | "flipY" | "inSpace"> & {
  /** The same mesh has the same ID in every frame. */
  meshId: number;
  /** Below 0 if the mesh is mirrored. */
  scaleX: number;
  scaleY: number;
  /** Whether the draw brought positions of its own. A mesh at rest does not. */
  deformed: boolean;
  /** Where each vertex is, in the units of `x` and `y`. */
  vertices: [number, number][];
  /** Red, green, blue and alpha of each vertex. Undefined without `colors`. */
  colors?: [number, number, number, number][];
  /** Three vertices for each triangle that is drawn. */
  triangles: [number, number, number][];
};

/** One triangle, one line with a thickness, or one ellipse. A circle is an ellipse too, and other shapes are made of triangles. */
export type DrawnShape = DrawnIn & {
  type: "triangle" | "line" | "ellipse";
  /** Three corners, two ends, or the middle of an ellipse. */
  points: [number, number][];
  /** Of an ellipse, to the side and up. Undefined for others. */
  radii?: [number, number];
  /** 0 for all but lines. */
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
  meshes: DrawnMesh[];
  shapes: DrawnShape[];
  texts: DrawnText[];
  sdf: (SdfShape & DrawnIn)[];
  camera: { x: number; y: number; zoom: number };
  background: { r: number; g: number; b: number };
  lighting: Lighting;
  /** Writes to post-processing effects, in order. */
  effectParams: DrawnParam[];
  audio: readonly AudioCommand[];
  /** What `drawMist()` asked for, packed for the shaders. Undefined without mist. */
  mist?: Mist;
};

/** One parameter write. `id` is the effect. */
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
 * The file of a sound, as the game loaded it, for the `sound` of a `play` in {@link RecordedFrame.audio}.
 *
 * @example
 * const [played] = recordFrame(() => forgeSounds.play("hammer")).audio;
 * if (played.type === "play") assert.equal(soundPath(played.sound), "assets/sounds/hammer-1.wav");
 */
export function soundPath(id: number): string {
  const path = requireHeadless().soundPath(id);
  if (path === undefined) throw new Error(`No sound has the number ${id}`);
  return path;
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
  const mist = frame.passes.find((pass) => pass.mist)?.mist;
  const uses = decodeShaders(frame.shaderUses);
  const groups = frame.passes.flatMap((pass) => decodeMasks(host, pass, uses));
  const all = <T>(read: (draws: Draws) => T[]) =>
    groups.flatMap(({ draws, ...drawnIn }) => read(draws).map((item) => ({ ...item, ...drawnIn })));
  const params = (flat: readonly number[]) =>
    Array.from({ length: flat.length / 6 }, (_, i): DrawnParam => {
      const [id, slot, ...values] = flat.slice(i * 6, i * 6 + 6);
      return { id, slot, values };
    });
  return {
    camera, background, lighting, audio, ...(mist && { mist }),
    effectParams: params(frame.effectParams),
    sprites: all((draws) => decodeSprites(host, draws, uses)),
    meshes: all((draws) => decodeMeshes(host, draws, uses)),
    shapes: all((draws) => decodeShapes(draws.shapes)),
    texts: all((draws) => [...draws.texts]),
    sdf: all((draws) => [...draws.sdf]),
  };
}

type DrawnShader = Pick<DrawnSprite, "shaderId" | "shaderParams">;

/** The first is for sprites without a shader of their own. */
function decodeShaders(uses: FrameOutput["shaderUses"]): DrawnShader[] {
  return [{ shaderId: 0 }, ...uses.map(({ shader, values }) => ({
    shaderId: shader, shaderParams: Array.from({ length: values.length / 4 }, (_, slot) => [...values.subarray(slot * 4, slot * 4 + 4)]),
  }))];
}

/** The draws of a pass without a mask, and then those of each mask. */
function decodeMasks(host: HeadlessHost, pass: Pass, uses: DrawnShader[]): (DrawnIn & { draws: Draws })[] {
  const { target } = pass;
  const masks: DrawnMask[] = [];
  for (const { inverted, within, area } of pass.masks) {
    const spaces = [{ draws: area.world, screenSpace: false }, { draws: area.screen, screenSpace: true }];
    masks.push({
      inverted,
      sprites: spaces.flatMap(({ draws, screenSpace }) =>
        decodeSprites(host, draws, uses).map((sprite) => ({ ...sprite, screenSpace, target }))),
      meshes: spaces.flatMap(({ draws, screenSpace }) =>
        decodeMeshes(host, draws, uses).map((mesh) => ({ ...mesh, screenSpace, target }))),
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

/** Records of sprites or of meshes. They share one buffer, because they are drawn in one order. */
function recordsOf({ sprites: floats }: Draws, meshes: boolean) {
  const ints = new Uint32Array(floats.buffer, floats.byteOffset, floats.length);
  const starts = Array.from({ length: floats.length / SPRITE_STRIDE }, (_, index) => index * SPRITE_STRIDE)
    .filter((i) => ((ints[i + 17] & HAS_MESH) !== 0) === meshes);
  return { floats, ints, starts };
}

function decodeMeshes(host: HeadlessHost, draws: Draws, uses: DrawnShader[]): Omit<DrawnMesh, keyof DrawnIn>[] {
  const { ints, starts } = recordsOf(draws, true);
  return decodeRecords(host, draws, uses, true).map(({ w, h, uv, originX, originY, flipX, flipY, ...mesh }, n) => {
    const [meshId, first, firstColor, count] = ints.subarray(starts[n] + 6);
    const { positions, indices } = host.mesh(meshId)!;
    // With a number of triangles, there are only the vertices that these need
    const corners = count ? indices.subarray(0, count * 3) : indices;
    const used = count ? corners.reduce((most, corner) => Math.max(most, corner), 0) + 1 : positions.length / 2;
    const local = (first === 0 ? positions : draws.vertices.subarray((first - 1) * 2)).subarray(0, used * 2);
    const tones = draws.vertices.subarray((firstColor - 1) * 2);
    const [c, s] = [Math.cos(mesh.rotation), Math.sin(mesh.rotation)];
    return {
      ...mesh, meshId, scaleX: w, scaleY: h, deformed: first !== 0,
      vertices: Array.from({ length: local.length / 2 }, (_, i): [number, number] => {
        const [x, y] = [local[i * 2] * w, local[i * 2 + 1] * h];
        return [mesh.x + x * c - y * s, mesh.y + x * s + y * c];
      }),
      ...(firstColor > 0 && {
        colors: Array.from({ length: used }, (_, i) => [...tones.subarray(i * 4, i * 4 + 4)] as [number, number, number, number]),
      }),
      triangles: Array.from({ length: corners.length / 3 }, (_, i): [number, number, number] =>
        [corners[i * 3], corners[i * 3 + 1], corners[i * 3 + 2]]),
    };
  });
}

function decodeSprites(host: HeadlessHost, draws: Draws, uses: DrawnShader[]): Omit<DrawnSprite, keyof DrawnIn>[] {
  return decodeRecords(host, draws, uses, false);
}

/** A channel without the error of four bytes, so that 0.2 is 0.2. */
const byte = (value: number) => Math.round(value * 255) / 255;

function decodeRecords(host: HeadlessHost, draws: Draws, uses: DrawnShader[], meshes: boolean): Omit<DrawnSprite, keyof DrawnIn>[] {
  const { floats, ints, starts } = recordsOf(draws, meshes);
  const places = decodePlaces(draws.places);
  return starts.map((i) => {
    const asset = host.texture(ints[i]);
    const isPlain = asset?.type === "color" && asset.name === PLAIN;
    const tint = { r: floats[i + 10], g: floats[i + 11], b: floats[i + 12], a: floats[i + 13] };
    const color = isPlain ? { r: byte(tint.r), g: byte(tint.g), b: byte(tint.b), a: byte(tint.a) }
      : asset?.type === "color" ? { r: asset.r / 255, g: asset.g / 255, b: asset.b / 255, a: asset.a / 255 }
      : undefined;
    const flags = ints[i + 17];
    const materialId = (flags & ~HAS_MESH) >>> MATERIAL_SHIFT;
    const material = host.material(materialId);
    return {
      textureId: ints[i],
      ...(color && { color }),
      x: floats[i + 1], y: floats[i + 2], w: floats[i + 3], h: floats[i + 4],
      layer: ints[i + 5] | 0,
      uv: { x: floats[i + 6], y: floats[i + 7], w: floats[i + 8], h: floats[i + 9] },
      tint: isPlain ? { r: 1, g: 1, b: 1, a: 1 } : tint,
      rotation: floats[i + 14], originX: floats[i + 15], originY: floats[i + 16],
      flipX: (flags & FLIP_X) !== 0, flipY: (flags & FLIP_Y) !== 0,
      ...(flags & HAS_DEPTH && { depth: floats[i + 19] }),
      opacity: floats[i + 18], blendMode: BLEND_MODES[(flags >>> BLEND_SHIFT) & 3], ...uses[ints[i + 20]], materialId,
      ...(material && {
        material: {
          normal: material.normal, emissive: material.emissive, emissiveIntensity: material.emissiveIntensity,
        },
      }),
      ...(places.has(i / SPRITE_STRIDE) && { inSpace: places.get(i / SPRITE_STRIDE) }),
    };
  });
}

/** Places by the position of their sprite. */
function decodePlaces(floats: Float32Array): Map<number, DrawnSprite["inSpace"]> {
  const ints = new Uint32Array(floats.buffer, floats.byteOffset, floats.length);
  return new Map(Array.from({ length: floats.length / PLACE_STRIDE }, (_, index) => {
    const at = index * PLACE_STRIDE;
    const [x0, y0, bottom, x1, y1, top] = floats.subarray(at + 2);
    return [ints[at], { area: { x0, y0, x1, y1 }, bottom, top, upright: ints[at + 1] === 1 }];
  }));
}

function decodeShapes(floats: Float32Array): Omit<DrawnShape, keyof DrawnIn>[] {
  return Array.from({ length: floats.length / SHAPE_STRIDE }, (_, index) => {
    const [kind, layer, r, g, b, a, x1, y1, x2, y2, p, q] = floats.subarray(index * SHAPE_STRIDE);
    const ends: [number, number][] = [[x1, y1], [x2, y2]];
    return {
      ...(kind === TRIANGLE
        ? { type: "triangle" as const, points: [...ends, [p, q] as [number, number]], thickness: 0 }
        : kind === ELLIPSE
        ? { type: "ellipse" as const, points: [[x1, y1] as [number, number]], radii: [x2, y2] as [number, number], thickness: 0 }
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
 * Throw if a sprite or a mesh covers a point. The point is in the units of the draws: world units, or
 * viewport pixels for those in screen space. The rotation of sprites is ignored.
 *
 * @example
 * assertNothingDrawnAt(frame, 500, 500);
 */
export function assertNothingDrawnAt(frame: RecordedFrame, x: number, y: number): void {
  const hit = frame.sprites.find((s) => x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h);
  if (hit) throw new Error(`A sprite covers (${x}, ${y}): at (${hit.x}, ${hit.y}), ${hit.w} by ${hit.h}`);
  const mesh = frame.meshes.find(({ vertices, triangles }) => triangles.some((corners) => {
    // On which side of each edge the point is
    const sides = corners.map((corner, i) => {
      const [[ax, ay], [bx, by]] = [vertices[corner], vertices[corners[(i + 1) % 3]]];
      return (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    });
    return sides.some((side) => side !== 0) && (sides.every((side) => side >= 0) || sides.every((side) => side <= 0));
  }));
  if (mesh) throw new Error(`A mesh covers (${x}, ${y}): with its origin at (${mesh.x}, ${mesh.y})`);
}
