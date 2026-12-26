/**
 * Looks at solids and paints what it sees. `sculpt()` makes the sheets of a game with it. A script that needs a light of
 * its own can call `paint` itself, as the rooms of demos/museum-cat do.
 *
 * Only operations that are exact on every computer are used here, so that a picture has the same bytes everywhere.
 */
import { cos, sin } from "../sim/trig.ts";
import { createImage } from "./image.ts";
import type { Image } from "./image.ts";
import { len } from "./solids.ts";
import type { Color, Part, Vec } from "./solids.ts";

/**
 * From where a figure is seen. `side`: +x is to the right and +z up. `above`: +x is to the right and +y down. `slanted`:
 * stacked floors, +x to the lower right and +y to the lower left, with the view of the game. `tile` is how many pixels
 * wide 64 units are.
 */
export type View =
  | Readonly<{ from: "side" | "above"; tile: number }>
  | Readonly<{ from: "slanted"; tileW: number; tileH: number; tileZ: number }>;

const unit = ([x, y, z]: Vec): Vec => { const l = len(x, y, z); return [x / l, y / l, z / l]; };
const cross = ([a, b, c]: Vec, [x, y, z]: Vec): Vec => [b * z - c * y, c * x - a * z, a * y - b * x];
const dot = ([a, b, c]: Vec, [x, y, z]: Vec): number => a * x + b * y + c * z;

export type Camera = Readonly<{
  /** Directions of space in the picture. Things that are moved toward the viewer stay at their pixel. */
  right: Vec; up: Vec; viewer: Vec;
  /** The pixel where a place is seen. (0, 0, 0) is at 0, 0. */
  project: (at: Vec) => readonly [x: number, y: number];
  /** A place that is seen at this pixel. */
  place: (x: number, y: number) => Vec;
  /** Pixels for one unit across. */
  scale: number;
}>;

export function cameraOf(view: View): Camera {
  if (view.from !== "slanted") {
    const scale = view.tile / 64;
    return view.from === "side"
      ? { right: [1, 0, 0], up: [0, 0, 1], viewer: [0, 1, 0], scale, project: ([x, , z]) => [x * scale, -z * scale], place: (x, y) => [x / scale, 0, -y / scale] }
      : { right: [1, 0, 0], up: [0, -1, 0], viewer: [0, 0, 1], scale, project: ([x, y]) => [x * scale, y * scale], place: (x, y) => [x / scale, y / scale, 0] };
  }
  const w = view.tileW / 128, h = view.tileH / 128, high = view.tileZ / 64;
  const viewer = unit([1, 1, view.tileH / view.tileZ]), right = unit([1, -1, 0]);
  return {
    right, viewer, up: cross(right, viewer), scale: w * Math.SQRT2,
    project: ([x, y, z]) => [(x - y) * w, (x + y) * h - z * high],
    place: (px, py) => [(px / w + py / h) / 2, (py / h - px / w) / 2, 0],
  };
}

// --- Amounts of light. The same curves as everywhere, with roots that do not depend on the computer ---

/** The root of `n`, by Newton's method. */
function root(value: number, n: number): number {
  let x = 1;
  for (let i = 0; i < 80; i++) {
    let power = 1;
    for (let k = 1; k < n; k++) power *= x;
    x -= (x - value / power) / n;
  }
  return x;
}

/** How much light each value of a color is. */
const LIGHT = Float64Array.from({ length: 256 }, (_, i) => {
  const s = i / 255;
  if (s <= 0.04045) return s / 12.92;
  const v = (s + 0.055) / 1.055, fifth = root(v, 5);
  return v * v * fifth * fifth;
});
export const toLight = (value: number): number => LIGHT[Math.max(0, Math.min(255, Math.round(value)))];
/** The highest value that is not brighter. A little more light, because sums of a color are not exactly that color. */
function toValue(light: number): number {
  const most = light * 1.000001;
  let low = 0, high = 256;
  while (high - low > 1) { const middle = (low + high) >> 1; if (LIGHT[middle] <= most) low = middle; else high = middle; }
  return low;
}

