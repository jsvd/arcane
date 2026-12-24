/** core/src/renderer/shaders/radiance.wgsl in TypeScript, at zoom 1 with the camera at the corner of the picture. */
import { FLOOR, solidsOf, STOREY } from "./balcony.ts";
import type { Balcony } from "./balcony.ts";
import type { EngineSettings } from "./methods.ts";
import { HEIGHT, toPicture, WIDTH } from "./view.ts";

export type Rect = Readonly<{ x: number; y: number; width: number; height: number }>;
export type FlatScene = Readonly<{ width: number; height: number; light: Readonly<{ x: number; y: number; radius: number; intensity: number }>; occluders: readonly Rect[]; gi: number }>;

export const GI = { spacing: 8, rays: 4, interval: 4, cascades: 4 };

/** The light texture, and how many texels the rays read. */
export function flatCascades({ width, height, light, occluders, gi }: FlatScene): { light: Float32Array; reads: number; bytes: number } {
  const emission = new Float32Array(width * height);
  const solid = new Uint8Array(width * height);
  const span = (from: number, to: number, max: number) =>
    [Math.min(max, Math.max(0, Math.ceil(from - 0.5))), Math.min(max, Math.max(0, Math.ceil(to - 0.5)))];
  const fill = (x: number, y: number, w: number, h: number, paint: (px: number, py: number) => void) => {
    const [x0, x1] = span(x, x + w, width), [y0, y1] = span(y, y + h, height);
    for (let py = y0; py < y1; py++) for (let px = x0; px < x1; px++) paint(px, py);
  };
  const disc = Math.max(light.radius * 0.1, 2);
  fill(light.x - disc, light.y - disc, disc * 2, disc * 2, (px, py) => {
    if ((px + 0.5 - light.x) ** 2 + (py + 0.5 - light.y) ** 2 <= disc * disc) emission[py * width + px] += light.intensity;
  });
  for (const { x, y, width: w, height: h } of occluders) fill(x, y, w, h, (px, py) => { solid[py * width + px] = 1; });

  const start = (cascade: number) => Math.round(GI.interval * (4 ** cascade - 1) / 3);
  const level = (c: number) => {
    const spacing = GI.spacing * 2 ** c, side = Math.ceil(Math.sqrt(GI.rays)) * 2 ** c;
    return { spacing, side, rays: GI.rays * 4 ** c, across: Math.ceil(width / spacing), down: Math.ceil(height / spacing) };
  };
  let reads = 0, texels = 0;
  type Merged = { color: Float32Array; open: Float32Array };
  let upper: Merged | undefined;
  for (let c = GI.cascades - 1; c >= 0; c--) {
    const { spacing, rays, across, down } = level(c);
    const color = new Float32Array(across * down * rays), open = new Float32Array(across * down * rays);
    texels = Math.max(texels, across * down * rays);
    const above = level(c + 1);
    for (let p = 0; p < across * down; p++) {
      const [x, y] = [(p % across + 0.5) * spacing, (Math.floor(p / across) + 0.5) * spacing];
      for (let ray = 0; ray < rays; ray++) {
        const angle = (ray + 0.5) / rays * 2 * Math.PI;
        const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
        let sum = 0, seen = 1;
        for (let t = start(c) + 0.5; t < start(c + 1); t++) {
          const px = Math.floor(x + dx * t), py = Math.floor(y + dy * t);
          if (px < 0 || py < 0 || px >= width || py >= height) break;
          reads++;
          sum += emission[py * width + px];
          if (solid[py * width + px]) { seen = 0; break; }
        }
        if (seen && upper) {
          const fx = Math.max(x / above.spacing - 0.5, 0), fy = Math.max(y / above.spacing - 0.5, 0);
          const ux = Math.floor(fx), uy = Math.floor(fy);
          let light = 0, clear = 0;
          for (let k = 0; k < 4; k++) {
            const ox = k & 1, oy = k >> 1;
            const weight = (ox ? fx - ux : 1 - fx + ux) * (oy ? fy - uy : 1 - fy + uy);
            const probe = Math.min(uy + oy, above.down - 1) * above.across + Math.min(ux + ox, above.across - 1);
            for (let r = 0; r < 4; r++) {
              light += upper.color[probe * above.rays + ray * 4 + r] / 4 * weight;
              clear += upper.open[probe * above.rays + ray * 4 + r] / 4 * weight;
            }
          }
          sum += light;
          seen = clear;
        }
        color[p * rays + ray] = sum;
        open[p * rays + ray] = seen;
      }
    }
    upper = { color, open };
  }

  const { spacing, rays, across, down } = level(0);
  const probes = Float32Array.from({ length: across * down }, (_, p) =>
    upper!.color.subarray(p * rays, (p + 1) * rays).reduce((a, b) => a + b) / rays);
  const out = new Float32Array(width * height);
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const fx = Math.max((px + 0.5) / spacing - 0.5, 0), fy = Math.max((py + 0.5) / spacing - 0.5, 0);
      const ux = Math.floor(fx), uy = Math.floor(fy);
      const [vx, vy] = [Math.min(ux + 1, across - 1), Math.min(uy + 1, down - 1)];
      const top = probes[uy * across + ux] * (1 - fx + ux) + probes[uy * across + vx] * (fx - ux);
      const bottom = probes[vy * across + ux] * (1 - fx + ux) + probes[vy * across + vx] * (fx - ux);
      out[py * width + px] = Math.min(1, Math.max(0, (top * (1 - fy + uy) + bottom * (fy - uy)) * gi));
    }
  }
  // Scene as rgba32float, three cascade textures and the light as rgba16float
  return { light: out, reads, bytes: width * height * (16 + 8) + texels * 8 * 3 };
}

/** A line in the picture as rectangles, since occluders cannot be turned. */
function stairs(from: { x: number; y: number }, to: { x: number; y: number }): Rect[] {
  const count = Math.ceil(Math.abs(to.x - from.x) / 4);
  return Array.from({ length: count }, (_, i) => {
    const [x, y] = [from.x + (to.x - from.x) * i / count, from.y + (to.y - from.y) * i / count];
    return { x, y: y - 1, width: 4, height: 3 };
  });
}

/** The balcony as well as occluders can describe it: its front edge, and the thin wall at its foot. */
export function occludersOf({ variant }: Balcony): Rect[] {
  const slab = solidsOf(variant).find(({ id }) => id === "balcony")!.area;
  const z = (FLOOR + STOREY) / 2;
  const wall = solidsOf(variant).find(({ id }) => id === "thin-wall")?.area;
  return [
    ...stairs(toPicture(slab.x0, slab.y1, z), toPicture(slab.x1, slab.y1, z)),
    ...wall ? stairs(toPicture(wall.x0, wall.y1, 0), toPicture(wall.x1, wall.y1, 0)) : [],
  ];
}

/** `pan` is how far the camera has moved to the right. The probes stay with the screen, so they move over the scene. */
export function engineGi(state: Balcony, { radius, intensity, gi }: EngineSettings, pan = 0): { light: Float32Array; reads: number; bytes: number } {
  const torch = toPicture(state.torch.x, state.torch.y, state.torch.z);
  const result = flatCascades({
    width: WIDTH, height: HEIGHT, gi, light: { x: torch.x - pan, y: torch.y, radius, intensity },
    occluders: occludersOf(state).map((rect) => ({ ...rect, x: rect.x - pan })),
  });
  if (!pan) return result;
  const light = result.light.map((_, i) => result.light[i - i % WIDTH + Math.max(0, i % WIDTH - pan)]);
  return { ...result, light };
}
