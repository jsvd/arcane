/**
 * Turns a pass into draw calls: the order, masks and depths of the native renderer, and the numbers that its
 * shaders read. See scene.rs, sprite.rs and depth_stencil.rs. Nothing here needs a GPU.
 */
import {
  BLEND_SHIFT, circleSegments, ELLIPSE, FLIP_X, FLIP_Y, HAS_DEPTH, HAS_MESH, MATERIAL_SHIFT, MAX_LIGHTS, PLACE_STRIDE, REPEAT, SHAPE_STRIDE, SPRITE_STRIDE,
  TRIANGLE,
} from "../host/layout.ts";
import type { Draws, Lighting, Pass, SdfShape } from "../host/types.ts";
import { SDF_FLOATS, sdfInstance, sdfKey } from "./sdf.ts";

/** `flat` has no depth. A pixel of a `cutout` is opaque or absent. `translucent` sprites are drawn from far to near. */
export type Phase = "flat" | "cutout" | "translucent";

/**
 * What a draw does with the mask in the stencil: there is none, ignore it, stay inside, or show nothing and
 * keep only these pixels in the mask, or take them out.
 */
export type Stencil = "absent" | "ignore" | "inside" | "add" | "remove";

/** What sprites need to be in one draw call. IDs are 0 for none, and `shader` counts the uses of shaders in the frame from 1. */
type SpriteState = {
  texture: number; repeat: boolean; shader: number; blend: number; phase: Phase; material: number; mesh: number;
  /** Where the vertices of a deformed mesh begin in the frame, or -1 for those of the mesh itself. */
  vertex: number;
  /** The same for the colors of the vertices, or -1 for none. */
  color: number;
  /** How many triangles of the mesh to draw. 0 is all of them. */
  triangles: number;
  /** Lit by the lights that have a height, because it says where it is in space. */
  inSpace: boolean;
};

/** Where a draw shows. A pixel inside of its mask has the `reference` in the stencil. */
type Place = { space: Pass["space"]; stencil: Stencil; reference: number };

/**
 * Draws that need no other pipeline or binding in between. `first` counts sprites, shapes or SDF shapes of the frame. Of
 * shapes that go into a layer or into a mask, it counts corners.
 */
export type Batch = Place & { first: number; count: number }
  /** `mist` is that of the pass, whose picture is ready. */
  /** `place` is where the places of sprites in space begin. The others have none. */
  & ({ kind: "sprites"; place: number } & SpriteState | { kind: "mist" }
    /** `needsLayer`: they go through a layer with four samples per pixel. Lines and ellipses alone do not. */
    | { kind: "shapes"; needsLayer: boolean }
    /** `shape` is the first of them. The others have the same key, which means the same shader. */
    | { kind: "sdf"; key: string; shape: SdfShape });

/**
 * Draws that share a depth-stencil attachment, if they have one. The stencil holds one mask at most, and one batch at
 * most needs a layer of shapes, because that is drawn before the step begins.
 */
export type Step = {
  attached: boolean;
  /** The first of a pass. Its depths are forgotten before. */
  fresh: boolean;
  batches: Batch[];
};

/** Floats per sprite instance: position, size, UV corner, UV size, tint, rotation, origin and depth. */
export const INSTANCE_FLOATS = 16;
/** Floats per place: the low corner of its box, 1 if the sprite is upright, the high corner and an unused one. */
export const PLACE_FLOATS = 8;
/** Floats per corner of a shape: position, color, and the way from the middle of an ellipse to it, 0 for others. */
export const CORNER_FLOATS = 8;

/** Numbers for the GPU, in one array that grows and is used again. */
export class Floats {
  data = new Float32Array(1024);
  length = 0;

  /**
   * Make room, and return where it starts. Read `data` after this. Sprites and corners are written there one by one,
   * because they are thousands in each frame, and an array for each of them took most of its time.
   */
  add(count: number): number {
    const start = this.length;
    this.length += count;
    if (this.length > this.data.length) {
      const old = this.data;
      this.data = new Float32Array(Math.max(old.length * 2, this.length));
      this.data.set(old);
    }
    return start;
  }

