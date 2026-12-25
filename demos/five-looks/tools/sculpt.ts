/**
 * A small sculptor: solids made of formulas (distance fields), seen by a slanted camera and painted into pixels.
 * It came with another game made with Arcane, and has a camera and a skin of clay of its own here.
 *
 * x runs to the right, y to the viewer, z up. A tile is 64 wide. A model looks along +x and is turned by `yaw`.
 * Runs in Node only. The game loads the pictures that `clay.ts` makes with it.
 */
export type Vec = readonly [number, number, number];
/** Red, green, blue as in a color picker, 0 to 255. */
export type Color = readonly [number, number, number];
export type Paint = Color | ((x: number, y: number, z: number) => Color);
/** A distance field with a ball around it, so that far things cost nothing. */
export type Solid = Readonly<{ d: (x: number, y: number, z: number) => number; c: Vec; r: number }>;
export type Part = Readonly<{ solid: Solid; paint: Paint; /** Shines by itself, from 0 to 1. */ glow?: number; /** 0 dull, 1 polished. */ shine?: number; /** How much of the skin shows. Default: 1. */ rough?: number }>;

// --- Solids ---

const len = (x: number, y: number, z: number): number => Math.sqrt(x * x + y * y + z * z);

export function ball([cx, cy, cz]: Vec, radii: number | Vec): Solid {
  const [a, b, c] = typeof radii === "number" ? [radii, radii, radii] : radii;
  const [a2, b2, c2] = [a * a, b * b, c * c];
  return {
    d(x, y, z) {
      const px = x - cx, py = y - cy, pz = z - cz;
      const k = len(px / a, py / b, pz / c);
      return k < 1e-6 ? -Math.min(a, b, c) : (k * (k - 1)) / len(px / a2, py / b2, pz / c2);
    },
    c: [cx, cy, cz], r: Math.max(a, b, c),
  };
}

/** From one point to another, as thick as `ra` there and `rb` here. */
export function limb(a: Vec, b: Vec, ra: number, rb = ra): Solid {
  const [ax, ay, az] = a;
  const vx = b[0] - ax, vy = b[1] - ay, vz = b[2] - az;
  const vv = vx * vx + vy * vy + vz * vz || 1e-9;
  return {
    d(x, y, z) {
      const px = x - ax, py = y - ay, pz = z - az;
      const h = Math.min(1, Math.max(0, (px * vx + py * vy + pz * vz) / vv));
      return len(px - vx * h, py - vy * h, pz - vz * h) - (ra + (rb - ra) * h);
    },
    c: [ax + vx / 2, ay + vy / 2, az + vz / 2], r: Math.sqrt(vv) / 2 + Math.max(ra, rb),
  };
}

export function box([cx, cy, cz]: Vec, [hx, hy, hz]: Vec, round = 1): Solid {
  return {
    d(x, y, z) {
      const px = Math.abs(x - cx) - hx + round, py = Math.abs(y - cy) - hy + round, pz = Math.abs(z - cz) - hz + round;
      return len(Math.max(px, 0), Math.max(py, 0), Math.max(pz, 0)) + Math.min(Math.max(px, py, pz), 0) - round;
    },
    c: [cx, cy, cz], r: len(hx, hy, hz),
  };
}

/** Turned on a wheel: `profile` lists height and radius from the bottom up. */
export function lathe([cx, cy, cz]: Vec, profile: readonly (readonly [z: number, r: number])[], round = 0.6): Solid {
  const n = profile.length;
  const top = Math.max(...profile.map(([z]) => z)), wide = Math.max(...profile.map(([, r]) => r));
  const ring = [[profile[0][0], 0], ...profile, [profile[n - 1][0], 0]] as const;
  return {
    d(x, y, z) {
      const pr = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2), pz = z - cz;
      let best = Infinity, inside = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [zi, ri] = ring[i], [zj, rj] = ring[j];
        const ez = zj - zi, er = rj - ri, wz = pz - zi, wr = pr - ri;
        const h = Math.min(1, Math.max(0, (wz * ez + wr * er) / (ez * ez + er * er || 1e-9)));
        best = Math.min(best, (wz - ez * h) ** 2 + (wr - er * h) ** 2);
        if ((zi > pz) !== (zj > pz) && pr < ((rj - ri) * (pz - zi)) / (zj - zi) + ri) inside = !inside;
      }
      return (inside ? -1 : 1) * Math.sqrt(best) - round;
    },
    c: [cx, cy, cz + top / 2], r: Math.sqrt((top / 2) ** 2 + wide ** 2) + round,
  };
}

