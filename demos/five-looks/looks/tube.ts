/**
 * Tube: a beam draws lines of light on dark glass. The room is a wire model in real perspective, seen by a camera that
 * drifts. No surface has a color: they only hide the lines behind them. What is hit falls apart into its lines.
 *
 * Engine: meshes of soft line pieces with vertices of their own in every frame, blended by adding, dark meshes that hide
 * what is behind, and one shader for the glass.
 */
import { createShaderFromSource, createSolidTexture, drawSprite, setShaderParam, uploadRgbaTexture } from "../../../runtime/rendering/index.ts";
import { rgb } from "../../../runtime/ui/index.ts";
import type { Color } from "../../../runtime/ui/index.ts";
import { HIGH, MAX_HP, STEP, WIDE, lineOf } from "../game.ts";
import type { Cell } from "../game.ts";
import { write } from "../letters.ts";
import { TURN, between, clamp, createSwarm, isEnd, mix, nearestCell, noise, smooth, tell } from "../look.ts";
import type { Actor, Box, Look, Scene, Told, View } from "../look.ts";

const TEMPO = { step: 0.2, hit: 0.09, foes: 0.16 };
type Vec = readonly [number, number, number];
type Flat = readonly [number, number];

const AMBER = rgb(255, 150, 20), ICE = rgb(190, 235, 255), RED = rgb(255, 40, 70), PINK = rgb(255, 70, 215), GREEN = rgb(80, 255, 130), BLUE = rgb(30, 110, 255);

// --- The beam: lines as soft strips. Each has two ends and a middle, so that every end is round ---

const PROFILE = 32;
const beam = uploadRgbaTexture("tube-beam", PROFILE, PROFILE, (() => {
  const pixels = new Uint8Array(PROFILE * PROFILE * 4);
  for (let y = 0; y < PROFILE; y++) for (let x = 0; x < PROFILE; x++) {
    const r = Math.min(1, Math.hypot(x + 0.5 - PROFILE / 2, y + 0.5 - PROFILE / 2) / (PROFILE / 2));
    const light = Math.exp(-((r / 0.115) ** 2)) + 0.17 * Math.exp(-((r / 0.33) ** 2)) + 0.05 * (1 - r) ** 2;
    pixels.set([255, 255, 255, Math.round(255 * Math.min(1, light) * Math.min(1, (1 - r) * 4))], (y * PROFILE + x) * 4);
  }
  return pixels;
})(), { filtering: "linear" });

const MOST = 700;
const strips = createSwarm([0, 0, 0, 1, 0.5, 0, 0.5, 1, 0.5, 0, 0.5, 1, 1, 0, 1, 1], [0, 2, 4].flatMap((k) => [0, 1, 2, 2, 1, 3].map((n) => k + n)), MOST);
/** Half of the width of the strip that carries the glow. The bright core is a tenth of it. */
let glow = 9;

/** Lines of one color, drawn all at once. */
class Beam {
  readonly vertices = new Float32Array(MOST * 16);
  count = 0;
  readonly tint: Color;
  readonly strength: number;
  constructor(tint: Color, strength: number) { this.tint = tint; this.strength = strength; }

  line([x0, y0]: Flat, [x1, y1]: Flat): void {
    if (this.count === MOST) this.flush();
    const long = Math.hypot(x1 - x0, y1 - y0) || 1e-6;
    const ax = ((x1 - x0) / long) * glow, ay = ((y1 - y0) / long) * glow;
    let i = this.count++ * 16;
    for (const [x, y] of [[x0 - ax, y0 - ay], [x0, y0], [x1, y1], [x1 + ax, y1 + ay]]) {
      this.vertices[i++] = x + ay; this.vertices[i++] = y - ax; this.vertices[i++] = x - ay; this.vertices[i++] = y + ax;
    }
  }

  flush(): void {
    if (!this.count) return;
    strips.draw(this.vertices, this.count, { textureId: beam, tint: this.tint, opacity: this.strength, blendMode: "additive", layer: 1 });
    this.count = 0;
  }
}
/** The room gets dark behind the last words. */
let dim = 1;
const beams = new Map<string, Beam>();
function beamOf(color: Color, strength: number): Beam {
  // A few steps of brightness, so that many lines share a draw
  const level = Math.max(1, Math.round(clamp(strength * dim) * 8)) / 8;
  const key = `${color.r},${color.g},${color.b},${level}`;
  return beams.get(key) ?? beams.set(key, new Beam(color, level)).get(key)!;
}

// --- The camera ---

/** The higher the screen, the higher the wall behind. */
let wall = 1.5;
let camera = { yaw: 0, x: 0, y: 0, size: 1, shift: 0, cx: 195, cy: 300, reach: 260 };
const PITCH = 1.05, FAR = 15;
const [SIN, COS] = [Math.sin(PITCH), Math.cos(PITCH)];