  append(values: ArrayLike<number>): void {
    const start = this.add(values.length);
    this.data.set(values, start);
  }
}

/** What the shaders of a frame read. */
export class FrameNumbers {
  instances = new Floats();
  /** Of shapes that go into a layer or into a mask. */
  corners = new Floats();
  /** Shapes that are drawn without a layer, as the game packed them. The GPU makes rectangles of them. */
  shapes = new Floats();
  sdf = new Floats();
  /** x and y of each vertex of the deformed meshes, and the colors of vertices. */
  vertices = new Floats();
  places = new Floats();

  clear(): void {
    for (const floats of [this.instances, this.corners, this.shapes, this.sdf, this.vertices, this.places]) floats.length = 0;
  }
}

/** The stencil starts at 1. A mask adds 1 inside, and an inverted one puts 0 there, which no reference is. */
export const STENCIL_START = 1;
/** Sprites with a depth in one pass. Each of them has a value of its own in 24 bits. */
const DEPTH_STEPS = 2 ** 23;
const PHASE_ORDER: Record<Phase, number> = { flat: 0, cutout: 1, translucent: 2 };

/**
 * Add a pass to the numbers of a frame, and return its draw calls in order. `soft` are the textures that can be partly
 * transparent, so that leaving pixels out would cut their edges. `lightsSpace`: the frame has `Lighting.space`.
 */
export function planPass(pass: Pass, numbers: FrameNumbers, soft: ReadonlySet<number>, lightsSpace = false): Step[] {
  const { space, masks } = pass;
  const items = sortDraws([pass, ...masks.map(({ draws }) => draws)], numbers, soft);
  if (pass.mist?.dots[0]) items.splice(endOfLayer(items, pass.mist.layer), 0, { kind: "mist", ...NO_DATA, layer: pass.mist.layer, mask: 0, depth: 0 });
  const attached = masks.length > 0 || items.some(({ depth }) => depth > 0);
  /** Where the draws of each mask go. Those without a mask come first. */
  const places: Place[] = [{ space, stencil: attached ? "ignore" : "absent", reference: STENCIL_START }];
  for (const { within, inverted } of masks) {
    const reference = (within === null ? STENCIL_START : places[within + 1].reference) + (inverted ? 0 : 1);
    places.push({ space, stencil: "inside", reference });
  }

  markLayers(items);
  const steps: (Step & { mask: number; hasLayer: boolean })[] = [];
  let before: Item | undefined;
  for (const item of items) {
    let step = steps.at(-1);
    const isNewLayer = item.needsLayer && !(before && areTogether(before, item));
    // A step has room for one mask, wherever in it the mask is first used, and for one layer of shapes
    if (!step || (item.mask && step.mask && item.mask !== step.mask) || (isNewLayer && step.hasLayer)) {
      steps.push(step = { attached, fresh: !step, batches: [], mask: 0, hasLayer: false });
    }
    step.mask ||= item.mask;
    step.hasLayer ||= item.needsLayer === true;
    before = item;
    addDraw(step.batches, item, places[item.mask], numbers, lightsSpace);
  }
  for (const step of steps) step.batches.unshift(...planMask(masks, step.mask, places, numbers));
  return steps;
}

/** Shapes that follow each other, and that one mask or none limits, are drawn at once. */
const areTogether = (a: Item, b: Item) => a.kind === "shapes" && b.kind === "shapes" && a.mask === b.mask;

/** Say which shapes need a layer. It is the same for all that are drawn at once, so that those that touch show no seam. */
function markLayers(items: readonly Item[]): void {
  for (let first = 0; first < items.length;) {
    let end = first + 1;
    while (end < items.length && areTogether(items[first], items[end])) end++;
    const needsLayer = items[first].kind === "shapes" && needLayer(items.slice(first, end));
    for (; first < end; first++) items[first].needsLayer = needsLayer;
  }
}

/** Lines that are compared in pairs. With more of them, all go into a layer. */
const MOST_LINES = 128;

