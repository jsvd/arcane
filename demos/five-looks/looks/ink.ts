/**
 * Ink: a sheet of paper, seen straight from above. Everything on it is brush strokes and thinned ink, and every line
 * trembles, because somebody seems to paint it again five times a second. Red is only for what hurts and for the seal.
 *
 * Engine: ribbons and blots as meshes in one buffer, three shaders of its own (paper, brush, blot), blended by multiplying.
 */
import { createShaderFromSource, createSolidTexture, drawSprite, setShaderParam } from "../../../runtime/rendering/index.ts";
import { rgb } from "../../../runtime/ui/index.ts";
import type { Color } from "../../../runtime/ui/index.ts";
import { HIGH, MAX_HP, STEP, WIDE, lineOf } from "../game.ts";
import type { Cell, State } from "../game.ts";
import { write } from "../letters.ts";
import { TURN, between, clamp, createSwarm, isEnd, mix, nearestCell, noise, smooth, tell } from "../look.ts";
import type { Actor, Look, Scene, Told, View } from "../look.ts";

const TEMPO = { step: 0.34, hit: 0.14, foes: 0.24 };
type Point = readonly [x: number, y: number];
const INK = rgb(24, 22, 26), PALE = rgb(96, 94, 100), RED = rgb(196, 38, 24), INDIGO = rgb(62, 92, 122), OCHRE = rgb(196, 136, 62), PAPER = rgb(240, 231, 212);

// --- Shaders ---

const NOISE = `
fn hash(p: vec2<f32>) -> f32 { let q = fract(p * vec2<f32>(0.1031, 0.1030) + 0.137); let d = dot(q, q.yx + 33.33); return fract((q.x + q.y + d) * (d + 7.13)); }
fn wave(p: vec2<f32>) -> f32 {
  let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2<f32>(1.0, 0.0)), u.x), mix(hash(i + vec2<f32>(0.0, 1.0)), hash(i + vec2<f32>(1.0, 1.0)), u.x), u.y);
}`;
/** The sheet: long fibres, clouds, and a night that runs over it from the lamp like thin ink. */
const paperShader = createShaderFromSource("ink-paper", `${NOISE}
@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
  let p = in.world_position;
  let lamp = shader_params.values[0]; // x, y, how far the light reaches, how dark it is outside
  let hero = shader_params.values[1];
  let clouds = wave(p * 0.011) * 0.6 + wave(p * 0.031) * 0.4;
  let fibre = wave(vec2<f32>(p.x * 0.9 + p.y * 0.25, p.y * 0.05)) * wave(vec2<f32>(p.x * 0.06, p.y * 0.8 - p.x * 0.2));
  let grain = wave(p * 1.3);
  var c = to_linear(vec3<f32>(0.953, 0.918, 0.843));
  c *= 1.0 - 0.10 * clouds - 0.10 * smoothstep(0.35, 0.8, fibre) - 0.045 * grain;
  let ragged = (wave(p * 0.045) - 0.5) * 60.0 + (wave(p * 0.16) - 0.5) * 16.0;
  let far = distance(p, lamp.xy) + ragged;
  let near = distance(p, hero.xy) + ragged * 0.4;
  var night = smoothstep(lamp.z - 14.0, lamp.z + 10.0, far) * smoothstep(hero.z - 10.0, hero.z + 26.0, near);
  // The night stays on the room, and leaves the edges of the sheet alone
  let room = shader_params.values[2].xy;
  night *= smoothstep(room.x - 46.0, room.x + 4.0, p.y + ragged * 0.2) * (1.0 - smoothstep(room.y - 4.0, room.y + 60.0, p.y + ragged * 0.2));
  let rim = night * (1.0 - smoothstep(lamp.z + 4.0, lamp.z + 34.0, far)) * 0.35;
  let wash = to_linear(vec3<f32>(0.62, 0.66, 0.72)) * (0.86 + 0.28 * clouds);
  c = mix(c, c * wash * (1.0 - rim), night * lamp.w);
  return vec4<f32>(c, 1.0);
}`);
/** Along x a stroke goes on, across y it has hairs. Dry ones break up where they end. */
const brushShader = createShaderFromSource("ink-brush", `${NOISE}
@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
  let u = in.tex_coords.x; let v = in.tex_coords.y; let p = in.world_position;
  let how = shader_params.values[0]; // how dry, how rough
  let middle = 1.0 - abs(v * 2.0 - 1.0);
  let tooth = wave(p * 0.55) * 0.6 + wave(p * 1.7) * 0.4;
  let body = smoothstep(0.02, 0.34, middle + (tooth - 0.5) * how.y);
  let hairs = wave(vec2<f32>(v * 17.0 + floor(p.x * 0.004) * 7.0, u * 2.2 + p.y * 0.006)) * 0.65 + tooth * 0.35;
  let gone = smoothstep(0.42, 0.68, hairs + (u * u - 0.62) * 0.9 + how.x - 0.5) * step(0.01, how.x);
  let pool = 1.0 + 0.25 * smoothstep(0.35, 0.05, middle) - 0.12 * wave(p * 0.09);
  // Ink takes light away as the eye sees it, not as lamps add it
  let a = 1.0 - pow(1.0 - clamp(body * (1.0 - gone) * in.tint.a * pool, 0.0, 0.97), 2.0);
  return vec4<f32>(in.tint.rgb * a, a);
}`);
/** Thinned ink: pale in the middle, with a dark line where it dried. y is the way from the rim to the middle. */
const blotShader = createShaderFromSource("ink-blot", `${NOISE}
@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
  let p = in.world_position; let how = shader_params.values[0]; // how strong the rim is, how ragged it is
  let rough = (wave(p * 0.12) - 0.5) * 0.9 + (wave(p * 0.42) - 0.5) * 0.5;
  let deep = in.tex_coords.y + rough * how.y;
  let body = smoothstep(0.02, 0.09, deep);
  let rim = smoothstep(0.02, 0.10, deep) * (1.0 - smoothstep(0.10, 0.26, deep));
  let cloud = 0.62 + 0.55 * wave(p * 0.05 + 3.0) - 0.18 * wave(p * 0.9);
  let a = 1.0 - pow(1.0 - clamp(body * in.tint.a * (cloud + rim * how.x), 0.0, 0.97), 1.6);
  return vec4<f32>(in.tint.rgb * a, a);
}`);

// --- The brush ---

const SEGMENTS = 14, RIBBON = (SEGMENTS + 1) * 2, RIBBONS = 180;
const RIM = 40, BLOT = RIM + 1, BLOTS = 60;
const blank = createSolidTexture("ink-blank", rgb(255, 255, 255));

