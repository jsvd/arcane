/**
 * Turns a pass into draw calls: the order of the native renderer, and the numbers that its shaders read.
 * See sort_sprites_by_depth in sprite.rs and build_render_schedule in scene.rs. Nothing here needs a GPU.
 */
import { BLEND_SHIFT, FLIP_X, FLIP_Y, HAS_DEPTH, REPEAT, SHAPE_STRIDE, SPRITE_STRIDE, TRANSLUCENT } from "../host/layout.ts";
import type { Pass } from "../host/types.ts";

/** Draws that need no other pipeline or binding in between. `first` counts sprites or corners of the frame. */
export type Batch =
  | { kind: "sprites"; first: number; count: number; texture: number; repeat: boolean; shader: number; blend: number; cutout: boolean }
  | { kind: "shapes"; first: number; count: number };

/** Floats per sprite instance: position, size, UV corner, UV size, tint, rotation, origin and an unused depth. */
export const INSTANCE_FLOATS = 16;
/** Floats per corner of a shape: position and color. */
export const CORNER_FLOATS = 6;

/** Numbers for the GPU, in one array that grows and is used again. */
export class Floats {
  data = new Float32Array(1024);
  length = 0;

  push(...values: number[]): void {
    if (this.length + values.length > this.data.length) {
      const old = this.data;
      this.data = new Float32Array(old.length * 2);
      this.data.set(old);
    }
    this.data.set(values, this.length);
    this.length += values.length;
  }
}

/** Buffers of several draws, one after the other. Without masks, that of the pass itself. */
function join(buffers: Float32Array[]): Float32Array {
  if (buffers.length === 1) return buffers[0];
  const all = new Float32Array(buffers.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const buffer of buffers) {
    all.set(buffer, at);
    at += buffer.length;
  }
  return all;
}

/** Add a pass to the numbers of a frame, and return its draw calls in order. */
export function planPass(pass: Pass, instances: Floats, corners: Floats): Batch[] {
  const all = [pass, ...pass.masks.map(({ draws }) => draws)];
  const sprites = join(all.map((draws) => draws.sprites));
  const ints = new Int32Array(sprites.buffer, sprites.byteOffset, sprites.length);
  const shapes = join(all.map((draws) => draws.shapes));
  /** Masks do not limit anything here, but their draws keep the place that they have among others. */
  const masks = all.flatMap((draws, mask) => all.length === 1 ? [] : Array(draws.sprites.length / SPRITE_STRIDE).fill(mask));
  const maskOf = (at: number): number => masks[at / SPRITE_STRIDE] ?? 0;

  const blendOf = (at: number) => (ints[at + 17] >> BLEND_SHIFT) & 3;
  const hasDepth = (at: number) => (ints[at + 17] & HAS_DEPTH) !== 0;
  /** 0 without a depth, 1 for a cutout, 2 for a translucent sprite. */
  const phaseOf = (at: number) => !hasDepth(at) ? 0
    : ints[at + 17] & TRANSLUCENT || blendOf(at) || ints[at + 20] || sprites[at + 13] * sprites[at + 18] < 1 ? 2 : 1;

  // The top bit marks a kind of draw that only newer engines have
  const known = Array.from({ length: sprites.length / SPRITE_STRIDE }, (_, i) => i * SPRITE_STRIDE).filter((at) => ints[at + 17] >= 0);
  const order = known.sort((a, b) =>
    ints[a + 5] - ints[b + 5]
    || Number(hasDepth(a)) - Number(hasDepth(b))
    || (hasDepth(a) ? sprites[a + 19] - sprites[b + 19] : 0)
    || phaseOf(a) - phaseOf(b)
    || maskOf(a) - maskOf(b)
    || ints[a + 20] - ints[b + 20]
    || blendOf(a) - blendOf(b)
    || ints[a] - ints[b]
    || (ints[a + 17] & REPEAT) - (ints[b + 17] & REPEAT));
  // Array.sort is stable, so shapes of a mask stay behind those before it
  const shapeOrder = Array.from({ length: shapes.length / SHAPE_STRIDE }, (_, i) => i * SHAPE_STRIDE)
    .sort((a, b) => shapes[a + 1] - shapes[b + 1]);

  const batches: Batch[] = [];
  let shape = 0;
  /** Shapes come after the sprites of their layer and before those of the next. */
  const addShapes = (below: number) => {
    const first = corners.length / CORNER_FLOATS;
    while (shape < shapeOrder.length && shapes[shapeOrder[shape] + 1] < below) addShape(shapes, shapeOrder[shape++], corners);
    const count = corners.length / CORNER_FLOATS - first;
    if (count) batches.push({ kind: "shapes", first, count });
  };

  for (const at of order) {
    addShapes(ints[at + 5]);
    const texture = ints[at];
    const repeat = (ints[at + 17] & REPEAT) !== 0;
    const shader = ints[at + 20];
    const blend = shader ? 0 : blendOf(at); // A custom shader has no other blend mode
    const cutout = phaseOf(at) === 1;
    const last = batches.at(-1);
    if (last?.kind === "sprites" && last.texture === texture && last.repeat === repeat && last.shader === shader
      && last.blend === blend && last.cutout === cutout) last.count++;
    else batches.push({ kind: "sprites", first: instances.length / INSTANCE_FLOATS, count: 1, texture, repeat, shader, blend, cutout });
    addSprite(sprites, ints[at + 17], at, instances);
  }
  addShapes(Infinity);
  return batches;
}

function addSprite(s: Float32Array, flags: number, at: number, instances: Floats): void {
  const [u, v, w, h] = [s[at + 6], s[at + 7], s[at + 8], s[at + 9]];
  const flipX = flags & FLIP_X;
  const flipY = flags & FLIP_Y;
  instances.push(
    s[at + 1], s[at + 2], s[at + 3], s[at + 4],
    flipX ? u + w : u, flipY ? v + h : v, flipX ? -w : w, flipY ? -h : h,
    s[at + 10], s[at + 11], s[at + 12], s[at + 13] * s[at + 18],
    s[at + 14], s[at + 15], s[at + 16], 0, // The order takes care of the depth
  );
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