function aimCamera({ time, calm }: { time: number; calm: boolean }, { area }: View, hero: Cell, shift: number): void {
  wall = clamp((area.h - 520) / 62, 1.2, 3.2);
  const size = Math.min(area.w / 8.45, (area.h - 130) / 8.9) * FAR;
  camera = {
    yaw: calm ? 0 : Math.sin(time * 0.31) * 0.035 + (hero.x - 3) * 0.018, x: (hero.x - 3) * 0.07, y: 0, size, shift,
    cx: area.x + area.w / 2, cy: area.y + 108 + (area.h - 108 - 34) / 2, reach: area.w * 0.75,
  };
}

/** A point in the room to the glass, which bulges a little. x and y are tiles, and z is up. */
function seen([x, y, z]: Vec): Flat {
  const [c, s] = [Math.cos(camera.yaw), Math.sin(camera.yaw)];
  const px = x - WIDE / 2 - camera.x, py = y - HIGH / 2 - camera.y;
  const rx = px * c - py * s, ry = px * s + py * c;
  const up = ry * SIN - z * COS, near = FAR - ry * COS - z * SIN;
  const [sx, sy] = [(rx * camera.size) / near, (up * camera.size) / near];
  const bulge = 1 - 0.045 * ((sx * sx + sy * sy) / (camera.reach * camera.reach));
  const jump = camera.shift * Math.sin(sy * 0.09 + camera.shift * 3);
  return [camera.cx + sx * bulge + jump, camera.cy + sy * bulge];
}

function path(color: Color, strength: number, points: readonly Vec[], closed = false): void {
  const beam = beamOf(color, strength);
  const flat = points.map(seen);
  for (let i = closed ? 0 : 1; i < flat.length; i++) beam.line(flat[(i || flat.length) - 1], flat[i]);
}

const MOST_FACES = 120;
const faces = createSwarm([0, 0, 1, 0, 1, 1, 0, 1], [0, 1, 2, 0, 2, 3], MOST_FACES);
const dark = createSolidTexture("tube-dark", rgb(255, 255, 255));
/** The top of a wall gets a little light, and its sides none. */
const [SIDE, TOP] = [rgb(15, 10, 9), rgb(52, 31, 13)].map((tint) => ({ tint, vertices: new Float32Array(MOST_FACES * 8), count: 0 }));
/** A surface with four corners, that hides what was drawn before it. */
function hide(kind: typeof SIDE, a: Vec, b: Vec, c: Vec, d: Vec): void {
  if (kind.count === MOST_FACES) return;
  [a, b, c, d].forEach((corner, i) => kind.vertices.set(seen(corner), kind.count * 8 + i * 2));
  kind.count++;
}
/** Everything so far is on the glass now, and what follows is in front of it. */
function nearer(): void {
  for (const kind of [SIDE, TOP]) {
    if (kind.count) faces.draw(kind.vertices, kind.count, { textureId: dark, tint: kind.tint, layer: 1 });
    kind.count = 0;
  }
  flush();
}

// --- Models: points around the middle of a tile, and the lines between them. They look along +x ---

type Model = Readonly<{ points: readonly Vec[]; lines: readonly (readonly [number, number])[] }>;
const ring = (n: number, r: number, z: number, turn = 0): Vec[] => Array.from({ length: n }, (_, i): Vec => { const a = turn + (i / n) * 2 * Math.PI; return [Math.cos(a) * r, Math.sin(a) * r, z]; });
const loop = (first: number, n: number): [number, number][] => Array.from({ length: n }, (_, i): [number, number] => [first + i, first + ((i + 1) % n)]);
const prism = (n: number, r0: number, z0: number, r1: number, z1: number, turn = 0): Model => ({
  points: [...ring(n, r0, z0, turn), ...ring(n, r1, z1, turn)], lines: [...loop(0, n), ...loop(n, n), ...Array.from({ length: n }, (_, i): [number, number] => [i, n + i])],
});
const join = (...models: readonly Model[]): Model => models.reduce((all, { points, lines }) => ({
  points: [...all.points, ...points], lines: [...all.lines, ...lines.map(([a, b]): [number, number] => [a + all.points.length, b + all.points.length])],
}), { points: [], lines: [] });
const moved = ({ points, lines }: Model, [dx, dy, dz]: Vec, scale = 1): Model => ({ points: points.map(([x, y, z]): Vec => [x * scale + dx, y * scale + dy, z * scale + dz]), lines });