function around(solids: readonly Solid[]): Pick<Solid, "c" | "r"> {
  let [x0, y0, z0, x1, y1, z1] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const { c: [x, y, z], r } of solids) {
    x0 = Math.min(x0, x - r); y0 = Math.min(y0, y - r); z0 = Math.min(z0, z - r);
    x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r); z1 = Math.max(z1, z + r);
  }
  const c: Vec = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
  return { c, r: Math.max(...solids.map(({ c: [x, y, z], r }) => len(x - c[0], y - c[1], z - c[2]) + r)) };
}

/** One soft body out of several solids, as if of clay. `k` is how far they flow into each other. */
export function clay(k: number, ...solids: Solid[]): Solid {
  return {
    d(x, y, z) {
      let d = solids[0].d(x, y, z);
      for (let i = 1; i < solids.length; i++) {
        const e = solids[i].d(x, y, z);
        const h = Math.max(k - Math.abs(d - e), 0) / k;
        d = Math.min(d, e) - (h * h * k) / 4;
      }
      return d;
    },
    ...around(solids),
  };
}

export const both = (a: Solid, b: Solid): Solid => ({ d: (x, y, z) => Math.max(a.d(x, y, z), b.d(x, y, z)), ...(a.r < b.r ? { c: a.c, r: a.r } : { c: b.c, r: b.r }) });
export const without = (a: Solid, b: Solid): Solid => ({ d: (x, y, z) => Math.max(a.d(x, y, z), -b.d(x, y, z)), c: a.c, r: a.r });

/** Moves a part, after turning it around the upright axis. */
export function placed(part: Part, [mx, my, mz]: Vec, yaw = 0): Part {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const { d, c, r } = part.solid;
  const { paint } = part;
  const back = (x: number, y: number): [number, number] => [(x - mx) * cos + (y - my) * sin, -(x - mx) * sin + (y - my) * cos];
  return {
    ...part,
    solid: {
      d(x, y, z) { const [px, py] = back(x, y); return d(px, py, z - mz); },
      c: [c[0] * cos - c[1] * sin + mx, c[0] * sin + c[1] * cos + my, c[2] + mz], r,
    },
    paint: typeof paint === "function" ? (x, y, z) => { const [px, py] = back(x, y); return paint(px, py, z - mz); } : paint,
  };
}

// --- Light and camera ---

const unit = ([x, y, z]: Vec): Vec => { const l = len(x, y, z); return [x / l, y / l, z / l]; };
/** The room is turned a little, and seen from above at 52 degrees. `clay.ts` in looks/ has the same numbers. */
export const TURNED = (9 * Math.PI) / 180, HEIGHT = (52 * Math.PI) / 180;
const [C, S, UP, DOWN] = [Math.cos(TURNED), Math.sin(TURNED), Math.cos(HEIGHT), Math.sin(HEIGHT)];
/** To the viewer. A point that moves this way stays at its pixel. */
export const TO_VIEWER: Vec = [S * UP, C * UP, DOWN];
/** From space to the picture, at 64 pixels for a tile. */
export const project = (x: number, y: number, z: number): [number, number] => [x * C - y * S, (x * S + y * C) * DOWN - z * UP];

// --- The skin of clay: dents of fingers, and the lines of their tips ---

const hash3 = (x: number, y: number, z: number): number => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
function lumps(x: number, y: number, z: number): number {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const f = (t: number): number => t * t * (3 - 2 * t);
  const [u, v, w] = [f(x - i), f(y - j), f(z - k)];
  const at = (a: number, b: number, c: number): number => hash3(i + a, j + b, k + c);
  const m = (a: number, b: number, t: number): number => a + (b - a) * t;
  return m(m(m(at(0, 0, 0), at(1, 0, 0), u), m(at(0, 1, 0), at(1, 1, 0), u), v), m(m(at(0, 0, 1), at(1, 0, 1), u), m(at(0, 1, 1), at(1, 1, 1), u), v), w);
}
/** How far the surface stands out. The shape itself stays, only light falls on it as if. */
export function skin(x: number, y: number, z: number): number {
  const dents = lumps(x * 0.11, y * 0.11, z * 0.11) * 1.7 + lumps(x * 0.3 + 9, y * 0.3, z * 0.3) * 0.5;
  // Where a finger was, there are its lines
  const pressed = lumps(x * 0.06 + 31, y * 0.06, z * 0.06 + 5);
  const lines = pressed > 0.56 ? Math.sin((x * 0.8 + y * 1.1 + z * 0.9) * 1.5 + dents * 5) * 0.075 * Math.min(1, (pressed - 0.56) * 9) : 0;
  return dents + lines;
}
export const linear = (c: number): number => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const LINEAR = Float64Array.from({ length: 256 }, (_, i) => linear(i));
const toLinear = (c: number): number => LINEAR[Math.max(0, Math.min(255, Math.round(c)))];
const encode = (l: number): number => { const s = Math.max(0, Math.min(1, l)); return 255 * (s <= 0.0031308 ? s * 12.92 : 1.055 * s ** (1 / 2.4) - 0.055); };