/**
 * Whether shapes that are drawn at once need a layer: if one of them is a triangle, or if two lines touch. The shader
 * works out how much of a pixel each of the others covers. As `needs_layer` in geometry.rs.
 */
function needLayer(run: readonly Item[]): boolean {
  const lines: Line[] = [];
  for (const { data, at, end } of run) {
    for (let i = at; i < end!; i += SHAPE_STRIDE) {
      if (data[i] === TRIANGLE) return true;
      if (data[i] !== ELLIPSE) lines.push(lineAt(data, i + 6));
    }
  }
  return lines.length > MOST_LINES || lines.some((a, i) => lines.slice(0, i).some((b) => doTouch(a, b)));
}

/** Its middle, the way along it with a length of 1, and half of its length and thickness. */
type Line = { x: number; y: number; dx: number; dy: number; length: number; thickness: number };

function lineAt(data: Float32Array, i: number): Line {
  const wx = (data[i + 2] - data[i]) / 2, wy = (data[i + 3] - data[i + 1]) / 2;
  const length = Math.sqrt(wx * wx + wy * wy);
  return { x: data[i] + wx, y: data[i + 1] + wy, dx: length && wx / length, dy: length && wy / length, length, thickness: Math.abs(data[i + 4]) / 2 };
}

/** Units between two sides that still count as one. */
const GAP = 0.05;
/** A line that goes on with a bend of less than 45 degrees has an open seam at the bend. */
const BEND = Math.SQRT1_2;

/**
 * Whether two lines touch without covering each other: with their sides, with an end at a side, or where one goes on as
 * the other ends. Two soft edges in one place would let what is behind them through.
 */
function doTouch(a: Line, b: Line): boolean {
  const x = b.x - a.x, y = b.y - a.y;
  const turn = a.dx * b.dx + a.dy * b.dy, lean = a.dx * b.dy - a.dy * b.dx;
  if (Math.abs(turn) > BEND) {
    // The end of a that is nearer to b, and the end of b that is nearer to a
    const s = a.dx * x + a.dy * y < 0 ? -a.length : a.length, t = b.dx * x + b.dy * y < 0 ? b.length : -b.length;
    const goesOn = s * t * turn < 0;
    if (goesOn && Math.abs(x + b.dx * t - a.dx * s) < GAP && Math.abs(y + b.dy * t - a.dy * s) < GAP) return true;
  }
  const isAlong = Math.abs(lean) < 1e-3;
  if (!isAlong && Math.abs(turn) > 1e-3) return false;
  // How far apart their middles are along a and across it, and how far they are when the lines touch
  const along = Math.abs(a.dx * x + a.dy * y), across = Math.abs(a.dx * y - a.dy * x);
  const mostAlong = a.length + (isAlong ? b.length : b.thickness), mostAcross = a.thickness + (isAlong ? b.thickness : b.length);
  return (Math.abs(across - mostAcross) < GAP && along < mostAlong - GAP) || (Math.abs(along - mostAlong) < GAP && across < mostAcross - GAP);
}

/** A part of a surface, in device pixels. */
export type Box = { x: number; y: number; width: number; height: number };

/**
 * The pixels that corners can touch, or null if they are all outside. `view` is the matrix of their space. As `part_of`
 * in geometry.rs.
 */
export function boxOf({ data }: Floats, first: number, count: number, view: Float32Array, { width, height }: { width: number; height: number }): Box | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = first * CORNER_FLOATS, end = i + count * CORNER_FLOATS; i < end; i += CORNER_FLOATS) {
    const x = data[i], y = data[i + 1];
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  const across = (x: number) => (x * view[0] + view[12] + 1) / 2 * width, down = (y: number) => (1 - y * view[5] - view[13]) / 2 * height;
  // A pixel more on each side, because a GPU rounds corners
  const left = Math.max(0, Math.floor(across(x0)) - 1), top = Math.max(0, Math.floor(down(y0)) - 1);
  const right = Math.min(width, Math.ceil(across(x1)) + 1), bottom = Math.min(height, Math.ceil(down(y1)) + 1);
  return right > left && bottom > top ? { x: left, y: top, width: right - left, height: bottom - top } : null;
}