/** A dart that hovers. */
const DART: Model = { points: [[0.42, 0, 0.3], [-0.3, 0.27, 0.22], [-0.16, 0, 0.3], [-0.3, -0.27, 0.22], [-0.14, 0, 0.62]], lines: [[0, 1], [1, 2], [2, 3], [3, 0], [0, 4], [1, 4], [3, 4], [2, 4]] };
/** Two jaws. `open` is how far. */
const jaws = (open: number): Model => {
  const half = (side: number): Model => {
    const a = side * (0.1 + open * 0.75);
    const at = (x: number, y: number, z: number): Vec => [x * Math.cos(a) - y * Math.sin(a) - 0.18, x * Math.sin(a) + y * Math.cos(a), z];
    return { points: [at(0, 0, 0.1), at(0.6, 0, 0.12), at(0.42, side * 0.27, 0.2), at(0.05, side * 0.34, 0.3), at(0.1, side * 0.08, 0.6)], lines: [[0, 1], [1, 2], [2, 3], [3, 0], [4, 0], [4, 1], [4, 2], [4, 3]] };
  };
  return join(half(1), half(-1));
};
const TURRET = join(prism(6, 0.34, 0, 0.26, 0.24), moved({ points: [[-0.2, 0.13, 0.28], [-0.2, -0.13, 0.28], [0.12, -0.1, 0.28], [0.12, 0.1, 0.28], [-0.08, 0, 0.6], [0.5, 0, 0.4]], lines: [[0, 1], [1, 2], [2, 3], [3, 0], [0, 4], [1, 4], [2, 4], [3, 4], [2, 5], [3, 5], [4, 5]] }, [0, 0, 0]));
const BLADE: Model = {
  points: [[0, 0, 0.04], [0, 0, 0.2], [0.19, 0, 0.24], [-0.19, 0, 0.24], [0.08, 0, 0.24], [-0.08, 0, 0.24], [0.08, 0, 0.72], [-0.08, 0, 0.72], [0, 0, 0.9], [0.05, 0, 0.02], [-0.05, 0, 0.02], [0, 0, 0.3], [0, 0, 0.66]],
  lines: [[0, 1], [2, 3], [1, 2], [1, 3], [4, 6], [5, 7], [6, 8], [7, 8], [9, 10], [11, 12]],
};
const CROSS: Model = { points: [[-0.09, 0, 0.28], [0.09, 0, 0.28], [0, 0, 0.19], [0, 0, 0.37]], lines: [[0, 1], [2, 3]] };
const FLASK = join(prism(6, 0.13, 0.08, 0.21, 0.26), moved(prism(6, 0.21, 0, 0.06, 0.2), [0, 0, 0.26]), moved(prism(4, 0.08, 0, 0.08, 0.1), [0, 0, 0.48]));
const GEM = join(prism(4, 0.02, 0, 0.17, 0.16), prism(4, 0.17, 0.16, 0.02, 0.36));

type Pose = Readonly<{ x: number; y: number; z?: number; turn?: number; scale?: number; /** 0 whole, 1 in pieces. */ apart?: number; shake?: number; /** Leans back, so that the camera sees all of its height. */ leans?: boolean }>;
function show({ points, lines }: Model, { x, y, z = 0, turn = 0, scale = 1, apart = 0, shake = 0, leans = false }: Pose, color: Color, strength: number): void {
  const [c, s] = [Math.cos(turn) * scale, Math.sin(turn) * scale];
  const place = ([px, py, pz]: Vec): Vec => leans
    ? [x + px * c - py * s, y + 0.28 + (px * s + py * c) * 0.4 - pz * scale * 0.86, z + pz * scale * 0.5]
    : [x + px * c - py * s, y + px * s + py * c, z + pz * scale];
  lines.forEach(([a, b], i) => {
    let [from, to] = [place(points[a]), place(points[b])];
    if (apart > 0 || shake > 0) {
      const far = apart * 1.1 + shake * 0.16;
      const [ox, oy, oz] = [0, 1, 2].map((k) => (noise(i, k, shake > 0 ? Math.floor(shake * 40) : 0) - 0.5) * 2 * far);
      const up = oz + apart * 0.5 - apart * apart * 0.6, spin = apart * (noise(i, 7) - 0.5) * 5;
      const middle: Vec = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2];
      const turned = ([px, py, pz]: Vec): Vec => [middle[0] + ox + (px - middle[0]) * Math.cos(spin) - (pz - middle[2]) * Math.sin(spin), py + oy, middle[2] + up + (px - middle[0]) * Math.sin(spin) + (pz - middle[2]) * Math.cos(spin)];
      [from, to] = [turned(from), turned(to)];
    }
    beamOf(color, strength).line(seen(from), seen(to));
  });
}

// --- The room ---

/** How much light falls on a tile, which is how far foes see. */
const lightAt = (told: Told, lamp: Cell, x: number, y: number, hero: Cell): number => {
  const sinceLamp = told.lamp === undefined || told.lamp < 0 ? 1 : smooth(told.lamp / 0.4);
  const on = told.shows.lit ? sinceLamp : 1 - sinceLamp;
  return clamp(Math.max(on * (1.15 - Math.hypot(x - lamp.x, y - lamp.y) * 0.13), 0.6 - Math.hypot(x - hero.x, y - hero.y) * 0.2, 0.1));
};