const ribbons = createSwarm(
  Array.from({ length: RIBBON }, (_, i) => [Math.floor(i / 2) / SEGMENTS, i % 2]).flat(),
  Array.from({ length: SEGMENTS }, (_, i) => [0, 1, 2, 2, 1, 3].map((n) => i * 2 + n)).flat(), RIBBONS,
);
const blots = createSwarm(
  Array.from({ length: BLOT }, (_, i) => [0.5, i === RIM ? 1 : 0]).flat(),
  Array.from({ length: RIM }, (_, i) => [i, (i + 1) % RIM, RIM]).flat(), BLOTS,
);

type Kind = "stroke" | "blot" | "cover";
/** Everything of one kind and color on one layer, drawn at once. */
type Pot = { kind: Kind; color: Color; strength: number; dry: number; rough: number; layer: number; vertices: Float32Array; count: number; most: number; size: number };
let pots = new Map<string, Pot>();
function potOf(kind: Kind, color: Color, strength: number, dry: number, rough: number, layer: number, part = 0): Pot {
  const level = Math.max(1, Math.round(clamp(strength) * 12)) / 12;
  const key = `${kind},${color.r},${color.b},${level},${dry},${rough},${layer},${part}`;
  const known = pots.get(key);
  if (known) return known.count < known.most ? known : potOf(kind, color, strength, dry, rough, layer, part + 1);
  const { most, size } = kind === "stroke" ? ribbons : blots;
  const pot: Pot = { kind, color, strength: level, dry, rough, layer, most, size, count: 0, vertices: new Float32Array(most * size) };
  pots.set(key, pot);
  return pot;
}
function pour(pot: Pot): void {
  if (!pot.count) return;
  const { kind, color, strength, dry, rough, layer, vertices, count } = pot;
  const shaderId = kind === "stroke" ? brushShader : blotShader;
  setShaderParam(shaderId, 0, dry, rough);
  (kind === "stroke" ? ribbons : blots).draw(vertices, count, { textureId: blank, tint: color, opacity: strength, layer, ...(kind === "cover" ? {} : { shaderId, blendMode: "multiply" }) });
}

/** The picture is painted again so many times a second. */
let take = 0;
type Style = Readonly<{ color?: Color; strength?: number; width?: number; dry?: number; layer?: number; tremble?: number; /** How much of it is painted already. */ upTo?: number; /** Width at the start, in the middle and at the end. */ press?: readonly [number, number, number]; sharp?: boolean; rough?: number }>;
let seed = 0;

function stroke(points: readonly Point[], { color = INK, strength = 0.92, width = 5, dry = 0, layer = 4, tremble = 0.7, upTo = 1, press = [0.7, 1, 0.35], sharp = false, rough = 0.5 }: Style = {}): void {
  seed++;
  if (upTo <= 0) return;
  const pot = potOf("stroke", color, strength, dry, rough, layer);
  const n = points.length - 1;
  const at = (t: number): Point => {
    const s = clamp(t, 0, 1) * n, i = Math.min(n - 1, Math.floor(s)), f = s - i;
    const [b, c] = [points[i], points[i + 1]];
    if (sharp || n === 1) return [mix(b[0], c[0], f), mix(b[1], c[1], f)];
    const a = points[i - 1] ?? b, d = points[i + 2] ?? c;
    const curve = (k: 0 | 1): number => 0.5 * (2 * b[k] + (c[k] - a[k]) * f + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f * f + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * f * f * f);
    return [curve(0), curve(1)];
  };
  let i = pot.count++ * pot.size;
  let [px, py] = at(0);
  let [nx, ny] = [0, 0];
  for (let k = 0; k <= SEGMENTS; k++) {
    const t = (k / SEGMENTS) * upTo;
    const [x, y] = at(t), [ax, ay] = at(Math.min(1, t + 0.02)), [bx, by] = at(Math.max(0, t - 0.02));
    const long = Math.hypot(ax - bx, ay - by);
    if (long > 1e-4) [nx, ny] = [-(ay - by) / long, (ax - bx) / long];
    const pressure = t < 0.5 ? mix(press[0], press[1], smooth(t * 2)) : mix(press[1], press[2], smooth(t * 2 - 1));
    const half = (width / 2) * pressure + (noise(seed, k, take) - 0.5) * Math.min(width * 0.12, 1.3);
    const [wx, wy] = [(noise(seed, k >> 1, take * 2) - 0.5) * tremble, (noise(seed, k >> 1, take * 2 + 1) - 0.5) * tremble];
    [px, py] = [x + wx, y + wy];
    pot.vertices[i++] = px + nx * half; pot.vertices[i++] = py + ny * half; pot.vertices[i++] = px - nx * half; pot.vertices[i++] = py - ny * half;
  }
}

/** A closed shape around a middle. `radius` gets an angle. */
function blot(x: number, y: number, radius: number | ((angle: number) => number), { color = INK, strength = 0.4, rim = 0.8, ragged = 0.35, layer = 2, wobble = 0.05, cover = false }: { color?: Color; strength?: number; rim?: number; ragged?: number; layer?: number; wobble?: number; cover?: boolean } = {}): void {
  seed++;
  const pot = potOf(cover ? "cover" : "blot", color, strength, rim, ragged, layer);
  let i = pot.count++ * pot.size;
  for (let k = 0; k < RIM; k++) {
    const angle = (k / RIM) * 2 * Math.PI;
    const r = (typeof radius === "number" ? radius : radius(angle)) * (1 + (noise(seed, k, take) - 0.5) * wobble * 2);
    pot.vertices[i++] = x + Math.cos(angle) * r; pot.vertices[i++] = y + Math.sin(angle) * r;
  }
  pot.vertices[i++] = x; pot.vertices[i++] = y;
}
/** A radius for a rectangle with soft corners. */
const square = (w: number, h: number) => (angle: number): number => {
  const [c, s] = [Math.abs(Math.cos(angle)) / w, Math.abs(Math.sin(angle)) / h];
  return 1 / Math.max(c, s, (c + s) * 0.62);
};
const oval = (a: number, b: number, turn = 0) => (angle: number): number => 1 / Math.hypot(Math.cos(angle - turn) / a, Math.sin(angle - turn) / b);

// --- Where things are ---