/** What a ray meets: a part, and the place. */
export type Seen = Readonly<{ part: Part; far: number; x: number; y: number; z: number }>;
export type Surface = Readonly<{
  x: number; y: number; z: number;
  /** Where it faces. */
  n: Vec;
  part: Part;
  /** Its paint, as amounts of light. */
  color: Vec;
  /** 1 where nothing is near, less in corners. */
  open: number;
  /** How much light comes from a direction, 0 in the shadow. `soft` is how sharp its edge is: 4 a cloud, 30 a lamp. */
  shadow: (to: Vec, far: number, soft: number) => number;
  /** What one sees from here in a direction. */
  look: (to: Vec, far: number) => Seen | null;
}>;
/** What a surface looks like, as amounts of red, green and blue light. */
export type Light = (surface: Surface) => Vec;

const KEY = unit([-0.1, 0.62, 1]);
const RIM = unit([-0.6, -1, 0.5]);
const KEY_WIDTH = 60;

/** A light that stands beside the viewer: from the upper left, with a cool sky, a warm floor and a bright edge behind. */
export function studio(camera: Camera): Light {
  // Chosen for the usual view of stacked floors, and at the same side of the viewer in every other
  const home = cameraOf({ from: "slanted", tileW: 64, tileH: 32, tileZ: 40 });
  const same = camera.up[0] === home.up[0] && camera.viewer[2] === home.viewer[2];
  const turned = (v: Vec): Vec => {
    if (same) return v;
    const [r, u, t] = [dot(v, home.right), dot(v, home.up), dot(v, home.viewer)];
    return unit([0, 1, 2].map((i) => camera.right[i] * r + camera.up[i] * u + camera.viewer[i] * t) as unknown as Vec);
  };
  const key = turned(KEY), rim = turned(RIM), half = unit([key[0] + camera.viewer[0], key[1] + camera.viewer[1], key[2] + camera.viewer[2]]);
  return ({ n, part, color, open, shadow }) => {
    const facing = Math.max(0, dot(n, key));
    const lit = facing > 0 ? facing * (0.35 + 0.65 * shadow(key, KEY_WIDTH, 7)) : 0;
    const sky = 0.5 + 0.5 * n[2];
    const edge = Math.max(0, dot(n, rim)), back = edge * edge;
    const glow = part.glow ?? 0;
    let gloss = 0;
    if (part.shine) {
      // To the power of 42
      const p = Math.max(0, dot(n, half)), p2 = p * p, p4 = p2 * p2, p8 = p4 * p4, p16 = p8 * p8;
      gloss = part.shine * p16 * p16 * p8 * p2;
    }
    const by = (amount: number, i: number): number => color[i] * (amount * (1 - glow) + 1.25 * glow) + gloss;
    return [
      by(0.82 * lit + open * (0.27 * sky + 0.13 * (1 - sky)) + 0.35 * back, 0),
      by(0.79 * lit + open * (0.29 * sky + 0.1 * (1 - sky)) + 0.38 * back, 1),
      by(0.74 * lit + open * (0.36 * sky + 0.08 * (1 - sky)) + 0.5 * back, 2),
    ];
  };
}

/** For a game that lights its sprites itself: the paint, and only corners are darker. */
export const plain: Light = ({ color: [r, g, b], open }) => { const k = 0.6 + 0.4 * open; return [r * k, g * k, b * k]; };

/** A line around everything. `width` is in pixels, by default 1. With hard edges it is always 1. */
export type Outline = Readonly<{ color: Color; width?: number }>;

export type Shot = Readonly<{
  parts: readonly Part[];
  /** Not seen, but they cast shadows. */
  ghosts?: readonly Part[];
  camera: Camera;
  /** Which way the parts are turned around the upright axis, in radians. */
  turn?: number;
  /** The part of the picture to paint, in pixels, with the origin of space at 0, 0. */
  frame: Readonly<{ x: number; y: number; w: number; h: number }>;
  /** Default: `studio`. */
  light?: Light;
  /** Hard pixels are there or not, and have few shades. Smooth ones are mixed at the edges. */
  edges?: "smooth" | "hard";
  outline?: Outline;
  /** Also paint where surfaces face, and what shines by itself. */
  maps?: boolean;
  /** Nothing is higher than this. Saves time in a room with large walls. */
  top?: number;
}>;
/** `normal` and `glow` only if the shot asks for `maps`, and `glow` only if something glows. */
export type Painted = Readonly<{ color: Image; normal?: Image; glow?: Image }>;

