/**
 * Pixel: 130 pixels for the width of a phone, 16 colors and four pictures for a step. Nothing is between two pixels or
 * two colors, not even the light: it is dots.
 *
 * Engine: one texture made from text, two render targets, a shader that finds the 16 colors and shades them with a
 * pattern of dots, and one that enlarges without blur.
 */
import {
  beginRenderTarget, createRenderTarget, createShaderFromSource, destroyRenderTarget, drawSprite, endRenderTarget, setShaderParam, uploadRgbaTexture,
} from "../../../runtime/rendering/index.ts";
import { rgb } from "../../../runtime/ui/index.ts";
import { HIGH, MAX_HP, STEP, WIDE, lineOf } from "../game.ts";
import type { Cell } from "../game.ts";
import { between, clamp, isEnd, nearestCell, noise, tell } from "../look.ts";
import type { Actor, Look, Scene, Told, View } from "../look.ts";
import { ART, LETTERS, LIT, PALETTE, SHADE, glyphOf } from "./pixels-art.ts";

const TEMPO = { step: 0.25, hit: 0.13, foes: 0.2 };
const ACROSS = 130, T = 16;

// --- All pictures on one texture ---

const colors = PALETTE.map((hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)));
type Spot = Readonly<{ x: number; y: number; w: number; h: number }>;
const spots = new Map<string, Spot>();
const SHEET = 256;

/** Ground, walls and water are worked out, because each tile of them is a little different. */
function madeUp(): [string, string[]][] {
  const made: [string, string[]][] = [];
  const picture = (w: number, h: number, color: (x: number, y: number) => number): string[] =>
    Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => { const c = color(x, y); return c < 0 ? "." : c.toString(16); }).join(""));
  for (let k = 0; k < 4; k++) {
    made.push([`floor.${k}`, picture(T, T, (x, y) => {
      if (x === 0 || y === 0) return 1;
      if (k === 1 && (x === 8 || y === 8) && !(x === 8 && y < 8)) return 1;
      if (x === 1 && y < 15 || y === 1 && x < 15) return noise(x, y, k) > 0.2 ? 3 : 2;
      if (k === 2 && ((x === 6 && y > 4 && y < 9) || (y === 8 && x > 6 && x < 11) || (x === 11 && y > 8 && y < 13))) return 1;
      return noise(x, y, k + 10) > 0.985 ? 1 : 2;
    })]);
    made.push([`top.${k}`, picture(T, T, (x, y) => (noise(x, y, k + 20) > 0.93 ? 3 : noise(x >> 2, y >> 1, k + 30) > 0.8 ? 3 : 4))]);
    made.push([`face.${k}`, picture(T, 9, (x, y) => {
      if (y === 0) return 0;
      const row = (y - 1) >> 2, brick = (x + row * 4) % 8;
      if ((y - 1) % 4 === 3 || brick === 7) return 0;
      return (y - 1) % 4 === 0 ? 14 : brick === 0 ? 14 : 12;
    })]);
    made.push([`water.${k}`, picture(T * 2, T * 2, (x, y) => {
      // Short lights that drift, one in some of the rows
      const row = y >> 2, at = (x + k * (row % 2 ? 2 : -2) + row * 11 + 64) % 32;
      if (y % 4 === 1 && at < 5) return at === 0 || at === 4 ? 7 : 8;
      if (y % 4 === 2 && ((at > 4 && at < 7) || (at > 29))) return 7;
      return y % 4 === 3 && at > 14 && at < 23 ? 6 : 15;
    })]);
  }
  return made;
}

const sheet = (() => {
  const pixels = new Uint8Array(SHEET * SHEET * 4);
  let [x, y, row] = [0, 0, 0];
  const add = (name: string, lines: readonly string[], paint?: number): void => {
    const [w, h] = [lines[0].length, lines.length];
    if (x + w > SHEET) { x = 0; y += row; row = 0; }
    lines.forEach((line, j) => [...line].forEach((char, i) => {
      if (char !== ".") pixels.set([...colors[paint ?? parseInt(char, 16)], 255], ((y + j) * SHEET + x + i) * 4);
    }));
    spots.set(name, { x, y, w, h });
    x += w;
    row = Math.max(row, h);
  };
  const all = [...madeUp(), ...Object.entries(ART)].sort(([, a], [, b]) => b.length - a.length);
  for (const [name, lines] of all) add(name, lines);
  // Whoever is hit is white for a moment
  for (const [name, lines] of all) if (/^(hero|hunter|shooter|ready)/.test(name)) add(`${name}!`, lines, 5);
  for (const char of LETTERS) for (const color of [0, 4, 5, 8, 9, 11]) add(`${char}${color}`, glyphOf(char)!, color);
  colors.forEach((_, i) => add(`#${i}`, ["0"], i));
  if (y + row > SHEET) throw new Error(`The sheet is full: ${y + row}`);
  return uploadRgbaTexture("pixels", SHEET, SHEET, pixels);
})();