type Place = Readonly<{ x: number; y: number; t: number }>;
function boardOf({ area }: View): Place {
  const t = Math.min((area.w - 26) / WIDE, (area.h - 128) / HIGH);
  const room = area.h - 128 - t * HIGH;
  return { x: area.x + (area.w - t * WIDE) / 2, y: area.y + 86 + room * 0.45, t };
}
let board: Place = { x: 0, y: 0, t: 52 };
const middle = ({ x, y }: Cell): Point => [board.x + (x + 0.5) * board.t, board.y + (y + 0.5) * board.t];
/** Points in a figure that looks right, to the sheet. One unit is a tile. */
const figure = ([x, y]: Point, turn: number, scale = 1) => {
  const [c, s] = [Math.cos(turn) * board.t * scale, Math.sin(turn) * board.t * scale];
  return (px: number, py: number): Point => [x + px * c - py * s, y + px * s + py * c];
};

// --- The room ---

/** Tiles of one kind that touch, as few rectangles as a simple search finds: thinned ink has no seams. */
function patches(tiles: readonly string[], kind: string): { x: number; y: number; w: number; h: number }[] {
  const left = tiles.map((row) => [...row].map((char) => char === kind));
  const found: { x: number; y: number; w: number; h: number }[] = [];
  for (let y = 0; y < HIGH; y++) for (let x = 0; x < WIDE; x++) {
    if (!left[y][x]) continue;
    let w = 1, h = 1;
    while (left[y][x + w]) w++;
    while (left[y + h]?.slice(x, x + w).every(Boolean)) h++;
    for (let i = 0; i < h; i++) left[y + i].fill(false, x, x + w);
    found.push({ x, y, w, h });
  }
  return found;
}

function drawRoom({ now: { tiles } }: Scene): void {
  const { x: left, y: top, t } = board;
  const [right, bottom] = [left + t * WIDE, top + t * HIGH];
  // Four strokes that do not quite meet
  const rim = 5;
  stroke([[left - rim - 6, top - rim + 1], [(left + right) / 2, top - rim - 2], [right + rim + 3, top - rim]], { width: 9, dry: 0.5, layer: 3 });
  stroke([[right + rim, top - rim - 6], [right + rim + 2, (top + bottom) / 2], [right + rim - 1, bottom + rim + 4]], { width: 8, dry: 0.62, layer: 3 });
  stroke([[left - rim, top - rim - 4], [left - rim - 1, (top + bottom) / 2], [left - rim + 1, bottom + rim + 7]], { width: 9, dry: 0.45, layer: 3 });
  stroke([[left - rim - 5, bottom + rim], [(left + right) / 2, bottom + rim + 2], [right + rim + 6, bottom + rim - 1]], { width: 10, dry: 0.7, layer: 3 });
  const is = (x: number, y: number): boolean => tiles[y]?.[x] === "#";
  const patch = (kind: string, style: Parameters<typeof blot>[3], spread: number): void => {
    for (const { x, y, w, h } of patches(tiles, kind)) blot(left + (x + w / 2) * t, top + (y + h / 2) * t, square((w * t) / 2 + spread, (h * t) / 2 + spread), style);
  };
  patch("~", { color: INDIGO, strength: 0.5, rim: 0.9, ragged: 0.05, layer: 2, wobble: 0.012 }, 3);
  patch("~", { color: INDIGO, strength: 0.34, rim: 0.3, ragged: 0.1, layer: 2, wobble: 0.03 }, -9);
  patch("#", { strength: 0.6, rim: 0.3, ragged: 0.05, layer: 2, wobble: 0.012 }, 2);
  for (let y = 0; y < HIGH; y++) for (let x = 0; x < WIDE; x++) {
    const [cx, cy] = middle({ x, y });
    const h = t / 2;
    if (tiles[y][x] === ".") {
      // Hardly anything: a dot where four tiles meet, and grass here and there
      if (x > 0 && y > 0 && tiles[y - 1][x - 1] === ".") stroke([[cx - h - 1, cy - h], [cx - h + 1.6, cy - h + 0.6]], { width: 3, strength: 0.34, layer: 2, tremble: 0.2 });
      if (noise(x, y, 5) > 0.68) for (let k = 0; k < 3; k++) {
        const [gx, gy] = [cx + (noise(x, y, 6) - 0.5) * t * 0.6 + k * 3.4, cy + (noise(x, y, 7) - 0.5) * t * 0.5];
        stroke([[gx, gy + 4], [gx + (k - 1) * 2, gy - 1], [gx + (k - 1) * 4.5, gy - 5 + Math.abs(k - 1) * 2]], { width: 2, strength: 0.4, layer: 2, tremble: 0.5 });
      }
    } else if (tiles[y][x] === "#") {
      // A rock: a heavy wash, thick strokes where it ends, and thin ones down its sides
      blot(cx + (noise(x, y, 1) - 0.5) * 12, cy + (noise(x, y, 2) - 0.5) * 12, oval(h * 0.75, h * 0.5, noise(x, y) * 3), { strength: 0.45, rim: 0.5, layer: 2 });
      const bow = 1.5 + noise(x, y, 3) * 2;
      const style = { width: 7.5, dry: 0.28, layer: 3, press: [0.8, 1, 0.6] as const };
      if (!is(x, y - 1)) stroke([[cx - h - 1, cy - h + 2], [cx, cy - h - bow + 2], [cx + h + 1, cy - h + 2]], style);
      if (!is(x, y + 1)) stroke([[cx + h + 1, cy + h - 1], [cx, cy + h + bow - 1], [cx - h - 1, cy + h - 1]], { ...style, width: 10 });
      if (!is(x - 1, y)) stroke([[cx - h + 1, cy - h - 1], [cx - h - bow + 2, cy], [cx - h + 1, cy + h + 1]], style);
      if (!is(x + 1, y)) stroke([[cx + h - 1, cy - h - 1], [cx + h + bow - 2, cy], [cx + h - 1, cy + h + 1]], style);
      for (let k = 0; k < 4; k++) {
        const [sx, sy] = [cx + (noise(x, y, 10 + k) - 0.5) * t * 0.62, cy + (noise(x, y, 20 + k) - 0.5) * t * 0.5];
        const long = 6 + noise(x, y, 30 + k) * 9;
        stroke([[sx, sy - long / 2], [sx + 2.5, sy], [sx - 2, sy + long / 2]], { width: 3.4, dry: 0.45, layer: 3, press: [1, 0.7, 0.2] });
      }
    }
  }
}

