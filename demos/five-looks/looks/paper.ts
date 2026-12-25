/**
 * Paper: a toy theatre, seen from its seats. Each row of the room is a strip of paper behind the one before, everybody is
 * cut out and walks on a stick, and the strips move against each other. When it is over, the curtain falls.
 *
 * Engine: a sheet of pieces that `tools/paper.ts` cuts, one soft shadow for each of them, layers, and one shader for the
 * grain of the paper and the light on the stage.
 */
import { createShaderFromSource, createSolidTexture, drawSprite, loadTexture, setShaderParam, uploadRgbaTexture } from "../../../runtime/rendering/index.ts";
import { rgb } from "../../../runtime/ui/index.ts";
import type { Color } from "../../../runtime/ui/index.ts";
import { HIGH, MAX_HP, STEP, WIDE, lineOf } from "../game.ts";
import type { Cell } from "../game.ts";
import { between, clamp, isEnd, mix, nearestCell, noise, smooth, tell } from "../look.ts";
import type { Actor, Look, Scene, Told, View } from "../look.ts";
import { FRAMES, SIZE } from "./paper-frames.ts";

const TEMPO = { step: 0.36, hit: 0.16, foes: 0.24 };

const sheet = loadTexture("assets/paper.png", { filtering: "linear" });
const blank = createSolidTexture("paper-blank", rgb(255, 255, 255));
const halo = uploadRgbaTexture("paper-halo", 64, 64, new Uint8Array(64 * 64 * 4).map((_, i) => {
  if (i % 4 !== 3) return 255;
  const [x, y] = [((i >> 2) % 64) - 31.5, (i >> 8) - 31.5];
  return Math.round(255 * Math.max(0, 1 - Math.hypot(x, y) / 31.5) ** 2);
}), { filtering: "linear" });

/** Every piece has the grain of its own sheet, and light from the lantern and from the front. */
const paperShader = createShaderFromSource("paper", `
fn hash(p: vec2<f32>) -> f32 { let q = fract(p * vec2<f32>(0.1031, 0.1030) + 0.137); let d = dot(q, q.yx + 33.33); return fract((q.x + q.y + d) * (d + 7.13)); }
fn soft(p: vec2<f32>) -> f32 { let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2<f32>(1.0, 0.0)), u.x), mix(hash(i + vec2<f32>(0.0, 1.0)), hash(i + vec2<f32>(1.0, 1.0)), u.x), u.y); }
@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
  let lamp = shader_params.values[0]; let tex = textureSample(t_diffuse, s_diffuse, in.tex_coords);
  let q = in.tex_coords * shader_params.values[1].xy;
  let grain = 0.91 + 0.13 * soft(q * 0.62) + 0.06 * (soft(vec2<f32>(q.x * 0.10, q.y * 0.9)) - 0.5) + 0.05 * (soft(q * 0.035) - 0.5);
  let far = length((in.world_position - lamp.xy) * vec2<f32>(1.0, 1.15)) / lamp.z;
  let warm = lamp.w / (1.0 + far * far * 3.2);
  let night = vec3<f32>(0.34, 0.42, 0.74); let evening = vec3<f32>(0.80, 0.76, 0.80);
  let stage = mix(night, evening, lamp.w) + vec3<f32>(0.62, 0.46, 0.20) * warm;
  let light = mix(vec3<f32>(1.0), stage, shader_params.values[1].z);
  return vec4<f32>(tex.rgb * in.tint.rgb * light * grain, tex.a * in.tint.a);
}`);

// --- Pieces of paper ---

const WHITE = rgb(255, 255, 255), INK = rgb(66, 34, 44);
type How = Readonly<{ sx?: number; sy?: number; turn?: number; tint?: Color; layer?: number; opacity?: number; /** How far in front of the next sheet it is. */ lift?: number }>;
function piece(name: string, x: number, y: number, { sx = 1, sy = sx, turn = 0, tint, layer = 1, opacity = 1, lift = 3 }: How = {}): void {
  const [fx, fy, fw, fh, left, top, res, gx, gy] = FRAMES[name];
  const flipX = sx < 0, wide = Math.max(Math.abs(sx), 0.02);
  const [w, h] = [(fw / res) * wide, (fh / res) * sy];
  const px = flipX ? x - left * wide - w : x + left * wide;
  const at = { w, h, rotation: turn, originX: (x - px) / w, originY: (-top * sy) / h, flipX };
  if (lift > 0) drawSprite({ ...at, textureId: sheet, shaderId: paperShader, x: px + lift * 0.8, y: y + top * sy + lift, uv: { x: gx / SIZE[0], y: gy / SIZE[1], w: (fw >> 1) / SIZE[0], h: (fh >> 1) / SIZE[1] }, opacity: opacity * 0.42, layer });
  drawSprite({ ...at, textureId: sheet, x: px, y: y + top * sy, uv: { x: fx / SIZE[0], y: fy / SIZE[1], w: fw / SIZE[0], h: fh / SIZE[1] }, tint, opacity, layer, shaderId: paperShader });
}

