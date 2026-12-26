/**
 * Turns a pass into draw calls: the order, masks and depths of the native renderer, and the numbers that its
 * shaders read. See scene.rs, sprite.rs and depth_stencil.rs. Nothing here needs a GPU.
 */
import {
  BLEND_SHIFT, FLIP_X, FLIP_Y, HAS_DEPTH, HAS_MESH, MATERIAL_SHIFT, MAX_LIGHTS, PLACE_STRIDE, REPEAT, SHAPE_STRIDE, SPRITE_STRIDE,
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

/** Draws that need no other pipeline or binding in between. `first` counts sprites, corners or SDF shapes of the frame. */
export type Batch = Place & { first: number; count: number }
  /** `mist` is that of the pass, whose picture is ready. */
  /** `place` is where the places of sprites in space begin. The others have none. */
  & ({ kind: "sprites"; place: number } & SpriteState | { kind: "shapes" } | { kind: "mist" }
    /** `shape` is the first of them. The others have the same key, which means the same shader. */
    | { kind: "sdf"; key: string; shape: SdfShape });

/**
 * Draws that share a depth-stencil attachment, if they have one. The stencil holds one mask at most, and one batch at
 * most shows shapes, because they are drawn into a layer before the step begins.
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
/** Floats per corner of a shape: position and color. */
export const CORNER_FLOATS = 6;

/** Numbers for the GPU, in one array that grows and is used again. */
export class Floats {
  data = new Float32Array(1024);
  length = 0;

  push(...values: number[]): void {
    this.append(values);
  }

  append(values: ArrayLike<number>): void {
    const length = this.length + values.length;
    if (length > this.data.length) {
      const old = this.data;
      this.data = new Float32Array(Math.max(old.length * 2, length));
      this.data.set(old);
    }
    this.data.set(values, this.length);
    this.length = length;
  }
}

/** What the shaders of a frame read. */
export class FrameNumbers {
  instances = new Floats();
  corners = new Floats();
  sdf = new Floats();
  /** x and y of each vertex of the deformed meshes, and the colors of vertices. */
  vertices = new Floats();
  places = new Floats();

  clear(): void {
    for (const floats of [this.instances, this.corners, this.sdf, this.vertices, this.places]) floats.length = 0;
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

  const steps: (Step & { mask: number; hasShapes: boolean })[] = [];
  let before: Item | undefined;
  for (const item of items) {
    let step = steps.at(-1);
    const isShape = item.kind === "shapes";
    const isNextShape = isShape && before?.kind === "shapes" && before.mask === item.mask;
    // A step has room for one mask, wherever in it the mask is first used, and for one layer of shapes
    if (!step || (item.mask && step.mask && item.mask !== step.mask) || (isShape && step.hasShapes && !isNextShape)) {
      steps.push(step = { attached, fresh: !step, batches: [], mask: 0, hasShapes: false });
    }
    step.mask ||= item.mask;
    step.hasShapes ||= isShape;
    before = item;
    addDraw(step.batches, item, places[item.mask], numbers, lightsSpace);
  }
  for (const step of steps) step.batches.unshift(...planMask(masks, step.mask, places, numbers));
  return steps;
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

/** A sprite or shape of a pass: where it is in its buffer, and what orders it. */
type Item = {
  kind: Batch["kind"]; data: Float32Array; ints: Int32Array; at: number; layer: number;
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
    for (let at = 0; at < draws.shapes.length; at += SHAPE_STRIDE) {
      shapes.push({ kind: "shapes", data: draws.shapes, ints, at, layer: draws.shapes[at + 1], mask, depth: 0 });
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
function addDraw(batches: Batch[], item: Item, place: Place, { instances, corners, sdf, places }: FrameNumbers, lightsSpace = false): void {
  const { space, stencil, reference } = place;
  const last = batches.at(-1);
  const follows = last?.kind === item.kind && last.space === space && last.stencil === stencil && last.reference === reference;
  if (item.kind === "mist") {
    batches.push({ kind: "mist", ...place, first: 0, count: 1 });
    return;
  }
  if (item.kind === "shapes") {
    const first = corners.length / CORNER_FLOATS;
    addShape(item.data, item.at, corners);
    const count = corners.length / CORNER_FLOATS - first;
    if (follows) last.count += count;
    else if (count) batches.push({ kind: "shapes", ...place, first, count });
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
  const [u, v, w, h] = state!.mesh ? [0, 0, 1, 1] : [s[at + 6], s[at + 7], s[at + 8], s[at + 9]];
  const flipX = flags & FLIP_X;
  const flipY = flags & FLIP_Y;
  instances.push(
    s[at + 1], s[at + 2], s[at + 3], s[at + 4],
    flipX ? u + w : u, flipY ? v + h : v, flipX ? -w : w, flipY ? -h : h,
    s[at + 10], s[at + 11], s[at + 12], s[at + 13] * s[at + 18],
    s[at + 14], s[at + 15], s[at + 16], depth,
  );
}

function addPlace(place: Float32Array, places: Floats): void {
  const [x0, y0, bottom, x1, y1, top] = place.subarray(2);
  // An integer among the floats
  const upright = new Int32Array(place.buffer, place.byteOffset + 4, 1)[0];
  places.push(x0, y0, bottom, upright, x1, y1, top, 0);
}

const LINE = 1;

function addShape(s: Float32Array, at: number, corners: Floats): void {
  const [r, g, b, a, x1, y1, x2, y2, p4, p5] = s.subarray(at + 2, at + SHAPE_STRIDE);
  const corner = (x: number, y: number) => corners.push(x, y, r, g, b, a);
  if (s[at] !== LINE) {
    corner(x1, y1);
    corner(x2, y2);
    corner(p4, p5);
    return;
  }
  // A line is a quad, half the thickness to each side
  const length = Math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2);
  if (length < 1e-8) return;
  const nx = -(y2 - y1) / length * p4 / 2;
  const ny = (x2 - x1) / length * p4 / 2;
  corner(x1 + nx, y1 + ny);
  corner(x1 - nx, y1 - ny);
  corner(x2 - nx, y2 - ny);
  corner(x1 + nx, y1 + ny);
  corner(x2 - nx, y2 - ny);
  corner(x2 + nx, y2 + ny);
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