/** Most strokes are in the room, and there are only four takes of it. So each is worked out once. */
const painted = new Map<string, Map<string, Pot>>();
function paintedRoom(scene: Scene): Map<string, Pot> {
  const key = [take, scene.now.room, board.x, board.y, board.t].join();
  const known = painted.get(key);
  if (known) return known;
  if (painted.size >= 4) painted.clear();
  const others = pots;
  pots = new Map();
  drawRoom(scene);
  const room = pots;
  pots = others;
  painted.set(key, room);
  return room;
}

function drawWater({ now: { tiles }, time }: Scene): void {
  const { t } = board;
  for (let y = 0; y < HIGH; y++) for (let x = 0; x < WIDE; x++) {
    if (tiles[y][x] !== "~") continue;
    const [cx, cy] = middle({ x, y });
    for (let k = 0; k < 3; k++) {
      const drift = Math.sin(time * 0.8 + x * 2 + y + k * 2.1) * 4;
      const [lx, ly] = [cx + drift + (k - 1) * 6, cy + (k - 1) * t * 0.3];
      stroke([[lx - 14, ly], [lx - 5, ly - 2.4], [lx + 5, ly + 1.6], [lx + 14, ly - 0.6]], { color: INDIGO, strength: 0.75, width: 2.6, dry: 0.35, layer: 3, press: [0.3, 1, 0.2] });
    }
  }
}

function drawThings({ now, time }: Scene, told: Told): void {
  const { shows } = told;
  // Stairs: treads that get narrower as they go down
  const s = figure(middle(now.stairs), 0);
  blot(...middle(now.stairs), square(board.t * 0.42, board.t * 0.42), { strength: now.hero.key ? 0.62 : 0.3, rim: 0.6, ragged: 0.12, layer: 2 });
  for (let i = 0; i < 5; i++) {
    const w = 0.4 - i * 0.055, y = -0.36 + i * 0.17;
    stroke([s(-w, y), s(0, y - 0.012), s(w, y)], { width: 5.4 - i * 0.7, dry: 0.2, press: [1, 0.8, 0.7] });
  }
  stroke([s(-0.42, -0.42), s(-0.17, 0.42)], { width: 3 });
  stroke([s(0.42, -0.42), s(0.17, 0.42)], { width: 3 });
  if (!now.hero.key) {
    // A rope with a seal on its knot
    stroke([s(-0.5, 0.06), s(-0.2, 0.16), s(0.2, 0.0), s(0.5, 0.1)], { color: RED, width: 4.4, layer: 5 });
    blot(...s(0, 0.09), square(6.5, 6.5), { color: RED, strength: 0.95, rim: 0, ragged: 0.1, layer: 5 });
  }

  const c = figure(middle(now.chest), 0);
  if (shows.chestOpen) {
    blot(...c(0, 0.05), square(board.t * 0.34, board.t * 0.23), { strength: 0.75, rim: 0.3, ragged: 0.1 });
    const lid = smooth((told.key ?? 1) / 0.3) * 0.3;
    for (const y of [-0.2 - lid, 0.02 - lid]) stroke([c(-0.36, y), c(0.36, y - 0.02)], { width: 3.6 });
    stroke([c(-0.36, -0.2 - lid), c(-0.35, 0.02 - lid)], { width: 3 });
    stroke([c(0.36, -0.2 - lid), c(0.35, 0.02 - lid)], { width: 3 });
  } else blot(...c(0, 0), square(board.t * 0.36, board.t * 0.27), { color: OCHRE, strength: 0.55, rim: 0.4, ragged: 0.1 });
  stroke([c(-0.38, -0.24), c(0.38, -0.25)], { width: 4.6, sharp: true });
  stroke([c(0.37, -0.26), c(0.36, 0.28)], { width: 4.6 });
  stroke([c(0.38, 0.27), c(-0.38, 0.28)], { width: 5.6 });
  stroke([c(-0.37, 0.28), c(-0.36, -0.26)], { width: 4.6 });
  if (!shows.chestOpen) {
    for (const x of [-0.2, 0.2]) stroke([c(x, -0.24), c(x + 0.01, 0.27)], { width: 2.6, dry: 0.3 });
    blot(...c(0, 0.02), square(6.5, 6.5), { color: RED, strength: 0.95, rim: 0, ragged: 0.1, layer: 5 });
  }
  if (told.key !== undefined && told.key > 0 && told.key < 1) drawKey(c(0, -0.1 - told.key * 0.55), 1 - smooth(told.key * 1.4 - 0.4), 5);

  // The lamp from above: a roof with six sides, and rays while it burns
  const [lx, ly] = middle(now.lamp);
  if (shows.lit) for (let i = 0; i < 18; i++) {
    const a = (i / 18) * 2 * Math.PI + 0.1, from = board.t * 0.5, long = (i % 2 ? 0.2 : 0.38) * board.t * (1 + 0.12 * Math.sin(time * 5 + i * 2));
    stroke([[lx + Math.cos(a) * from, ly + Math.sin(a) * from], [lx + Math.cos(a) * (from + long), ly + Math.sin(a) * (from + long)]], { color: OCHRE, width: 2.6, strength: 0.8, dry: 0.4, layer: 2, press: [1, 0.7, 0.2] });
  }
  const six = (r: number): Point[] => Array.from({ length: 7 }, (_, i): Point => [lx + Math.cos((i / 6) * 2 * Math.PI) * r * board.t, ly + Math.sin((i / 6) * 2 * Math.PI) * r * board.t]);
  blot(lx, ly, board.t * 0.36, { color: PAPER, strength: 1, layer: 3, cover: true });
  blot(lx, ly, board.t * 0.36, shows.lit ? { color: OCHRE, strength: 0.5, layer: 3 } : { strength: 0.6, layer: 3 });
  stroke(six(0.38), { width: 4.6, sharp: true, press: [0.9, 1, 0.8] });
  for (let i = 0; i < 6; i++) stroke([[lx, ly], six(0.38)[i]], { width: 2.4, press: [1.4, 0.7, 0.5] });
  blot(lx, ly, board.t * 0.12, { color: shows.lit ? RED : INK, strength: 0.95, rim: 0, layer: 5, ragged: 0.15 });

  if (shows.potion) {
    // A gourd with a red cord
    const p = figure(middle(now.potion ?? now.hero), -0.5 + Math.sin(time * 1.4) * 0.06);
    blot(...p(0, 0.14), board.t * 0.2, { color: OCHRE, strength: 0.75, rim: 0.7, layer: 3 });
    blot(...p(0, -0.14), board.t * 0.13, { color: OCHRE, strength: 0.75, rim: 0.7, layer: 3 });
    stroke([p(-0.03, -0.02), p(-0.21, 0.1), p(-0.12, 0.33), p(0.12, 0.33), p(0.21, 0.1), p(0.03, -0.02), p(0.13, -0.15), p(0, -0.27), p(-0.13, -0.15), p(-0.02, -0.02)], { width: 3.2, press: [0.8, 1, 0.8] });
    stroke([p(0, -0.27), p(0.03, -0.38)], { width: 4.6 });
    stroke([p(-0.12, -0.03), p(0, 0.01), p(0.12, -0.04), p(0.24, 0.08), p(0.2, 0.2)], { color: RED, width: 3, layer: 5 });
  }
  if (shows.sword) drawSword(figure(middle(now.sword ?? now.hero), -0.8 + Math.sin(time * 1.4) * 0.05), 0, 4);
}

