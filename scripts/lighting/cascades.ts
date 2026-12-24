/**
 * Split Radiance Cascades (arXiv 2607.20384) for two stacked floors, as small as the question allows. Made from
 * a summary of the paper. docs/audits/lighting-elevation.md lists every departure.
 *
 * Rays start on visible surfaces. A ray that ends at distance t adds its light to the cascade whose interval holds
 * t, and "nothing in my interval" to every cascade below. Probes exist only where a visible surface needs one.
 */
import type { Balcony } from "./balcony.ts";
import { directAt, TORCH, TORCH_RADIUS } from "./methods.ts";
import type { Relief } from "./methods.ts";
import { aroundFace, noise, thrownBack } from "./reference.ts";
import { blocked, nearest, NORMALS } from "./trace.ts";
import { HEIGHT, WIDTH } from "./view.ts";
import type { Surfaces } from "./view.ts";

export type SplitSettings = Readonly<{
  /** Units between probes of the lowest cascade. Each one above doubles it. */
  spacing: number;
  /** 1 turns splitting off: all rays go to the nearest probes, whatever they hit. */
  cascades: number;
  /** Rays for each visible pixel. 1/4 is one for every 2 by 2 pixels, and 1/16 one for every 4 by 4. */
  rays: number;
  /** End of the first interval in probe spacings. Each interval above ends four times as far. */
  reach: number;
  /** One set of probes for each storey. Without it both heights share probes. */
  storeys: boolean;
  /** One set of probes for each direction that a surface looks to. */
  faces: boolean;
  /** Part of the sums that is kept from the frame before. */
  keep: number;
  /** Other rays in every frame. */
  reseed: boolean;
  /** "ray": direct light has a shadow ray, probes hold the bounce. "probes": rays also have to find the torch. */
  torch: "ray" | "probes";
}>;

/** Chosen on the layout `tuning`, before the scene was measured. The paper has a reach of about 1.6 and no `faces`. */
export const SPLIT: SplitSettings = {
  spacing: 16, cascades: 4, rays: 1, reach: 2.5, storeys: true, faces: true, keep: 0, reseed: false, torch: "ray",
};

/** Directions of the lowest cascade: 4 bands of equal height by 8 around. Each cascade above splits them in 4. */
const BANDS = 4;
const AROUND = 8;
export const DIRECTIONS = BANDS * AROUND;

/** For each face and direction, the part of the light on the face that comes from it. */
const FACING = NORMALS.map(([nx, ny, nz]) => {
  const parts = new Float64Array(DIRECTIONS);
  const fine = 32;
  for (let i = 0; i < DIRECTIONS * fine * fine; i++) {
    const dir = Math.floor(i / (fine * fine)), a = i % fine, b = Math.floor(i / fine) % fine;
    const z = -1 + (Math.floor(dir / AROUND) + (a + 0.5) / fine) * 2 / BANDS;
    const angle = (dir % AROUND + (b + 0.5) / fine) * 2 * Math.PI / AROUND;
    const r = Math.sqrt(1 - z * z);
    parts[dir] += Math.max(0, nx * r * Math.cos(angle) + ny * r * Math.sin(angle) + nz * z);
  }
  const sum = parts.reduce((x, y) => x + y);
  return parts.map((part) => part / sum);
});

export function directionOf(cascade: number, x: number, y: number, z: number): number {
  const bands = BANDS << cascade, around = AROUND << cascade;
  const band = Math.min(bands - 1, Math.floor((z + 1) / 2 * bands));
  const turn = Math.atan2(y, x) / (2 * Math.PI);
  return band * around + Math.min(around - 1, Math.floor((turn < 0 ? turn + 1 : turn) * around));
}

type Level = {
  spacing: number;
  directions: number;
  /** Index of the probe at a key. */
  index: Map<number, number>;
  keys: number[];
  /** Nearest probe of the cascade above. */
  above: number[];
  light: Float32Array;
  open: Float32Array;
  count: Float32Array;
};