/** `x` and `y` are pixels of the small picture. */
function put(name: string, x: number, y: number, more: { flipX?: boolean; flipY?: boolean; w?: number; h?: number; rotation?: number; crop?: number } = {}): void {
  const spot = spots.get(name);
  if (!spot) throw new Error(`There is no picture ${name}`);
  const { w = spot.w, h = more.crop ?? spot.h, flipX, flipY, rotation } = more;
  drawSprite({ textureId: sheet, x: Math.round(x), y: Math.round(y), w, h, uv: { x: spot.x / SHEET, y: spot.y / SHEET, w: spot.w / SHEET, h: (more.crop ?? spot.h) / SHEET }, flipX, flipY, rotation, layer: 0 });
}
const block = (color: number, x: number, y: number, w: number, h: number): void => put(`#${color}`, x, y, { w, h });

/** Letters 3 by 5, or twice as large and more. `align` is how much of the width lies left of x. */
function text(words: string, x: number, y: number, color: number, align = 0, size = 1): void {
  const all = [...words.toUpperCase()];
  let at = Math.round(x - (all.length * 4 - 1) * size * align);
  for (const char of all) {
    if (char !== " ") put(`${char}${color}`, at, y, { w: 3 * size, h: 5 * size });
    at += 4 * size;
  }
}

// --- From the small picture to the screen ---

const linear = (c: number): string => { const s = c / 255; return (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4).toFixed(5); };
/** Which of the 16 it is, how much light falls there, and which of its darker colors it becomes. */
const shadeShader = createShaderFromSource("pixel-shade", `
@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
  var colors = array<vec3<f32>, 16>(${colors.map((c) => `vec3<f32>(${c.map(linear).join(", ")})`).join(", ")});
  var shades = array<u32, 16>(${SHADE.map((i) => `${i}u`).join(", ")});
  var lights = array<u32, 16>(${LIT.map((i) => `${i}u`).join(", ")});
  var dots = array<f32, 16>(0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
  let size = shader_params.values[0].xy;
  let at = floor(in.tex_coords * size);
  let c = textureSampleLevel(t_diffuse, s_diffuse, (at + 0.5) / size, 0.0).rgb;
  var best = 0u; var least = 9.0;
  for (var i = 0u; i < 16u; i++) { let d = c - colors[i]; let far = dot(d, d); if (far < least) { least = far; best = i; } }
  let lamp = shader_params.values[1]; let hero = shader_params.values[2]; let room = shader_params.values[3];
  if (at.x >= room.x && at.y >= room.y && at.x < room.z && at.y < room.w && !(at.y >= shader_params.values[4].x && at.y < shader_params.values[4].y)) {
    let from_lamp = (at - lamp.xy) * vec2<f32>(1.0, 1.12); let from_hero = at - hero.xy;
    var light = lamp.w * 2.35 * (1.0 - length(from_lamp) / lamp.z) + max(0.0, 1.9 - length(from_hero) / hero.z);
    light = max(light, 0.28) + (dots[u32(at.x) % 4u + (u32(at.y) % 4u) * 4u] + 0.5) / 16.0 - 0.5;
    if (light > 2.15) { best = lights[best]; }
    if (light < 1.0) { best = shades[best]; }
    if (light < 0.2) { best = shades[best]; }
  }
  return vec4<f32>(colors[best], 1.0);
}`);
const largeShader = createShaderFromSource("pixel-large", `
@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
  let size = shader_params.values[0].xy;
  return vec4<f32>(textureSampleLevel(t_diffuse, s_diffuse, (floor(in.tex_coords * size) + 0.5) / size, 0.0).rgb, 1.0);
}`);

/** How large a pixel is: as wide as the phone allows, and the whole room has to fit. */
const scaleOf = ({ area }: View): number => Math.min(area.w / ACROSS, area.h / 199);