const LETTER_WIDE: Readonly<Record<string, number>> = { I: 3.8, M: 12, W: 13, "!": 3.8, "'": 3, L: 8.8, 1: 5, " ": 4.5, J: 7.8 };
const letterWide = (char: string): number => LETTER_WIDE[char] ?? 10;
function words(text: string, x: number, y: number, size: number, align: number, tint: Color, how: How = {}): void {
  const scale = size / 14, all = [...text.toUpperCase()];
  let at = x - all.reduce((sum, char) => sum + letterWide(char) + 2.2, -2.2) * scale * align;
  all.forEach((char, i) => {
    // Glued on by hand
    if (FRAMES[`letter.${char}`]) piece(`letter.${char}`, at, y + (noise(i, text.length) - 0.5) * size * 0.14, { sx: scale, turn: (noise(i, 7) - 0.5) * 0.16, tint, lift: Math.max(0.8, size * 0.07), ...how });
    at += (letterWide(char) + 2.2) * scale;
  });
}

// --- The stage ---

type Stage = Readonly<{ x: number; top: number; deep: number; floor: number; wide: number; scale: number }>;
function stageOf({ area }: View): Stage {
  const floor = area.y + area.h - 54, top = area.y + Math.min(176, area.h * 0.245);
  return { x: area.x + area.w / 2, top, deep: (floor - top) / (HIGH - 1), floor, wide: area.w, scale: clamp((floor - top) / (HIGH - 1) / 52, 0.82, 1.12) };
}
let stage: Stage = { x: 195, top: 160, deep: 56, floor: 640, wide: 390, scale: 1 };
/** How far the strips are pushed to one side. The ones in front move more. */
let push = 0;
const tileWide = (y: number, { wide }: Stage): number => (wide / 390) * mix(43.5, 50.5, clamp((y + 0.5) / HIGH));
/** The point on a strip where somebody stands. */
function place({ x, y }: Cell, s: Stage = stage, pushed = push): readonly [number, number] {
  return [s.x + (x - (WIDE - 1) / 2) * tileWide(y, s) + pushed * (y - (HIGH - 1) / 2), s.top + y * s.deep];
}
const sizeAt = (y: number): number => stage.scale * mix(0.92, 1.06, y / HIGH);
/** In front of the strip of its row, and behind that of the next. */
const layerOf = (y: number): number => 10 + Math.round(y) * 3;

const HILLS: readonly Color[] = ["b5dcc4", "a0d0b7", "8ac2ab", "76b49f", "63a594", "519588", "42857c", "357570", "2a6563"].map((hex) => rgb(parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4), 16)));

function drawBehind({ view: { area, width }, time }: Scene): void {
  const { x, top } = stage;
  drawSprite({ textureId: blank, x: 0, y: 0, w: width, h: top + 80, tint: rgb(26, 96, 116), layer: -1, shaderId: paperShader });
  const s = area.w / 390;
  // Rings of light around the moon
  const [mx, my] = [x + 96 * s - push * 7, top - 76];
  for (const [r, tint] of [[118, rgb(34, 112, 130)], [82, rgb(46, 130, 144)], [52, rgb(72, 154, 158)]] as const) piece("disc", mx, my, { sx: (r * s) / 50, tint, layer: 0, lift: 0 });
  for (let i = 0; i < 9; i++) piece("scrap", x + (noise(i, 1) - 0.5) * area.w * 0.92, area.y + 62 + noise(i, 2) * 70, { sx: 0.4 + noise(i, 3) * 0.5, tint: rgb(255, 232, 170), layer: 1, lift: 1, turn: Math.sin(time * 0.7 + i) * 0.4 });
  piece("moon", mx, my, { sx: 0.68, layer: 1, lift: 6, turn: Math.sin(time * 0.2) * 0.05 });
  const drift = (i: number, speed: number): number => (((time * speed + i * 170) % 560) + 560) % 560 - 280;
  piece("cloud", x + drift(0, 5), top - 62, { sx: 0.95, layer: 2, lift: 5 });
  piece("cloud", x + drift(1.4, 3.4), top - 98, { sx: -0.7, sy: 0.7, layer: 1, lift: 4 });
  piece("hills", x - push * 5.5, top - 26, { sx: s, layer: 3, lift: 5 });
}

