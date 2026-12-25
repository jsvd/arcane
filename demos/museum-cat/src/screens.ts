/** Draws the pages of the menus: title, rooms, options, pause, the label after a win, and the end. What they offer is in `menu.ts`. */
import { drawRect, drawTriangle } from "../../../runtime/ui/index.ts";
import type { Device } from "./device.ts";
import { timeText } from "./hud.ts";
import { scaleBar, unitOf } from "./layout.ts";
import type { MenuLayout, Page, Size } from "./layout.ts";
import { LEVEL_IDS, levelOf } from "./level.ts";
import type { Item, Shell } from "./menu.ts";
import { drawMiniature } from "./miniature.ts";
import { BRASS, GOLD, INK, linesOf, NIGHT, PALE, PAPER, plate, SHADE, SOFT, spot, widthOf, write } from "./pen.ts";
import type { Box } from "./pen.ts";
import { drawFrame } from "./pictures.ts";
import { SOUND } from "./progress.ts";
import type { Progress } from "./progress.ts";
import { drawKey } from "./signs.ts";
import type { State } from "./state.ts";

const LAYER = { veil: 150, plate: 160, content: 165, words: 170, keys: 175 } as const;
const FACING_US = 2;
/** For what cannot be chosen yet. */
const DIM = { ...PALE, a: 0.55 };

export type Scene = Readonly<{
  shell: Shell; items: readonly Item[]; layout: MenuLayout; size: Size; device: Device; progress: Progress; state: State;
  /** Seconds, for a cat that breathes. Stands still with less motion. */
  time: number;
  /** Seconds since the player chose to play on the title page, or null. */
  leaving: number | null;
  /** The item that a finger or the mouse is on. */
  pressed: number | null;
}>;

/** Seconds from "Play" until the room opens: the time that a vase needs from the title to the floor. */
export const LEAVE = 0.85;

/** The size for bold letters: this, or smaller if they do not fit. */
const fitted = (text: string, size: number, width: number): number => Math.min(size, width / Math.max(0.01, widthOf(text, 1, true)));

// --- Items ---

function drawItem(item: Item, { x, y, w, h }: Box, marked: boolean, pressed: boolean, u: number): void {
  const down = pressed ? 3 * u : 0, r = 12 * u;
  if (marked) plate({ x: x - 4 * u, y: y - 4 * u, w: w + 8 * u, h: h + 11 * u }, r + 4 * u, { color: GOLD, layer: LAYER.plate });
  plate({ x, y: y + 4 * u, w, h }, r, { color: BRASS, layer: LAYER.plate });
  plate({ x, y: y + down, w, h }, r, { color: marked ? PAPER : SHADE, layer: LAYER.plate });
  const middle = y + down + h / 2, size = Math.min(24 * u, h * 0.5);
  const script = { size, layer: LAYER.words, bold: marked } as const;
  if (item.kind === "button") return write(item.label, x + w / 2, middle, { ...script, align: "center" });
  write(item.label, x + 16 * u, middle, script);
  if (item.kind === "scale") {
    const bar = scaleBar({ x, y: y + down, w, h }), step = bar.w / SOUND.most;
    for (let i = 0; i < SOUND.most; i++) {
      const high = bar.h * (0.35 + 0.065 * (i + 1));
      plate({ x: bar.x + i * step + step * 0.14, y: bar.y + bar.h - high, w: step * 0.72, h: high }, 3 * u, { color: i < item.value! ? INK : BRASS, layer: LAYER.content, opacity: i < item.value! ? 1 : 0.45 });
    }
  } else {
    const on = item.value === 1, wide = 48 * u, high = 26 * u, left = x + w - wide - 16 * u;
    plate({ x: left, y: middle - high / 2, w: wide, h: high }, high / 2, { color: on ? INK : BRASS, layer: LAYER.content, opacity: on ? 1 : 0.55 });
    spot(on ? left + wide - high / 2 : left + high / 2, middle, high / 2 - 3 * u, { color: PAPER, layer: LAYER.content + 1 });
    write(on ? "on" : "off", left - 10 * u, middle, { size: size * 0.8, tint: SOFT, layer: LAYER.words, align: "right" });
  }
}