type Small = Readonly<{ w: number; h: number; scale: number; left: number; painted: number; shaded: number }>;
let small: Small | null = null;
function smallOf(view: View): Small {
  const { width, height } = view, scale = scaleOf(view);
  const [w, h] = [Math.ceil(width / scale / 2) * 2, Math.ceil(height / scale)];
  if (small && small.w === w && small.h === h) return { ...small, scale };
  if (small) for (const id of [small.painted, small.shaded]) destroyRenderTarget(id);
  small = { w, h, scale, left: Math.round((w - ACROSS) / 2), painted: createRenderTarget(w, h), shaded: createRenderTarget(w, h) };
  return small;
}

/** The upper left corner of the room, in small pixels. */
function cornerOf(view: View): Readonly<{ x: number; y: number; scale: number }> {
  const { width, area } = view, scale = scaleOf(view);
  const w = Math.ceil(width / scale / 2) * 2;
  const free = Math.floor(area.h / scale) - 24 - 12 - (HIGH * T + 21);
  return { x: Math.round((w - ACROSS) / 2) + 9, y: 24 + 14 + Math.max(0, Math.floor(free * 0.3)), scale };
}
let corner = { x: 9, y: 40, scale: 3 };
const placeOf = ({ x, y }: Cell): [number, number] => [corner.x + x * T, corner.y + y * T];

// --- The room ---

function drawRoom({ now: { tiles }, time }: Scene): void {
  const [left, top] = [corner.x, corner.y], [right, bottom] = [left + WIDE * T, top + HIGH * T];
  const is = (x: number, y: number): boolean => (tiles[y]?.[x] ?? "#") === "#";
  // The wall around the room
  for (let x = -1; x <= WIDE; x++) { put(`top.${(x + 5) % 4}`, left + x * T, top - 15, { h: 7, crop: 7 }); put(`face.${(x + 6) % 4}`, left + x * T, top - 8); }
  for (let y = 0; y <= HIGH; y++) { put(`top.${y % 4}`, left - 16, top - 15 + y * T); put(`top.${(y + 2) % 4}`, right, top - 15 + y * T); }
  block(0, left - 9, top - 16, right - left + 18, 1);
  block(0, left - 1, top - 8, 1, bottom - top + 8); block(0, right, top - 8, 1, bottom - top + 8);
  for (let x = -1; x <= WIDE; x++) put(`top.${(x + 1) % 4}`, left + x * T, bottom, { h: 6, crop: 6 });
  block(5, left - 1, bottom, right - left + 2, 1);
  for (let y = 0; y < HIGH; y++) for (let x = 0; x < WIDE; x++) {
    const [px, py] = placeOf({ x, y });
    if (tiles[y][x] === "~") {
      const spot = `water.${Math.floor(time * 4) % 4}`;
      put(spot, px, py, { w: T, h: T });
      if (tiles[y - 1]?.[x] !== "~") { block(0, px, py, T, 1); block(2, px, py + 1, T, 3); block(0, px, py + 4, T, 1); block(5, px + (Math.floor(time * 2 + x) % 5) * 2, py + 6, 5, 1); }
      continue;
    }
    if (!is(x, y)) {
      put(`floor.${Math.floor(noise(x, y) * 4)}`, px, py);
      // The shadow of what stands to the left and behind
      if (is(x, y - 1)) block(1, px, py, T, 3);
      if (is(x - 1, y)) block(1, px, py, 3, T);
    }
  }
  for (let y = 0; y < HIGH; y++) for (let x = 0; x < WIDE; x++) {
    if (tiles[y][x] !== "#") continue;
    const [px, py] = placeOf({ x, y });
    const [isUp, isDown, isLeft, isRight] = [tiles[y - 1]?.[x] === "#", tiles[y + 1]?.[x] === "#", tiles[y]?.[x - 1] === "#", tiles[y]?.[x + 1] === "#"];
    put(`top.${Math.floor(noise(x, y, 3) * 4)}`, px, py - 4);
    if (!isDown) put(`face.${x % 4}`, px, py + 7);
    const low = isDown ? 16 : 11;
    if (!isUp) { block(0, px, py - 5, T, 1); block(5, px, py - 4, T, 1); }
    if (!isLeft) { block(0, px, py - 4, 1, low + 9 - (isDown ? 5 : 0)); block(5, px + 1, py - 3, 1, low - 2); }
    if (!isRight) { block(0, px + T - 1, py - 4, 1, low + 9 - (isDown ? 5 : 0)); block(3, px + T - 2, py - 3, 1, low - 2); }
  }
}

