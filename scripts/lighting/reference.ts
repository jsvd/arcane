/** Brute force: many rays for each pixel, one bounce. The torch is a small ball and not a point. */
import type { Balcony } from "./balcony.ts";
import { ALBEDO, directAt, TORCH, TORCH_RADIUS } from "./methods.ts";
import { blocked, hit, nearest, NORMALS } from "./trace.ts";
import { HEIGHT, LIFT, WIDTH } from "./view.ts";
import type { Surfaces } from "./view.ts";

/** A random number from 0 to 1 for whole numbers. The same in every frame, so that differences between frames are not noise. */
export function noise(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15 | 0, 0xc2b2ae35);
  h = Math.imul(h ^ h >>> 15, 0x2c1b3c6d) ^ Math.imul(c + 0x165667b1 | 0, 0x27d4eb2f);
  h = Math.imul(h ^ h >>> 13, 0x297a2d39);
  return ((h ^ h >>> 16) >>> 0) / 2 ** 32;
}

/** A direction around a face, more often close to its normal. The mean over them is the light on the face, over pi. */
export function aroundFace(face: number, u: number, v: number, out: Float64Array): void {
  const r = Math.sqrt(u), angle = 2 * Math.PI * v;
  const a = r * Math.cos(angle), b = r * Math.sin(angle), up = Math.sqrt(1 - u);
  const axis = face >> 1, sign = face & 1 ? -1 : 1;
  out[axis] = up * sign;
  out[(axis + 1) % 3] = a;
  out[(axis + 2) % 3] = b;
}

/** Light that leaves the hit of the last `nearest`, over pi, for a torch at a point. Zero in its shadow. */
export function thrownBack(surfaces: Surfaces, x: number, y: number, z: number, tx: number, ty: number, tz: number): number {
  // No arrays are taken apart in here, because that costs more than the ray.
  const normal = NORMALS[hit.face];
  const nx = normal[0], ny = normal[1], nz = normal[2];
  const px = x + nx * LIFT, py = y + ny * LIFT, pz = z + nz * LIFT;
  const dx = tx - px, dy = ty - py, dz = tz - pz;
  const facing = dx * nx + dy * ny + dz * nz;
  if (facing <= 0 || blocked(surfaces.boxes, px, py, pz, tx, ty, tz)) return 0;
  const squared = dx * dx + dy * dy + dz * dz;
  return ALBEDO * TORCH * facing / (squared * Math.sqrt(squared));
}

export type Reference = Readonly<{ direct: Float32Array; bounce: Float32Array }>;

export function reference(surfaces: Surfaces, { torch }: Balcony, samples: number, seed = 0): Reference {
  const { boxes, pixels, points, faces } = surfaces;
  const direct = new Float32Array(WIDTH * HEIGHT), bounce = new Float32Array(WIDTH * HEIGHT);
  const way = new Float64Array(3);
  const side = Math.floor(Math.sqrt(samples)), lights = 16;
  // Points on the ball, spread evenly
  const ball = Array.from({ length: 256 }, (_, i) => {
    const z = 1 - (i + 0.5) / 128, r = Math.sqrt(1 - z * z), angle = i * 2.399963229728653;
    return [torch.x + TORCH_RADIUS * r * Math.cos(angle), torch.y + TORCH_RADIUS * r * Math.sin(angle), torch.z + TORCH_RADIUS * z];
  });
  pixels.forEach((pixel, i) => {
    const [x, y, z] = [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]];
    let sum = 0;
    for (let k = 0; k < lights; k++) {
      const [tx, ty, tz] = ball[k * 16 + Math.floor(noise(pixel, k, seed) * 16)];
      if (!blocked(boxes, x, y, z, tx, ty, tz)) sum += directAt(surfaces, i, tx, ty, tz, "shadows", 0);
    }
    direct[pixel] = sum / lights;
    sum = 0;
    for (let k = 0; k < side * side; k++) {
      const u = (k % side + noise(pixel, k * 3 + 1000, seed)) / side, v = (Math.floor(k / side) + noise(pixel, k * 3 + 1001, seed)) / side;
      aroundFace(faces[i], u, v, way);
      const t = nearest(boxes, x, y, z, way[0], way[1], way[2]);
      if (t === Infinity) continue;
      const to = ball[Math.floor(noise(pixel, k * 3 + 1002, seed) * 256)];
      sum += thrownBack(surfaces, x + way[0] * t, y + way[1] * t, z + way[2] * t, to[0], to[1], to[2]);
    }
    bounce[pixel] = sum / (side * side);
  });
  return { direct, bounce };
}
