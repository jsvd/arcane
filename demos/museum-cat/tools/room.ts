/** The picture of a whole room: floor, walls and what hangs on them, with moonlight and lamps. Made from the data of the level. */
import { T, VIEW } from "../src/config.ts";
import type { LevelData } from "../src/levels/types.ts";
import { cameraOf, paint, toLight } from "../../../runtime/assets/painter.ts";
import type { Light } from "../../../runtime/assets/painter.ts";
import type { Image } from "../../../runtime/assets/image.ts";
import { ball, box, placed, sin } from "../../../runtime/assets/sculpt.ts";
import type { Color, Part, Solid, Vec } from "../../../runtime/assets/sculpt.ts";
import { blanket, cushion, grain, power, square, THINGS } from "./models.ts";

const WALL = 2 * T;
/** Walls that would hide the floor behind them are cut off here, as in a doll's house. Their rules do not change. */
const KERB = 9;
const THICK = 12;

const smooth = (a: number, b: number, x: number): number => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** The last digits of `Math.exp` are not the same on every computer, and these are. */
const fading = (x: number): number => Math.round(Math.exp(x) * 1e9) / 1e9;
const shade = ([r, g, b]: Color, k: number): Color => [r * k, g * k, b * k];

function floorPaint(x: number, y: number): Color {
  const gx = Math.floor(x / T), gy = Math.floor(y / T);
  const u = x - gx * T, v = y - gy * T;
  const cu = Math.min(u, T - u), cv = Math.min(v, T - v);
  if (cu + cv < 9.5) return [74, 66, 82];
  if (cu < 0.7 || cv < 0.7) return [104, 98, 108];
  const even = (gx + gy) % 2 === 0;
  const vein = power(Math.max(0, sin(x * 0.07 + y * 0.05 + 2.2 * sin(x * 0.031 - y * 0.055 + gx * 3 + gy * 7))), 14);
  const tone = 0.95 + 0.08 * grain(gx, gy) - 0.05 * vein;
  return shade(even ? [186, 174, 160] : [142, 134, 142], tone);
}

function wallPaint(u: number, z: number): Color {
  if (z > WALL - 0.6) return [58, 48, 64];
  if (z > WALL - 9) return z > WALL - 4 ? [214, 196, 164] : [182, 160, 126];
  if (z > 44) {
    const a = ((u % 22) + 22) % 22 - 11, b = (((z + (Math.floor(u / 22) % 2) * 13) % 26) + 26) % 26 - 13;
    const leaf = Math.abs(a) / 5.5 + Math.abs(b) / 9.5;
    return leaf < 1 && leaf > 0.62 ? [66, 128, 122] : leaf < 0.3 ? [72, 136, 128] : [46, 102, 102];
  }
  if (z > 40) return [214, 196, 164];
  if (z < 7) return [84, 52, 42];
  const panel = ((u % 32) + 32) % 32;
  return panel < 3 || z > 36 || z < 10 ? [136, 88, 62] : panel < 5 || z > 34 ? [92, 58, 46] : [118, 76, 56];
}

const inOval = (u: number, v: number, cu: number, cv: number, ru: number, rv: number): boolean => square((u - cu) / ru) + square((v - cv) / rv) < 1;