/** Cell and group of a probe as one number. Cells may start at -8. */
const keyOf = (group: number, ix: number, iy: number) => (group * 1024 + iy + 8) * 1024 + ix + 8;

export type SplitCounts = {
  rays: number; probes: number[];
  /** Pixels without any probe that knows a direction of their face. */
  holes: number;
  /** Values that the merge and the last step read. */
  reads: number;
  bytes: number;
};

/** What comes back along a ray that hit at a point: light over pi. The default is one bounce of the torch. */
export type Shade = (x: number, y: number, z: number) => number;

export class SplitCascades {
  readonly settings: SplitSettings;
  private levels: Level[] = [];
  private frame = 0;

  constructor(settings: Partial<SplitSettings> = {}) {
    this.settings = { ...SPLIT, ...settings };
  }

  /** Light on every visible pixel. `pan` is how far the camera has moved, since the pattern of rays belongs to the screen. */
  render(surfaces: Surfaces, { torch }: Balcony, pan = 0, relief: Relief = "shadows", shade?: Shade): { light: Float32Array; bounce: Float32Array; counts: SplitCounts } {
    const { settings } = this;
    const { boxes, pixels, points, faces, storeys } = surfaces;
    const counts: SplitCounts = { rays: 0, probes: [], holes: 0, reads: 0, bytes: 0 };
    const before = this.levels;
    const groups = Uint8Array.from(pixels, (_, i) => (settings.storeys ? storeys[i] : 0) * 6 + (settings.faces ? faces[i] : 0));

    // 1. Probes, only next to visible surfaces: the nearest of the lowest cascade, then the nearest to that one, and so on.
    const levels: Level[] = Array.from({ length: settings.cascades }, (_, n) => ({
      spacing: settings.spacing * 2 ** n, directions: DIRECTIONS * 4 ** n, index: new Map(), keys: [], above: [],
      light: new Float32Array(), open: new Float32Array(), count: new Float32Array(),
    }));
    const probeAt = (n: number, group: number, x: number, y: number): number => {
      const level = levels[n];
      const ix = Math.floor(x / level.spacing), iy = Math.floor(y / level.spacing);
      const key = keyOf(group, ix, iy);
      const known = level.index.get(key);
      if (known !== undefined) return known;
      const probe = level.keys.push(key) - 1;
      level.index.set(key, probe);
      level.above[probe] = n + 1 < levels.length ? probeAt(n + 1, group, (ix + 0.5) * level.spacing, (iy + 0.5) * level.spacing) : -1;
      return probe;
    };
    const lowest = Int32Array.from(pixels, (_, i) => probeAt(0, groups[i], points[i * 3], points[i * 3 + 1]));
    levels.forEach((level, n) => {
      const size = level.keys.length * level.directions;
      level.light = new Float32Array(size);
      level.open = new Float32Array(size);
      level.count = new Float32Array(size);
      const old = settings.keep > 0 ? before[n] : undefined;
      if (old) {
        level.keys.forEach((key, probe) => {
          const from = old.index.get(key);
          if (from === undefined) return;
          for (const field of ["light", "open", "count"] as const) {
            const [now, then] = [level[field], old[field]];
            for (let d = 0; d < level.directions; d++) now[probe * level.directions + d] = then[from * level.directions + d] * settings.keep;
          }
        });
      }
    });

    // 2. Rays from the surfaces, split over the cascades by the distance of the hit.
    const ends = levels.map((_, n) => n + 1 === levels.length ? Infinity : settings.reach * settings.spacing * 4 ** n);
    const way = new Float64Array(3);
    const seed = settings.reseed ? this.frame : 0;
    const glow = TORCH / TORCH_RADIUS ** 2;
    pixels.forEach((pixel, i) => {
      const [x, y, z] = [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]];
      const px = pixel % WIDTH - pan, py = Math.floor(pixel / WIDTH);
      const [tileX, tileY] = [px >> 3, py >> 3];
      const place = interleave(px & 7, py & 7);
      if (settings.rays < 1 && place % (1 / settings.rays) !== 0) return;
      for (let k = 0; k < settings.rays; k++) {
        // Within a square of 8 by 8 pixels the rays are spread evenly
        const order = place + 64 * k;
        const u = (order * 0.7548776662466927 + noise(tileX, tileY, seed * 2)) % 1;
        const v = (order * 0.5698402909980532 + noise(tileX, tileY, seed * 2 + 1)) % 1;
        aroundFace(faces[i], u, v, way);
        const [dx, dy, dz] = way;
        let t = nearest(boxes, x, y, z, dx, dy, dz);
        counts.rays++;
        let light = 0;
        const ball = settings.torch === "probes" ? toBall(torch.x - x, torch.y - y, torch.z - z, dx, dy, dz) : Infinity;
        if (ball < t) {
          t = ball;
          light = glow;
        } else if (t < Infinity) {
          const [hx, hy, hz] = [x + dx * t, y + dy * t, z + dz * t];
          light = shade ? shade(hx, hy, hz) : thrownBack(surfaces, hx, hy, hz, torch.x, torch.y, torch.z);
          counts.rays++;
        }
        for (let n = 0, probe = lowest[i]; n < levels.length; n++) {
          const level = levels[n];
          const at = probe * level.directions + directionOf(n, dx, dy, dz);
          level.count[at]++;
          if (t <= ends[n]) {
            if (t < Infinity) level.light[at] += light;
            else level.open[at]++;
            break;
          }
          level.open[at]++;
          probe = level.above[probe];
        }
      }
    });