function drawFloor({ now }: Scene, told: Told, hero: Cell): void {
  for (let y = 0; y <= HIGH; y++) for (let x = 0; x <= WIDE; x++) {
    const light = lightAt(told, now.lamp, x - 0.5, y - 0.5, hero) * 0.5;
    const inWall = [[-1, -1], [0, -1], [-1, 0], [0, 0]].every(([dx, dy]) => (now.tiles[y + dy]?.[x + dx] ?? "#") !== ".");
    if (light < 0.06 || inWall) continue;
    // Only the corners of the tiles: a wall is all lines, and floor is nearly nothing
    const long = 0.1;
    if (x < WIDE && x > 0) path(AMBER, light, [[x - long, y, 0], [x + long, y, 0]]);
    if (y < HIGH && y > 0) path(AMBER, light, [[x, y - long, 0], [x, y + long, 0]]);
  }
  const edge: Vec[] = [];
  for (let x = 0; x < WIDE; x++) edge.push([x, 0, 0]);
  for (let y = 0; y < HIGH; y++) edge.push([WIDE, y, 0]);
  for (let x = WIDE; x > 0; x--) edge.push([x, HIGH, 0]);
  for (let y = HIGH; y > 0; y--) edge.push([0, y, 0]);
  path(AMBER, 0.6, edge, true);
  // The wall behind, with a window for every tile, and the two side walls that come down from it
  const high = wall;
  for (let x = 0; x < WIDE; x++) {
    const light = 0.14 + 0.35 * lightAt(told, now.lamp, x, -0.5, hero);
    path(AMBER, light, [[x, 0, high], [x + 1, 0, high]]);
    path(AMBER, light * 0.8, [[x, 0, 0], [x, 0, high]]);
    path(AMBER, light * 0.6, [[x + 0.25, 0, 0.6], [x + 0.75, 0, 0.6], [x + 0.75, 0, high - 0.5], [x + 0.5, 0, high - 0.25], [x + 0.25, 0, high - 0.5]], true);
  }
  for (const x of [0, WIDE]) {
    path(AMBER, 0.4, [[x, 0, 0], [x, 0, high], [x, 1.2, high * 0.62], [x, 2.8, 0.42], [x, HIGH, 0.12], [x, HIGH, 0]]);
    for (let y = 1; y < 5; y++) path(AMBER, 0.22, [[x, y, 0], [x, y, y < 1.5 ? 1.02 : y < 2.8 ? 0.72 : 0.44 - (y - 3) * 0.05]]);
  }
}

const WALL = 0.54;
/** Blocks that touch are one: only their outline is drawn. */
function drawWall({ now: { tiles, lamp } }: Scene, told: Told, x: number, y: number, hero: Cell): void {
  const is = (dx: number, dy: number): boolean => tiles[y + dy]?.[x + dx] === "#";
  const light = 0.3 + 0.7 * lightAt(told, lamp, x, y, hero);
  const [a, b] = [0.05, 0.95];
  const corners = { left: is(-1, 0) ? 0 : a, right: is(1, 0) ? 1 : b, back: is(0, -1) ? 0 : a, front: is(0, 1) ? 1 : b };
  const at = (cx: number, cy: number, z: number): Vec => [x + cx, y + cy, z];
  const { left, right, back, front } = corners;
  hide(TOP, at(left, back, WALL), at(right, back, WALL), at(right, front, WALL), at(left, front, WALL));
  hide(SIDE, at(left, front, 0), at(right, front, 0), at(right, front, WALL), at(left, front, WALL));
  if (!is(-1, 0) && x > 3) hide(SIDE, at(left, back, 0), at(left, front, 0), at(left, front, WALL), at(left, back, WALL));
  if (!is(1, 0) && x < 3) hide(SIDE, at(right, back, 0), at(right, front, 0), at(right, front, WALL), at(right, back, WALL));
  if (!is(0, -1)) path(AMBER, light, [at(left, back, WALL), at(right, back, WALL)]);
  if (!is(-1, 0)) path(AMBER, light, [at(left, back, WALL), at(left, front, WALL)]);
  if (!is(1, 0)) path(AMBER, light, [at(right, back, WALL), at(right, front, WALL)]);
  if (!is(0, 1)) {
    path(AMBER, light, [at(left, front, WALL), at(right, front, WALL)]);
    path(AMBER, light * 0.8, [at(left, front, 0), at(right, front, 0)]);
    for (let i = 1; i < 5; i++) path(AMBER, light * 0.28, [at(mix(left, right, i / 5), front, 0), at(mix(left, right, i / 5), front, WALL)]);
  }
  if (!is(-1, 0) && !is(0, 1)) path(AMBER, light, [at(left, front, 0), at(left, front, WALL)]);
  if (!is(1, 0) && !is(0, 1)) path(AMBER, light, [at(right, front, 0), at(right, front, WALL)]);
}