/** Paintings, 32 wide and 40 high, seen from the front with u to the right and v up. */
const PAINTINGS: Readonly<Record<string, (u: number, v: number) => Color>> = {
  // The founder of the museum
  dog: (u, v) => {
    if (inOval(u, v, -2.6, 5, 1.3, 1.7) || inOval(u, v, 3.4, 5, 1.3, 1.7) || inOval(u, v, 0.4, 0.8, 2.6, 1.7)) return [28, 22, 26];
    if (inOval(u, v, -8, 2, 2.8, 6.6) || inOval(u, v, 8.8, 2, 2.8, 6.6)) return [92, 54, 34];
    if (inOval(u, v, 0.4, 0, 5, 4)) return [238, 214, 178];
    if (inOval(u, v, 0.4, 4, 8, 7.6)) return [178, 116, 66];
    if (inOval(u, v, 0.4, -7.4, 10.4, 3.4)) return sin(u * 2.2) > 0 ? [250, 246, 238] : [206, 204, 210];
    if (v < -7 && Math.abs(u) < 14 + v * -0.2) return [112, 28, 44];
    return [74, 92, 62];
  },
  cat: (u, v) => {
    if (inOval(u, v, -2.6, 6, 1.7, 1.9) || inOval(u, v, 2.6, 6, 1.7, 1.9)) return Math.abs(Math.abs(u) - 2.6) < 0.6 ? [20, 16, 24] : [250, 220, 70];
    if (inOval(u, v, 0, 5, 6.4, 5.4) || inOval(u, v, 0, -8, 7.4, 11) || (Math.abs(Math.abs(u) - 4.4) < (13.6 - v) * 0.45 && v > 8 && v < 13.6)) return [26, 20, 32];
    if (Math.abs(Math.sqrt(square(u - 8) + square(v + 8)) - 5) < 1.4 && u > 6) return [26, 20, 32];
    return inOval(u, v, 0, 5, 12, 12) ? [250, 190, 92] : [206, 74, 52];
  },
  fish: (u, v) => {
    if (inOval(u, v, 6.4, 1.4, 1.1, 1.1)) return [24, 28, 44];
    if (inOval(u, v, 1, 0, 9.6, 5.4)) return sin(u * 1.5 + Math.abs(v) * 0.6) > 0.55 && u < 5 ? [226, 116, 60] : [252, 168, 84];
    if (u < -7 && u > -13 && Math.abs(v) < (-u - 6) * 0.95) return [240, 138, 66];
    return inOval(u, v, 0, 0, 15, 11) ? [236, 240, 246] : inOval(u, v, 0, 0, 16.5, 12.4) ? [88, 122, 190] : [52, 70, 118];
  },
  mouse: (u, v) => {
    if (v > 9 && v < 14 && Math.abs(u) < 5 && v < 11.4 + Math.abs(((u + 5) % 3.4) - 1.7) * 1.6) return [250, 206, 80];
    if (inOval(u, v, -2.4, 4.6, 1, 1.4) || inOval(u, v, 2.4, 4.6, 1, 1.4) || inOval(u, v, 0, 1.2, 1.4, 1.1)) return [30, 24, 34];
    if (inOval(u, v, -6.6, 8.6, 3, 3) || inOval(u, v, 6.6, 8.6, 3, 3)) return [232, 164, 170];
    if (inOval(u, v, -6.6, 8.6, 4.6, 4.6) || inOval(u, v, 6.6, 8.6, 4.6, 4.6) || inOval(u, v, 0, 4, 6.4, 6)) return [170, 168, 184];
    if (inOval(u, v, 0, -12, 11, 12)) return Math.abs(u) < 2 ? [250, 246, 238] : [150, 36, 52];
    return [86, 66, 122];
  },
};

/** The opening of a window: 40 wide, from 50 up to 112 with a round top. 1 inside and 0 outside, with soft edges. */
function windowAt(u: number, z: number, blur: number): number {
  const top = z > 92 ? 20 - Math.sqrt(u * u + square(z - 92)) : 20 - Math.abs(u);
  const open = smooth(-blur, blur, Math.min(top, z - 50));
  const bars = Math.min(smooth(1 - blur * 0.5, 1.6 + blur, Math.abs(u)), smooth(1 - blur * 0.5, 1.6 + blur, Math.abs(z - 72)), smooth(1 - blur * 0.5, 1.6 + blur, Math.abs(z - 92)));
  return open * bars;
}

type Hung = Readonly<{ what: string; wall: "north" | "west"; /** Middle along the wall, and the face of the wall. */ along: number; face: number }>;

/** The frame of a window: a box with a round top. */
const arch: Solid = {
  d: (u, y, z) => Math.max((z > 92 ? Math.sqrt(u * u + square(z - 92)) : Math.abs(u)) - 23.5, 46 - z, Math.abs(y - 1.4) - 2.4),
  c: [0, 1.4, 81], r: 42,
};