    // 3. Merge from the longest rays down. Only probes and directions that some ray reached count.
    let merged = new Float32Array();
    for (let n = levels.length - 1; n >= 0; n--) {
      const level = levels[n], upper = levels[n + 1];
      const now = new Float32Array(level.light.length);
      level.keys.forEach((key, probe) => {
        const near = upper ? this.around(upper, Math.floor(key / 1048576), ...centerOf(key, level.spacing)) : [];
        for (let d = 0; d < level.directions; d++) {
          const at = probe * level.directions + d;
          const count = level.count[at];
          if (count === 0) continue;
          const open = level.open[at] / count;
          let light = level.light[at] / count;
          if (upper && open > 0) {
            let sum = 0, known = 0;
            const around = AROUND << n, first = Math.floor(d / around) * 4 * around + d % around * 2;
            for (const child of [first, first + 1, first + 2 * around, first + 2 * around + 1]) {
              let value = 0, weight = 0;
              for (const { probe: other, weight: w } of near) {
                const from = other * upper.directions + child;
                counts.reads++;
                if (upper.count[from] === 0) continue;
                value += merged[from] * w;
                weight += w;
              }
              if (weight > 0) {
                sum += value / weight;
                known++;
              }
            }
            if (known) light += open * sum / known;
          }
          now[at] = light;
        }
      });
      merged = now;
    }