function drawWater({ time, now: { tiles } }: Scene, x: number, y: number): void {
  for (let k = 0; k < 4; k++) {
    const line: Vec[] = [];
    for (let i = 0; i <= 5; i++) {
      const px = x + i / 5, py = y + (k + 0.5) / 4;
      line.push([px, py, -0.12 + 0.07 * Math.sin(px * 4 + time * 2.1 + py * 2.3) * Math.sin(py * 3 - time * 1.3)]);
    }
    path(BLUE, 0.75, line);
  }
  if (tiles[y - 1]?.[x] !== "~") path(BLUE, 0.5, [[x, y, 0], [x + 1, y, 0]]);
  if (tiles[y + 1]?.[x] !== "~") path(BLUE, 0.5, [[x, y + 1, 0], [x + 1, y + 1, 0]]);
  if (tiles[y][x - 1] !== "~") path(BLUE, 0.5, [[x, y, 0], [x, y + 1, 0]]);
  if (tiles[y][x + 1] !== "~") path(BLUE, 0.5, [[x + 1, y, 0], [x + 1, y + 1, 0]]);
}

function drawStairs({ now, time }: Scene): void {
  const middle = ({ x, y }: Cell): { x: number; y: number } => ({ x: x + 0.5, y: y + 0.5 });
  // The stairs are a shaft. Its squares run down when they are open
  const { x: sx, y: sy } = middle(now.stairs);
  const open = now.hero.key;
  for (let i = 0; i < 5; i++) {
    const deep = open ? (i + ((time * 1.6) % 1)) / 5 : i / 5;
    const r = 0.44 * (1 - deep * 0.75);
    path(GREEN, open ? 1 - deep * 0.7 : 0.3, ring(4, r * 1.41, -deep * 0.9, Math.PI / 4).map(([x, y, z]): Vec => [sx + x, sy + y, z]), true);
  }
  if (!open) for (const side of [-1, 1]) path(GREEN, 0.55, [[sx - 0.3, sy - 0.3 * side, 0], [sx + 0.3, sy + 0.3 * side, 0]]);
}

function drawChest(chest: { x: number; y: number }, { shows, key }: Told, time: number): void {
  const lid = shows.chestOpen ? smooth((key ?? 1) / 0.25) : 0;
  const box = (z0: number, z1: number, shift: number): Model => ({
    points: [[-0.34, -0.24, z0], [0.34, -0.24, z0], [0.34, 0.24, z0], [-0.34, 0.24, z0], [-0.34, -0.24 - shift, z1], [0.34, -0.24 - shift, z1], [0.34, 0.24 - shift * 1.8, z1 + shift * 0.6], [-0.34, 0.24 - shift * 1.8, z1 + shift * 0.6]],
    lines: [...loop(0, 4), ...loop(4, 4), [0, 4], [1, 5], [2, 6], [3, 7]],
  });
  show(box(0, 0.26, 0), chest, GREEN, lid ? 0.35 : 1);
  show(box(0.26, 0.42, lid * 0.3), chest, GREEN, lid ? 0.35 : 1);
  if (!lid) show(moved(prism(4, 0.07, 0, 0.07, 0.12), [0, 0.27, 0.18]), chest, ICE, 0.9);
  if (key !== undefined && key > 0 && key < 0.9) drawKey(chest.x, chest.y, 0.4 + key * 1.1, time * 5, 1 - key * 0.8);
}

function drawThings({ now, time }: Scene, told: Told, row: number): void {
  const middle = ({ x, y }: Cell): { x: number; y: number } => ({ x: x + 0.5, y: y + 0.5 });
  const { shows } = told;
  if (now.chest.y === row) drawChest(middle(now.chest), told, time);
  // The lamp: a mast with a crystal
  if (now.lamp.y === row) {
    const lamp = middle(now.lamp), lit = shows.lit;
    show(prism(3, 0.24, 0, 0.03, 0.66), lamp, AMBER, lit ? 1 : 0.4);
    show(moved(GEM, [0, 0, 0.62], 1.25), { ...lamp, turn: lit ? time * 1.7 : 0.4 }, lit ? ICE : AMBER, lit ? 1 : 0.35);
  }
  // Both turn to and fro, and never show only their edge
  const float = Math.sin(time * 2.4) * 0.05 + 0.08, turn = Math.sin(time * 1.3) * 0.55;
  const potion = now.potion ?? now.hero, sword = now.sword ?? now.hero;
  if (shows.potion && potion.y === row) {
    const at = middle(potion);
    show(FLASK, { ...at, z: float, turn, scale: 1.3, leans: true }, GREEN, 0.85);
    show(CROSS, { ...at, z: float + 0.05, turn: 0, scale: 1.3, leans: true }, ICE, 1);
  }
  if (shows.sword && sword.y === row) show(BLADE, { ...middle(sword), z: float, turn, scale: 1.1, leans: true }, GREEN, 1);
}

/** Rings of light that run over the floor while the lamp burns. */
function drawRings({ now, time }: Scene, told: Told): void {
  if (!told.shows.lit) return;
  for (let i = 0; i < 2; i++) {
    const t = (time * 0.35 + i / 2) % 1;
    path(AMBER, (1 - t) * 0.45, ring(28, 0.3 + t * 2, 0.01).map(([x, y, z]): Vec => [now.lamp.x + 0.5 + x, now.lamp.y + 0.5 + y, z]), true);
  }
}