function drawStrips({ now: { tiles }, time }: Scene): void {
  const { x, deep, wide } = stage;
  for (let y = 0; y < HIGH; y++) {
    const [, ground] = place({ x: 0, y }), shift = push * (y - (HIGH - 1) / 2), layer = layerOf(y) - 1;
    // Bushes stand at both ends, so that the row ends there
    for (const side of [-1, 1]) piece("bush", x + side * (tileWide(y, stage) * 3.5 + 32 * stage.scale) + shift, ground + 6, { sx: side * 0.8 * sizeAt(y), sy: (0.82 + noise(y, side + 2) * 0.3) * sizeAt(y), layer, lift: 4 });
    piece(`strip.${y % 3}`, x + shift, ground + 3, { sx: (y % 2 ? -1 : 1) * Math.max(1, wide / 390), sy: Math.max(1, (deep + 24) / 78), tint: HILLS[y], layer, lift: -0.001 });
    drawSprite({ textureId: sheet, shaderId: paperShader, x: x + shift - 230, y: ground - 9, w: 460, h: 18, uv: uvOfShadow(`strip.${y % 3}`), opacity: 0.55, layer: layer - 1 });
    // Water is two strips that move against each other, in a gap of the hill
    for (let cx = 0; cx < WIDE; cx++) {
      if (tiles[y][cx] !== "~" || tiles[y][cx - 1] === "~") continue;
      let run = 1;
      while (tiles[y][cx + run] === "~") run++;
      const w = run * tileWide(y, stage) + 2, left = place({ x: cx, y })[0] - tileWide(y, stage) / 2 - 1;
      for (const k of [0, 1]) {
        const [fx, fy, , fh, , , res] = FRAMES[`wave.${1 - k}`];
        const slide = 12 + 24 * (((time * (k ? 0.22 : -0.16) + 10) % 1) + 1) % 24;
        const h = Math.min(deep + 6, fh / res) - k * 8;
        drawSprite({
          textureId: sheet, x: left, y: ground - 3 + k * 10 + Math.sin(time * 1.6 + k * 2) * 1.2, w, h,
          uv: { x: (fx + (6 + slide) * res) / SIZE[0], y: (fy + 4 * res) / SIZE[1], w: (w * res) / SIZE[0], h: (h * res) / SIZE[1] }, layer: layerOf(y) - 1, shaderId: paperShader,
        });
      }
    }
    for (let cx = 0; cx < WIDE; cx++) {
      if (tiles[y][cx] !== "#") {
        // Reeds on both shores
        for (const side of [-1, 1]) if (tiles[y][cx] === "~" && tiles[y][cx + side] !== "~") {
          const [px, py] = place({ x: cx, y }), size = sizeAt(y) * (0.78 + noise(cx, y, 8) * 0.25), out = side * tileWide(y, stage) * 0.5;
          for (const [down, scale] of [[16, 0.8], [30, 1]]) piece("reed", px + out + (noise(cx, y, down) - 0.5) * 6, py + down + 12, { sx: -side * size * scale, sy: size * scale, turn: Math.sin(time * 1.5 + y + down) * 0.05, layer: layerOf(y) + 1, lift: 3 });
        }
        continue;
      }
      const [px, py] = place({ x: cx, y }), size = sizeAt(y) * (tileWide(y, stage) / 47);
      const sway = Math.sin(time * 1.1 + cx * 1.3 + y) * 0.012;
      // A small one behind closes the gap, so that nobody takes it for a way
      piece("tree.2", px + 13 * size, py + 4, { sx: 0.72 * size, sy: 0.62 * size, turn: -sway, layer: layerOf(y), lift: 3, tint: rgb(196, 214, 214) });
      piece("tree.1", px - 14 * size, py + 4, { sx: 0.7 * size, sy: 0.66 * size, turn: sway, layer: layerOf(y), lift: 3, tint: rgb(196, 214, 214) });
      piece(`tree.${Math.floor(noise(cx, y) * 3)}`, px, py + 6, { sx: 0.98 * size, sy: 0.92 * size, turn: sway, layer: layerOf(y), lift: 4 });
    }
  }
}
function uvOfShadow(name: string): { x: number; y: number; w: number; h: number } {
  const [, , fw, , , , , gx, gy] = FRAMES[name];
  return { x: gx / SIZE[0], y: gy / SIZE[1], w: (fw >> 1) / SIZE[0], h: 16 / SIZE[1] };
}