function drawThings({ now, time }: Scene, told: Told, y: number): void {
  const at = (cell: Cell | null): [number, number] | null => (cell && cell.y === y ? placeOf(cell) : null);
  const { shows } = told;
  const frame = Math.floor(time * 6);
  const chest = at(now.chest);
  if (chest) put(shows.chestOpen ? "chest.open" : "chest", chest[0], chest[1] - 2);
  const lamp = at(now.lamp);
  if (lamp) { if (shows.lit) put(`lamp.${frame % 4}`, lamp[0], lamp[1] - 3); else put("lamp.out", lamp[0], lamp[1] - 3); }
  const bob = Math.floor(time * 3) % 4 === 0 ? 1 : 0;
  const potion = at(now.potion ?? now.hero), sword = at(now.sword ?? now.hero);
  if (shows.potion && potion) put("potion", potion[0], potion[1] - bob);
  if (shows.sword && sword) put("sword", sword[0], sword[1] - bob);
  if ((shows.potion && potion) || (shows.sword && sword)) {
    const [gx, gy] = (shows.potion && potion) || sword!;
    if (frame % 9 < 2) { block(5, gx + 3, gy + 1, 1, 3); block(5, gx + 2, gy + 2, 3, 1); }
  }
}

// --- Who lives there ---

function drawAim({ now, time }: Scene, { from, aim, kind, aimed }: Actor): void {
  if (!aim || (aimed !== undefined && aimed < 0)) return;
  const foe = now.foes.find(({ x, y }) => x === from.x && y === from.y);
  const blink = Math.floor(time * 6) % 2;
  if (kind === "hunter" || !foe) {
    const [x, y] = placeOf({ x: from.x + STEP[aim].x, y: from.y + STEP[aim].y });
    for (const flipX of [false, true]) for (const flipY of [false, true]) put("corner", x + (flipX ? 11 - blink : 1 + blink), y + (flipY ? 11 - blink : 1 + blink), { flipX, flipY });
    return;
  }
  const { x: dx, y: dy } = STEP[aim];
  const run = Math.floor(time * 12) % 8;
  const cells = lineOf({ ...now, hero: { ...now.hero, x: -9 } }, foe, aim);
  cells.forEach((cell, i) => {
    const [x, y] = placeOf(cell);
    for (const k of [0, 8]) {
      const along = k + run - 4;
      if (i === cells.length - 1 && along > 8) continue;
      const [cx, cy] = [x + 8 + dx * along, y + 9 + dy * along];
      if (dx) put("chevron", cx - 2, cy - 2, { flipX: dx < 0 });
      else { const s = dy > 0 ? 1 : -1; for (const [px, py] of [[-2, -1], [-1, 0], [0, 1], [1, 0], [2, -1]]) block(11, cx + px, cy + py * s - 1, 1, 2); }
    }
  });
}