export type Surface = Readonly<{
  x: number; y: number; z: number; n: Vec; part: Part;
  /** 1 where nothing is near, less in corners. */
  open: number;
  /** How much light comes from a direction, 0 in the shadow. `soft` is how sharp its edge is: 4 a cloud, 30 a lamp. */
  shadow(to: Vec, far: number, soft: number): number;
}>;
/** Light on a surface, as amounts of red, green and blue. */
export type Light = (surface: Surface) => Vec;

export const KEY = unit([-0.75, 0.28, 0.85]);
const RIM = unit([0.7, -1, 0.5]);
/** Light for things that stand in the game: from the upper left, a cool sky, a warm floor and a bright edge behind. */
export const studio: Light = ({ n: [nx, ny, nz], open, shadow }) => {
  const key = Math.max(0, nx * KEY[0] + ny * KEY[1] + nz * KEY[2]);
  const lit = key > 0 ? key * (0.35 + 0.65 * shadow(KEY, 60, 7)) : 0;
  const sky = 0.5 + 0.5 * nz;
  const rim = Math.max(0, nx * RIM[0] + ny * RIM[1] + nz * RIM[2]) ** 2;
  return [
    0.82 * lit + open * (0.27 * sky + 0.13 * (1 - sky)) + 0.35 * rim,
    0.79 * lit + open * (0.29 * sky + 0.1 * (1 - sky)) + 0.38 * rim,
    0.74 * lit + open * (0.36 * sky + 0.08 * (1 - sky)) + 0.5 * rim,
  ];
};

export type Picture = Readonly<{ w: number; h: number; pixels: Uint8Array }>;
export type Shot = Readonly<{
  parts: readonly Part[];
  /** Not seen, but they cast shadows. */
  ghosts?: readonly Part[];
  yaw?: number;
  /** The part of the picture plane to paint, in pixels at zoom 1, with the origin of space at 0, 0. */
  frame: Readonly<{ x0: number; y0: number; x1: number; y1: number }>;
  /** Painted pixels for each of those. */
  res: number;
  light?: Light;
  /** Dark line around everything, in units. */
  outline?: number;
  outlineColor?: Color;
  /** Paint only how dark the floor at z = 0 is, as black with an alpha. */
  onlyShadow?: boolean;
  /** Highest point of all. */
  top: number;
}>;