/** A blade that points along x, with its guard at the middle of the figure. */
function drawSword(at: (x: number, y: number) => Point, back: number, layer: number): void {
  stroke([at(-0.1 - back, 0), at(0.2 - back, 0.02), at(0.5 - back, -0.02)], { width: 7, dry: 0.12, layer, press: [0.9, 0.8, 0.15] });
  stroke([at(-0.12 - back, -0.12), at(-0.12 - back, 0.12)], { width: 4, layer });
  stroke([at(-0.12 - back, 0), at(-0.32 - back, 0.01)], { width: 5, layer, press: [1, 1, 0.9] });
  stroke([at(-0.32 - back, 0.01), at(-0.42 - back, 0.09), at(-0.38 - back, 0.2)], { color: RED, width: 3, layer: layer + 1 });
}
function drawKey([x, y]: Point, strength: number, layer: number): void {
  const style = { width: 3.4, strength, layer };
  stroke(Array.from({ length: 8 }, (_, i): Point => [x + Math.sin((i / 7) * 6.283) * 5.5, y - 7 + Math.cos((i / 7) * 6.283) * 5.5]), style);
  stroke([[x, y - 1.5], [x, y + 14]], style);
  stroke([[x, y + 13], [x + 6, y + 13]], style);
  stroke([[x, y + 8], [x + 5, y + 8]], style);
}

// --- Who lives there. All of them look right, and are seen from above ---

function drawHero(at: (x: number, y: number) => Point, scene: Scene, { step }: Actor, center: Point): void {
  const { t } = board;
  const sway = step < 1 ? Math.sin(step * Math.PI * 2) * 0.05 : Math.sin(scene.time * 1.6) * 0.012;
  // A cloak behind, a staff or the sword at the side, and the hat over everything
  stroke([at(-0.1, -0.2), at(-0.33, -0.17 + sway), at(-0.42, 0.02 + sway * 2), at(-0.33, 0.2 + sway), at(-0.08, 0.2)], { width: 9, layer: 5, dry: 0.35, press: [0.8, 1.2, 0.8] });
  if (scene.now.hero.sword) drawSword(figure(at(0.2, 0.32), Math.atan2(at(1, 0)[1] - at(0, 0)[1], at(1, 0)[0] - at(0, 0)[0]) - 0.15), 0, 5);
  else stroke([at(-0.36, 0.36), at(0.1, 0.33), at(0.5, 0.31)], { width: 3.4, layer: 5, press: [0.8, 1, 0.7] });
  const [hx, hy] = at(0.03, sway);
  blot(hx, hy, t * 0.305, { color: PAPER, strength: 1, layer: 6, cover: true });
  blot(hx, hy, t * 0.31, { color: OCHRE, strength: 0.36, rim: 0.5, layer: 6 });
  const turn = Math.atan2(at(1, 0)[1] - center[1], at(1, 0)[0] - center[0]);
  for (let i = 0; i < 14; i++) {
    const a = turn + (i / 14) * 2 * Math.PI;
    stroke([[hx + Math.cos(a) * t * 0.07, hy + Math.sin(a) * t * 0.07], [hx + Math.cos(a) * t * 0.27, hy + Math.sin(a) * t * 0.27]], { width: 1.7, strength: 0.75, layer: 7, tremble: 0.5 });
  }
  stroke(Array.from({ length: 13 }, (_, i): Point => { const a = turn + 2.6 + (i / 12) * 6.5; return [hx + Math.cos(a) * t * 0.31, hy + Math.sin(a) * t * 0.31]; }), { width: 5, layer: 7, press: [0.5, 1.1, 0.5] });
  blot(hx, hy, t * 0.075, { color: RED, strength: 0.95, rim: 0, layer: 7, ragged: 0.12 });
}

