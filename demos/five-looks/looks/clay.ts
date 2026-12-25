/**
 * Clay: a tray on a table, seen from a slant. All of it was sculpted and photographed by `tools/clay.ts`, and is moved by
 * hand between two pictures: twelve times a second, never in between.
 *
 * Engine: sheets of sculpted pictures with linear filtering, `depth` for who stands before whom, shadows that multiply,
 * the light of the lamp as a picture of its own that is added, and one shader for the table.
 */
import { createShaderFromSource, createSolidTexture, drawSprite, loadTexture, setShaderParam, uploadRgbaTexture } from "../../../runtime/rendering/index.ts";
import { rgb } from "../../../runtime/ui/index.ts";
import { HIGH, MAX_HP, STEP, WIDE, lineOf } from "../game.ts";
import type { Cell, Direction, State } from "../game.ts";
import { widthOf } from "../letters.ts";
import { between, clamp, isEnd, mix, nearestCell, noise, smooth, tell } from "../look.ts";
import type { Actor, Look, Scene, Told, View } from "../look.ts";
import { FRAMES, SHEETS } from "./clay-frames.ts";
import type { Sheet } from "./clay-frames.ts";

const TEMPO = { step: 0.34, hit: 0.17, foes: 0.25 };
const BEAT = 1 / 12;

const sheets = new Map((Object.keys(SHEETS) as Sheet[]).map((name) => [name, loadTexture(`assets/clay-${name}.png`, { filtering: "linear" })]));
const blank = createSolidTexture("clay-blank", rgb(255, 255, 255));
/** A round shadow, for what the lamp throws. */
const round = uploadRgbaTexture("clay-round", 32, 32, new Uint8Array(32 * 32 * 4).map((_, i) => {
  if (i % 4 !== 3) return 0;
  const [x, y] = [((i >> 2) % 32) - 15.5, (i >> 7) - 15.5];
  return Math.round(255 * smooth(1 - Math.hypot(x, y) / 15.5));
}), { filtering: "linear" });

// --- The camera of tools/sculpt.ts ---

const TURNED = (9 * Math.PI) / 180, HEIGHT = (52 * Math.PI) / 180;
const [C, S, UP, DOWN] = [Math.cos(TURNED), Math.sin(TURNED), Math.cos(HEIGHT), Math.sin(HEIGHT)];
/** `scale` is a tile on the screen, for each 64th of it. `x`, `y` is the middle of the room. */
type Table = Readonly<{ x: number; y: number; scale: number }>;
function tableOf({ area }: View): Table {
  const scale = Math.min((area.w - 6) / 584, (area.h - 160) / 600);
  return { x: area.x + area.w / 2, y: area.y + 104 + (area.h - 104 - 52) * 0.46 - 6 * scale, scale };
}
let table: Table = { x: 195, y: 330, scale: 0.6 };
/** A place in the room, in tiles, and a height in 64ths of a tile. */
function place({ x, y }: Cell, z = 0, { x: mx, y: my, scale } = table): readonly [number, number] {
  const [px, py] = [(x + 0.5 - WIDE / 2) * 64, (y + 0.5 - HIGH / 2) * 64];
  return [mx + (px * C - py * S) * scale, my + ((px * S + py * C) * DOWN - z * UP) * scale];
}
const depthOf = ({ x, y }: Cell): number => x * S + y * C;

// --- Light ---

type Light = Readonly<{ r: number; g: number; b: number }>;
const DUSK: Light = { r: 0.5, g: 0.58, b: 0.84 }, EVENING: Light = { r: 0.8, g: 0.77, b: 0.82 }, WHITE: Light = { r: 1, g: 1, b: 1 };
/** How much the lamp burns, from 0 to 1. It flickers from picture to picture. */
let burns = 1;
let world: State;
/** What falls on somebody: the evening, and the lamp if no hedge is between. */
function lightOn(cell: Cell): Light {
  const { lamp, tiles } = world;
  const far = Math.hypot(cell.x - lamp.x, cell.y - lamp.y);
  let open = 1;
  for (let i = 1; i < 6; i++) if (tiles[Math.round(mix(cell.y, lamp.y, i / 6))]?.[Math.round(mix(cell.x, lamp.x, i / 6))] === "#") open -= 0.3;
  const lit = (burns * Math.max(0, open) * 0.75) / (1 + (far / 2.4) ** 2);
  const at = (key: keyof Light, warm: number): number => mix(DUSK[key], EVENING[key], burns) + lit * warm;
  return { r: at("r", 1), g: at("g", 0.72), b: at("b", 0.3) };
}