export function paint({ parts, ghosts = [], yaw = 0, frame, res, light = studio, outline = 0, outlineColor = [38, 22, 34], onlyShadow = false, top }: Shot): Picture {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const turn = ([x, y, z]: Vec): Vec => [x * cos + y * sin, -x * sin + y * cos, z];
  const unturn = ([x, y, z]: Vec): Vec => [x * cos - y * sin, x * sin + y * cos, z];
  const view = turn(TO_VIEWER);
  const away: Vec = [-view[0], -view[1], -view[2]];
  const w = Math.ceil((frame.x1 - frame.x0) * res), h = Math.ceil((frame.y1 - frame.y0) * res);
  const all = [...parts, ...ghosts];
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
  const onRay = (list: readonly Part[], x: number, y: number, z: number, [vx, vy, vz]: Vec, margin: number): number[] => {
    const found: number[] = [];
    enter = Infinity; leave = -Infinity;
    for (let i = 0; i < list.length; i++) {
      const { c, r } = list[i].solid;
      const dx = c[0] - x, dy = c[1] - y, dz = c[2] - z;
      const along = dx * vx + dy * vy + dz * vz, reach = r + margin;
      const aside = dx * dx + dy * dy + dz * dz - along * along;
      if (aside > reach * reach) continue;
      const half = Math.sqrt(reach * reach - aside);
      if (along + half < 0) continue;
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
  const shadowFrom = (x: number, y: number, z: number, to: Vec, far: number, soft: number): number => {
    const found = onRay(all, x, y, z, to, 8);
    if (found.length === 0) return 1;
    const end = Math.min(far, leave);
    let seen = 1;
    for (let t = Math.max(1.2, enter); t < end;) {
      const d = nearOf(all, found, x + to[0] * t, y + to[1] * t, z + to[2] * t);
      if (d < 0.02) return 0;
      seen = Math.min(seen, (soft * d) / t);
      t += Math.max(0.8, Math.min(d, 24));
    }
    return seen;
  };
  const colorAt = (x: number, y: number, z: number, index: number): Vec => {
    const part = parts[index];
    const { d } = part.solid;
    const e = 0.25, rough = part.rough ?? 1;
    const s = (px: number, py: number, pz: number): number => d(px, py, pz) - (rough ? skin(px, py, pz) * rough : 0);
    const a = s(x + e, y - e, z - e), b = s(x - e, y - e, z + e), c = s(x - e, y + e, z - e), f = s(x + e, y + e, z + e);
    const n = unit([a - b - c + f, -a - b + c + f, -a + b - c + f]);
    let open = 1;
    for (const [far, weight] of [[2.5, 0.12], [6, 0.05], [13, 0.022]]) {
      open -= weight * Math.max(0, far - near(all, x + n[0] * far, y + n[1] * far, z + n[2] * far, index));
    }
    const color = typeof part.paint === "function" ? part.paint(x, y, z) : part.paint;
    const normal = unturn(n);
    const [r, g, bl] = light({
      x, y, z, n: normal, part, open: Math.max(0.15, open),
      shadow: (to, far, soft) => shadowFrom(x + n[0] * 0.4, y + n[1] * 0.4, z + n[2] * 0.4, turn(to), far, soft),
    });
    const glow = part.glow ?? 0;
    let gloss = 0;
    if (part.shine) {
      const half = unit([KEY[0] + TO_VIEWER[0], KEY[1] + TO_VIEWER[1], KEY[2] + TO_VIEWER[2]]);
      gloss = part.shine * Math.max(0, normal[0] * half[0] + normal[1] * half[1] + normal[2] * half[2]) ** 42;
    }
    return [
      toLinear(color[0]) * (r * (1 - glow) + 1.25 * glow) + gloss,
      toLinear(color[1]) * (g * (1 - glow) + 1.25 * glow) + gloss,
      toLinear(color[2]) * (bl * (1 - glow) + 1.25 * glow) + gloss,
    ];
  };
  /** Red, green, blue as amounts of light, and alpha. */
  const sample = (px: number, py: number): readonly [number, number, number, number] => {
    if (onlyShadow) {
      const q = py / DOWN;
      const [fx, fy] = turn([px * C + q * S, q * C - px * S, 0]);
      return [0, 0, 0, 0.62 * (1 - shadowFrom(fx, fy, 0.3, turn(KEY), 150, 5))];
    }
    // The point at the height `top` that is drawn at this pixel, and from there away from the viewer.
    const q = (py + top * UP) / DOWN;
    const [ox, oy] = turn([px * C + q * S, q * C - px * S, 0]);
    const found = onRay(parts, ox, oy, top, away, outline + 0.5);
    if (found.length === 0) return [0, 0, 0, 0];
    const start = Math.max(0, enter), end = leave;
    let x = ox + away[0] * start, y = oy + away[1] * start, z = top + away[2] * start;
    let closest = Infinity;
    for (let i = 0, t = start; i < 220 && t < end; i++) {
      const d = nearOf(parts, found, x, y, z);
      if (d < 0.04) {
        const index = hit;
        const [r, g, b] = colorAt(x, y, z, index);
        return [r, g, b, 1];
      }
      closest = Math.min(closest, d);
      const s = Math.max(0.05, d * 0.92);
      t += s;
      x -= view[0] * s; y -= view[1] * s; z -= view[2] * s;
    }
    if (closest < outline) return [toLinear(outlineColor[0]), toLinear(outlineColor[1]), toLinear(outlineColor[2]), 1];
    return [0, 0, 0, 0];
  };

  const first = new Float32Array(w * h * 4);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) first.set(sample(frame.x0 + (i + 0.5) / res, frame.y0 + (j + 0.5) / res), (j * w + i) * 4);
  }
  const pixels = new Uint8Array(w * h * 4);
  const differs = (a: number, b: number): boolean => {
    if (Math.abs(first[a + 3] - first[b + 3]) > 0.1) return true;
    for (let c = 0; c < 3; c++) if (Math.abs(Math.sqrt(first[a + c]) - Math.sqrt(first[b + c])) > 0.06) return true;
    return false;
  };
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const at = (j * w + i) * 4;
      let [r, g, b, a] = first.subarray(at, at + 4);
      if ((i > 0 && differs(at, at - 4)) || (i < w - 1 && differs(at, at + 4)) || (j > 0 && differs(at, at - w * 4)) || (j < h - 1 && differs(at, at + w * 4))) {
        for (const [u, v] of [[0.125, 0.375], [0.375, 0.875], [0.625, 0.125], [0.875, 0.625]]) {
          const s = sample(frame.x0 + (i + u) / res, frame.y0 + (j + v) / res);
          r += s[0]; g += s[1]; b += s[2]; a += s[3];
        }
        r /= 5; g /= 5; b /= 5; a /= 5;
      }
      if (a === 0) continue;
      pixels[at] = encode(r / a); pixels[at + 1] = encode(g / a); pixels[at + 2] = encode(b / a); pixels[at + 3] = Math.round(a * 255);
    }
  }
  return { w, h, pixels };
}