function drawTiger(at: (x: number, y: number) => Point, { time }: Scene, { step, aim, id }: Actor): void {
  const { t } = board;
  const walk = step < 1 ? step * Math.PI * 2 : 0;
  const bend = Math.sin(time * 1.7 + id) * 0.03 + Math.sin(walk) * 0.06;
  const low = aim ? -0.08 : 0; // Ready to leap: drawn back, with claws out
  const back: Point[] = [at(-0.36 + low, bend), at(-0.12 + low, -bend * 1.4), at(0.14 + low, bend)];
  const lash = Math.sin(time * (aim ? 9 : 2.2) + id) * 0.13;
  stroke([at(-0.34 + low, bend), at(-0.52, lash * 0.6), at(-0.6, 0.16 + lash), at(-0.44, 0.27 + lash * 0.5)], { width: 5, layer: 5, press: [1, 0.9, 0.6] });
  for (const [x, side, swing] of [[0.16, 1, 1], [0.16, -1, -1], [-0.28, 1, -1], [-0.28, -1, 1]]) {
    const reach = Math.sin(walk) * swing * 0.12 + (aim && x > 0 ? 0.2 : 0);
    const paw = at(x + low + 0.1 + reach, side * 0.27);
    stroke([at(x + low, side * 0.12), at(x + low + 0.02 + reach * 0.5, side * 0.25), paw], { width: 7.5, layer: 5, press: [1, 0.9, 1] });
    if (aim && x > 0) for (const k of [-1, 0, 1]) stroke([paw, at(x + low + 0.27 + reach, side * 0.27 + k * 0.05)], { color: RED, width: 2.4, layer: 6 });
  }
  const [bx, by] = at(-0.1 + low, 0);
  const turn = Math.atan2(at(1, 0)[1] - at(0, 0)[1], at(1, 0)[0] - at(0, 0)[0]);
  blot(bx, by, oval(t * 0.37, t * 0.19, turn), { color: PAPER, strength: 1, layer: 6, cover: true });
  blot(bx, by, oval(t * 0.38, t * 0.2, turn), { color: OCHRE, strength: 0.8, rim: 0.4, ragged: 0.15, layer: 6 });
  stroke([at(-0.42 + low, 0.04), at(-0.34 + low, -0.17), at(-0.1 + low, -0.2), at(0.12 + low, -0.15)], { width: 3.4, layer: 7 });
  stroke([at(-0.42 + low, 0.0), at(-0.34 + low, 0.17), at(-0.1 + low, 0.2), at(0.12 + low, 0.15)], { width: 3.4, layer: 7 });
  for (let i = 0; i < 5; i++) {
    const x = mix(back[0][0], back[2][0], i / 4), y = mix(back[0][1], back[2][1], i / 4);
    const s = figure([x, y], turn);
    for (const side of [-1, 1]) stroke([s(0.02, side * 0.18), s(0, side * 0.09), s(0.03, side * 0.025)], { width: 4.6, layer: 7, press: [1, 0.8, 0.15] });
  }
  const [hx, hy] = at(0.27 + low * 0.5, bend);
  for (const side of [-1, 1]) blot(...at(0.17 + low * 0.5, side * 0.15 + bend), t * 0.075, { strength: 0.95, rim: 0, layer: 6 });
  blot(hx, hy, oval(t * 0.17, t * 0.165, turn), { color: PAPER, strength: 1, layer: 7, cover: true });
  blot(hx, hy, oval(t * 0.18, t * 0.175, turn), { color: OCHRE, strength: 0.8, rim: 0.6, ragged: 0.12, layer: 7 });
  const h = figure([hx, hy], turn);
  stroke(Array.from({ length: 9 }, (_, i): Point => { const a = 0.4 + (i / 8) * 5.9; return h(Math.cos(a) * 0.17, Math.sin(a) * 0.17); }), { width: 3.2, layer: 8 });
  for (const y of [-0.05, 0, 0.05]) stroke([h(-0.14, y * 1.4), h(-0.03, y)], { width: 2.6, layer: 8, press: [1, 0.8, 0.2] });
  for (const side of [-1, 1]) {
    blot(...h(0.06, side * 0.075), 2.7, { color: RED, strength: 1, rim: 0, layer: 8, ragged: 0 });
    stroke([h(0.13, side * 0.05), h(0.2, side * 0.17)], { width: 1.4, layer: 8 });
  }
  blot(...h(0.15, 0), 2.8, { strength: 1, rim: 0, layer: 8, ragged: 0 });
}

function drawToad(at: (x: number, y: number) => Point, { time }: Scene, { aim, id }: Actor): void {
  const { t } = board;
  const breath = 1 + Math.sin(time * (aim ? 7 : 2) + id) * 0.035 + (aim ? 0.08 : 0);
  const turn = Math.atan2(at(1, 0)[1] - at(0, 0)[1], at(1, 0)[0] - at(0, 0)[0]);
  for (const side of [-1, 1]) {
    stroke([at(-0.18, side * 0.16), at(-0.06, side * 0.4), at(-0.32, side * 0.38), at(-0.38, side * 0.28)], { width: 7, layer: 5, press: [1.1, 0.9, 0.7] });
    stroke([at(0.12, side * 0.16), at(0.2, side * 0.32), at(0.33, side * 0.3)], { width: 5.4, layer: 5, press: [1, 0.9, 0.6] });
    for (const k of [-1, 0, 1]) stroke([at(0.31, side * 0.3), at(0.41, side * 0.3 + k * 0.06)], { width: 2, layer: 5 });
  }
  const [bx, by] = at(-0.03, 0);
  blot(bx, by, oval(t * 0.29 * breath, t * 0.24 * breath, turn), { color: PAPER, strength: 1, layer: 6, cover: true });
  blot(bx, by, oval(t * 0.3 * breath, t * 0.25 * breath, turn), { color: PALE, strength: 0.85, rim: 0.7, ragged: 0.15, layer: 6 });
  stroke(Array.from({ length: 11 }, (_, i): Point => { const a = 0.5 + (i / 10) * 5.6; return at(-0.03 + Math.cos(a) * 0.3 * breath, Math.sin(a) * 0.25 * breath); }), { width: 4.2, layer: 7, press: [0.6, 1.1, 0.6] });
  for (let k = 0; k < 7; k++) blot(...at(-0.2 + noise(k, id, 1) * 0.26, (noise(k, id, 2) - 0.5) * 0.3), 1.6 + noise(k, id, 3) * 2, { strength: 0.95, rim: 0, layer: 7 });
  for (const side of [-1, 1]) {
    const [ex, ey] = at(0.17, side * 0.13);
    blot(ex, ey, t * 0.085, { color: PAPER, strength: 1, layer: 7, cover: true });
    stroke(Array.from({ length: 7 }, (_, i): Point => [ex + Math.cos(i * 1.08) * t * 0.085, ey + Math.sin(i * 1.08) * t * 0.085]), { width: 2.8, layer: 8 });
    blot(...at(0.19, side * 0.13), aim ? 3.4 : 2.4, { color: aim ? RED : INK, strength: 1, rim: 0, layer: 8, ragged: 0 });
  }
  stroke([at(0.25, -0.12), at(0.3, 0), at(0.25, 0.12)], { width: aim ? 5 : 2.6, color: aim ? RED : INK, layer: 8 });
}

// --- What they do ---

function drawAim({ now, time }: Scene, { from, aim, kind, aimed }: Actor): void {
  if (!aim) return;
  const shown = aimed === undefined ? 1 : smooth(aimed / 0.35);
  const foe = now.foes.find(({ x, y }) => x === from.x && y === from.y);
  if (kind === "hunter" || !foe) {
    // A ring in one stroke around the tile, and two claws across it
    const [x, y] = middle({ x: from.x + STEP[aim].x, y: from.y + STEP[aim].y });
    const r = board.t * 0.47;
    stroke(Array.from({ length: 13 }, (_, i): Point => { const a = -1.2 + (i / 12) * 5.9; return [x + Math.cos(a) * r, y + Math.sin(a) * r]; }), { color: RED, width: 7, dry: 0.4, upTo: shown, layer: 4, strength: 0.75 + 0.2 * Math.sin(time * 6), press: [1, 0.9, 0.3] });
    return;
  }
  const cells = lineOf({ ...now, hero: { ...now.hero, x: -9 } }, foe, aim);
  cells.forEach((cell, i) => {
    const [x, y] = middle(cell);
    const { x: dx, y: dy } = STEP[aim];
    for (const k of [-0.25, 0.25]) if ((i + 0.6 + k) / cells.length < shown + 0.05) {
      const [px, py] = [x + dx * k * board.t, y + dy * k * board.t];
      const long = board.t * (0.11 + 0.03 * Math.sin(time * 7 - (i + k) * 1.6));
      stroke([[px - dx * long, py - dy * long], [px + dx * long, py + dy * long]], { color: RED, width: 4.4, layer: 4, strength: 0.8, dry: 0.25, press: [1, 0.8, 0.3] });
    }
  });
}