type How = Readonly<{ scale?: number; wide?: number; high?: number; turn?: number; light?: Light; depth?: number; layer?: number; opacity?: number; multiply?: boolean }>;
/** A picture of the sculptor at a place on the screen. It is squeezed and turned around its foot. */
function show(name: string, [x, y]: readonly [number, number], { scale = table.scale, wide = 1, high = 1, turn = 0, light = WHITE, depth, layer = 3, opacity = 1, multiply = false }: How = {}): void {
  const frame = FRAMES[name];
  if (!frame) throw new Error(`Nobody sculpted ${name}`);
  const [sheet, sx, sy, sw, sh, left, top, res] = frame;
  const [W, H] = SHEETS[sheet];
  const [w, h] = [(sw / res) * scale * wide, (sh / res) * scale * high];
  drawSprite({
    textureId: sheets.get(sheet)!, x: x + left * scale * wide, y: y + top * scale * high, w, h, uv: { x: sx / W, y: sy / H, w: sw / W, h: sh / H },
    rotation: turn, originX: (-left * scale * wide) / w, originY: (-top * scale * high) / h, tint: { ...light, a: 1 }, layer, depth, opacity, ...(multiply && { blendMode: "multiply" }),
  });
}
const shadow = (name: string, at: readonly [number, number], more: How = {}): void => show(`${name}.shadow`, at, { layer: 2, multiply: true, ...more });

/** Letters that were rolled, in a row that is not quite straight. */
function words(text: string, x: number, y: number, size: number, align: number, set: "dark" | "light", { layer = 21 }: { layer?: number } = {}): void {
  const scale = size / 31.2;
  let at = x - widthOf(text) * (size / 6) * align;
  [...text.toUpperCase()].forEach((char, i) => {
    if (FRAMES[`${set}.${char}`]) show(`${set}.${char}`, [at, y + (noise(i, 1) - 0.5) * size * 0.12], { scale, turn: (noise(i, 2) - 0.5) * 0.14, layer });
    at += (widthOf(char === " " ? "." : char) + (char === " " ? 2.1 : 0) + 1.7) * (size / 6);
  });
}

// --- The table ---

const cloth = createShaderFromSource("clay-table", `
fn hash(p: vec2<f32>) -> f32 { return fract(sin(dot(p, vec2<f32>(12.9898, 78.233))) * 43758.5453); }
fn soft(p: vec2<f32>) -> f32 { let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2<f32>(1.0, 0.0)), u.x), mix(hash(i + vec2<f32>(0.0, 1.0)), hash(i + vec2<f32>(1.0, 1.0)), u.x), u.y); }
@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
  let p = in.world_position; let room = shader_params.values[0]; let burns = shader_params.values[1].x; let size = shader_params.values[1].yz;
  // Back to the room: x and y in 64ths of a tile, on the table 50 lower
  let q = vec2<f32>(p.x - room.x, (p.y - room.y - 50.0 * ${UP.toFixed(4)} * room.z) / ${DOWN.toFixed(4)}) / room.z;
  let at = vec2<f32>(q.x * ${C.toFixed(4)} + q.y * ${S.toFixed(4)}, q.y * ${C.toFixed(4)} - q.x * ${S.toFixed(4)});
  let edge = abs(at - vec2<f32>(38.0, -14.0)) - vec2<f32>(236.0, 300.0);
  let far = length(max(edge, vec2<f32>(0.0))) + min(max(edge.x, edge.y), 0.0);
  let shade = 1.0 - smoothstep(-34.0, 52.0, far);
  let back = to_linear(vec3<f32>(0.957, 0.678, 0.573)); let deep = to_linear(vec3<f32>(0.60, 0.42, 0.50));
  let lit = length((p / size - vec2<f32>(0.45, 0.42)) * vec2<f32>(1.0, 1.25));
  var c = mix(back, deep, smoothstep(0.1, 0.95, lit) * 0.62);
  c *= mix(vec3<f32>(0.42, 0.50, 0.74), vec3<f32>(1.0), burns * 0.75 + 0.25);
  c *= 0.97 + 0.05 * soft(p * 0.7) + 0.03 * soft(p * 0.12);
  c *= 1.0 - 0.60 * shade;
  // Above and below, the page goes on in one color
  let edge_of_page = smoothstep(0.0, 70.0, p.y) * smoothstep(0.0, 70.0, size.y - p.y);
  return vec4<f32>(mix(to_linear(vec3<f32>(0.839, 0.580, 0.518)), c, edge_of_page), 1.0);
}`);

