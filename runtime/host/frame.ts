/**
 * The frame that the game is building. Drawing functions add to it, and {@link submitFrame} hands it
 * to the host. Draws made before the first frame or between frames belong to the next one.
 */
import type { AudioCommand, FrameInput, Lighting, Pass, Rgb, SdfShape, TextRun } from "./types.ts";
import { host } from "./index.ts";

// --- Input ---

let input: FrameInput = host.readFrame();

/** What the current frame reads. The same value until the next frame starts. */
export function frameInput(): FrameInput {
  return input;
}

/** Read the input of the next frame. */
export function beginFrame(): void {
  input = host.readFrame();
}

// --- Packed draws ---

/** Four-byte values per sprite and floats per shape. Rust reads the same layouts in render_ops.rs. */
export const SPRITE_STRIDE = 21;
export const SHAPE_STRIDE = 12;

/** Bits of a sprite's flags. */
export const FLIP_X = 1;
export const FLIP_Y = 2;
/** The bits above the flips are the material, so that it takes no slot of its own. */
export const MATERIAL_SHIFT = 2;

/** Records of a fixed number of four-byte values, in one buffer that grows and is used again. */
class Records {
  floats: Float32Array;
  /** The same memory, for integers. One shared view: a new one per sprite tripled the cost. */
  ints: Int32Array;
  length = 0;
  readonly stride: number;

  constructor(stride: number) {
    this.stride = stride;
    this.floats = new Float32Array(stride * 64);
    this.ints = new Int32Array(this.floats.buffer);
  }

  /** Make room for one more record and return where it starts. Read `floats` and `ints` after this. */
  add(): number {
    const start = this.length;
    this.length += this.stride;
    if (this.length > this.floats.length) {
      const old = this.floats;
      this.floats = new Float32Array(old.length * 2);
      this.floats.set(old);
      this.ints = new Int32Array(this.floats.buffer);
    }
    return start;
  }

  used(): Float32Array {
    return this.floats.subarray(0, this.length);
  }
}

class PassDraft {
  readonly sprites = new Records(SPRITE_STRIDE);
  readonly shapes = new Records(SHAPE_STRIDE);
  sdf: SdfShape[] = [];
  texts: TextRun[] = [];

  get empty(): boolean {
    return this.sprites.length + this.shapes.length + this.sdf.length === 0;
  }

  clearSprites(): void {
    this.sprites.length = 0;
    this.texts = [];
  }

  clear(): void {
    this.clearSprites();
    this.shapes.length = 0;
    this.sdf = [];
  }

  finish(target: number | null, space: Pass["space"]): Pass {
    return {
      target, space, sprites: this.sprites.used(), shapes: this.shapes.used(), sdf: this.sdf, texts: this.texts,
    };
  }
}

/** Something that can be drawn into: the window or a render target. */
class Surface {
  readonly target: number | null;
  readonly world = new PassDraft();
  readonly screen = new PassDraft();

  constructor(target: number | null) {
    this.target = target;
  }
}

const mainSurface = new Surface(null);
let current = mainSurface;
/** By ID. They stay between frames for their buffers. */
const targets = new Map<number, Surface>();
/** Render targets drawn into during this frame, in the order they were begun. */
let begun: Surface[] = [];

/** Where a draw goes now: the active surface, in one of its two spaces. */
export function drawPass(screenSpace: boolean): PassDraft {
  return screenSpace ? current.screen : current.world;
}

/** Send the following draws to a render target. It is cleared first, but only once per frame. */
export function beginTarget(id: number): void {
  let surface = targets.get(id);
  if (!surface) targets.set(id, surface = new Surface(id));
  if (!begun.includes(surface)) begun.push(surface);
  current = surface;
}

export function endTarget(): void {
  current = mainSurface;
}

/** Forget a render target and what was drawn into it. */
export function dropTarget(id: number): void {
  if (current.target === id) endTarget();
  begun = begun.filter(({ target }) => target !== id);
  targets.delete(id);
}

/** Take back the window's sprites of this frame, tiles and text included. */
export function clearWindowSprites(): void {
  mainSurface.world.clearSprites();
  mainSurface.screen.clearSprites();
}

// --- Everything else a frame carries ---

type Writable<T> = { -readonly [K in keyof T]: T[K] extends readonly (infer Item)[] ? Item[] : T[K] };

/** Settings that stay from frame to frame, and lists that start empty every frame. */
export const draft: {
  background: Rgb;
  lighting: Writable<Lighting>;
  shaderParams: number[];
  effectParams: number[];
  audio: AudioCommand[];
} = {
  background: { r: 0.1, g: 0.1, b: 0.15 },
  lighting: {
    ambient: { r: 1, g: 1, b: 1 },
    gi: { enabled: false, intensity: 1, probeSpacing: 8, interval: 4, cascadeCount: 4 },
    pointLights: [], directionalLights: [], spotLights: [], emissives: [], occluders: [],
  },
  shaderParams: [],
  effectParams: [],
  audio: [],
};

/** Hand the frame to the host and start an empty one. */
export function submitFrame(camera: { x: number; y: number; zoom: number }): void {
  // Render targets come first, because the window may show them. World comes before screen space.
  const surfaces = [...begun, mainSurface];
  const passes = surfaces.flatMap((surface) => [
    // A target that was begun is cleared even if nothing is drawn into it
    ...(surface.world.empty && surface === mainSurface ? [] : [surface.world.finish(surface.target, "world")]),
    ...(surface.screen.empty ? [] : [surface.screen.finish(surface.target, "screen")]),
  ]);
  try {
    host.submitFrame({ camera, ...draft, passes });
  } finally {
    for (const { world, screen } of surfaces) {
      world.clear();
      screen.clear();
    }
    begun = [];
    current = mainSurface;
    // New lists and objects, so that a host can keep the ones it was given
    draft.shaderParams = [];
    draft.effectParams = [];
    draft.audio = [];
    draft.lighting = {
      ambient: draft.lighting.ambient, gi: { ...draft.lighting.gi },
      pointLights: [], directionalLights: [], spotLights: [], emissives: [], occluders: [],
    };
  }
}