function drawKey(x: number, y: number, z: number, turn: number, strength: number): void {
  const at = (px: number, pz: number): Vec => [x + px * Math.cos(turn), y + px * Math.sin(turn), z + pz];
  path(GREEN, strength, Array.from({ length: 7 }, (_, i) => at(Math.sin((i / 6) * 6.283) * 0.12, 0.36 + Math.cos((i / 6) * 6.283) * 0.12)));
  path(GREEN, strength, [at(0, 0.24), at(0, 0), at(0.13, 0), at(0.13, 0.05)]);
  path(GREEN, strength, [at(0, 0.09), at(0.1, 0.09)]);
}

/** The tile or the line that somebody is about to hit: a dashed line that runs, and a cross-hatched tile. */
function drawAim({ now, time }: Scene, { from, aim, kind, aimed }: Actor): void {
  if (!aim) return;
  const appear = aimed === undefined ? 1 : smooth(aimed / 0.2);
  const foe = now.foes.find(({ x, y }) => x === from.x && y === from.y);
  const cells = kind === "hunter" || !foe ? [{ x: from.x + STEP[aim].x, y: from.y + STEP[aim].y }] : lineOf({ ...now, hero: { ...now.hero, x: -9 } }, foe, aim);
  const pulse = 0.55 + 0.3 * Math.sin(time * 7);
  cells.forEach(({ x, y }, i) => {
    if ((i + 1) / cells.length > appear + 0.01) return;
    if (kind === "hunter") {
      const p = 0.07;
      path(RED, pulse + 0.2, [[x + p, y + p, 0.01], [x + 1 - p, y + p, 0.01], [x + 1 - p, y + 1 - p, 0.01], [x + p, y + 1 - p, 0.01]], true);
      for (let k = 1; k < 4; k++) path(RED, pulse * 0.6, [[x + p, y + mix(p, 1 - p, k / 4), 0.01], [x + mix(p, 1 - p, k / 4), y + p, 0.01]]);
      return;
    }
    const along = STEP[aim];
    for (let k = 0; k < 3; k++) {
      const t = (k + ((time * 2.5) % 1)) / 3 - 0.5;
      const [px, py] = [x + 0.5 + along.x * t, y + 0.5 + along.y * t];
      const [bx, by] = [-along.x * 0.1, -along.y * 0.1];
      path(RED, pulse + 0.1, [[px + bx + by, py + by - bx, 0.3], [px, py, 0.3], [px + bx - by, py + by + bx, 0.3]]);
    }
  });
}

function drawActor(scene: Scene, actor: Actor): void {
  const { time, calm } = scene;
  const { kind, facing, attack, hurt, died, target, shot, step, from, to, id } = actor;
  const goes = step < 1;
  const { x, y } = between(actor, smooth(step));
  const lunge = attack !== undefined && attack > 0 && !shot ? Math.sin(clamp(attack / 0.18) * Math.PI) * 0.45 : 0;
  const pose = {
    x: x + 0.5 + STEP[facing].x * lunge, y: y + 0.5 + STEP[facing].y * lunge, turn: TURN[facing],
    scale: 1.32, z: (kind === "hero" ? 0.05 + 0.03 * Math.sin(time * 3) : 0) + Math.sin(step * Math.PI) * 0.12,
    apart: died !== undefined && died > 0 ? died / 1.1 : 0, shake: hurt !== undefined && hurt > 0 && hurt < 0.3 && !calm ? 0.3 - hurt : 0,
  };
  if (pose.apart > 1) return;
  const strength = died !== undefined && died > 0 ? 1 - died / 1.2 : 1;
  const color = kind === "hero" ? ICE : kind === "hunter" ? RED : PINK;
  const ready = actor.aim ? 1 : 0;
  const model = kind === "hero" ? DART : kind === "shooter" ? TURRET : jaws(ready ? 0.75 + 0.12 * Math.sin(time * 9) : 0.24 + 0.1 * Math.sin(time * 2.6 + id));
  // The glass glows on where somebody was
  if (goes) for (let k = 1; k < 5; k++) {
    const late = between(actor, smooth(Math.max(0, step - k * 0.16)));
    show(model, { ...pose, x: late.x + 0.5, y: late.y + 0.5 }, color, 0.34 - k * 0.07);
  } else if (from.x !== to.x || from.y !== to.y) {
    const rest = 1 - clamp((scene.since - TEMPO.step) / 0.5);
    if (rest > 0) path(color, rest * 0.4, [[from.x + 0.5, from.y + 0.5, 0.3], [to.x + 0.5, to.y + 0.5, 0.3]]);
  }
  show(model, pose, color, strength);
  // An eye between its jaws, that opens before it bites
  if (kind === "hunter" && pose.apart === 0) show(moved(GEM, [0, 0, 0]), { ...pose, x: pose.x - Math.cos(pose.turn) * 0.1, y: pose.y - Math.sin(pose.turn) * 0.1, z: pose.z + 0.3, turn: time * (ready ? 6 : 1.2), scale: ready ? 1.1 : 0.7 }, ready ? ICE : RED, strength);
  if (kind === "hero") {
    if (scene.now.hero.sword) show(BLADE, { ...pose, x: pose.x + Math.cos(pose.turn + 1.4) * 0.32, y: pose.y + Math.sin(pose.turn + 1.4) * 0.32, turn: 0, scale: 0.8, leans: true }, GREEN, strength);
  } else if (died === undefined || died < 0) {
    // Its HP: one bar over its head for each
    for (let i = 0; i < actor.hp; i++) {
      const [px, py] = seen([pose.x, pose.y, 1.08]);
      const left = px + (i - (actor.hp - 1) / 2) * 7;
      beamOf(color, 1).line([left, py - 13], [left, py - 7]);
    }
  }
  if (shot && target && attack !== undefined && attack > 0 && attack < 0.28) {
    const t = clamp(attack / TEMPO.hit), fade = 1 - attack / 0.28;
    const a: Vec = [from.x + 0.5, from.y + 0.5, 0.4], b: Vec = [mix(from.x, target.x, t) + 0.5, mix(from.y, target.y, t) + 0.5, 0.4];
    for (let k = 0; k < 3; k++) path(k ? RED : ICE, fade, [a, b]);
  }
  if (hurt !== undefined && hurt > 0 && hurt < 0.35) {
    // Sparks run out in a star
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * 6.283 + id, far = 0.25 + hurt * 2.2, end = far + 0.3 * (1 - hurt / 0.35);
      path(kind === "hero" ? RED : ICE, 1 - hurt / 0.35, [[pose.x + Math.cos(a) * far, pose.y + Math.sin(a) * far, 0.35], [pose.x + Math.cos(a) * end, pose.y + Math.sin(a) * end, 0.35]]);
    }
  }
}

