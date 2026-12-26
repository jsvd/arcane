/**
 * The frame that the game is building. Drawing functions add to it, and {@link submitFrame} hands it
 * to the host. Draws made before the first frame or between frames belong to the next one.
 */
import type { AudioCommand, Draws, FrameInput, Lighting, Mask, Mist, Pass, Rgb, SdfShape, ShaderUse, TextRun, TouchControls } from "./types.ts";
import { host } from "./index.ts";
import { PLACE_STRIDE, SHAPE_STRIDE, SPRITE_STRIDE } from "./layout.ts";

// --- Input ---

let input: FrameInput = host.readFrame();
let before: FrameInput = input;
let frames = 0;
let soundsEnded: number[] = [];
let lastHeld: { frame: number; keys: readonly string[] } | null = null;

/** What the current frame reads. The same value until the next frame starts. */
export function frameInput(): FrameInput {
  return input;
}

/** What the frame before read. The difference tells what began in this frame, for every host and in tests. */
export function previousInput(): FrameInput {
  return before;
}

/** Frames begun since the game loaded. The first one is 1. */
export function frameCount(): number {
  return frames;
}

/** The last frame that began with keys held, and those keys. */
export function lastHeldKeys(): typeof lastHeld {
  return lastHeld;
}

/** The sounds that ended since this was last asked, also in frames that played none. */
export function takeSoundsEnded(): readonly number[] {
  const ended = soundsEnded;
  soundsEnded = [];
  return ended;
}

/** Read the input of the next frame. `scripted` replaces what the host would give it. */
export function beginFrame(scripted?: FrameInput): void {
  before = input;
  input = scripted ?? host.readFrame();
  frames++;
  if (input.soundsEnded) soundsEnded.push(...input.soundsEnded);
  if (input.keysDown.length > 0) lastHeld = { frame: frames, keys: input.keysDown };
}

type FrameListener = (frame: number, hidden: boolean) => void;
let listener: FrameListener | null = null;

/** Tell the agent protocol about every frame that ended. There is one agent, so there is one listener. */
export function onFrameEnd(listen: FrameListener | null): void {
  listener = listen;
}

/** Say that the frame is over. A hidden one was run for its effect and nobody can look at it. */
export function endFrame(hidden: boolean): void {
  listener?.(frames, hidden);
}