function drawThings({ now, time }: Scene, told: Told): void {
  const { shows } = told;
  const stand = (name: string, cell: Cell, more: How = {}, up = 0): void => { const [x, y] = place(cell); piece(name, x, y + 3 - up, { sx: sizeAt(cell.y), layer: layerOf(cell.y), ...more }); };
  const isOpen = now.hero.key && (told.key === undefined || told.key > 0.35);
  if (isOpen) { const [x, y] = place(now.stairs); const r = 46 + Math.sin(time * 3) * 3; drawSprite({ textureId: halo, x: x - r, y: y - 26 - r, w: r * 2, h: r * 2, blendMode: "additive", tint: rgb(255, 210, 110), opacity: 0.55, layer: layerOf(now.stairs.y) }); }
  stand(isOpen ? "door.open" : "door", now.stairs, { turn: told.key !== undefined && told.key > 0 && told.key < 0.35 ? Math.sin(told.key * 60) * 0.05 : 0 });
  stand(shows.chestOpen ? "chest.open" : "chest", now.chest, { sy: sizeAt(now.chest.y) * (told.key !== undefined && told.key > 0 && told.key < 0.3 ? 1 + 0.25 * Math.sin((told.key / 0.3) * Math.PI) : 1) });
  if (shows.lit) {
    const [x, y] = place(now.lamp), up = 46 * sizeAt(now.lamp.y);
    for (const [turn, size, opacity] of [[time * 0.25, 0.72, 0.34], [-time * 0.18, 0.5, 0.5]]) piece("rays", x, y - up, { sx: size, turn, opacity, layer: layerOf(now.lamp.y), lift: 0 });
  }
  stand(shows.lit ? "lamp.lit" : "lamp", now.lamp);
  const swing = Math.sin(time * 2.2) * 0.08;
  if (shows.potion) stand("potion", now.potion ?? now.hero, { turn: swing });
  if (shows.sword) stand("sword", now.sword ?? now.hero, { turn: 0.28 + swing * 0.4 }, 2);
  if (told.key !== undefined && told.key > 0 && told.key < 1.1) { const [x, y] = place(now.chest); piece("key", x, y - 26 - 34 * smooth(told.key * 3), { sx: Math.cos(told.key * 9) * 1.2, sy: 1.2, layer: 60, opacity: clamp((1.1 - told.key) * 5), lift: 6 }); }
}

function drawAim({ now, time }: Scene, { from, aim, kind, aimed }: Actor): void {
  if (!aim || (aimed !== undefined && aimed < 0)) return;
  const foe = now.foes.find(({ x, y }) => x === from.x && y === from.y);
  const pop = aimed === undefined ? 1 : smooth(aimed / 0.2);
  if (kind === "hunter" || !foe) {
    const cell = { x: from.x + STEP[aim].x, y: from.y + STEP[aim].y }, [x, y] = place(cell), size = sizeAt(cell.y);
    piece("spot", x, y + 7, { sx: size * pop * (1.02 + 0.06 * Math.sin(time * 9)), layer: layerOf(cell.y), lift: 1.5 });
    // Not over the face of a wolf that stands behind
    if (aim !== "down") piece("arrow", x, y - 62 * size - 7 * Math.abs(Math.sin(time * 6)), { sx: size * pop, layer: layerOf(cell.y) + 1, lift: 4 });
    return;
  }
  const cells = lineOf({ ...now, hero: { ...now.hero, x: -9 } }, foe, aim);
  cells.forEach((cell, i) => {
    if ((i + 1) / cells.length > pop + 0.01) return;
    const jump = 6 * Math.max(0, Math.sin(time * 7 - i * 0.9)) ** 3, size = sizeAt(cell.y);
    for (const k of STEP[aim].x ? [-0.25, 0.25] : [-0.1]) {
      const [x, y] = place({ x: cell.x + k * (STEP[aim].x || 1) * (STEP[aim].x ? 1 : 0), y: cell.y });
      piece("dot", x, y + 7 - jump, { sx: size * (STEP[aim].x ? 0.95 : 1.4), layer: layerOf(cell.y), lift: 1.5 + jump * 0.5 });
    }
  });
}