/** A room as the museum would announce it: a picture, its name, and how fast the cat has been. */
function drawRoomCard(item: Item, box: Box, marked: boolean, pressed: boolean, progress: Progress, u: number): void {
  const { x, w, h } = box, y = box.y + (pressed ? 2 * u : 0), r = 12 * u;
  if (marked) plate({ x: x - 4 * u, y: y - 4 * u, w: w + 8 * u, h: h + 8 * u }, r + 4 * u, { color: GOLD, layer: LAYER.plate });
  plate({ x, y, w, h }, r, { color: { r: 0.13, g: 0.13, b: 0.21, a: 1 }, layer: LAYER.plate });
  const flat = w > h * 1.75, words = flat ? { x: x + w * 0.46, y, w: w * 0.54 - 10 * u, h } : { x: x + 12 * u, y: y + h - 58 * u, w: w - 24 * u, h: 58 * u };
  const picture = flat ? { x: x + 8 * u, y: y + 6 * u, w: w * 0.44 - 12 * u, h: h - 12 * u } : { x: x + 8 * u, y: y + 8 * u, w: w - 16 * u, h: h - 66 * u };
  drawMiniature(item.id, picture, LAYER.content);
  const best = progress.best[item.id], vases = levelOf({ level: item.id }).data.vases.length;
  const title = flat ? words.y + h / 2 - 12 * u : words.y + 15 * u, below = title + 24 * u;
  write(item.label, words.x, title, { size: fitted(item.label, 22 * u, words.w), tint: marked ? GOLD : PAPER, layer: LAYER.words, bold: true });
  const text = best === undefined ? `${vases} vases` : timeText(best);
  write(text, words.x, below, { size: 18 * u, tint: PALE, layer: LAYER.words });
  if (best !== undefined && progress.unseen.includes(item.id)) write("unseen", words.x + widthOf(`${text}  `, 18 * u), below, { size: 18 * u, tint: GOLD, layer: LAYER.words });
}

// --- Pages ---

/** Where the picture of the room goes on the title page: below the name of the game. */
export function titlePicture({ head }: MenuLayout): Box {
  const high = titleSize(head) * 3.5;
  return { x: head.x, y: head.y + high, w: head.w, h: head.h - high };
}
const titleSize = ({ w, h }: Box): number => Math.min(w / 6.1, h * 0.155);

/** The name of the game with the cat on top of it, and beside the cat a vase, for as long as it lasts. */
function drawTitle(head: Box, time: number, leaving: number | null): void {
  const s = titleSize(head), middle = head.x + head.w / 2, first = head.y + s * 1.78, second = first + s * 0.98;
  const wide = widthOf("The Museum", s, true);
  const script = { size: s, tint: GOLD, layer: LAYER.words, bold: true } as const;
  write("The Museum", middle, first, { ...script, align: "center" });
  write("Cat", middle, second, { ...script, size: s * 1.25, align: "center" });
  // Small letters are 42 of 100 high, and the line goes through the middle of the large ones.
  const top = first - s * 0.12, k = s / 46, layer = LAYER.words + 1;
  const paws = middle + wide * 0.22;
  const cat = leaving === null ? `cat.sit.${time % 3.4 < 0.15 ? 1 : 0}.${FACING_US}` : leaving < 0.34 ? "cat.paw.0.14" : `cat.sit.0.${FACING_US}`;
  drawFrame(cat, paws, top + 2 * k, { layer, scale: k * 1.15, screenSpace: true });
  const edge = middle + wide * 0.43;
  const fall = leaving === null ? 0 : Math.max(0, (leaving - 0.16) / 0.34), floor = second + s * 0.4;
  if (fall < 1) drawFrame("vase", edge + Math.min(1, fall * 2) * s * 0.3, top + (floor - top) * fall ** 2, { layer, scale: k * 1.05, rotation: fall * 2.4, screenSpace: true });
  else drawFrame("shards", edge + s * 0.3, floor, { layer, scale: k, screenSpace: true });
}

const CONTROLS: Readonly<Record<Device, readonly (readonly [key: string, does: string])[]>> = {
  keys: [["Arrows", "walk"], ["Shift", "sneak"], ["Space", "jump"], ["E", "push a vase, pat a lamp"], ["M", "meow: he comes"]],
  pad: [["Stick", "walk, gently: sneak"], ["A", "jump"], ["X", "push a vase, pat a lamp"], ["Y", "meow: he comes"], ["B", "sneak"]],
  touch: [["Stick", "walk, gently: sneak"], ["Jump", "to the ring"], ["Paw", "push a vase, pat a lamp"], ["Meow", "he comes"]],
};