// --- What is written on the glass ---

const text = (words: string, x: number, y: number, size: number, align: number, color: Color, strength = 1): void => write(words, x, y, size, align, (line) => {
  const beam = beamOf(color, strength);
  if (line.length === 1) beam.line(line[0], line[0]);
  for (let i = 1; i < line.length; i++) beam.line(line[i - 1], line[i]);
});

/** A heart on a screen: as many beats as there is HP. */
function drawPulse({ time, view: { area }, now }: Scene, { hero }: Told): void {
  const left = area.x + 66, wide = area.w - 150, y = 42;
  const color = hero.hp <= 2 ? RED : hero.hurt !== undefined && hero.hurt > 0 && hero.hurt < 0.4 ? RED : GREEN;
  const slot = wide / MAX_HP;
  const points: Flat[] = [[left, y]];
  for (let i = 0; i < MAX_HP; i++) {
    const x = left + i * slot, high = i < hero.hp ? 1 : 0.06;
    const beat = 1 + 0.25 * Math.max(0, Math.sin(time * 5 - i * 0.9));
    points.push([x + slot * 0.3, y], [x + slot * 0.4, y + 5 * high], [x + slot * 0.52, y - 20 * high * beat], [x + slot * 0.66, y + 12 * high], [x + slot * 0.76, y], [x + slot, y]);
  }
  const spot = left + ((time * 0.45) % 1) * wide;
  for (let i = 1; i < points.length; i++) {
    const behind = ((spot - points[i][0] + wide) % wide) / wide;
    beamOf(color, 1 - behind * 0.55).line(points[i - 1], points[i]);
  }
  text("HP", area.x + 18, y - 15, 9, 0, color, 0.7);
  text(`${hero.hp}`, area.x + 18, y, 18, 0, color);
  // What the hero carries
  const right = area.x + area.w - 22;
  const mark = (x: number, on: boolean, lines: readonly (readonly Flat[])[]): void => { for (const line of lines) for (let i = 1; i < line.length; i++) beamOf(GREEN, on ? 1 : 0.18).line([x + line[i - 1][0], y + line[i - 1][1]], [x + line[i][0], y + line[i][1]]); };
  mark(right - 28, now.hero.sword, [[[0, -18], [0, 7]], [[-6, 7], [6, 7]], [[0, 7], [0, 13]]]);
  mark(right, now.hero.key, [[[0, -18], [5, -14], [5, -9], [0, -5], [-5, -9], [-5, -14], [0, -18]], [[0, -5], [0, 13], [7, 13]], [[0, 6], [5, 6]]]);
}