/** Sides of a layer grow in steps of so many pixels, so that one that moves does not get a new texture in every frame. */
const LAYER_STEP = 128;
/** After so many frames, a layer that was twice as large as needed in all of them shrinks. */
const LAYER_FRAMES = 300;

/** How large the texture of a layer is. As in geometry.rs. */
export class LayerSize {
  width = 0;
  height = 0;
  #frames = 0;
  #most = { width: 0, height: 0 };

  /** Call once in each frame, with the largest sides that its boxes have, or 0 without any. */
  fit(needed: { width: number; height: number }, surface: { width: number; height: number }): void {
    const most = this.#most;
    for (const side of ["width", "height"] as const) {
      const steps = Math.min(surface[side], Math.ceil(needed[side] / LAYER_STEP) * LAYER_STEP);
      most[side] = Math.max(most[side], steps);
      this[side] = Math.min(surface[side], Math.max(this[side], steps));
    }
    if (++this.#frames < LAYER_FRAMES) return;
    if (most.width * most.height * 2 <= this.width * this.height) ({ width: this.width, height: this.height } = most);
    this.#frames = most.width = most.height = 0;
  }
}

/** Where the draws of a layer end in a sorted list. */
function endOfLayer(items: readonly Item[], layer: number): number {
  const next = items.findIndex((item) => item.layer > layer);
  return next < 0 ? items.length : next;
}

/** Sprites that tell the mist where lines of sight end. The numbers of all batches follow each other. */
export type ReachBatch = { texture: number; repeat: boolean; first: number; place: number; count: number };

/**
 * Add the sprites in space that the mist goes over to the numbers of a frame. Their order does not matter, so those with
 * one texture come together. Masks hide a part of a sprite, which this cannot know, so sprites in them are left out.
 */
export function planReach({ sprites, places, mist }: Pass, numbers: FrameNumbers): ReachBatch[] {
  const ints = new Int32Array(sprites.buffer, sprites.byteOffset, sprites.length);
  const placed = new Int32Array(places.buffer, places.byteOffset, places.length);
  const found: { place: Float32Array; item: Item; state: SpriteState }[] = [];
  for (let i = 0; i < placed.length; i += PLACE_STRIDE) {
    const at = placed[i] * SPRITE_STRIDE;
    const state = spriteState(sprites, ints, at, 0, NOTHING);
    if (ints[at + 5] > mist!.layer || state.shader || state.mesh || state.blend) continue;
    found.push({ place: places.subarray(i, i + PLACE_STRIDE), state, item: { kind: "sprites", data: sprites, ints, at, layer: 0, mask: 0, depth: 0, state } });
  }
  found.sort((a, b) => a.state.texture - b.state.texture || Number(a.state.repeat) - Number(b.state.repeat));
  const batches: ReachBatch[] = [];
  for (const { place, item, state: { texture, repeat } } of found) {
    const last = batches.at(-1);
    if (last?.texture === texture && last.repeat === repeat) last.count++;
    else batches.push({ texture, repeat, first: numbers.instances.length / INSTANCE_FLOATS, place: numbers.places.length / PLACE_FLOATS, count: 1 });
    addPlace(place, numbers.places);
    addSprite(item, 0, numbers.instances);
  }
  return batches;
}

/** Draw a mask into a fresh stencil, after those that it lies in. */
function planMask(masks: Pass["masks"], id: number, places: Place[], numbers: FrameNumbers): Batch[] {
  if (id === 0) return [];
  const { within, inverted, area } = masks[id - 1];
  const outer = within === null ? 0 : within + 1;
  const batches = planMask(masks, outer, places, numbers);
  for (const space of ["world", "screen"] as const) {
    const place: Place = { space, stencil: inverted ? "remove" : "add", reference: places[outer].reference };
    for (const item of sortDraws([area[space]], numbers, NOTHING)) addDraw(batches, item, place, numbers);
  }
  return batches;
}

/** A sprite of a pass, or shapes that follow each other in one layer: where it is in its buffer, and what orders it. */
type Item = {
  kind: Batch["kind"]; data: Float32Array; ints: Int32Array; at: number; layer: number;
  /** Where the last of its shapes ends. */
  end?: number;
  /** As in a batch. */
  needsLayer?: boolean;
  /** Its mask counted from 1, or 0. */
  mask: number;
  /** For the depth buffer: greater is nearer. 0 without a depth. */
  depth: number;
  state?: SpriteState;
  /** Its record in `Draws.places`, if it has one. */
  place?: Float32Array;
  sdf?: SdfShape;
};

/** An area is where pixels cover it, soft or not. */
const NOTHING: ReadonlySet<number> = new Set();
const NO_DATA = { data: new Float32Array(0), ints: new Int32Array(0), at: 0 };

/**
 * The order of the native renderer: layers, in each of them sprites, then shapes, then SDF shapes. Draws of one kind and
 * one depth keep the order of the calls. The depth buffer orders cutouts, so they can be sorted to share draw calls.
 */
function sortDraws(all: readonly Draws[], numbers: FrameNumbers, soft: ReadonlySet<number>): Item[] {
  const sprites: SpriteItem[] = [];
  const shapes: Item[] = [];
  const sdf: Item[] = [];
  all.forEach((draws, mask) => {
    const ints = new Int32Array(draws.sprites.buffer, draws.sprites.byteOffset, draws.sprites.length);
    const vertices = numbers.vertices.length / 2;
    const before = sprites.length;
    for (let at = 0; at < ints.length; at += SPRITE_STRIDE) {
      sprites.push({ kind: "sprites", data: draws.sprites, ints, at, layer: ints[at + 5], mask, depth: 0, state: spriteState(draws.sprites, ints, at, vertices, soft) });
    }
    const places = new Int32Array(draws.places.buffer, draws.places.byteOffset, draws.places.length);
    for (let at = 0; at < places.length; at += PLACE_STRIDE) sprites[before + places[at]].place = draws.places.subarray(at, at + PLACE_STRIDE);
    if (draws.vertices.length) numbers.vertices.append(draws.vertices);
    for (let at = 0; at < draws.shapes.length;) {
      const first = at;
      const layer = draws.shapes[at + 1];
      while (at < draws.shapes.length && draws.shapes[at + 1] === layer) at += SHAPE_STRIDE;
      shapes.push({ kind: "shapes", data: draws.shapes, ints, at: first, end: at, layer, mask, depth: 0 });
    }
    for (const shape of draws.sdf) sdf.push({ kind: "sdf", ...NO_DATA, layer: shape.layer, mask, depth: 0, sdf: shape });
  });
  rankDepths(sprites.filter(({ state }) => state.phase !== "flat"));
  sprites.sort((a, b) =>
    a.layer - b.layer
    || PHASE_ORDER[a.state.phase] - PHASE_ORDER[b.state.phase]
    || (a.state.phase === "translucent" ? a.depth - b.depth : 0)
    || a.mask - b.mask
    || (a.state.phase === "cutout" ? byState(a, b) : 0));
  for (const list of [shapes, sdf]) list.sort((a, b) => a.layer - b.layer || a.mask - b.mask);
  return merge(merge(sprites, shapes), sdf);
}

type SpriteItem = Item & { state: SpriteState };

/** Nothing with another shader or blend mode is a cutout. */
function byState(a: SpriteItem, b: SpriteItem): number {
  return a.state.texture - b.state.texture
    || a.state.material - b.state.material
    || Number(a.state.repeat) - Number(b.state.repeat)
    || Number(a.place !== undefined) - Number(b.place !== undefined);
}

/** Two sorted lists in the order of their layers. In a layer, the first list comes first. */
function merge(first: Item[], second: Item[]): Item[] {
  if (!first.length || !second.length) return first.length ? first : second;
  const all: Item[] = [];
  let next = 0;
  for (const item of first) {
    while (next < second.length && second[next].layer < item.layer) all.push(second[next++]);
    all.push(item);
  }
  return all.concat(second.slice(next));
}

function spriteState(data: Float32Array, ints: Int32Array, at: number, vertices: number, soft: ReadonlySet<number>): SpriteState {
  const flags = ints[at + 17];
  const shader = ints[at + 20];
  const blend = (flags >> BLEND_SHIFT) & 3;
  const isMesh = (flags & HAS_MESH) !== 0, isColored = isMesh && ints[at + 8] > 0;
  const phase = !(flags & HAS_DEPTH) ? "flat"
    : soft.has(ints[at]) || isColored || blend || shader || data[at + 13] * data[at + 18] < 1 ? "translucent" : "cutout";
  return {
    texture: ints[at], repeat: (flags & REPEAT) !== 0, shader, blend, phase,
    material: (flags & ~HAS_MESH) >>> MATERIAL_SHIFT, mesh: isMesh ? ints[at + 6] : 0,
    vertex: isMesh && ints[at + 7] ? vertices + ints[at + 7] - 1 : -1,
    color: isColored ? vertices + ints[at + 8] - 1 : -1, triangles: isMesh ? ints[at + 9] : 0, inSpace: false,
  };
}

/**
 * Give each sprite a value of its own for the depth buffer. A higher layer is in front of all lower ones, and of equal
 * depths, the one that was drawn later.
 */
function rankDepths(sprites: Item[]): void {
  const depthOf = ({ data, at }: Item) => data[at + 19];
  [...sprites].sort((a, b) => a.layer - b.layer || depthOf(a) - depthOf(b)).forEach((item, i) => { item.depth = (i + 1) / DEPTH_STEPS; });
}

const sameState = (a: SpriteState, b: SpriteState) =>
  a.texture === b.texture && a.repeat === b.repeat && a.shader === b.shader && a.blend === b.blend && a.phase === b.phase
  && a.material === b.material && a.mesh === b.mesh && a.vertex === b.vertex && a.color === b.color
  && a.triangles === b.triangles && a.inSpace === b.inSpace;

/** Add an item to the last batch, or to a new one if that needs something else. */
function addDraw(batches: Batch[], item: Item, place: Place, { instances, corners, shapes, sdf, places }: FrameNumbers, lightsSpace = false): void {
  const { space, stencil, reference } = place;
  const last = batches.at(-1);
  const follows = last?.kind === item.kind && last.space === space && last.stencil === stencil && last.reference === reference;
  if (item.kind === "mist") {
    batches.push({ kind: "mist", ...place, first: 0, count: 1 });
    return;
  }
  if (item.kind === "shapes") {
    const needsLayer = item.needsLayer ?? false;
    const [numbers, size] = needsLayer || stencil === "add" || stencil === "remove" ? [corners, CORNER_FLOATS] : [shapes, SHAPE_STRIDE];
    const before = numbers.length;
    if (numbers === shapes) shapes.append(item.data.subarray(item.at, item.end));
    else for (let at = item.at; at < item.end!; at += SHAPE_STRIDE) addShape(item.data, at, corners, needsLayer);
    const count = (numbers.length - before) / size;
    if (follows) last.count += count;
    else if (count) batches.push({ kind: "shapes", ...place, first: before / size, count, needsLayer });
    return;
  }
  if (item.sdf) {
    const key = sdfKey(item.sdf);
    if (follows && last.kind === "sdf" && last.key === key) last.count++;
    else batches.push({ kind: "sdf", ...place, first: sdf.length / SDF_FLOATS, count: 1, key, shape: item.sdf });
    sdf.append(sdfInstance(item.sdf));
    return;
  }
  let state = item.state!;
  if (stencil === "add" || stencil === "remove") state = { ...state, shader: 0, blend: 0, phase: "flat", material: 0 };
  else if (state.shader) state = { ...state, material: 0 }; // A custom shader decides the look
  // A mesh and a custom shader are lit as without a place, and nothing in screen space has one
  else if (lightsSpace && item.place && !state.mesh) state = { ...state, inSpace: true };
  if (follows && last.kind === "sprites" && sameState(last, state)) last.count++;
  else batches.push({ kind: "sprites", ...place, first: instances.length / INSTANCE_FLOATS, count: 1, place: places.length / PLACE_FLOATS, ...state });
  if (state.inSpace) addPlace(item.place!, places);
  addSprite(item, state.phase === "flat" ? 0 : item.depth, instances);
}

function addSprite({ data: s, ints, at, state }: Item, depth: number, instances: Floats): void {
  const flags = ints[at + 17];
  // The slots of the UVs say which mesh it is
  const isMesh = state!.mesh > 0;
  const u = isMesh ? 0 : s[at + 6], v = isMesh ? 0 : s[at + 7], w = isMesh ? 1 : s[at + 8], h = isMesh ? 1 : s[at + 9];
  const flipX = flags & FLIP_X;
  const flipY = flags & FLIP_Y;
  const i = instances.add(INSTANCE_FLOATS);
  const { data } = instances;
  data[i] = s[at + 1]; // x, y, width and height
  data[i + 1] = s[at + 2];
  data[i + 2] = s[at + 3];
  data[i + 3] = s[at + 4];
  data[i + 4] = flipX ? u + w : u;
  data[i + 5] = flipY ? v + h : v;
  data[i + 6] = flipX ? -w : w;
  data[i + 7] = flipY ? -h : h;
  data[i + 8] = s[at + 10]; // Tint
  data[i + 9] = s[at + 11];
  data[i + 10] = s[at + 12];
  data[i + 11] = s[at + 13] * s[at + 18];
  data[i + 12] = s[at + 14]; // Rotation and origin
  data[i + 13] = s[at + 15];
  data[i + 14] = s[at + 16];
  data[i + 15] = depth;
}

function addPlace(place: Float32Array, places: Floats): void {
  const [x0, y0, bottom, x1, y1, top] = place.subarray(2);
  // An integer among the floats
  const upright = new Int32Array(place.buffer, place.byteOffset + 4, 1)[0];
  places.append([x0, y0, bottom, upright, x1, y1, top, 0]);
}

/** `needsCorners`: an ellipse becomes triangles, as in geometry.rs. */
function addShape(s: Float32Array, at: number, corners: Floats, needsCorners: boolean): void {
  const x1 = s[at + 6], y1 = s[at + 7], x2 = s[at + 8], y2 = s[at + 9], p4 = s[at + 10], p5 = s[at + 11];
  if (s[at] === TRIANGLE) {
    const i = corners.add(3 * CORNER_FLOATS);
    setCorner(corners.data, i, x1, y1, 0, 0, s, at);
    setCorner(corners.data, i + CORNER_FLOATS, x2, y2, 0, 0, s, at);
    setCorner(corners.data, i + 2 * CORNER_FLOATS, p4, p5, 0, 0, s, at);
    return;
  }
  if (s[at] === ELLIPSE && needsCorners) {
    // Those of `band` in ui/shapes.ts, which makes rings. A GPU rounds corners, so only the same ones leave no seam
    const sides = circleSegments(Math.max(Math.abs(x2), Math.abs(y2)));
    let i = corners.add(sides * 3 * CORNER_FLOATS);
    for (let side = 0; side < sides; side++) {
      const from = Math.PI * 2 / sides * side, to = Math.PI * 2 / sides * (side + 1);
      setCorner(corners.data, i, x1, y1, 0, 0, s, at);
      setCorner(corners.data, i + CORNER_FLOATS, x1 + Math.cos(from) * x2, y1 + Math.sin(from) * y2, 0, 0, s, at);
      setCorner(corners.data, i + 2 * CORNER_FLOATS, x1 + Math.cos(to) * x2, y1 + Math.sin(to) * y2, 0, 0, s, at);
      i += 3 * CORNER_FLOATS;
    }
    return;
  }
  // The others are two triangles
  if (s[at] === ELLIPSE) {
    const rx = Math.abs(x2), ry = Math.abs(y2);
    const i = corners.add(6 * CORNER_FLOATS);
    setCorner(corners.data, i, x1, y1, -rx, -ry, s, at);
    setCorner(corners.data, i + CORNER_FLOATS, x1, y1, rx, -ry, s, at);
    setCorner(corners.data, i + 2 * CORNER_FLOATS, x1, y1, rx, ry, s, at);
    setCorner(corners.data, i + 3 * CORNER_FLOATS, x1, y1, -rx, -ry, s, at);
    setCorner(corners.data, i + 4 * CORNER_FLOATS, x1, y1, rx, ry, s, at);
    setCorner(corners.data, i + 5 * CORNER_FLOATS, x1, y1, -rx, ry, s, at);
    return;
  }
  // A line has half the thickness on each side
  const length = Math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2);
  if (length < 1e-8) return;
  const nx = -(y2 - y1) / length * p4 / 2;
  const ny = (x2 - x1) / length * p4 / 2;
  const i = corners.add(6 * CORNER_FLOATS);
  setCorner(corners.data, i, x1 + nx, y1 + ny, 0, 0, s, at);
  setCorner(corners.data, i + CORNER_FLOATS, x1 - nx, y1 - ny, 0, 0, s, at);
  setCorner(corners.data, i + 2 * CORNER_FLOATS, x2 - nx, y2 - ny, 0, 0, s, at);
  setCorner(corners.data, i + 3 * CORNER_FLOATS, x1 + nx, y1 + ny, 0, 0, s, at);
  setCorner(corners.data, i + 4 * CORNER_FLOATS, x2 - nx, y2 - ny, 0, 0, s, at);
  setCorner(corners.data, i + 5 * CORNER_FLOATS, x2 + nx, y2 + ny, 0, 0, s, at);
}