function drawPause({ layout: { head }, state, device, size }: Scene): void {
  const u = unitOf(size), { data } = levelOf(state);
  const rows = CONTROLS[device], row = Math.min(30 * u, (head.h * 0.5) / rows.length);
  const tip = linesOf(data.tip, 18 * u, Math.min(head.w, 420 * u));
  const high = 34 * u + 30 * u + tip.length * 20 * u + 22 * u + rows.length * row;
  const middle = head.x + head.w / 2;
  let y = head.y + Math.max(0, (head.h - high) / 2) + 17 * u;
  write(data.name, middle, y, { size: 34 * u, tint: GOLD, layer: LAYER.words, align: "center", bold: true });
  y += 31 * u;
  write(`Pause at ${timeText(state.clock)}`, middle, y, { size: 19 * u, tint: PAPER, layer: LAYER.words, align: "center" });
  y += 28 * u;
  for (const line of tip) { write(line, middle, y, { size: 18 * u, tint: PALE, layer: LAYER.words, align: "center" }); y += 20 * u; }
  y += 14 * u;
  for (const [key, does] of rows) {
    drawKey(key, middle - 62 * u, y, LAYER.keys, { scale: Math.min(1.15 * u, row / 24), screenSpace: true });
    write(does, middle - 22 * u, y, { size: Math.min(18 * u, row * 0.75), tint: PALE, layer: LAYER.words });
    y += row;
  }
}

function drawHeading(text: string, note: string, { x, y, w, h }: Box, u: number): void {
  write(text, x + w / 2, y + h / 2 - 16 * u, { size: fitted(text, 40 * u, w), tint: GOLD, layer: LAYER.words, align: "center", bold: true });
  linesOf(note, 19 * u, Math.min(w, 380 * u)).forEach((line, i) => write(line, x + w / 2, y + h / 2 + (20 + i * 22) * u, { size: 19 * u, tint: PALE, layer: LAYER.words, align: "center" }));
}

/** The label that the museum puts there in the morning. */
export function labelLines({ clock, vases }: State): readonly [title: string, text: string] {
  const count = ["No", "Vase", "Two vases", "Three vases", "Four vases", "Five vases"][vases.length] ?? `${vases.length} vases`;
  return [`${count}, China, about 1640`, `Fell over by ${vases.length > 1 ? "themselves" : "itself"} after ${timeText(clock)}. The cat was asleep.`];
}

function drawLabel({ layout: { head, panel }, state, progress, shell, size }: Scene): void {
  const u = unitOf(size);
  plate({ x: panel!.x - 3 * u, y: panel!.y - 3 * u, w: panel!.w + 6 * u, h: panel!.h + 6 * u }, 14 * u, { color: BRASS, layer: LAYER.veil });
  plate(panel!, 11 * u, { color: PAPER, layer: LAYER.veil });
  const [title, text] = labelLines(state);
  let y = head.y + 14 * u;
  write(title, head.x, y, { size: fitted(title, 27 * u, head.w), layer: LAYER.words, bold: true });
  y += 28 * u;
  for (const line of linesOf(text, 18 * u, head.w)) { write(line, head.x, y, { size: 18 * u, tint: SOFT, layer: LAYER.words }); y += 20 * u; }
  y += 3 * u;
  const best = progress.best[state.level];
  const praise = [shell.record ? "Faster than ever." : best !== undefined && best < state.clock ? `Your best: ${timeText(best)}.` : "", state.tries === 0 ? "Nobody saw you." : ""].filter((part) => part !== "").join(" ");
  write(praise, head.x, y, { size: 18 * u, tint: { r: 0.62, g: 0.4, b: 0.1, a: 1 }, layer: LAYER.words });
}

const ALL_VASES = LEVEL_IDS.reduce((sum, id) => sum + levelOf({ level: id }).data.vases.length, 0);