// --- The puppets. Every one is a few pieces with pins in between, and looks to the right ---

type Pose = Readonly<{ x: number; y: number; size: number; flip: number; lean: number; layer: number; tint?: Color }>;
/** Puts a piece on a puppet: `px`, `py` is where its pin is. Everything turns around the foot of the puppet. */
function pin({ x, y, size, flip, lean, layer, tint }: Pose, name: string, px: number, py: number, turn = 0, lift = 2): void {
  const [c, s] = [Math.cos(lean), Math.sin(lean)];
  const side = flip < 0 ? -1 : 1;
  const [rx, ry] = [px * c - py * s, px * s + py * c];
  piece(name, x + rx * size * flip, y + ry * size, { sx: size * flip, sy: size, turn: (turn + lean) * side, layer, lift, tint });
}

function drawHare(pose: Pose, { time, now }: Scene, { step, attack }: Actor): void {
  const walk = step < 1 ? Math.sin(step * Math.PI * 2) : 0, breath = Math.sin(time * 2.4) * 0.8;
  const strike = attack !== undefined && attack > 0 && attack < 0.4 ? (attack < 0.1 ? -attack * 9 : mix(1.5, 0, smooth((attack - 0.16) / 0.24))) : 0;
  pin(pose, "hero.leg", -5, 0, walk * 0.5, 1); pin(pose, "hero.leg", 4, 0, -walk * 0.5, 2);
  pin(pose, "hero.tail", 0, 0, 0, 1);
  pin(pose, "hero.body", 0, 0, walk * 0.04);
  pin(pose, "hero.head", 1, -29 + breath * 0.6, Math.sin(time * 1.3) * 0.05 - strike * 0.1, 3);
  if (now.hero.sword) {
    const a = -0.5 + strike * 1.1, hand = [4 + Math.cos(a + 0.85) * 16, -25 + Math.sin(a + 0.85) * 16];
    pin(pose, "sword", hand[0] - Math.sin(a + 2.6) * 38, hand[1] + Math.cos(a + 2.6) * 38, a + 2.6, 2);
  }
  pin(pose, "hero.arm", 2, -26 + breath * 0.4, -0.35 + strike * 1.1 - walk * 0.4, 2);
}
function drawWolf(pose: Pose, { time }: Scene, { step, attack, aim, id }: Actor): void {
  const walk = step < 1 ? Math.sin(step * Math.PI * 2) : 0, ready = aim ? 1 : 0;
  const bite = attack !== undefined && attack > 0 && attack < 0.3 ? (attack < 0.12 ? 1.2 : 0) : ready ? 0.75 + Math.sin(time * 8) * 0.12 : 0.12 + Math.sin(time * 1.9 + id) * 0.07;
  const crouch = ready * 4;
  pin(pose, "hunter.tail", -25, -26 + crouch, Math.sin(time * (ready ? 10 : 2.6) + id) * 0.2 - ready * 0.4, 1);
  pin(pose, "hunter.leg", -17, 0, -walk * 0.4, 1); pin(pose, "hunter.leg", 11, 0, walk * 0.4, 1);
  pin(pose, "hunter.body", -2, crouch, Math.sin(time * 1.7 + id) * 0.015);
  pin(pose, "hunter.leg", -22, 0, walk * 0.4, 2); pin(pose, "hunter.leg", 6, 0, -walk * 0.4, 2);
  const [hx, hy] = [12, -30 + crouch + Math.sin(time * 2 + id) * 0.8];
  pin(pose, "hunter.jaw", hx + 1, hy + 1, bite * 0.7, 2);
  pin(pose, "hunter.head", hx, hy, -bite * 0.5, 3);
}
function drawOwl(pose: Pose, { time }: Scene, { attack, aim, id }: Actor): void {
  const flap = attack !== undefined && attack > 0 && attack < 0.45 ? Math.sin((attack / 0.45) * Math.PI) * 1.9 : aim ? 0.55 + Math.sin(time * 13) * 0.14 : Math.max(0, Math.sin(time * 0.9 + id * 2) - 0.86) * 3;
  const tilt = aim ? 0 : Math.round(Math.sin(time * 0.55 + id * 3)) * 0.22;
  const up = aim ? 3 : 0;
  pin({ ...pose, lean: pose.lean * 0.3 }, "shooter.stump", 0, 0, 0, 3);
  pin(pose, "shooter.wing", -11, -43 - up, flap, 1); pin({ ...pose, flip: -pose.flip }, "shooter.wing", -11, -43 - up, flap, 1);
  pin(pose, "shooter.body", 0, -17 - up * 0.5);
  pin(pose, "shooter.head", 0, -45 - up, tilt, 3);
  pin(pose, aim ? "shooter.angry" : "shooter.eyes", 0, -48 - up, tilt, 0);
}