// --- Everything in the room ---

function drawRoom({ now, time }: Scene, told: Told): void {
  const { shows } = told;
  const at: readonly [number, number] = [table.x, table.y];
  const evening = { r: mix(DUSK.r, EVENING.r, burns), g: mix(DUSK.g, EVENING.g, burns), b: mix(DUSK.b, EVENING.b, burns) };
  show(`room${now.room}`, at, { layer: 1, light: evening });
  if (burns > 0) {
    const [sheet, , , w, h, left, top, res] = FRAMES[`glow${now.room}`];
    drawSprite({ textureId: sheets.get(sheet)!, x: at[0] + left * table.scale, y: at[1] + top * table.scale, w: (w / res) * table.scale, h: (h / res) * table.scale, blendMode: "additive", opacity: burns, layer: 1 });
  }
  const stand = (name: string, cell: Cell, more: How = {}, z = 0): void => {
    shadow(name.replace(".lit", ""), place(cell));
    show(name, place(cell, z), { depth: depthOf(cell), light: lightOn(cell), ...more });
  };
  // A water lily goes round
  const pond = now.tiles.flatMap((row, y) => [...row].flatMap((char, x) => (char === "~" ? [{ x, y }] : [])));
  if (pond.length) {
    const beat = Math.floor(time * 6) / 6;
    const middle = pond.reduce((sum, { x, y }) => ({ x: sum.x + x / pond.length, y: sum.y + y / pond.length }), { x: 0, y: 0 });
    const cell = { x: middle.x + Math.cos(beat * 0.35) * 0.34, y: middle.y + Math.sin(beat * 0.35) * 0.3 };
    show("lily", place(cell, -6), { light: lightOn(cell), turn: Math.sin(beat * 0.8) * 0.12, layer: 2 });
  }
  if (now.hero.key) {
    // The lid is thrown aside
    const t = told.key === undefined ? 1 : clamp((told.key - 0.1) / 0.4);
    if (t < 1 && t >= 0) show("lid", place({ x: now.stairs.x, y: now.stairs.y - t * 0.8 }, Math.sin(t * Math.PI) * 60), { layer: 4, turn: t * 1.4, opacity: 1 - t, light: lightOn(now.stairs) });
  } else show("lid", place(now.stairs), { layer: 2, light: lightOn(now.stairs) });
  const jolt = told.key !== undefined && told.key > 0 && told.key < 0.25 ? 1 + 0.18 * Math.sin((told.key / 0.25) * Math.PI) : 1;
  stand(shows.chestOpen ? "chest.open" : "chest", now.chest, { high: jolt, wide: 2 - jolt });
  stand(shows.lit ? "lamp.lit" : "lamp", now.lamp, shows.lit ? { light: { r: 1.06, g: 1.02, b: 0.95 } } : {});
  const lift = [0, 2, 4, 5, 4, 2][Math.floor(time * 6) % 6];
  if (shows.potion) stand("potion", now.potion ?? now.hero, {}, lift);
  if (shows.sword) stand("sword", now.sword ?? now.hero, { wide: 1.12, high: 1.12 });
}