function drawActor(scene: Scene, actor: Actor): void {
  const { kind, step, facing, attack, hurt, died, aim, shot, id, from, target } = actor;
  if (died !== undefined && died > 0) {
    const [x, y] = placeOf(actor.to);
    const stage = Math.floor(died / 0.13);
    if (died < 0.13) put(`${kind}.down.0!`, x, y - 3);
    else if (stage < 4) put(`puff.${stage - 1}`, x, y);
    else if (kind === "hero") put("heart.gone", x + 4, y + 5);
    return;
  }
  // Four pictures for a tile, four pixels each
  const quarter = Math.min(4, Math.ceil(step * 4)) / 4;
  let [x, y] = placeOf(between(actor, quarter));
  const { x: dx, y: dy } = STEP[facing];
  const calm = Math.floor(scene.time * (aim ? 8 : 3.2) + id) % 2;
  let frame = step < 1 ? Math.floor(step * 4) % 4 : calm ? 1 : 3;
  if (attack !== undefined && attack > 0 && attack < 0.3) {
    const far = shot ? -2 : attack < 0.07 ? -2 : attack < 0.2 ? 6 : 3;
    [x, y] = [x + dx * far, y + dy * far];
    frame = 0;
  }
  const isHit = hurt !== undefined && hurt > 0 && hurt < 0.13;
  if (hurt !== undefined && hurt > 0 && hurt < 0.25) x += Math.floor(hurt * 30) % 2 ? 1 : -1;
  const side = facing === "left" ? "right" : facing;
  const name = aim && kind === "hunter" ? `ready.${calm}` : `${kind}.${side}.${frame}`;
  const flipX = facing === "left";
  // A shadow of dots under the feet
  block(0, x + 3, y + 13, 10, 1); block(0, x + 4, y + 14, 8, 1);
  const bow = (): void => {
    const pulled = aim ? 1 : 0;
    if (dx) { put("bow", x + (dx > 0 ? 10 : -1), y - 1, { flipX: dx < 0 }); if (pulled) put("arrow", x + (dx > 0 ? 5 : 0), y + 3, { flipX: dx < 0 }); }
    else put("bow", x + 5, y + (dy > 0 ? 4 : -7), { rotation: (dy * Math.PI) / 2 });
  };
  if (kind === "shooter" && facing === "up") bow();
  const sword = kind === "hero" && scene.now.hero.sword;
  if (sword && facing === "up") put("sword", x + 5, y - 7);
  put(`${name}${isHit ? "!" : ""}`, x, y - 3, { flipX });
  if (sword && facing !== "up") put("sword", x + (dx < 0 ? -9 : 8), y - (attack !== undefined && attack > 0 && attack < 0.25 ? 0 : 6), { flipX: dx < 0, flipY: attack !== undefined && attack > 0 && attack < 0.25 });
  if (kind === "shooter" && facing !== "up") bow();
  // The blow is an arc of white pixels
  if (attack !== undefined && !shot && attack > 0.05 && attack < 0.2 && target) {
    const [tx, ty] = placeOf(target);
    for (let k = 0; k < 7; k++) { const a = (k / 6 - 0.5) * 2.4 + Math.atan2(dy, dx); block(k > 4 ? 9 : 5, tx + 8 - dx * 8 + Math.cos(a) * 9, ty + 7 - dy * 8 + Math.sin(a) * 9, 2, 2); }
  }
  if (shot && target && attack !== undefined && attack > 0 && attack < TEMPO.hit) {
    const t = attack / TEMPO.hit, [ax, ay] = placeOf(from), [bx, by] = placeOf(target);
    put("arrow", ax + (bx - ax) * t + 3, ay + (by - ay) * t + 6, { flipX: dx < 0, rotation: dy ? (dy * Math.PI) / 2 : 0 });
  }
  if (kind !== "hero") {
    for (let i = 0; i < actor.hp; i++) { block(0, x + 8 - actor.hp * 2 + i * 4, y - 6, 4, 4); block(11, x + 9 - actor.hp * 2 + i * 4, y - 5, 2, 2); }
    if (aim && calm) put("alert", x + 6, y - 15);
  }
}

/** What it cost, in digits that jump up. */
function drawNumbers({ actors }: Told): void {
  for (const { hurt, to, kind, amount } of actors) {
    if (hurt === undefined || hurt < 0 || hurt > 0.8) continue;
    const [x, y] = placeOf(to), up = [0, 5, 8, 10, 11, 11, 10, 10, 10][Math.floor(hurt * 11)] ?? 10;
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) text(`-${amount}`, x + 8 + dx, y - up + dy, 0, 0.5);
    text(`-${amount}`, x + 8, y - up, kind === "hero" ? 11 : 9, 0.5);
  }
}

function drawFrame({ view: { buttons }, now, hint, time }: Scene, told: Told, { left, scale, w, h }: Small): void {
  const { hero } = told;
  const top = Math.max(4, corner.y - 34);
  block(0, 0, 0, w, corner.y - 16);
  for (let i = 0; i < MAX_HP; i++) {
    const beat = hero.hp <= 2 && Math.floor(time * 4) % 2 ? 1 : 0;
    const lost = hero.hurt !== undefined && hero.hurt > 0 && hero.hurt < 0.4 && i >= hero.hp && i < hero.hp + hero.amount && Math.floor(hero.hurt * 14) % 2;
    put(i < hero.hp || lost ? "heart" : "heart.gone", left + 9 + i * 9, top + 3 + (i < hero.hp ? beat : 0));
  }
  if (now.hero.sword) put("sword", left + 88, top - 1);
  if (now.hero.key) put("key", left + 110, top + 1);
  const low = corner.y + HIGH * T + 6;
  block(0, 0, low, w, h - low);
  text(hint, left + ACROSS / 2, low + 5, 4, 0.5);
  for (const { label, on, held, x, y, id } of buttons) {
    const [bx, by] = [Math.round(x / scale) - 1, Math.round(y / scale)];
    const [face, light, dark] = on ? [9, 5, 10] : id === "new" ? [8, 5, 7] : [3, 4, 2];
    const down = on || held ? 2 : 0;
    block(dark, bx, by + down, 20, 16 - down); block(face, bx, by + down, 20, 13); block(light, bx, by + down, 20, 1);
    text(label, bx + 10, by + 4 + down, on || id === "new" ? 0 : 5, 0.5);
  }
}