function drawActor(scene: Scene, actor: Actor): void {
  const { kind, step, facing, attack, hurt, died, from, to, shot, target, hp, id } = actor;
  const { time, calm } = scene;
  const t = smooth(step);
  let cell = between(actor, t);
  const flies = kind !== "shooter" && step < 1 ? Math.sin(t * Math.PI) * 15 : 0;
  if (attack !== undefined && attack > 0 && !shot) { const far = 0.42 * Math.sin(clamp(attack / 0.32) * Math.PI); cell = { x: cell.x + STEP[facing].x * far, y: cell.y + STEP[facing].y * far }; }
  const [x, y] = place(cell), size = sizeAt(cell.y);
  // Up and down it goes on looking to the side where there is more room
  const side = facing === "left" ? -1 : facing === "right" ? 1 : to.x < WIDE / 2 ? 1 : -1;
  let lean = step < 1 ? Math.sin(step * Math.PI * 2) * 0.12 : Math.sin(time * 1.5 + id * 2) * 0.018;
  let flip = side, fall = 0;
  if (hurt !== undefined && hurt > 0 && hurt < 0.42 && !calm) { flip = side * Math.cos((hurt / 0.42) * Math.PI * 2); lean -= Math.sin((hurt / 0.42) * Math.PI) * 0.3; }
  if (died !== undefined && died > 0) {
    // It tips over backwards, and drops behind the strip in front
    const down = clamp(died / 0.45);
    lean = -down * down * 1.5;
    flip = side;
    fall = died > 0.45 ? (died - 0.45) ** 2 * 420 : 0;
    if (fall > stage.deep + 60 && kind !== "hero") return;
  }
  // Whoever goes to a row in front stays behind its strip until half of the way
  const layer = died !== undefined && died > 0 ? layerOf(to.y) : layerOf(t < 0.5 ? from.y : to.y);
  const pose: Pose = { x, y: y + 4 - flies + fall, size, flip, lean, layer: layer + (kind === "hero" ? 1 : 0) };
  if (flies > 1) piece("stick", x, pose.y - 4, { sx: 1, sy: 0.62, layer: layer - 1 + (to.y > from.y ? 1 : 0), lift: 1 });
  if (kind === "hero") drawHare(pose, scene, actor);
  else if (kind === "hunter") drawWolf({ ...pose, size: size * 0.88 }, scene, actor);
  else drawOwl(pose, scene, actor);
  if (kind !== "hero" && (died === undefined || died < 0)) for (let i = 0; i < hp; i++) piece("hp", x + (i - (hp - 1) / 2) * 12, y - (kind === "hunter" ? 60 : 72) * size - flies, { sx: 1.05, layer: layer + 1, lift: 1.5, turn: Math.sin(time * 2 + i) * 0.1 });
  if (shot && target && attack !== undefined && attack > 0 && attack < TEMPO.hit + 0.03) {
    const way = clamp(attack / TEMPO.hit), at = { x: mix(from.x, target.x, way), y: mix(from.y, target.y, way) }, [fx, fy] = place(at);
    const { x: dx, y: dy } = STEP[facing];
    piece("feather", fx, fy - 24 * size, { sx: dx < 0 ? -1.1 : 1.1, sy: 1.1, turn: dy ? dy * Math.PI / 2 : Math.sin(attack * 40) * 0.08, layer: layerOf(Math.max(from.y, target.y)) + 1, lift: 6 });
  }
  if (hurt !== undefined && hurt > 0 && hurt < 0.8) {
    const [hx, hy] = [place(to)[0], place(to)[1] - 30 * size];
    if (hurt < 0.28) piece("bang", hx + 4, hy, { sx: size * (0.75 + 0.75 * smooth(hurt / 0.09)), turn: hurt * 2, layer: 61, lift: 5, opacity: clamp((0.28 - hurt) * 12) });
    for (let k = 0; k < 12; k++) {
      const a = noise(k, id, scene.turn) * 6.283, v = 50 + noise(k, 4, scene.turn) * 80;
      const colors = [rgb(224, 70, 62), rgb(244, 183, 49), rgb(255, 244, 220), kind === "hunter" ? rgb(93, 79, 121) : kind === "hero" ? rgb(77, 106, 154) : rgb(216, 98, 44)];
      piece("scrap", hx + Math.cos(a) * v * Math.min(hurt, 0.4) * 1.3 + Math.sin(hurt * 9 + k) * 5, hy + Math.sin(a) * v * hurt - 40 * hurt + 150 * hurt * hurt, { sx: Math.cos(hurt * 14 + k) * 1.4, sy: 1.4, turn: k + hurt * 4, tint: colors[k % 4], layer: 61, lift: 2, opacity: clamp((0.8 - hurt) * 5) });
    }
  }
}