function drawActor(scene: Scene, actor: Actor): void {
  const { kind, step, from, to, facing, attack, hurt, died, shot, target, id } = actor;
  const { t } = board;
  // Slow at first, and then all at once: drawn in one breath
  const way = step < 1 ? smooth(step * step * 0.4 + step * 0.6) : 1;
  const place = between(actor, way);
  let [x, y] = middle(place);
  if (attack !== undefined && attack > 0 && !shot) {
    const lunge = Math.sin(clamp(attack / 0.3) * Math.PI) * 0.42 * t;
    [x, y] = [x + STEP[facing].x * lunge, y + STEP[facing].y * lunge];
  }
  if (from.x !== to.x || from.y !== to.y) {
    // The brush was pulled along here. It dries
    const age = clamp((scene.since - TEMPO.step * 0.6) / 0.9);
    if (age < 1 && way > 0) stroke([middle(from), [x, y]], { width: t * 0.44, strength: 0.4 * (1 - age), dry: 0.8, layer: 3, press: [1, 1, 0.6], tremble: 1.5 });
  }
  const gone = died !== undefined && died > 0 ? clamp(died / 0.9) : 0;
  if (gone < 0.35) {
    const at = figure([x, y], TURN[facing] + (hurt !== undefined && hurt > 0 && hurt < 0.3 ? Math.sin(hurt * 40) * 0.25 : 0), (kind === "hero" ? 1.22 : 1.16) - gone);
    if (kind === "hero") drawHero(at, scene, actor, [x, y]);
    else if (kind === "hunter") drawTiger(at, scene, actor);
    else drawToad(at, scene, actor);
  }
  if (gone > 0) {
    // Whoever dies runs out on the sheet
    const fade = kind === "hero" ? 1 : 1 - smooth((gone - 0.55) / 0.45);
    if (fade > 0) {
      blot(x, y, (a) => t * (0.12 + 0.42 * smooth(gone * 1.6)) * (0.75 + 0.5 * noise(a * 4, id, 9)), { strength: 0.9 * fade, rim: 0.4, layer: 8 });
      for (let k = 0; k < 7; k++) blot(x + Math.cos(k * 0.9 + id) * t * (0.3 + 0.5 * noise(k, id)) * smooth(gone * 2), y + Math.sin(k * 0.9 + id) * t * (0.3 + 0.5 * noise(k, id)) * smooth(gone * 2), t * 0.07 * (0.4 + noise(k, 3)), { strength: 0.9 * fade, rim: 0, layer: 8 });
    }
  } else if (kind !== "hero") {
    // Its HP: tallies beside it
    for (let i = 0; i < actor.hp; i++) stroke([[x + t * 0.36 + i * 5, y - t * 0.46], [x + t * 0.33 + i * 5, y - t * 0.24]], { width: 3.6, color: RED, layer: 9 });
  }
  if (shot && target && attack !== undefined && attack > 0 && attack < 0.42) {
    // The tongue
    const far = attack < TEMPO.hit ? attack / TEMPO.hit : 1 - (attack - TEMPO.hit) / 0.28;
    const end = middle(target), start: Point = [x + STEP[facing].x * t * 0.3, y + STEP[facing].y * t * 0.3];
    const tip: Point = [mix(start[0], end[0], far), mix(start[1], end[1], far)];
    stroke([start, tip], { color: RED, width: 8, layer: 9, press: [0.8, 0.6, 1] });
    blot(...tip, 6, { color: RED, strength: 1, rim: 0, layer: 9 });
  }
  if (hurt !== undefined && hurt > 0 && hurt < 0.6) {
    // A cut from corner to corner, and what sprays from it
    const fade = 1 - smooth((hurt - 0.25) / 0.35), color = kind === "hero" ? RED : INK;
    stroke([[x - t * 0.5, y - t * 0.42], [x, y], [x + t * 0.52, y + t * 0.46]], { color, width: 11, dry: 0.35, layer: 9, upTo: clamp(hurt / 0.08), strength: fade, press: [0.3, 1, 0.1] });
    for (let k = 0; k < 9; k++) {
      const a = noise(k, id, scene.turn) * 6.283, far = t * (0.25 + 0.65 * noise(k, 1, scene.turn)) * smooth(hurt / 0.16);
      blot(x + Math.cos(a) * far, y + Math.sin(a) * far, 1.5 + noise(k, 2, scene.turn) * 4, { color, strength: fade, rim: 0, layer: 9, ragged: 0.1 });
    }
  }
}

// --- What is written ---

const words = (text: string, x: number, y: number, size: number, align: number, style: Style = {}): void =>
  write(text, x, y, size, align, (line) => stroke(line.length === 1 ? [line[0], line[0]] : line, { width: size * 0.25, layer: 11, tremble: size * 0.03, sharp: line.length < 5, press: [1.05, 0.85, 0.6], rough: 0.25, ...style }));

/** A plum branch with a blossom for each HP. Whoever is hit loses one, and it falls. */
function drawBranch({ view: { area }, time }: Scene, { hero }: Told): void {
  const [x, y] = [area.x + 14, area.y + 46], wide = area.w * 0.68;
  const at = (t: number): Point => [x + t * wide, y + Math.sin(t * 5.2) * 7 - t * 10];
  stroke([[x - 20, y + 14], at(0.08), at(0.3), at(0.52), at(0.78), at(1)], { width: 10, dry: 0.3, layer: 10, press: [1.1, 0.6, 0.15] });
  stroke([at(0.34), [at(0.4)[0], at(0.4)[1] - 14], [at(0.5)[0], at(0.5)[1] - 24]], { width: 4, dry: 0.2, layer: 10, press: [1, 0.7, 0.2] });
  stroke([at(0.62), [at(0.68)[0], at(0.68)[1] + 13], [at(0.78)[0], at(0.78)[1] + 21]], { width: 4, dry: 0.2, layer: 10, press: [1, 0.7, 0.2] });
  const flower = (fx: number, fy: number, r: number, turn: number, strength: number): void => {
    for (let k = 0; k < 5; k++) { const a = turn + (k / 5) * 2 * Math.PI; blot(fx + Math.cos(a) * r * 0.62, fy + Math.sin(a) * r * 0.62, r * 0.52, { color: RED, strength: 0.85 * strength, rim: 0.5, ragged: 0.12, layer: 11 }); }
    blot(fx, fy, r * 0.2, { strength, rim: 0, layer: 12, ragged: 0 });
  };
  for (let i = 0; i < MAX_HP; i++) {
    const [bx, by] = at(0.12 + i * 0.16);
    const [fx, fy] = [bx, by + (i % 2 ? 12 : -11)];
    stroke([[bx - 3, by], [fx, fy]], { width: 2.4, layer: 10 });
    if (i < hero.hp) flower(fx, fy, 11 + Math.sin(time * 1.3 + i) * 0.4, i * 1.1, 1);
    else {
      stroke([[fx - 2, fy], [fx + 2, fy + 1]], { width: 3.4, layer: 10 });
      const fell = hero.hurt;
      if (fell !== undefined && fell > 0 && fell < 1.6 && i < hero.hp + hero.amount) flower(fx + Math.sin(fell * 5 + i) * 12, fy + fell * fell * 60, 11, i + fell * 3, 1 - fell / 1.6);
    }
  }
}