function drawAim({ now, time }: Scene, { from, aim, kind, aimed }: Actor): void {
  if (!aim || (aimed !== undefined && aimed < 0)) return;
  const beat = Math.floor(time * 6) % 2;
  const foe = now.foes.find(({ x, y }) => x === from.x && y === from.y);
  if (kind === "hunter" || !foe) {
    const cell = { x: from.x + STEP[aim].x, y: from.y + STEP[aim].y };
    shadow("ring", place(cell));
    const size = aimed !== undefined && aimed < 0.2 ? 1.5 - aimed * 2.5 : 1 - beat * 0.05;
    show("ring", place(cell), { layer: 2, wide: size, high: size, light: lightOn(cell) });
    return;
  }
  const cells = lineOf({ ...now, hero: { ...now.hero, x: -9 } }, foe, aim);
  const run = Math.floor(time * 12) % 6;
  for (let i = 0; i < cells.length * 2; i++) {
    if (aimed !== undefined && aimed < i * 0.035) break;
    const t = i / 2 + 0.75;
    const cell = { x: from.x + STEP[aim].x * t, y: from.y + STEP[aim].y * t };
    const high = i % 6 === run ? 9 : 0;
    shadow("pellet", place(cell));
    show("pellet", place(cell, high), { layer: 2, light: lightOn(cell) });
  }
}

function drawActor(scene: Scene, actor: Actor): void {
  const { kind, facing, step, attack, hurt, died, aim, aimed, shot, target, from, to, id } = actor;
  const beat = Math.floor(scene.time * 12), size = table.scale * 1.2;
  if (died !== undefined && died > 0) {
    // A thumb came down
    const t = clamp(died / 0.2), cell = actor.to;
    if (t < 0.7) show(`${kind === "hero" ? "hero.hurt" : `${kind}.hurt`}.${facing}`, place(cell), { depth: depthOf(cell), high: 1 - t * 1.1, wide: 1 + t * 0.6, light: lightOn(cell) });
    else {
      const fade = kind === "hero" ? 1 : 1 - clamp((died - 0.9) / 0.4);
      if (fade > 0) show(`splat.${kind}`, place(cell), { layer: 2, light: lightOn(cell), opacity: fade });
    }
    return;
  }
  // From tile to tile in one hop, that begins and ends with a squeeze
  const goes = step < 1;
  const t = goes ? Math.floor(step * TEMPO.step * 12) / (TEMPO.step * 12) : 1;
  let cell = between(actor, smooth(t));
  const arc = goes ? Math.sin(t * Math.PI) * (kind === "hunter" ? 16 : 24) : 0;
  let [wide, high] = [1, 1];
  if (goes && (t < 0.12 || t > 0.85)) [wide, high] = [1.12, 0.84];
  const landed = scene.since - TEMPO.step - (kind === "hero" ? 0 : TEMPO.foes);
  if ((from.x !== to.x || from.y !== to.y) && !goes && landed < 0.09) [wide, high] = [1.14, 0.82];
  let pose = goes && t >= 0.12 ? "hop" : aim ? `ready${beat % 4 < 2 ? 0 : 1}` : beat % 14 < 7 ? "idle0" : "idle1";
  if (kind === "hero" && !goes && beat % 41 < 2) pose = "blink";
  if (kind === "hero" && pose.startsWith("ready")) pose = "idle0";
  if (attack !== undefined && attack >= 0 && attack < 0.36) {
    pose = kind === "hero" ? "peck" : kind === "hunter" ? "bite" : "fire";
    if (attack < 0.09) { pose = kind === "hero" ? "idle0" : "ready0"; [wide, high] = [1.08, 0.88]; }
    else if (!shot) { const far = attack < 0.26 ? 0.36 : 0.16; cell = { x: cell.x + STEP[facing].x * far, y: cell.y + STEP[facing].y * far }; }
  }
  const isHit = hurt !== undefined && hurt >= 0 && hurt < 0.3;
  if (isHit) { pose = "hurt"; const s = [1.35, 0.8, 1.15, 0.95][Math.floor(hurt * 12)] ?? 1; [wide, high] = [s, 2 - s]; }
  if (kind === "shooter" && pose === "hop") pose = "idle0";
  const name = `${kind === "hero" ? (scene.now.hero.sword ? "armed" : "hero") : kind}.${pose}.${facing}`;
  const ground = place(cell);
  // Two shadows: a long one from the window, and a short one away from the lamp
  shadow(name, [ground[0] + arc * 0.5 * table.scale, ground[1]], { opacity: 1 - arc / 60, scale: size });
  if (burns > 0) {
    const { lamp } = scene.now, [lx, ly] = place(lamp);
    const a = Math.atan2(ground[1] - ly, ground[0] - lx), long = 62 * table.scale;
    drawSprite({ textureId: round, x: ground[0] - long * 0.25, y: ground[1] - 16 * table.scale, w: long * 1.35, h: 32 * table.scale, originX: 0.18, rotation: a, opacity: 0.55 * burns, layer: 2 });
  }
  // Turned a little to the left and right, as hands never put it back the same way
  const turn = (noise(Math.floor(beat / 4), id) - 0.5) * 0.05 + (goes ? Math.sin(t * Math.PI * 2) * 0.09 : 0);
  const light = lightOn(cell);
  show(name, place(cell, arc), { depth: depthOf(cell) + 0.01, wide, high, turn, light, scale: size });
  if (kind !== "hero") {
    const tall = kind === "hunter" ? 90 : 102;
    for (let i = 0; i < actor.hp; i++) { const [x, y] = place(cell, tall + arc); show("pellet", [x + (i - (actor.hp - 1) / 2) * 15 * table.scale, y], { layer: 5, scale: table.scale * 0.95 }); }
  }
  if (shot && target && attack !== undefined && attack > 0.05 && attack < TEMPO.hit + 0.04) {
    const way = clamp((attack - 0.05) / (TEMPO.hit - 0.05));
    const fly = { x: mix(from.x, target.x, way), y: mix(from.y, target.y, way) };
    for (const k of [0, 1]) show(`needle.${facing}`, place({ x: fly.x - STEP[facing].x * k * 0.35, y: fly.y - STEP[facing].y * k * 0.35 }, 34 + k * 10), { layer: 5 });
  }
  if (hurt !== undefined && hurt > 0 && hurt < 0.6) {
    // Crumbs come off
    const still = Math.floor(hurt * 12) / 12;
    for (let k = 0; k < 9; k++) {
      const a = noise(k, id, scene.turn) * 6.283, far = still * (0.8 + noise(k, 5, scene.turn) * 1.6);
      const fall = Math.max(0, 30 + still * (170 + noise(k, 6) * 120) - still * still * 620);
      const colors: Record<string, Light> = { hero: { r: 0.36, g: 0.62, b: 0.88 }, hunter: { r: 0.6, g: 0.26, b: 0.5 }, shooter: { r: 0.42, g: 0.7, b: 0.36 } };
      show("crumb", place({ x: cell.x + Math.cos(a) * far, y: cell.y + Math.sin(a) * far }, fall), { layer: 5, light: colors[kind], scale: table.scale * (0.7 + noise(k, 8) * 0.7), turn: k });
    }
  }
}