// --- Packed draws ---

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

  /** Make room for more records and return where they start. Read `floats` and `ints` after this. */
  add(count = 1): number {
    const start = this.length;
    this.length += this.stride * count;
    if (this.length > this.floats.length) {
      const old = this.floats;
      this.floats = new Float32Array(Math.max(old.length * 2, this.length));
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
  readonly vertices = new Records(2);
  readonly places = new Records(PLACE_STRIDE);
  readonly shapes = new Records(SHAPE_STRIDE);
  sdf: SdfShape[] = [];
  texts: TextRun[] = [];

  get empty(): boolean {
    return this.sprites.length + this.shapes.length + this.sdf.length === 0;
  }

  clearSprites(): void {
    this.sprites.length = 0;
    this.vertices.length = 0;
    this.places.length = 0;
    this.texts = [];
  }

  clear(): void {
    this.clearSprites();
    this.shapes.length = 0;
    this.sdf = [];
  }

  finish(): Draws {
    const { sprites, vertices, places, shapes, sdf, texts } = this;
    return { sprites: sprites.used(), vertices: vertices.used(), places: places.used(), shapes: shapes.used(), sdf, texts };
  }
}

/** Draws in both spaces. */
class Drafts {
  readonly world = new PassDraft();
  readonly screen = new PassDraft();

  clear(): void {
    this.world.clear();
    this.screen.clear();
  }

  clearSprites(): void {
    this.world.clearSprites();
    this.screen.clearSprites();
  }

  finish(): { world: Draws; screen: Draws } {
    return { world: this.world.finish(), screen: this.screen.finish() };
  }
}

class MaskDraft {
  readonly area = new Drafts();
  readonly draws = new Drafts();
  within: number | null = null;
  inverted = false;
}

/** Something that can be drawn into: the window or a render target. */
class Surface {
  readonly target: number | null;
  /** Drawn in an earlier frame that was not shown. Kept until something else is drawn into it. */
  kept = false;
  readonly draws = new Drafts();
  /** The first `maskCount` belong to this frame. The others stay for their buffers. */
  readonly masks: MaskDraft[] = [];
  maskCount = 0;
  /** The mask that draws are limited to now. */
  mask: number | null = null;

  constructor(target: number | null) {
    this.target = target;
  }

  /** Where a draw goes: into the open mask, or straight into the surface. */
  get open(): Drafts {
    return this.mask === null ? this.draws : this.masks[this.mask].draws;
  }

  usedMasks(): MaskDraft[] {
    return this.masks.slice(0, this.maskCount);
  }

  clear(): void {
    this.draws.clear();
    for (const mask of this.usedMasks()) {
      mask.area.clear();
      mask.draws.clear();
    }
    this.maskCount = 0;
    this.mask = null;
    this.kept = false;
  }

  pass(space: Pass["space"]): Pass {
    const used = this.usedMasks();
    const masks = used.every((mask) => mask.draws[space].empty) ? [] : used.map((mask): Mask => ({
      within: mask.within, inverted: mask.inverted, area: mask.area.finish(), draws: mask.draws[space].finish(),
    }));
    return { target: this.target, space, ...this.draws[space].finish(), masks };
  }
}

const mainSurface = new Surface(null);
let surface = mainSurface;
/** The drafts of `surface` that draws go into, or the area of a mask. */
let current = mainSurface.open;
let drawingArea = false;
/** By ID. They stay between frames for their buffers. */
const targets = new Map<number, Surface>();
/** Render targets drawn into during this frame, in the order they were begun. */
let begun: Surface[] = [];

/** Where a draw goes now: the active surface, in one of its two spaces. */
export function drawPass(screenSpace: boolean): PassDraft {
  return screenSpace ? current.screen : current.world;
}

/** The layer of a draw, or an error. Every host sorts by it, and one with a fraction would be rounded without a word. */
export function checkLayer(layer: number): number {
  if (Number.isInteger(layer)) return layer;
  throw new Error(`A layer has to be a whole number, not ${layer}. On one layer, what is drawn later is on top, and the depth of a sprite can be any number`);
}

/** Send the following draws to a render target. It is cleared first, but only once per frame. */
export function beginTarget(id: number): void {
  let next = targets.get(id);
  if (!next) targets.set(id, next = new Surface(id));
  if (next.kept) {
    next.clear();
    begun = begun.filter((other) => other !== next);
  }
  if (!begun.includes(next)) begun.push(next);
  drawInto(next);
}

export function endTarget(): void {
  drawInto(mainSurface);
}

/** A mask belongs to the surface that it was opened on. Another surface has its own, or none. */
function drawInto(next: Surface): void {
  if (drawingArea) throw new Error("The render target cannot be changed in the area of withMask()");
  surface = next;
  current = next.open;
}

/** The stencil counts nested masks in 8 bits. */
const MAX_NESTED_MASKS = 254;

/** Limit what `draw` draws to what `area` covers. See `withMask()`. */
export function drawMasked(area: () => void, draw: () => void, inverted: boolean): void {
  if (drawingArea) throw new Error("withMask() cannot be called in the area of another mask");
  const owner = surface;
  const within = owner.mask;
  let depth = 1;
  for (let at = within; at !== null; at = owner.masks[at].within) depth++;
  if (depth > MAX_NESTED_MASKS) throw new Error(`Masks can be nested ${MAX_NESTED_MASKS} deep, not more`);

  const index = owner.maskCount++;
  const mask = owner.masks[index] ??= new MaskDraft();
  mask.within = within;
  mask.inverted = inverted;
  try {
    drawingArea = true;
    current = mask.area;
    area();
    drawingArea = false;
    checkArea(mask.area);
    owner.mask = index;
    current = mask.draws;
    draw();
  } finally {
    drawingArea = false;
    owner.mask = within;
    current = surface.open;
  }
}

function checkArea({ world, screen }: Drafts): void {
  for (const { sprites, sdf } of [world, screen]) {
    if (sdf.length) throw new Error("The area of a mask cannot have SDF shapes. Use drawCircle() or another shape");
    for (let i = 0; i < sprites.length; i += SPRITE_STRIDE) {
      if (!sprites.ints[i + 20]) continue;
      throw new Error("The area of a mask cannot use a shaderId, not even that of MSDF text. For text use font: getDefaultFont()");
    }
  }
}

/** Forget a render target and what was drawn into it. */
export function dropTarget(id: number): void {
  if (surface.target === id) endTarget();
  begun = begun.filter(({ target }) => target !== id);
  targets.delete(id);
}

/** Take back the window's sprites of this frame, tiles and text included. */
export function clearWindowSprites(): void {
  mainSurface.draws.clearSprites();
  for (const mask of mainSurface.usedMasks()) mask.draws.clearSprites();
}

// --- Mist ---

type Camera = { x: number; y: number; zoom: number };
/** Works out the mist when the frame is shown. */
let mist: ((camera: Camera, ambient: Rgb) => Mist) | null = null;

/** Lay mist over the world of the window. Its numbers are asked for at the end of the frame, if that is shown. */
export function layMist(numbers: NonNullable<typeof mist>): void {
  if (surface !== mainSurface || surface.mask !== null || drawingArea) throw new Error("Mist can only lie in the window, not in a render target or in withMask()");
  if (mist) throw new Error("A frame has one mist. Call drawMist() once");
  mist = numbers;
}

// --- Everything else a frame carries ---

type Writable<T> = { -readonly [K in keyof T]: T[K] extends readonly (infer Item)[] ? Item[] : T[K] };

/** Settings that stay from frame to frame, and lists that start empty every frame. */
export const draft: {
  background: Rgb;
  lighting: Writable<Lighting>;
  shaderUses: ShaderUse[];
  effectParams: number[];
  audio: AudioCommand[];
  touchControls: TouchControls;
  minViewport: { width: number; height: number };
  maxPixelRatio: number | null;
  fullscreen?: boolean;
} = {
  background: { r: 0.35, g: 0.35, b: 0.425 },
  lighting: {
    ambient: { r: 1, g: 1, b: 1 },
    gi: { enabled: false, intensity: 1, probeSpacing: 8, interval: 4, cascadeCount: 4 },
    pointLights: [], directionalLights: [], spotLights: [], emissives: [], occluders: [],
  },
  shaderUses: [],
  effectParams: [],
  audio: [],
  touchControls: { buttons: [], directions: {}, diagonals: false, stick: null },
  // The size of a new native window
  minViewport: { width: 800, height: 600 },
  maxPixelRatio: null,
};

// --- Custom shaders ---

/** Slots of a custom shader, of four numbers each. As in core/src/renderer/shader.rs. */
const SHADER_SLOTS = 14;

/** What each shader reads. `use` is its place in `draft.shaderUses`, counted from 1, until something else is set. */
const shaders = new Map<number, { values: Float32Array; use: number }>();

function shaderState(shader: number) {
  let state = shaders.get(shader);
  if (!state) shaders.set(shader, state = { values: new Float32Array(SHADER_SLOTS * 4), use: 0 });
  return state;
}

/** Set a slot of a shader for what is drawn with it from now on. */
export function setShaderSlot(shader: number, slot: number, ...value: [number, number, number, number]): void {
  if (!(slot >= 0 && slot < SHADER_SLOTS)) throw new Error(`A shader has the slots 0 to ${SHADER_SLOTS - 1}, and not ${slot}`);
  const state = shaderState(shader);
  if (value.every((number, i) => state.values[slot * 4 + i] === Math.fround(number))) return;
  state.values.set(value, slot * 4);
  state.use = 0;
}

/** What a sprite says about its shader. Sprites that read the same numbers get the same. */
export function useShader(shader: number | undefined): number {
  if (!shader) return 0;
  const state = shaderState(shader);
  return state.use ||= draft.shaderUses.push({ shader, values: state.values.slice() });
}

function startShaders(): void {
  draft.shaderUses = [];
  for (const state of shaders.values()) state.use = 0;
}

/**
 * End a frame without showing it, for frames that are played faster than a window can draw. What lasts
 * longer than the frame goes with the next one: render targets, parameters of effects, and sound.
 */
export function skipFrame(): void {
  mainSurface.clear();
  for (const target of begun) target.kept = true;
  if (!begun.length) startShaders(); // What was drawn into a target still needs them
  endTarget();
  mist = null;
  startLighting();
}

function startLighting(): void {
  // A new object, so that a host can keep the one it was given
  draft.lighting = {
    ambient: draft.lighting.ambient, gi: { ...draft.lighting.gi },
    pointLights: [], directionalLights: [], spotLights: [], emissives: [], occluders: [],
  };
}

/** Hand the frame to the host and start an empty one. */
export function submitFrame(camera: Camera): void {
  // Render targets come first, because the window may show them. World comes before screen space.
  const surfaces = [...begun, mainSurface];
  const passes = surfaces.flatMap((each) => (["world", "screen"] as const).filter((space) =>
    // A target that was begun is cleared even if nothing is drawn into it
    (space === "world" && each !== mainSurface) || !each.draws[space].empty
    || each.usedMasks().some((mask) => !mask.draws[space].empty)
    || (space === "world" && each === mainSurface && mist)
  ).map((space): Pass => ({ ...each.pass(space), ...(space === "world" && each === mainSurface && mist && { mist: mist(camera, draft.lighting.ambient) }) })));
  try {
    host.submitFrame({ camera, ...draft, passes });
  } finally {
    for (const each of surfaces) each.clear();
    begun = [];
    mist = null;
    endTarget();
    // New lists, so that a host can keep the ones it was given
    startShaders();
    draft.effectParams = [];
    draft.audio = [];
    delete draft.fullscreen;
    startLighting();
  }
}