function drawButtons({ view: { buttons } }: Scene): void {
  for (const { x, y, w, h, label, on, held, id } of buttons) {
    const [cx, cy] = [x + w / 2, y + h / 2];
    const size = 11;
    if (on) {
      // The seal: letters are what the red leaves out
      blot(cx, cy, square(w * 0.49, h * 0.44), { color: RED, strength: 1, rim: 0, ragged: 0.06, layer: 10, wobble: 0.02 });
      write(label, cx, cy - size / 2, size, 0.5, (line) => light.push(line));
      continue;
    }
    if (held) blot(cx, cy, square(w * 0.5, h * 0.44), { strength: 0.35, layer: 10 });
    words(label, cx, cy - size / 2, size, 0.5, id === "new" ? { color: RED } : {});
    stroke([[x + 5, y + h - 7], [cx, y + h - 5], [x + w - 5, y + h - 8]], { width: 4, dry: 0.5, layer: 10, strength: 0.75, color: id === "new" ? RED : INK });
  }
}
/** Lines in the color of the paper. They cannot be multiplied, so they are drawn after everything else. */
const light: (readonly Point[])[] = [];
function drawLight(): void {
  for (const line of light) stroke(line, { width: 2.5, layer: 13, tremble: 0.3, sharp: line.length < 5, press: [1, 1, 1] });
  light.length = 0;
  for (const pot of pots.values()) {
    if (pot.layer !== 13 || !pot.count) continue;
    ribbons.draw(pot.vertices, pot.count, { textureId: blank, tint: PAPER, layer: 13 });
    pot.count = 0;
  }
}

export const ink: Look = {
  id: "ink", name: "Ink",
  background: rgb(236, 226, 205),
  placeOf({ x, y }, view) {
    const { x: left, y: top, t } = boardOf(view);
    return { x: left + (x + 0.5) * t, y: top + (y + 0.5) * t };
  },
  cellAt: (x, y, view) => nearestCell(ink, x, y, view),
  draw(scene) {
    const { view, now, time, calm } = scene;
    const told = tell(scene, TEMPO);
    board = boardOf(view);
    take = calm ? 0 : Math.floor(time * 5) % 4;
    seed = 0;
    const [lx, ly] = middle(now.lamp), [hx, hy] = middle(between(told.hero, smooth(told.hero.step)));
    const running = told.lamp === undefined || told.lamp < 0 ? 1 : smooth(told.lamp / 0.8);
    setShaderParam(paperShader, 0, lx, ly, told.shows.lit ? mix(20, 1000, running) : mix(420, -40, running), 1);
    setShaderParam(paperShader, 1, hx, hy, board.t * 1.7);
    setShaderParam(paperShader, 2, board.y, board.y + board.t * HIGH);
    drawSprite({ textureId: blank, x: 0, y: 0, w: view.width, h: view.height, shaderId: paperShader, layer: 0 });

    for (const pot of paintedRoom(scene).values()) pour(pot);
    seed = 5000;
    drawWater(scene);
    seed = 6000;
    drawThings(scene, told);
    for (const actor of told.actors) if (actor.kind !== "hero") { seed = 7000 + actor.id * 500; drawAim(scene, actor); }
    for (const actor of [...told.actors].reverse()) { seed = 10000 + actor.id * 500; drawActor(scene, actor); }
    seed = 20000;
    drawBranch(scene, told);
    const { area } = view;
    const right = area.x + area.w - 24;
    if (now.hero.key) drawKey([right, area.y + 44], 1, 11);
    if (now.hero.sword) drawSword(figure([right - 34, area.y + 44], -Math.PI / 2, 0.75), 0, 11);
    if (isEnd(told)) {
      const t = clamp((told.ended! - 0.5) / 0.8), won = now.outcome === "won";
      const [cx, cy] = [area.x + area.w / 2, board.y + board.t * HIGH * 0.46], r = area.w * 0.4;
      blot(cx, cy, r * 0.98, { color: PAPER, strength: 0.93 * clamp(t * 2), layer: 10, cover: true, wobble: 0.01 });
      // Three strokes in one breath, because one has too few corners for a ring as large as this
      for (let k = 0; k < 3; k++) stroke(Array.from({ length: 7 }, (_, i): Point => { const a = 0.9 + ((k + i / 6) / 3) * 6; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; }), {
        width: 30, dry: k === 2 ? 0.75 : 0, layer: 11, upTo: clamp(smooth(t) * 3 - k), color: won ? RED : INK, press: k === 0 ? [0.8, 1, 1] : k === 1 ? [1, 1, 0.95] : [0.95, 0.85, 0.35],
      });
      words(won ? "Home" : "Washed", cx, cy - 46, 40, 0.5, { width: 7, strength: clamp(t * 2 - 0.6), layer: 12 });
      if (!won) words("away", cx, cy + 8, 40, 0.5, { width: 7, strength: clamp(t * 2 - 0.6), layer: 12 });
      words("Tap for a new sheet", cx, cy + (won ? 26 : 72), 10, 0.5, { strength: clamp(t * 2 - 1), layer: 12 });
    } else words(scene.hint, area.x + area.w / 2, board.y + board.t * HIGH + 20, 11, 0.5, { strength: 0.85 });
    drawButtons(scene);
    for (const pot of pots.values()) { pour(pot); pot.count = 0; }
    drawLight();
  },
};