// --- Around the room ---

/** Where there is room below the tray, lies what it was made with. */
function drawTable({ area }: View): void {
  const low = table.y + 330 * table.scale, high = table.y - 300 * table.scale;
  const light = { r: mix(0.6, 1, burns), g: mix(0.66, 0.97, burns), b: mix(0.86, 0.95, burns) };
  const lay = (name: string, x: number, y: number, turn: number, scale: number): void => {
    show(`${name}.shadow`, [x, y], { layer: 0, multiply: true, scale, turn });
    show(name, [x, y], { layer: 0, scale, turn, light });
  };
  if (area.y + area.h - 40 - low > 30) lay("lumps", area.x + 54, low - 12, 0, 0.72);
  if (high - area.y > 74) lay("tool", area.x + area.w - 78, high + 8, 0.5, 0.86);
}

function drawFrame(scene: Scene, told: Told): void {
  const { view: { area, buttons }, now, hint, time } = scene;
  const { hero } = told;
  const k = 0.88, wide = 38, left = area.x + 32, y = area.y + 38;
  for (let i = 0; i < MAX_HP; i++) {
    const at = [left + i * wide, y + (noise(i, 3) - 0.5) * 5] as const;
    const pressed = hero.hurt !== undefined && hero.hurt > 0 && hero.hurt < 0.15 && i >= hero.hp && i < hero.hp + hero.amount;
    // A ball for each HP, that a thumb presses flat
    drawSprite({ textureId: round, x: at[0] - 17, y: at[1] - 13, w: 44, h: 38, opacity: 0.42, layer: 20 });
    if (i < hero.hp || pressed) show("life", at, { layer: 20, scale: k, high: pressed ? 0.6 : 1 - 0.05 * Math.max(0, Math.sin(Math.floor(time * 12) * 0.5 - i)), wide: pressed ? 1.3 : 1, turn: (noise(i, 4) - 0.5) * 0.3 });
    else show("spent", at, { layer: 20, scale: k, turn: (noise(i, 4) - 0.5) * 0.3 });
  }
  if (now.hero.sword) show("sword", [area.x + area.w - 78, y + 18], { layer: 20, scale: 0.56 });
  if (now.hero.key) show("key", [area.x + area.w - 30, y + 18], { layer: 20, scale: 0.86, turn: 0.2 });
  if (!isEnd(told)) words(hint, area.x + area.w / 2, area.y + area.h - 33, 13.5, 0.5, "light");
  for (const { x, y: top, w, h, label, on, held, id } of buttons) {
    const at = [x + w / 2, top + h / 2 + (on || held ? 2 : 0)] as const;
    drawSprite({ textureId: round, x: x - 3, y: top + 5, w: w + 14, h: h + 8, opacity: 0.45, layer: 19 });
    show(on ? "slab.on" : id === "new" ? "slab.new" : "slab", [at[0], at[1] + 2], { layer: 20, scale: w / 98, high: 1.16 });
    words(label, at[0], at[1] - 5, 9.8, 0.5, id === "new" ? "light" : "dark", { layer: 22 });
  }
}