    // 4. Each pixel takes the probes around it, with the directions in front of its face.
    const [low] = levels;
    const values = new Float64Array(low.keys.length * 6), weights = new Float64Array(low.keys.length * 6);
    for (let probe = 0; probe < low.keys.length; probe++) {
      for (let d = 0; d < DIRECTIONS; d++) {
        const at = probe * DIRECTIONS + d;
        if (low.count[at] === 0) continue;
        for (let face = 0; face < 6; face++) {
          values[probe * 6 + face] += FACING[face][d] * merged[at];
          weights[probe * 6 + face] += FACING[face][d];
        }
      }
    }
    counts.reads += low.keys.length * DIRECTIONS;
    const light = new Float32Array(WIDTH * HEIGHT), bounce = new Float32Array(WIDTH * HEIGHT);
    pixels.forEach((pixel, i) => {
      const [x, y, z] = [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]];
      let value = 0, weight = 0;
      for (const { probe, weight: w } of this.around(low, groups[i], x, y)) {
        value += values[probe * 6 + faces[i]] * w;
        weight += weights[probe * 6 + faces[i]] * w;
      }
      if (weight > 0) bounce[pixel] = value / weight;
      else counts.holes++;
      let direct = settings.torch === "ray" ? directAt(surfaces, i, torch.x, torch.y, torch.z, relief) : 0;
      if (direct > 0) {
        counts.rays++;
        if (blocked(boxes, x, y, z, torch.x, torch.y, torch.z)) direct = 0;
      }
      light[pixel] = direct + bounce[pixel];
    });

    counts.probes = levels.map(({ keys }) => keys.length);
    // Sums as rgba32float with an integer count, merged light as rgba16float, and a half-full hash table of two integers
    counts.bytes = levels.reduce((sum, { keys, directions }) => sum + keys.length * (directions * (20 + 8) + 16), 0);
    this.levels = levels;
    this.frame++;
    return { light, bounce, counts };
  }

  /** The four probes around a point that exist, with their part. */
  private around(level: Level, group: number, x: number, y: number): { probe: number; weight: number }[] {
    const fx = x / level.spacing - 0.5, fy = y / level.spacing - 0.5;
    const ix = Math.floor(fx), iy = Math.floor(fy);
    const near = [];
    for (let k = 0; k < 4; k++) {
      const ox = k & 1, oy = k >> 1;
      const probe = level.index.get(keyOf(group, ix + ox, iy + oy));
      const weight = (ox ? fx - ix : 1 - fx + ix) * (oy ? fy - iy : 1 - fy + iy);
      if (probe !== undefined && weight > 0) near.push({ probe, weight });
    }
    return near;
  }
}

const centerOf = (key: number, spacing: number): [number, number] =>
  [(key % 1024 - 8 + 0.5) * spacing, (Math.floor(key / 1024) % 1024 - 8 + 0.5) * spacing];

/** The bits of two numbers up to 7, taken in turns. */
const interleave = (x: number, y: number) =>
  x & 1 | (y & 1) << 1 | (x & 2) << 1 | (y & 2) << 2 | (x & 4) << 2 | (y & 4) << 3;

/** Distance to the ball of the torch in this direction, or Infinity. */
function toBall(x: number, y: number, z: number, dx: number, dy: number, dz: number): number {
  const along = x * dx + y * dy + z * dz;
  const inside = TORCH_RADIUS ** 2 - (x * x + y * y + z * z - along * along);
  return along > 0 && inside >= 0 ? along - Math.sqrt(inside) : Infinity;
}

/** The same rays without any sharing between pixels. */
export function gather(surfaces: Surfaces, state: Balcony, rays: number, pan = 0): { light: Float32Array; counts: { rays: number } } {
  const { boxes, pixels, points, faces } = surfaces;
  const { torch } = state;
  const light = new Float32Array(WIDTH * HEIGHT);
  const way = new Float64Array(3);
  const counts = { rays: 0 };
  pixels.forEach((pixel, i) => {
    const [x, y, z] = [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]];
    let sum = 0;
    for (let k = 0; k < rays; k++) {
      const [px, py] = [pixel % WIDTH - pan, Math.floor(pixel / WIDTH)];
      aroundFace(faces[i], noise(px, py, k * 2), noise(px, py, k * 2 + 1), way);
      const t = nearest(boxes, x, y, z, way[0], way[1], way[2]);
      counts.rays++;
      if (t === Infinity) continue;
      counts.rays++;
      sum += thrownBack(surfaces, x + way[0] * t, y + way[1] * t, z + way[2] * t, torch.x, torch.y, torch.z);
    }
    let direct = directAt(surfaces, i, torch.x, torch.y, torch.z, "shadows");
    if (direct > 0) {
      counts.rays++;
      if (blocked(boxes, x, y, z, torch.x, torch.y, torch.z)) direct = 0;
    }
    light[pixel] = direct + sum / rays;
  });
  return { light, counts };
}
