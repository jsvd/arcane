/**
 * The methods without probes. Each gives the light on every visible pixel, in the unit of the reference: 1 is
 * a flat floor straight below the torch. Light has one channel here. The engine has three.
 */
import { FLOOR, solidsOf, STOREY, THIN_WALL } from "./balcony.ts";
import type { Balcony } from "./balcony.ts";
import { normals, reliefLit } from "./relief.ts";
import { blocked, NORMALS } from "./trace.ts";
import { HEIGHT, texelAt, toPicture, WIDTH } from "./view.ts";
import type { Surfaces } from "./view.ts";

/** Radiant intensity of the torch: 80 above a floor it gives 1. */
export const TORCH = 80 * 80;
export const TORCH_RADIUS = 5;
/** Part of the light that every surface throws back. */
export const ALBEDO = 0.5;

export type Relief = "flat" | "normals" | "shadows";
/** Heights that the short shadow ray looks up. */
export const RELIEF_READS = 8;

export type Counts = { rays: number; reads: number };
export type Light = Readonly<{ light: Float32Array; counts: Counts }>;

/** Light that falls straight from a point onto a surface, without any shadow but that of the stones. */
export function directAt(surfaces: Surfaces, i: number, tx: number, ty: number, tz: number, relief: Relief, reads = RELIEF_READS): number {
  const { points, faces, stones } = surfaces;
  const [x, y] = [points[i * 3], points[i * 3 + 1]];
  const [dx, dy, dz] = [tx - x, ty - y, tz - points[i * 3 + 2]];
  const squared = dx * dx + dy * dy + dz * dz;
  let [nx, ny, nz]: readonly number[] = NORMALS[faces[i]];
  if (relief !== "flat" && stones[i]) {
    if (relief === "shadows" && !reliefLit(x, y, dx, dy, dz, reads)) return 0;
    const at = texelAt(x, y) * 3;
    [nx, ny, nz] = [normals[at], normals[at + 1], normals[at + 2]];
  }
  const facing = nx * dx + ny * dy + nz * dz;
  return facing <= 0 ? 0 : TORCH * facing / (squared * Math.sqrt(squared));
}

// ---- The engine as it is ----

/** What a game would set. It is fitted once, see `fitted.json`. */
export type EngineSettings = Readonly<{ radius: number; intensity: number; ambient: number; gi: number }>;

const smoothstep = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** The light of one point light at a pixel, as in sprite.wgsl and material.wgsl. `slope` is the normal map in the axes of the picture. */
export function enginePointLight(dx: number, dy: number, { radius, intensity }: EngineSettings, slope: readonly number[] = [0, 0, 1]): number {
  const facing = Math.max(slope[2] + (slope[0] * dx + slope[1] * dy) / Math.max(radius * 0.5, 0.001), 0);
  return smoothstep(radius, 0, Math.hypot(dx, dy)) * intensity * facing;
}

/** The current renderer: a point light at the pixel of the torch. It knows neither heights nor walls. */
export function engine(surfaces: Surfaces, { torch }: Balcony, settings: EngineSettings, relief: Relief, gi?: Float32Array): Light {
  const light = new Float32Array(WIDTH * HEIGHT);
  const at = toPicture(torch.x, torch.y, torch.z);
  const { pixels, points, stones } = surfaces;
  const counts = { rays: 0, reads: 0 };
  pixels.forEach((pixel, i) => {
    const [dx, dy] = [at.x - (pixel % WIDTH + 0.5), at.y - (Math.floor(pixel / WIDTH) + 0.5)];
    let slope: number[] | undefined;
    let lit = true;
    if (relief !== "flat" && stones[i]) {
      const [x, y] = [points[i * 3], points[i * 3 + 1]];
      const texel = texelAt(x, y) * 3;
      const [nx, ny, nz] = [normals[texel], normals[texel + 1], normals[texel + 2]];
      // Right and down in the picture of a floor
      slope = [(nx - ny) * Math.SQRT1_2, (nx + ny) * Math.SQRT1_2, nz];
      if (relief === "shadows") {
        counts.reads += RELIEF_READS;
        lit = reliefLit(x, y, torch.x - x, torch.y - y, torch.z - points[i * 3 + 2], RELIEF_READS);
      }
    }
    const base = Math.min(1, settings.ambient + (lit ? enginePointLight(dx, dy, settings, slope) : 0));
    light[pixel] = base * (1 + (gi ? gi[pixel] : 0));
  });
  return { light, counts };
}