/** A pixel is looked at in 3 x 3 places if its edges are hard, the middle first. */
const NINE = [[0.5, 0.5], [0.5, 1 / 6], [1 / 6, 0.5], [5 / 6, 0.5], [0.5, 5 / 6], [1 / 6, 1 / 6], [5 / 6, 1 / 6], [1 / 6, 5 / 6], [5 / 6, 5 / 6]] as const;
/** And in these places more if they are smooth and something changes there. */
const FOUR = [[0.125, 0.375], [0.375, 0.875], [0.625, 0.125], [0.875, 0.625]] as const;
/** Shades between black and white for hard pixels, evenly apart for the eye. */
const SHADES = 5;

/** Numbers of a sample: color, alpha, where it faces, and its glow. */
const SIZE = 10;
const NOTHING: readonly number[] = new Array<number>(SIZE).fill(0);

export function paint({ parts, ghosts = [], camera, turn = 0, frame, light = studio(camera), edges = "smooth", outline, maps = false, top }: Shot): Painted {
  const cosine = cos(turn), sine = sin(turn);
  // The parts stay, and the rest of the world is turned the other way
  const turned = ([x, y, z]: Vec): Vec => [x * cosine + y * sine, -x * sine + y * cosine, z];
  const back = ([x, y, z]: Vec): Vec => [x * cosine - y * sine, x * sine + y * cosine, z];
  const [vx, vy, vz] = turned(camera.viewer);
  const { x: left, y: upper, w, h } = frame;
  const all = [...parts, ...ghosts];
  const line = outline ? (outline.width ?? 1) / camera.scale : 0;
  const lineColor: Vec = outline ? [toLight(outline.color[0]), toLight(outline.color[1]), toLight(outline.color[2])] : [0, 0, 0];
  let hit = 0;

  /** Distance to the nearest part, and `hit` is which one. A good first `guess` saves looking at the others. */
  const near = (list: readonly Part[], x: number, y: number, z: number, guess: number): number => {
    let best = list[guess].solid.d(x, y, z);
    hit = guess;
    for (let i = 0; i < list.length; i++) {
      if (i === guess) continue;
      const { c, r, d } = list[i].solid;
      const dx = x - c[0], dy = y - c[1], dz = z - c[2];
      const reach = Math.max(0, best + r);
      if (dx * dx + dy * dy + dz * dz > reach * reach) continue;
      const e = d(x, y, z);
      if (e < best) { best = e; hit = i; }
    }
    return best;
  };
  /** Of a list, only what a ray can come near to, and where along it that is. Most rays meet very little. */
  let enter = 0, leave = 0;
  const onRay = (list: readonly Part[], x: number, y: number, z: number, ux: number, uy: number, uz: number, margin: number, from: number): number[] => {
    const found: number[] = [];
    enter = Infinity; leave = -Infinity;
    for (let i = 0; i < list.length; i++) {
      const { c, r } = list[i].solid;
      const dx = c[0] - x, dy = c[1] - y, dz = c[2] - z;
      const along = dx * ux + dy * uy + dz * uz, reach = r + margin;
      const aside = dx * dx + dy * dy + dz * dz - along * along;
      if (aside > reach * reach) continue;
      const half = Math.sqrt(reach * reach - aside);
      if (along + half < from) continue;
      enter = Math.min(enter, along - half); leave = Math.max(leave, along + half);
      found.push(i);
    }
    return found;
  };
  /** As `near`, for the parts that `onRay` found. */
  const nearOf = (list: readonly Part[], found: readonly number[], x: number, y: number, z: number): number => {
    let best = Infinity;
    const guess = found.includes(hit) ? hit : -1;
    if (guess >= 0) best = list[guess].solid.d(x, y, z);
    for (let k = 0; k < found.length; k++) {
      if (found[k] === guess) continue;
      const { c, r, d } = list[found[k]].solid;
      const dx = x - c[0], dy = y - c[1], dz = z - c[2];
      const reach = Math.max(0, best + r);
      if (dx * dx + dy * dy + dz * dz > reach * reach) continue;
      const e = d(x, y, z);
      if (e < best) { best = e; hit = found[k]; }
    }
    return best;
  };
  const shadowFrom = (x: number, y: number, z: number, [ux, uy, uz]: Vec, far: number, soft: number): number => {
    const found = onRay(all, x, y, z, ux, uy, uz, 8, 0);
    if (found.length === 0) return 1;
    const end = Math.min(far, leave);
    let seen = 1;
    for (let t = Math.max(1.2, enter); t < end;) {
      const d = nearOf(all, found, x + ux * t, y + uy * t, z + uz * t);
      if (d < 0.02) return 0;
      seen = Math.min(seen, (soft * d) / t);
      t += Math.max(0.8, Math.min(d, 24));
    }
    return seen;
  };
  const lookFrom = (x: number, y: number, z: number, index: number, [ux, uy, uz]: Vec, end: number): Seen | null => {
    let far = 2;
    for (let i = 0; i < 60 && far < end; i++) {
      const at = { x: x + ux * far, y: y + uy * far, z: z + uz * far };
      const d = near(all, at.x, at.y, at.z, index);
      if (d < 0.1) return { part: all[hit], far, ...at };
      far += Math.max(0.6, d);
    }
    return null;
  };

  /** Looks through a pixel. True if it sees a part: `hit`, at these places. `closest` is how near it came to one. */
  let hx = 0, hy = 0, hz = 0, closest = Infinity;
  const trace = (px: number, py: number): boolean => {
    const [ox, oy, oz] = turned(camera.place(px, py));
    closest = Infinity;
    const from = top === undefined ? -Infinity : (oz - top) / vz;
    const found = onRay(parts, ox, oy, oz, -vx, -vy, -vz, line + 0.5, from);
    if (found.length === 0) return false;
    let t = Math.max(from, enter);
    let x = ox - vx * t, y = oy - vy * t, z = oz - vz * t;
    for (let i = 0; i < 160 && t < leave; i++) {
      const d = nearOf(parts, found, x, y, z);
      if (d < 0.04) { hx = x; hy = y; hz = z; return true; }
      closest = Math.min(closest, d);
      const s = Math.max(0.05, d * 0.92);
      t += s;
      x -= vx * s; y -= vy * s; z -= vz * s;
    }
    return false;
  };
  /** The color, the direction and the glow of what `trace` found. */
  const surface = (x: number, y: number, z: number, index: number): readonly number[] => {
    const one = parts[index];
    const { d } = one.solid;
    const e = 0.25;
    const a = d(x + e, y - e, z - e), b = d(x - e, y - e, z + e), c = d(x - e, y + e, z - e), f = d(x + e, y + e, z + e);
    const n = unit([a - b - c + f, -a - b + c + f, -a + b - c + f]);
    let open = 1;
    for (const [far, weight] of [[2.5, 0.12], [6, 0.05], [13, 0.022]]) {
      open -= weight * Math.max(0, far - near(all, x + n[0] * far, y + n[1] * far, z + n[2] * far, index));
    }
    const paint = typeof one.paint === "function" ? one.paint(x, y, z) : one.paint;
    const color: Vec = [toLight(paint[0]), toLight(paint[1]), toLight(paint[2])];
    const normal = back(n);
    const [r, g, bl] = light({
      ...at(x, y, z), n: normal, part: one, color, open: Math.max(0.15, open),
      shadow: (to, far, soft) => shadowFrom(x + n[0] * 0.4, y + n[1] * 0.4, z + n[2] * 0.4, turned(to), far, soft),
      look: (to, far) => lookFrom(x, y, z, index, turned(to), far),
    });
    if (!maps) return [r, g, bl, 1, 0, 0, 0, 0, 0, 0];
    const glow = one.glow ?? 0;
    return [r, g, bl, 1, dot(normal, camera.right), dot(normal, camera.up), dot(normal, camera.viewer), color[0] * glow, color[1] * glow, color[2] * glow];
  };
  const at = (x: number, y: number, z: number): { x: number; y: number; z: number } => {
    const [ax, ay, az] = back([x, y, z]);
    return { x: ax, y: ay, z: az };
  };
  const sample = (px: number, py: number): readonly number[] => {
    if (trace(px, py)) return surface(hx, hy, hz, hit);
    return closest < line ? [...lineColor, 1, 0, 0, 1, 0, 0, 0] : NOTHING;
  };

  const result = { color: createImage(w, h), normal: createImage(w, h), glow: createImage(w, h) };
  let glows = false;
  const put = (i: number, j: number, [r, g, b, a, nx, ny, nz, gr, gg, gb]: readonly number[], alpha: number): void => {
    const to = (j * w + i) * 4;
    result.color.data.set([toValue(r / a), toValue(g / a), toValue(b / a), alpha], to);
    if (!maps) return;
    // At the edge of a ball a surface can face a little away
    const [fx, fy, fz] = unit([nx, ny, Math.max(nz, 1e-6)]);
    result.normal.data.set([128 + Math.round(fx * 127), 128 + Math.round(fy * 127), 128 + Math.round(fz * 127), 255], to);
    const shine = [toValue(gr / a), toValue(gg / a), toValue(gb / a)];
    if (shine.every((value) => value === 0)) return;
    glows = true;
    result.glow.data.set([...shine, 255], to);
  };

  if (edges === "hard") {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      // The part that covers most of the pixel, where it is nearest to the middle
      const seen = new Map<number, { count: number; x: number; y: number; z: number }>();
      let covered = 0;
      for (const [u, v] of NINE) {
        if (!trace(left + i + u, upper + j + v)) continue;
        covered++;
        const same = seen.get(hit);
        if (same) same.count++;
        else seen.set(hit, { count: 1, x: hx, y: hy, z: hz });
      }
      if (covered < 5) continue;
      const [index, { x, y, z }] = [...seen].reduce((best, one) => (one[1].count > best[1].count ? one : best));
      const [r, g, b, a, ...rest] = surface(x, y, z, index);
      put(i, j, [...inShades([r, g, b], parts[index], x, y, z), a, ...rest], 255);
    }
    if (outline) drawLine(result, outline.color, maps);
  } else {
    const first = new Float32Array(w * h * SIZE);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const seen = sample(left + i + 0.5, upper + j + 0.5);
      if (seen === NOTHING) continue;
      for (let k = 0, to = (j * w + i) * SIZE; k < SIZE; k++) first[to + k] = seen[k];
    }
    const differs = (a: number, b: number): boolean => {
      if (Math.abs(first[a + 3] - first[b + 3]) > 0.1) return true;
      for (let c = 0; c < 3; c++) if (Math.abs(Math.sqrt(first[a + c]) - Math.sqrt(first[b + c])) > 0.06) return true;
      return false;
    };
    const down = w * SIZE;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const from = (j * w + i) * SIZE;
      const changes = (i > 0 && differs(from, from - SIZE)) || (i < w - 1 && differs(from, from + SIZE)) || (j > 0 && differs(from, from - down)) || (j < h - 1 && differs(from, from + down));
      if (!changes && first[from + 3] === 0) continue;
      const sum: number[] = [];
      for (let k = 0; k < SIZE; k++) sum.push(first[from + k]);
      if (changes) {
        for (const [u, v] of FOUR) {
          const more = sample(left + i + u, upper + j + v);
          for (let k = 0; k < SIZE; k++) sum[k] += more[k];
        }
      }
      if (sum[3] > 0) put(i, j, sum, Math.round((sum[3] / (changes ? 5 : 1)) * 255));
    }
  }
  return { color: result.color, ...(maps && { normal: result.normal }), glow: glows ? result.glow : undefined };

  /** The paint in one of a few shades, cooler where it is dark and warmer where it is bright. */
  function inShades(seen: Vec, one: Part, x: number, y: number, z: number): Vec {
    const paint = typeof one.paint === "function" ? one.paint(x, y, z) : one.paint;
    const whole = toLight(paint[0]) + toLight(paint[1]) + toLight(paint[2]);
    if (whole <= 0) return seen;
    const shade = Math.round(Math.sqrt((seen[0] + seen[1] + seen[2]) / whole) * SHADES) / SHADES;
    const k = shade * shade, warm = 0.12 * (shade - 0.8);
    return [toLight(paint[0]) * k * (1 + warm), toLight(paint[1]) * k, toLight(paint[2]) * k * (1 - warm)];
  }
}

/** One pixel of line beside every visible one. */
function drawLine({ color, normal }: { color: Image; normal: Image }, [r, g, b]: Color, maps: boolean): void {
  const { width: w, height: h, data } = color;
  const there = Uint8Array.from({ length: w * h }, (_, i) => data[i * 4 + 3]);
  for (let i = 0; i < w * h; i++) {
    const x = i % w;
    if (there[i] || !((x > 0 && there[i - 1]) || (x < w - 1 && there[i + 1]) || there[i - w] || there[i + w])) continue;
    data.set([r, g, b, 255], i * 4);
    if (maps) normal.data.set([128, 128, 255, 255], i * 4);
  }
}