function drawButtons({ view: { buttons } }: Scene): void {
  for (const { x, y, w, h, label, on, held, id } of buttons) {
    const color = id === "new" ? GREEN : on ? ICE : AMBER, strength = on || held ? 1 : 0.55;
    const c = 7, [l, t, r, b] = [x + 2, y + 6, x + w - 2, y + h - 6];
    const corners: Flat[][] = on || held ? [[[l, t], [r, t], [r, b], [l, b], [l, t]]] : [[[l, t + c], [l, t], [l + c, t]], [[r - c, t], [r, t], [r, t + c]], [[r, b - c], [r, b], [r - c, b]], [[l + c, b], [l, b], [l, b - c]]];
    for (const line of corners) for (let i = 1; i < line.length; i++) beamOf(color, strength).line(line[i - 1], line[i]);
    text(label, x + w / 2, y + h / 2 - 5, 10, 0.5, color, strength);
  }
}

const flush = (): void => { for (const beam of beams.values()) beam.flush(); };

// --- The glass ---

const screen = createShaderFromSource("tube-glass", `
fn grain(p: vec2<f32>) -> f32 { return fract(sin(dot(p, vec2<f32>(12.9898, 78.233))) * 43758.5453); }
@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
  let size = shader_params.values[0].xy;
  let p = (in.tex_coords - 0.5) * 2.0;
  let r = dot(p * vec2<f32>(0.85, 0.72), p * vec2<f32>(0.85, 0.72));
  let q = in.tex_coords * size;
  // Round corners of the tube
  let d = abs(p) * size * 0.5 - (size * 0.5 - vec2<f32>(26.0));
  let corner = length(max(d, vec2<f32>(0.0))) - 26.0;
  let inside = 1.0 - smoothstep(-3.0, 1.0, corner);
  let haze = to_linear(vec3<f32>(0.09, 0.065, 0.06)) * (1.15 - r) + to_linear(vec3<f32>(0.13, 0.055, 0.025)) * shader_params.values[0].z * max(0.0, 0.9 - r);
  let mesh = 0.9 + 0.1 * sin(q.y * 2.1);
  let shine = 0.012 * smoothstep(0.35, 0.0, abs(p.x * 0.5 + p.y * 0.86 + 0.72)) ;
  let rim = 0.02 * smoothstep(-9.0, -1.0, corner);
  let color = haze * mesh + vec3<f32>(shine) + rim + (grain(q + shader_params.time) - 0.5) * 0.002;
  return vec4<f32>(max(color, vec3<f32>(0.0)) * inside, 1.0);
}`);

export const tube: Look = {
  id: "tube", name: "Tube",
  background: rgb(0, 0, 0),
  placeOf({ x, y }, view) {
    const [px, py] = seen([x + 0.5, y + 0.5, 0]);
    return { x: px, y: py };
  },
  cellAt: (x, y, view) => nearestCell(tube, x, y, view),
  draw(scene) {
    const { view, now, time, calm } = scene;
    const told = tell(scene, TEMPO);
    const { hero } = told;
    const place = between(hero, smooth(hero.step));
    const hit = hero.hurt !== undefined && hero.hurt > 0 && hero.hurt < 0.22 && !calm ? 1 - hero.hurt / 0.22 : 0;
    aimCamera(scene, view, place, hit * 7);
    glow = 8;
    setShaderParam(screen, 0, view.width, view.height, told.shows.lit ? 1 : 0.15);
    drawSprite({ textureId: beam, x: 0, y: 0, w: view.width, h: view.height, shaderId: screen, layer: 0 });

    dim = isEnd(told) ? mix(1, 0.2, clamp((told.ended! - 0.5) / 0.6)) : 1;
    drawFloor(scene, told, place);
    drawRings(scene, told);
    drawStairs(scene);
    now.tiles.forEach((row, y) => [...row].forEach((tile, x) => { if (tile === "~") drawWater(scene, x, y); }));
    for (const actor of told.actors) if (actor.kind !== "hero") drawAim(scene, actor);
    flush();
    // From the back to the front, so that walls hide what is behind them
    for (let y = 0; y < HIGH; y++) {
      for (let x = 0; x < WIDE; x++) if (now.tiles[y][x] === "#") drawWall(scene, told, x, y, place);
      nearer();
      drawThings(scene, told, y);
      for (const actor of told.actors) if (Math.round(between(actor, smooth(actor.step)).y) === y) drawActor(scene, actor);
      flush();
    }
    dim = 1;
    drawPulse(scene, told);
    const { area } = view;
    if (isEnd(told)) {
      const t = clamp((told.ended! - 0.5) / 0.6);
      const won = now.outcome === "won";
      flush();
      text(won ? "Out alive" : "No signal", area.x + area.w / 2, area.h * 0.42, 38, 0.5, won ? GREEN : RED, t);
      text("Tap to play again", area.x + area.w / 2, area.h * 0.42 + 62, 13, 0.5, ICE, t * (0.6 + 0.3 * Math.sin(time * 4)));
    } else text(scene.hint, area.x + area.w / 2, area.h - 22, 11, 0.5, AMBER, 0.8);
    drawButtons(scene);
    flush();
  },
};