/** Write a corner of the shape at `at`, with its color. `rx` and `ry` lead to it from the middle of an ellipse. */
function setCorner(data: Float32Array, i: number, x: number, y: number, rx: number, ry: number, s: Float32Array, at: number): void {
  data[i] = x;
  data[i + 1] = y;
  data[i + 2] = s[at + 2];
  data[i + 3] = s[at + 3];
  data[i + 4] = s[at + 4];
  data[i + 5] = s[at + 5];
  data[i + 6] = rx;
  data[i + 7] = ry;
}

/** Column-major matrix from world units or viewport pixels to the screen, as `view_proj` in camera.rs makes it. */
export function viewMatrix(
  { x, y, zoom }: { x: number; y: number; zoom: number }, { width, height }: { width: number; height: number },
): Float32Array {
  const sx = 2 * zoom / width;
  const sy = -2 * zoom / height;
  return new Float32Array([sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, 1, 0, -x * sx - 1, 1 - y * sy, 0, 1]);
}

export type Lights = Pick<Lighting, "ambient" | "directionalLights" | "pointLights" | "spotLights">;
/** Numbers of `LightingUniform` in sprite.wgsl. */
export const LIGHTS_FLOATS = 4 + MAX_LIGHTS * 12;
/** A cone that holds every direction. */
const ALL_AROUND = [0, 0, -2, -1];

/** The lights that fit, as `to_uniform` in lighting.rs packs them. */
export function lightNumbers({ ambient, directionalLights, pointLights, spotLights }: Lights): Float32Array {
  const lights = [
    ...directionalLights.map((l) => [0, 0, 0, 1, l.r, l.g, l.b, l.intensity, Math.cos(l.angle), Math.sin(l.angle), 0, 0]),
    ...pointLights.map((l) => [l.x, l.y, l.radius, 0, l.r, l.g, l.b, l.intensity, ...ALL_AROUND]),
    ...spotLights.map((l) => {
      const spread = Math.max(l.spread, 0.01);
      const cone = spread < Math.PI ? [Math.cos(l.angle), Math.sin(l.angle), Math.cos(spread), Math.cos(spread * 0.75)] : ALL_AROUND;
      return [l.x, l.y, l.range, 0, l.r, l.g, l.b, l.intensity, ...cone];
    }),
  ].slice(0, MAX_LIGHTS);
  const numbers = new Float32Array(LIGHTS_FLOATS);
  numbers.set([ambient.r, ambient.g, ambient.b, 0, ...lights.flat()]);
  new Uint32Array(numbers.buffer)[3] = lights.length;
  return numbers;
}