// --- What hangs around the stage ---

const FRONT = 70;
function curtain(x: number, y: number, w: number, h: number, layer: number, sway: number): void {
  piece("fold", x + sway, y, { sx: w / 30, sy: h / 40, layer, lift: 4 });
  piece("hem", x + sway, y + h, { sx: w / 30, sy: 1, layer, lift: 3 });
}

function drawFront(scene: Scene, told: Told): void {
  const { view: { area, buttons, width, height }, now, time, hint } = scene;
  const { hero } = told;
  const low = area.y + area.h, s = area.w / 390;
  const end = isEnd(told) ? smooth((told.ended! - 0.5) / 0.7) : 0;
  setShaderParam(paperShader, 1, SIZE[0] * 0.42, SIZE[1] * 0.42, 0);
  piece("apron", stage.x, stage.floor + 24, { sx: Math.max(1, width / 440), sy: Math.max(1, (height - stage.floor) / 118), layer: FRONT, lift: -3 });
  for (let i = 0; i < 7; i++) {
    const x = stage.x + (i - 3) * 52 * s;
    drawSprite({ textureId: halo, x: x - 34, y: stage.floor - 16, w: 68, h: 46, blendMode: "additive", tint: rgb(255, 214, 130), opacity: 0.2 + 0.04 * Math.sin(time * 5 + i * 2), layer: FRONT });
    piece("shell", x, stage.floor + 26, { sx: 0.95, layer: FRONT + 1, lift: 2 });
  }
  // Folds at the sides, and all the way when it is over
  const each = 24 * s, all = Math.ceil(width / 2 / each) + 1;
  for (const side of [-1, 1]) for (let i = all; i >= 0; i--) {
    const outside = side < 0 ? stage.x - area.w / 2 : stage.x + area.w / 2;
    const rest = i === 0 ? 3 : -each * (i - 1) * 0.55 - 14, spread = (area.w / 2 - 4) - i * each * 0.98;
    if (rest < -34 && end === 0 && width <= area.w) continue;
    const x = outside - side * mix(rest, spread, end);
    curtain(x, area.y - 4, each * 1.25, stage.floor + 14 - area.y, FRONT + 2, Math.sin(time * 1.2 + i + side) * 1.4 * (1 + end));
  }
  for (let i = Math.ceil(width / 130) + 1; i >= 0; i--) for (const side of i ? [-1, 1] : [1]) piece("swag", stage.x + side * i * 65 * s, area.y + 27, { sx: 0.96 * s, sy: 0.86, layer: FRONT + 5, lift: 5 });
  for (const side of [-1, 1]) for (const k of [0.5, 1.5, 2.5]) piece("tassel", stage.x + side * k * 65 * s, area.y + 24, { sx: 0.8, layer: FRONT + 6, lift: 3, turn: Math.sin(time * 1.4 + k + side) * 0.08 });

  // HP hangs from the sky on strings. A star that is lost comes off
  if (end < 1) {
    for (let i = 0; i < MAX_HP; i++) {
      const x = area.x + (46 + i * 32) * s, long = 34 + (i % 2) * 13, turn = Math.sin(time * 1.3 + i * 0.9) * 0.07;
      const [sx, sy] = [x - Math.sin(turn) * long, area.y + 40 + long];
      const isOn = i < hero.hp;
      piece("string", x, area.y + 34, { sy: (isOn ? long : long * 0.62) / 40, turn, layer: FRONT + 3, lift: 2 });
      if (isOn) piece("star", sx, sy + 6, { sx: 1.02, turn: turn * 2 + (i % 2 ? 0.1 : -0.1), layer: FRONT + 4, lift: 4 });
      else if (hero.hurt !== undefined && hero.hurt > 0 && hero.hurt < 1.4 && i < hero.hp + hero.amount) piece("star", sx + Math.sin(hero.hurt * 4) * 14, sy + 6 + hero.hurt ** 2 * 330, { sx: Math.cos(hero.hurt * 7) * 1.02, sy: 1.02, turn: hero.hurt * 3, layer: FRONT + 4, lift: 4 });
    }
    const carry = (name: string, x: number, long: number, size: number): void => {
      const turn = Math.sin(time * 1.2 + x) * 0.06;
      piece("string", x, area.y + 34, { sy: long / 40, turn, layer: FRONT + 3, lift: 2 });
      piece(name, x - Math.sin(turn) * long, area.y + 34 + long + (name === "sword" ? 56 : 36) * size, { sx: size, turn, layer: FRONT + 4, lift: 4 });
    };
    if (now.hero.sword) carry("sword", area.x + area.w - 82 * s, 22, 0.72);
    if (now.hero.key) carry("key", area.x + area.w - 44 * s, 30, 0.95);
  }
  if (end > 0) {
    const won = now.outcome === "won", drop = mix(-140, stage.top + (stage.floor - stage.top) * 0.36, smooth((told.ended! - 0.9) / 0.5));
    for (const side of [-1, 1]) piece("string", stage.x + side * 90, area.y + 20, { sy: Math.max(0.1, (drop - area.y - 40) / 40), layer: FRONT + 7, lift: 3 });
    piece("banner", stage.x, drop, { sx: 1.08 * s, sy: 1.6, layer: FRONT + 8, lift: 8, turn: Math.sin(time * 1.2) * 0.02 });
    words(won ? "Bravo" : "The end", stage.x, drop - 30, won ? 42 : 36, 0.5, won ? rgb(224, 70, 62) : INK, { layer: FRONT + 9 });
    words("Tap for the next show", stage.x, drop + 26, 10, 0.5, INK, { layer: FRONT + 9 });
  }
  words(hint, stage.x, low - 15, 11.5, 0.5, rgb(255, 238, 200), { layer: FRONT + 3 });
  const tags = [rgb(255, 244, 220), rgb(168, 214, 190), rgb(247, 190, 120), rgb(240, 150, 134), rgb(158, 192, 226), rgb(244, 183, 49)];
  buttons.forEach(({ x, y, w, h, label, on, held }, i) => {
    const down = on || held;
    piece("tag", x + w / 2, y + h / 2 + (down ? 2 : 0), { sx: w / 57, sy: 0.98, tint: on ? rgb(224, 70, 62) : tags[i], layer: FRONT + 3, lift: down ? 1.5 : 5, turn: (noise(i, 5) - 0.5) * 0.05 });
    words(label, x + w / 2, y + h / 2 - 6 + (down ? 2 : 0), 12, 0.5, on ? WHITE : INK, { layer: FRONT + 4, lift: 1 });
  });
}