// ---- One light per floor ----

/** Ambient light of the ground storey and of the upper one. */
export type Ambient = readonly [ground: number, upper: number];

/**
 * A simple approximation for each floor: 3D distance, and one test for each floor between the torch and the
 * pixel. Light passes where the line crosses that floor in an opening or past its edge. No ray is traced and
 * walls are ignored.
 */
export function floors(surfaces: Surfaces, { variant, torch }: Balcony, ambient: Ambient, relief: Relief = "shadows"): Light {
  const light = new Float32Array(WIDTH * HEIGHT);
  const { pixels, points, storeys } = surfaces;
  const slab = solidsOf(variant).find(({ id }) => id === "balcony")!;
  const { x0, y0, x1, y1 } = slab.area;
  const counts = { rays: 0, reads: 0 };
  pixels.forEach((pixel, i) => {
    let open = 1;
    if (!storeys[i] && torch.z > FLOOR) {
      const z = points[i * 3 + 2];
      const t = ((STOREY + FLOOR) / 2 - z) / (torch.z - z);
      const x = points[i * 3] + (torch.x - points[i * 3]) * t, y = points[i * 3 + 1] + (torch.y - points[i * 3 + 1]) * t;
      const over = x >= x0 && x < x1 && y >= y0 && y < y1;
      const inHole = slab.holes?.some((hole) => x >= hole.x0 && x < hole.x1 && y >= hole.y0 && y < hole.y1);
      open = over && !inHole ? 0 : 1;
      counts.reads++;
    }
    if (open && relief === "shadows" && surfaces.stones[i]) counts.reads += RELIEF_READS;
    light[pixel] = ambient[storeys[i]] + (open && directAt(surfaces, i, torch.x, torch.y, torch.z, relief));
  });
  return { light, counts };
}

/** Direct light with one shadow ray for each pixel against the boxes of the level, and the same ambient. */
export function shadowRays(surfaces: Surfaces, { torch }: Balcony, ambient: Ambient, relief: Relief = "shadows"): Light {
  const light = new Float32Array(WIDTH * HEIGHT);
  const { boxes, pixels, points, storeys, stones } = surfaces;
  const counts = { rays: 0, reads: 0 };
  pixels.forEach((pixel, i) => {
    let direct = directAt(surfaces, i, torch.x, torch.y, torch.z, relief);
    if (relief === "shadows" && stones[i]) counts.reads += RELIEF_READS;
    if (direct > 0) {
      counts.rays++;
      if (blocked(boxes, points[i * 3], points[i * 3 + 1], points[i * 3 + 2], torch.x, torch.y, torch.z)) direct = 0;
    }
    light[pixel] = ambient[storeys[i]] + direct;
  });
  return { light, counts };
}

/** 3D distance without any shadow of the level. It shows what the falloff alone is worth. */
export function unshadowed(surfaces: Surfaces, { torch }: Balcony, ambient: Ambient): Light {
  const light = new Float32Array(WIDTH * HEIGHT);
  surfaces.pixels.forEach((pixel, i) => {
    light[pixel] = ambient[surfaces.storeys[i]] + directAt(surfaces, i, torch.x, torch.y, torch.z, "shadows");
  });
  return { light, counts: { rays: 0, reads: 0 } };
}

export { THIN_WALL };