export const clay: Look = {
  id: "clay", name: "Clay",
  background: rgb(214, 148, 132),
  placeOf(cell, view) {
    const [x, y] = place(cell, 0, tableOf(view));
    return { x, y };
  },
  cellAt: (x, y, view) => nearestCell(clay, x, y, view),
  draw(real) {
    // Time only goes on twelve times a second
    const held = (t: number): number => Math.floor(t / BEAT + 1e-6) * BEAT;
    const scene: Scene = { ...real, time: held(real.time), since: Math.max(real.since < 0.02 ? 0 : held(real.since), 0) };
    const { view, now, time } = scene;
    const told = tell(scene, TEMPO);
    table = tableOf(view);
    world = now;
    const since = told.lamp === undefined || told.lamp < 0 ? 1 : clamp(told.lamp / 0.25);
    burns = (told.shows.lit ? since : 1 - since) * (0.95 + 0.05 * noise(Math.floor(time * 12), 9));
    setShaderParam(cloth, 0, table.x, table.y, table.scale);
    setShaderParam(cloth, 1, burns, view.width, view.height);
    drawSprite({ textureId: blank, x: 0, y: 0, w: view.width, h: view.height, shaderId: cloth, layer: 0 });
    drawTable(view);
    drawRoom(scene, told);
    for (const actor of told.actors) if (actor.kind !== "hero") drawAim(scene, actor);
    for (const actor of told.actors) drawActor(scene, actor);
    if (told.key !== undefined && told.key > 0 && told.key < 1) {
      const t = told.key;
      show("key", place(now.chest, 30 + 60 * Math.min(1, t * 4)), { layer: 6, wide: Math.cos(t * 12), scale: table.scale * 1.3 });
    }
    drawFrame(scene, told);
    if (isEnd(told)) {
      const won = now.outcome === "won", t = clamp((told.ended! - 0.5) / 0.35), [cx, cy] = [view.area.x + view.area.w / 2, table.y];
      const size = 3.4 * (t < 1 ? 0.6 + t * 0.5 : 1);
      drawSprite({ textureId: round, x: cx - 200, y: cy - 84, w: 430, h: 210, opacity: 0.6 * t, layer: 29 });
      show(won ? "slab.on" : "slab.new", [cx, cy + 10], { layer: 30, scale: size, high: 0.62 });
      words(won ? "Well done" : "Squashed", cx, cy - 26, 36, 0.5, won ? "dark" : "light", { layer: 31 });
      words("Tap to play again", cx, cy + 26, 12, 0.5, won ? "dark" : "light", { layer: 31 });
    }
  },
};