export const paper: Look = {
  id: "paper", name: "Paper",
  background: rgb(112, 26, 40),
  placeOf(cell, view) {
    const s = stageOf(view), [x, y] = place(cell, s, 0);
    return { x, y: y - s.deep * 0.3 };
  },
  cellAt: (x, y, view) => nearestCell(paper, x, y, view),
  draw(scene) {
    const { view, now, time, calm } = scene;
    const told = tell(scene, TEMPO);
    stage = stageOf(view);
    const hero = between(told.hero, smooth(told.hero.step));
    push = calm ? 0 : -(hero.x - 3) * 0.7 + Math.sin(time * 0.5) * 0.5;
    const since = told.lamp === undefined || told.lamp < 0 ? 1 : smooth(told.lamp / 0.4);
    const [lx, ly] = place(now.lamp);
    setShaderParam(paperShader, 0, lx, ly - 44 * stage.scale, 190, (told.shows.lit ? since : 1 - since) * (0.97 + 0.03 * Math.sin(time * 11) * Math.sin(time * 7.3)));
    setShaderParam(paperShader, 1, SIZE[0] * 0.42, SIZE[1] * 0.42, 1);
    drawBehind(scene);
    drawStrips(scene);
    for (const actor of told.actors) if (actor.kind !== "hero") drawAim(scene, actor);
    drawThings(scene, told);
    for (const actor of told.actors) drawActor(scene, actor);
    drawFront(scene, told);
  },
};