export const pixels: Look = {
  id: "pixels", name: "Pixel",
  background: rgb(13, 11, 20),
  placeOf({ x, y }, view) {
    const { x: left, y: top, scale } = cornerOf(view);
    return { x: (left + (x + 0.5) * T) * scale, y: (top + (y + 0.5) * T) * scale };
  },
  cellAt: (x, y, view) => nearestCell(pixels, x, y, view),
  draw(scene) {
    const { view, now, time, calm } = scene;
    const told = tell(scene, TEMPO);
    const { hero } = told;
    const size = smallOf(view);
    corner = cornerOf(view);
    beginRenderTarget(size.painted);
    block(0, 0, 0, size.w, size.h);
    drawRoom(scene);
    const [sx, sy] = placeOf(now.stairs);
    put(now.hero.key ? "stairs" : "gate", sx, sy);
    for (const actor of told.actors) if (actor.kind !== "hero") drawAim(scene, actor);
    for (let y = 0; y < HIGH; y++) {
      drawThings(scene, told, y);
      for (const actor of told.actors) if (Math.round(between(actor, actor.step).y) === y) drawActor(scene, actor);
    }
    if (told.key !== undefined && told.key > 0 && told.key < 0.9) { const [x, y] = placeOf(now.chest); put("key", x + 4, y - Math.min(14, Math.floor(told.key * 50))); }
    drawNumbers(told);
    drawFrame(scene, told, size);
    // A bar opens over the room when it is over
    const open = isEnd(told) ? Math.min(20, Math.floor((told.ended! - 0.5) * 80)) : 0;
    if (open > 0) {
      const won = now.outcome === "won", [x, y] = [size.left + ACROSS / 2, corner.y + 50];
      block(0, size.left + 4, y + 20 - open, ACROSS - 8, open * 2);
      block(won ? 9 : 11, size.left + 4, y + 20 - open, ACROSS - 8, 1); block(won ? 9 : 11, size.left + 4, y + 19 + open, ACROSS - 8, 1);
      if (open === 20) {
        text(won ? "You win" : "Game over", x, y + 8, won ? 9 : 11, 0.5, 3);
        if (Math.floor(time * 2.5) % 2) text("Tap to play again", x, y + 30, 5, 0.5);
      }
    }
    endRenderTarget();

    // Twelve times a second the flame is a little larger or smaller
    const flicker = 1 + (noise(Math.floor(time * 9), 1) - 0.5) * 0.07;
    const [lx, ly] = placeOf(now.lamp), [hx, hy] = placeOf(between(hero, Math.ceil(hero.step * 4) / 4));
    const since = told.lamp === undefined || told.lamp < 0 ? 1 : clamp(Math.floor(told.lamp * 12) / 4);
    beginRenderTarget(size.shaded);
    setShaderParam(shadeShader, 0, size.w, size.h);
    setShaderParam(shadeShader, 1, lx + 8, ly + 4, 118 * flicker, told.shows.lit ? since : 1 - since);
    setShaderParam(shadeShader, 2, hx + 8, hy + 8, 30);
    setShaderParam(shadeShader, 3, 0, corner.y - 16, size.w, corner.y + HIGH * T + 6);
    setShaderParam(shadeShader, 4, corner.y + 70 - open, isEnd(told) ? corner.y + 70 + open : 0);
    drawSprite({ textureId: size.painted, x: 0, y: 0, w: size.w, h: size.h, shaderId: shadeShader });
    endRenderTarget();

    const jolt = !calm && hero.hurt !== undefined && hero.hurt > 0 && hero.hurt < 0.2 ? (Math.floor(hero.hurt * 24) % 2 ? 1 : -1) * size.scale : 0;
    setShaderParam(largeShader, 0, size.w, size.h);
    drawSprite({ textureId: size.shaded, x: jolt, y: 0, w: size.w * size.scale, h: size.h * size.scale, shaderId: largeShader, layer: 0 });
  },
};