/** The last page: everybody together, and nobody is angry. */
function drawEnd({ layout: { head }, progress, time, size }: Scene): void {
  const u = unitOf(size), middle = head.x + head.w / 2;
  const total = LEVEL_IDS.reduce((sum, id) => sum + (progress.best[id] ?? 0), 0);
  const text = linesOf(`${ALL_VASES} vases fell over by themselves. ${progress.unseen.length === LEVEL_IDS.length ? "And nobody ever saw a cat." : "The new ones are made of rubber."} All rooms together: ${timeText(total)}.`, 19 * u, Math.min(head.w, 400 * u));
  const words = 48 * u + text.length * 22 * u, k = Math.min((head.h - words) / 165, head.w / 270, 2.6 * u);
  const high = words + 165 * k, top = head.y + (head.h - high) / 2;
  write("Good morning", middle, top + 20 * u, { size: fitted("Good morning", 42 * u, head.w), tint: GOLD, layer: LAYER.words, align: "center", bold: true });
  text.forEach((line, i) => write(line, middle, top + (54 + i * 22) * u, { size: 19 * u, tint: PALE, layer: LAYER.words, align: "center" }));
  const floor = top + high - 26 * k;
  // Who stands lower is nearer.
  const at = (name: string, x: number, y: number, scale = 1): void => drawFrame(name, middle + x * k, floor + y * k, { layer: LAYER.content, depth: y, scale: k * scale, screenSpace: true });
  plate({ x: middle - 128 * k, y: floor - 26 * k, w: 256 * k, h: 52 * k }, 26 * k, { color: PALE, layer: LAYER.veil, opacity: 0.09 });
  at("guard.puzzled.0.1", -58, -14);
  at("guard.stand.0.3", 56, -14);
  at("shards", -88, 8);
  at("shards", 92, 10);
  at(`dog.glad.${Math.floor(time * 5) % 2}.2`, 48, 8);
  at("shards", 18, 20, 0.8);
  at(`cat.sleep.${Math.floor(time * 0.9) % 2}`, -14, 10, 1.25);
}

/** Which keys lead through the menu, for hands that have keys. */
function drawMenuKeys(page: Page, device: Device, size: Size): void {
  if (device === "touch" || page === "won") return;
  const u = unitOf(size), y = size.height - 18 * u;
  const pairs = device === "pad" ? [["A", "choose"], ["B", "back"]] : [["Enter", "choose"], ["Esc", "back"]];
  let x = size.width - 16 * u;
  for (const [key, does] of [...(page === "title" ? pairs.slice(0, 1) : pairs)].reverse()) {
    write(does, x, y, { size: 15 * u, tint: { ...PALE, a: 0.7 }, layer: LAYER.words, align: "right" });
    x -= widthOf(does, 15 * u) + 6 * u;
    const w = widthOf(key, 14 * u) + 12 * u;
    drawKey(key, x - w / 2, y, LAYER.keys, { scale: 0.9 * u, screenSpace: true, alpha: 0.8 });
    x -= w + 14 * u;
  }
}

/** Draws the page over the room, or over the night. */
export function drawMenu(scene: Scene): void {
  const { shell: { page, focus }, items, layout, size, device, progress, pressed } = scene;
  if (page === "play") return;
  const u = unitOf(size);
  // A veil over the room that waits. The label after a win leaves the room free.
  const veil = page === "won" || page === "title" ? 0 : page === "pause" || page === "options" ? 0.86 : 1;
  if (veil > 0) drawRect(0, 0, size.width, size.height, { color: { ...NIGHT, a: veil }, layer: LAYER.veil, screenSpace: true });
  switch (page) {
    case "title": drawTitle(layout.head, scene.time, scene.leaving); break;
    case "pause": drawPause(scene); break;
    case "options": drawHeading("Options", "Calm camera: the picture does not shake or fly.", layout.head, u); break;
    case "rooms": write("Rooms", size.width / 2, layout.head.h / 2, { size: 34 * u, tint: GOLD, layer: LAYER.words, align: "center", bold: true }); break;
    case "won": drawLabel(scene); break;
    case "end": drawEnd(scene); break;
  }
  items.forEach((item, i) => {
    const box = layout.items[i], marked = i === focus;
    if (item.kind === "room") return drawRoomCard(item, box, marked, pressed === i, progress, u);
    if (item.kind === "back") {
      const x = box.x + box.w / 2, y = box.y + box.h / 2, r = 20 * u;
      if (marked) spot(x, y, r + 4 * u, { color: GOLD, layer: LAYER.plate });
      spot(x, y, r, { color: marked ? PAPER : SHADE, layer: LAYER.plate });
      return drawTriangle(x - 10 * u, y, x + 6 * u, y - 9 * u, x + 6 * u, y + 9 * u, { color: INK, layer: LAYER.words, screenSpace: true });
    }
    drawItem(item, box, marked, pressed === i, u);
  });
  drawMenuKeys(page, device, size);
}