/** What hangs on a wall, as if the wall was the plane y = 0 and faced to the lower left. */
function hang({ what }: Hung): Part[] {
  if (what === "window") {
    return [
      { solid: arch, paint: (u, _y, z) => {
        if (windowAt(u, z, 0.01) > 0.5) return square(u - 7) + square(z - 97) < 22 ? [255, 250, 214] : grain(Math.round(u / 2.2), Math.round(z / 2.2)) > 0.985 ? [236, 240, 255] : [44 + (z - 50) * 0.3, 74 + (z - 50) * 0.35, 142 + (z - 50) * 0.4];
        return [226, 214, 190];
      } },
      { solid: box([0, 4, 45], [27, 5, 2], 1), paint: [226, 214, 190] },
    ];
  }
  if (what === "door") {
    return [
      { solid: box([0, 1.4, 50], [27, 2.4, 50], 1), paint: [214, 196, 164] },
      { solid: box([0, 2.6, 47], [22, 2.6, 46], 0.6), paint: (u, _y, z) => (Math.abs(u) < 0.7 ? [40, 24, 24] : Math.abs(Math.abs(u) - 11) < 7.4 && ((z > 10 && z < 40) || (z > 48 && z < 84)) ? [122, 62, 44] : [150, 82, 54]) },
      ...[-3.4, 3.4].map((u): Part => ({ solid: ball([u, 6.4, 44], 1.8), paint: [246, 196, 82], shine: 0.8 })),
    ];
  }
  return [
    { solid: box([0, 1.6, 79], [20, 2.6, 24], 1.4), paint: (u, _y, z) => {
      const v = z - 79;
      if (Math.abs(u) < 15.6 && Math.abs(v) < 19.6) return PAINTINGS[what](u, v);
      return Math.abs(u) < 17 && Math.abs(v) < 21 ? [150, 102, 40] : [236, 184, 80];
    }, shine: 0.1 },
    { solid: box([0, 7, 107], [11, 1.6, 1.4], 1), paint: [246, 196, 82] },
  ];
}

/** Turns a wall that faces to the lower left into one that faces to the lower right. */
const onWall = (parts: Part[], { wall, along, face }: Hung): Part[] => placed(parts, wall === "north" ? { at: [along, face, 0] } : { at: [face, along, 0], turn: -Math.PI / 2 });

/** Rectangles that cover all floor tiles. */
function floorRects(map: readonly string[]): [number, number, number, number][] {
  const rects: [number, number, number, number][] = [];
  map.forEach((row, y) => {
    for (const { index, 0: run } of row.matchAll(/\.+/g)) {
      const above = rects.find(([x0, , x1, y1]) => x0 === index && x1 === index + run.length && y1 === y);
      if (above) above[3] = y + 1;
      else rects.push([index, y, index + run.length, y + 1]);
    }
  });
  return rects;
}

/**
 * The moon stands to the left, behind the wall to the upper left. So its light goes across the room and across the picture,
 * and only through the windows of that wall. Light that comes towards the viewer falls straight down in the picture, and
 * looks like a sheet of glass before the wall.
 */
const TO_MOON: Vec = [-0.79, -0.2, 0.58];

export function roomPicture(level: LevelData, res: number): { picture: Image; x0: number; y0: number } {
  const camera = cameraOf({ from: "slanted", tileW: VIEW.tileW * res, tileH: VIEW.tileH * res, tileZ: VIEW.tileZ * res });
  const { viewer } = camera;
  // Between the viewer and a lamp to the upper left
  const lamp = [-0.1, 0.62, 1].map((v) => v / Math.sqrt(0.1 * 0.1 + 0.62 * 0.62 + 1)).map((v, i) => v + viewer[i]);
  const SHINY = lamp.map((v) => v / Math.sqrt(square(lamp[0]) + square(lamp[1]) + square(lamp[2])));
  const { map } = level;
  const columns = map[0].length, rows = map.length;
  const isFloor = (x: number, y: number): boolean => map[y]?.[x] === ".";
  const parts: Part[] = [];
  const floors = new Set<Part>();
  const slab = (x0: number, y0: number, x1: number, y1: number, bottom: number, top: number, color: Part["paint"]): Part => {
    const part: Part = { solid: box([(x0 + x1) / 2, (y0 + y1) / 2, (bottom + top) / 2], [(x1 - x0) / 2, (y1 - y0) / 2, (top - bottom) / 2], 0), paint: color };
    parts.push(part);
    return part;
  };
  for (const [x0, y0, x1, y1] of floorRects(map)) floors.add(slab(x0 * T, y0 * T, x1 * T, y1 * T, -16, 0, floorPaint));
  const kerb = (_x: number, _y: number, z: number): Color => (z > KERB - 0.5 ? [150, 100, 72] : z < 0 ? [70, 54, 72] : [104, 66, 52]);
  // Walls along x, then along y, each as long as possible.
  const runs = (length: number, wanted: (i: number) => boolean, use: (from: number, to: number) => void): void => {
    for (let i = 0; i < length; i++) {
      if (!wanted(i)) continue;
      const from = i;
      while (i < length && wanted(i)) i++;
      use(from, i);
    }
  };
  for (let y = 0; y < rows; y++) {
    // Behind the museum the wall goes on where another one meets it.
    runs(columns, (x) => !isFloor(x, y) && (isFloor(x, y + 1) || (y === 0 && x > 0 && x < columns - 1)), (from, to) =>
      slab(from * T - THICK, (y + 1) * T - THICK, to * T, (y + 1) * T, -16, y > 0 ? KERB : WALL, (x, _y, z) => wallPaint(x, z)));
    runs(columns, (x) => !isFloor(x, y) && isFloor(x, y - 1), (from, to) => slab(from * T, y * T, to * T + THICK, y * T + THICK, -16, KERB, kerb));
  }
  for (let x = 0; x < columns; x++) {
    runs(rows, (y) => !isFloor(x, y) && (isFloor(x + 1, y) || (x === 0 && y > 0 && y < rows - 1)), (from, to) =>
      slab((x + 1) * T - THICK, from * T - THICK, (x + 1) * T, to * T, -16, x > 0 ? KERB : WALL, (_x, y, z) => wallPaint(-y, z)));
    runs(rows, (y) => !isFloor(x, y) && isFloor(x - 1, y), (from, to) => slab(x * T, from * T, x * T + THICK, to * T, -16, KERB, kerb));
  }
  // A wall between two rooms is cut off as low as those in front, and one sees where.
  const cut = (_x: number, _y: number, z: number): Color => (z > KERB - 0.5 ? [64, 50, 66] : [104, 66, 52]);
  const inner: Part[] = [];
  for (let y = 1; y < rows - 1; y++) {
    runs(columns, (x) => x > 0 && x < columns - 1 && !isFloor(x, y), (from, to) => {
      const inset = THICK * 0.6;
      inner.push({ solid: box([((from + to) / 2) * T, (y + 0.5) * T, (KERB - 16) / 2], [((to - from) * T) / 2 - inset, T / 2 - (isFloor(from, y - 1) || isFloor(from, y + 1) ? inset : 0), (KERB + 16) / 2 - 0.6], 0), paint: cut });
    });
  }
  parts.push(...inner);
  const hung = level.pictures.map(({ at: [column, row], wall, what }): Hung => ({
    what, wall, along: ((wall === "north" ? column : row) + 0.5) * T, face: (wall === "north" ? row : column) * T,
  }));
  for (const item of hung) parts.push(...onWall(hang(item), item));
  const bed: Vec = [(level.cushion[0] + 0.5) * T, (level.cushion[1] + 0.5) * T, 0];
  parts.push(...placed(cushion(), { at: bed }));

  for (const { at: [x, y] } of level.dogs) parts.push(...placed(blanket(), { at: [(x + 0.5) * T, (y + 0.5) * T, 0] }));

  const ghosts = level.things.flatMap(({ look, at: [x, y], size: [w, d], height }) =>
    placed(THINGS[look]([w * T, d * T, height]), { at: [(x + w / 2) * T, (y + d / 2) * T, 0] }));
  const pools = [
    ...level.vases.map(({ on }) => level.things.find(({ id }) => id === on)!).map(({ at: [x, y], size: [w, d] }) =>
      ({ x: (x + w / 2) * T, y: (y + d / 2) * T, radius: 1.35 * T, color: [1.5, 1.14, 0.66] as Vec })),
    { x: bed[0], y: bed[1], radius: 0.95 * T, color: [1.1, 0.74, 0.56] as Vec },
  ];

  const windows = hung.filter(({ what, wall, face }) => what === "window" && wall === "west" && face === T);
  /** How much of the moon a point sees through a window, from 0 to 1, and how far away that window is. The further, the softer. */
  const moonAt = (x: number, y: number, z: number): { k: number; t: number } => {
    const t = (x - T) / -TO_MOON[0];
    if (t <= 0) return { k: 0, t };
    let k = 0;
    for (const { along } of windows) k += windowAt(y + TO_MOON[1] * t - along, z + TO_MOON[2] * t, 1.2 + t * 0.022);
    return { k, t };
  };
  /** Dust in the air shows the way of the light. Added up from the surface to the viewer, so it is thick where one looks through much of it. */
  const air = (x: number, y: number, z: number): Vec => {
    let sum = 0;
    for (let s = 1.5; z + viewer[2] * s < 116; s += 3) {
      const { k, t } = moonAt(x + viewer[0] * s, y + viewer[1] * s, z + viewer[2] * s);
      sum += 3 * k * fading(-t / 120);
    }
    return [0.0008 * sum, 0.0013 * sum, 0.0023 * sum];
  };

  const light: Light = ({ x, y, z, n: [nx, ny, nz], open, part, color, shadow, look }) => {
    const face = 0.62 + 0.38 * nz + 0.16 * nx;
    let [r, g, b] = [0.2 * open * face, 0.25 * open * face, 0.42 * open * face];
    if (nz > 0.5 && z < 12) {
      for (const { x: px, y: py, radius, color: shine } of pools) {
        const far = Math.sqrt(square(x - px) + square(y - py));
        if (far > radius) continue;
        const lamp: Vec = [px + 10 - x, py + 10 - y, 230 - z];
        const l = Math.sqrt(square(lamp[0]) + square(lamp[1]) + square(lamp[2]));
        const k = (1 - smooth(radius * 0.62, radius, far)) * (0.62 - 0.22 * (far / radius)) * (0.25 + 0.75 * shadow([lamp[0] / l, lamp[1] / l, lamp[2] / l], 200, 12));
        r += shine[0] * k; g += shine[1] * k; b += shine[2] * k;
      }
      const { k, t } = moonAt(x, y, z);
      if (k > 0) {
        const lit = k * (0.1 + 0.9 * shadow(TO_MOON, t - 8, 14));
        r += 0.44 * lit; g += 0.64 * lit; b += 1 * lit;
      }
    } else {
      // Every painting has a little lamp over it.
      for (const { what, wall, along, face: plane } of hung) {
        if (what === "window") continue;
        const [u, off] = wall === "north" ? [x - along, y - plane] : [y - along, x - plane];
        if (off > 8 || off < -1) continue;
        const reach = what === "door" ? 0.25 : 0.95;
        const k = reach * fading(-(square(u / 21)) - square((z - 88) / 30)) * (nz > 0.5 ? 0.3 : 1);
        r += 1.05 * k; g += 0.84 * k; b += 0.52 * k;
      }
    }
    const gloss = part.shine ? part.shine * power(Math.max(0, nx * SHINY[0] + ny * SHINY[1] + nz * SHINY[2]), 42) : 0;
    const haze = air(x, y, z);
    const seen: Vec = [color[0] * r + gloss + haze[0], color[1] * g + gloss + haze[1], color[2] * b + gloss + haze[2]];
    // The floor is polished, and mirrors a little of what is near.
    const mirrored = floors.has(part) ? look([-viewer[0], -viewer[1], viewer[2]], 260) : null;
    if (!mirrored) return seen;
    const { part: { paint: there }, far } = mirrored;
    const c = typeof there === "function" ? there(mirrored.x, mirrored.y, mirrored.z) : there;
    const share = 0.13 * Math.max(0, 1 - far / 200) * 0.5;
    return [seen[0] + toLight(c[0]) * share, seen[1] + toLight(c[1]) * share, seen[2] + toLight(c[2]) * share];
  };
  const RISE = VIEW.tileZ / 64;
  const frame = { x0: -(rows - 1) * 32 - 14, y0: 32 - WALL * RISE - 10, x1: (columns - 1) * 32 + 14, y1: (columns + rows - 2) * 16 + 26 };
  const { color: picture } = paint({
    parts, ghosts, camera, light, top: WALL + 2,
    frame: { x: frame.x0 * res, y: frame.y0 * res, w: Math.ceil((frame.x1 - frame.x0) * res), h: Math.ceil((frame.y1 - frame.y0) * res) },
  });
  return { picture, x0: frame.x0, y0: frame.y0 };
}
