/** On the glass while playing: vases, name of the room, keys until the player knows them, stick and buttons for fingers, and the circle that closes and opens. */
import { withMask } from "../../../runtime/rendering/index.ts";
import { spaceToPixels } from "../../../runtime/spatial/index.ts";
import { drawCircle, drawRect, drawTriangle } from "../../../runtime/ui/index.ts";
import type { Camera } from "./camera.ts";
import { lampInReach, vaseInReach } from "./cat.ts";
import { GUARD, TICK_RATE, VIEW } from "./config.ts";
import { GENTLE, toFloor } from "./controls.ts";
import type { Hands } from "./controls.ts";
import type { Device } from "./device.ts";
import { landingOf } from "./jump.ts";
import { pauseButton, unitOf } from "./layout.ts";
import type { Size, TouchLayout } from "./layout.ts";
import { LEVEL_IDS, levelOf } from "./level.ts";
import type { Point } from "./level.ts";
import { GOLD, INK, linesOf, NIGHT, PALE, PAPER, plate, SHADE, SOFT, spot, widthOf, write } from "./pen.ts";
import type { Box } from "./pen.ts";
import { drawFrame, sideOf } from "./pictures.ts";
import type { Practice } from "./progress.ts";
import { drawKey } from "./signs.ts";
import type { State } from "./state.ts";
import type { Stick } from "./touch.ts";

const LAYER = { hud: 90, touch: 95, circle: 120, card: 130 } as const;

/** So many ticks, and the player knows. */
export const KNOWN: Practice = { walk: 100, sneak: 70, paw: 3, meow: 1, jump: 3 };

/** Ticks as minutes and seconds. */
export const timeText = (ticks: number): string => {
  const seconds = Math.floor(ticks / TICK_RATE);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

// --- Always there ---

/** One vase for each that still stands, pieces for each that does not, and the button for a pause. */
export function drawTopLine({ vases, phase }: State, size: Size): void {
  const u = unitOf(size);
  vases.forEach((vase, i) => {
    const broken = vase.phase === "broken";
    drawFrame(broken ? "shards" : "vase", (24 + i * 26) * u, (broken ? 35 : 42) * u, { layer: LAYER.hud, scale: (broken ? 0.55 : 0.8) * u, opacity: broken ? 0.6 : 1, screenSpace: true });
  });
  if (phase !== "playing") return;
  const { x, y, r } = pauseButton(size);
  spot(x, y, r, { color: PALE, layer: LAYER.hud, opacity: 0.14 });
  for (const side of [-1, 1]) plate({ x: x + (side * 5 - 2.5) * u, y: y - 8 * u, w: 5 * u, h: 16 * u }, 2 * u, { color: PALE, layer: LAYER.hud, opacity: 0.85 });
}

/** The name of the room and what is new in it, in the corner that no room fills, until the cat has been up for a while. */
export function drawRoomName(state: State, size: Size): void {
  const { data } = levelOf(state);
  const shown = state.phase !== "playing" ? 0 : state.cat.asleep && state.clock < 900 && state.vases.every(({ phase }) => phase === "stands") ? 1 : Math.max(0, 1 - Math.max(0, state.clock - 150) / 40);
  if (shown === 0) return;
  const u = unitOf(size), upright = size.height > size.width, top = 50 * u;
  const x = 18 * u, width = upright ? size.width - 2 * x : Math.min(size.width * 0.32, 290 * u);
  const lines = linesOf(data.tip, 17 * u, width);
  // Sideways the corner is narrow, and the words may stand over a piece of the wall.
  const wide = Math.max(widthOf(data.name, 27 * u, true), ...lines.map((line) => widthOf(line, 17 * u)));
  if (!upright) plate({ x: x - 10 * u, y: top - 4 * u, w: wide + 20 * u, h: (40 + lines.length * 19) * u }, 10 * u, { color: NIGHT, layer: LAYER.hud, opacity: 0.78 * shown });
  write(data.name, x, top + 14 * u, { size: 27 * u, tint: { ...GOLD, a: shown }, layer: LAYER.hud + 1, bold: true });
  lines.forEach((line, i) => write(line, x, top + (41 + i * 19) * u, { size: 17 * u, tint: { ...PALE, a: shown }, layer: LAYER.hud + 1 }));
}

/** Keys with a cat that shows what they do. No words, and each goes away when it is known. A phone has its buttons instead. */
export function drawKeys(state: State, practice: Practice, size: Size, device: Device): void {
  if (state.phase !== "playing" || device === "touch") return;
  const pad = device === "pad";
  // Whoever plays the first room needs no noise yet.
  const isFirst = state.level === LEVEL_IDS[0];
  const all = [
    { id: "walk", keys: pad ? [] : ["left", "up", "down", "right"], picture: "cat.walk.2.1" },
    { id: "sneak", keys: [pad ? "B" : "Shift"], picture: "cat.sneak.2.1" },
    { id: "meow", keys: [pad ? "Y" : "M"], picture: "face.meow" },
  ] as const;
  const items = all.map((item) => ({ ...item, alpha: Math.max(0, Math.min(1, 2 * (1 - practice[item.id] / KNOWN[item.id]))) }))
    .filter(({ id, alpha, keys }) => alpha > 0 && keys.length > 0 && !(isFirst && id === "meow"));
  const u = unitOf(size);
  const wide = ({ keys }: { keys: readonly string[] }): number => keys.reduce((sum, key) => sum + (key === "Shift" ? 46 : 22), 0) + 62;
  let x = size.width / 2 - (items.reduce((sum, item) => sum + wide(item), 0) * u) / 2;
  const y = size.height - 30 * u;
  for (const item of items) {
    for (const key of item.keys) {
      const w = drawKey(key, x + (key === "Shift" ? 20 : 10) * u, y, LAYER.hud, { scale: u, alpha: item.alpha * 0.9, screenSpace: true });
      x += w + 4 * u;
    }
    drawFrame(item.picture, x + 24 * u, y + (item.id === "meow" ? 1 : 11) * u, { layer: LAYER.hud, scale: 0.8 * u, opacity: item.alpha, screenSpace: true });
    x += 62 * u;
  }
}

/** On a phone a guard, or the way home, can be outside of the picture. A small sign at the edge says where. */
export function drawBeyond(state: State, camera: Camera, area: Box): void {
  if (state.phase !== "playing") return;
  const home = state.vases.every(({ phase }) => phase === "broken") ? [{ at: levelOf(state).cushion, z: 10, picture: "cat.sleep.0", scale: 0.55, drop: 5, color: GOLD }] : [];
  const calm = state.guards.filter(({ notice, clue, doing }) => notice === 0 && (doing === "round" || !clue))
    .map((guard) => ({ at: guard, z: GUARD.height / 2, picture: `guard.stand.0.${sideOf(guard)}`, scale: 0.27, drop: 13, color: PALE }));
  for (const { at, z, picture, scale, drop, color } of [...calm, ...home]) {
    const pixel = spaceToPixels(at.x, at.y, z, VIEW);
    const x = (pixel.x - camera.x) * camera.zoom, y = (pixel.y - camera.y) * camera.zoom;
    const edge = 24;
    const px = Math.min(area.x + area.w - edge, Math.max(area.x + edge, x)), py = Math.min(area.y + area.h - edge, Math.max(area.y + edge, y));
    const far = Math.hypot(x - px, y - py);
    if (far < 14) continue;
    const opacity = Math.min(1, (far - 14) / 20), dx = (x - px) / far, dy = (y - py) / far;
    drawTriangle(px + dx * 23, py + dy * 23, px + dx * 14 - dy * 8, py + dy * 14 + dx * 8, px + dx * 14 + dy * 8, py + dy * 14 - dx * 8, { color: { ...color, a: opacity }, layer: LAYER.hud, screenSpace: true });
    spot(px, py, 17, { color, layer: LAYER.hud, opacity });
    spot(px, py, 15, { color: NIGHT, layer: LAYER.hud, opacity });
    drawFrame(picture, px, py + drop, { layer: LAYER.hud + 1, scale, opacity, screenSpace: true });
  }
}

// --- For fingers ---

function drawPawMark(x: number, y: number, size: number, opacity: number): void {
  const look = { color: INK, layer: LAYER.touch + 1, opacity };
  spot(x, y + size * 0.34, size * 0.46, look);
  for (const [dx, dy] of [[-0.62, -0.1], [-0.22, -0.48], [0.22, -0.48], [0.62, -0.1]]) spot(x + dx * size, y + dy * size, size * 0.2, look);
}

/** A stick whose knob shows how the cat goes, and buttons that light up when they are good for something. */
export function drawTouch(state: State, layout: TouchLayout, stick: Stick, hands: Hands, practice: Practice): void {
  if (state.phase !== "playing") return;
  const { r } = layout.stick, layer = LAYER.touch, above = LAYER.touch + 1;
  const push = Math.hypot(stick.right, stick.down);
  spot(stick.x, stick.y, r, { color: PALE, layer, opacity: 0.13 });
  spot(stick.x, stick.y, r * GENTLE, { color: PALE, layer, opacity: 0.13 });
  const x = stick.x + stick.right * r, y = stick.y + stick.down * r;
  spot(x, y, 27, { color: PAPER, layer, opacity: push > 0 ? 0.95 : 0.8 });
  const floor = toFloor(stick.right, stick.down);
  const side = push > 0 ? sideOf({ dx: floor.x, dy: floor.y }) : 2;
  drawFrame(push < 0.2 ? `cat.stand.0.${side}` : `cat.${push < GENTLE ? "sneak" : "walk"}.${Math.floor(state.clock / 6) % 8}.${side}`, x, y + 11, { layer: above, scale: 0.85, screenSpace: true });
  // Two words, until the player has done it.
  const fresh = Math.max(0, 1 - practice.sneak / KNOWN.sneak);
  // A thumb at the edge takes the stick with it, but not the words. They stand above the knob, also when it is pushed up.
  if (fresh > 0) write("gently: sneak", Math.max(stick.x, widthOf("gently: sneak", 15) / 2 + 8), stick.y - r - 34, { size: 15, tint: { ...PALE, a: fresh }, layer, align: "center" });

  const ready = { jump: landingOf(state) !== null, paw: vaseInReach(state) !== null || lampInReach(state) >= 0, meow: state.cat.voice === 0 };
  const held = { jump: hands.pressed.jump, paw: hands.paw, meow: hands.pressed.meow };
  for (const id of ["jump", "paw", "meow"] as const) {
    const { x: bx, y: by, r: br } = layout.buttons[id];
    const useful = ready[id] && id !== "meow", bright = held[id] ? 1 : ready[id] ? 0.92 : 0.42;
    if (useful) spot(bx, by, br + 4, { color: GOLD, layer });
    spot(bx, by, br, { color: held[id] ? SHADE : PAPER, layer, opacity: useful ? 1 : bright });
    if (id === "paw") drawPawMark(bx, by - 8, 16, bright);
    else drawFrame(id === "jump" ? "cat.jump.0.2" : "face.meow", bx, by + (id === "jump" ? 7 : -3), { layer: above, scale: id === "jump" ? 0.95 : 0.85, opacity: bright, screenSpace: true });
    write({ jump: "Jump", paw: "Paw", meow: "Meow" }[id], bx, by + br * 0.6, { size: id === "meow" ? 13 : 15, tint: { ...INK, a: bright }, layer: above, align: "center" });
  }
}

// --- Caught ---

const NOBODY_HURT = [
  "It is cold outside. Good that there is a cat flap.", "He says that you are heavier than you look.",
  "He told you about vases. You looked at the wall.", "He would like a cat at home. But he has vases.",
];
/** Why the cat is carried out, and something kind. From the second time on, every other time what helps in this room. */
export function caughtLines(state: State, why: "seen" | "touched" | null): readonly [title: string, text: string] {
  const { tip } = levelOf(state).data;
  return [
    why === "touched" ? "He fell over you" : why === "seen" ? "He saw you" : "Carried out",
    state.tries % 2 === 1 && tip !== "" ? tip : NOBODY_HURT[Math.floor(state.tries / 2) % NOBODY_HURT.length],
  ];
}

export function drawCaught(state: State, why: "seen" | "touched" | null, size: Size): void {
  if (state.phase !== "caught") return;
  const carrier = state.guards.find(({ doing }) => doing === "carry");
  const t = carrier ? Math.min(1, Math.max(0, (GUARD.carry - carrier.wait - 12) / 14)) : 0;
  if (t === 0) return;
  const u = unitOf(size), pad = 16 * u;
  const [title, text] = caughtLines(state, why);
  const w = Math.min(size.width - 2 * pad, Math.max(widthOf(title, 24 * u, true), widthOf(text, 17 * u)) + 2 * pad);
  const lines = linesOf(text, 17 * u, w - 2 * pad).length;
  const h = (48 + lines * 19) * u, x = (size.width - w) / 2, y = size.height - (h + 22 * u) * (1 - (1 - t) ** 3);
  plate({ x, y: y + 4 * u, w, h }, 10 * u, { color: SHADE, layer: LAYER.card });
  plate({ x, y, w, h }, 10 * u, { color: PAPER, layer: LAYER.card });
  write(title, size.width / 2, y + 21 * u, { size: 24 * u, layer: LAYER.card + 1, align: "center", bold: true });
  linesOf(text, 17 * u, w - 2 * pad).forEach((line, i) => write(line, size.width / 2, y + (47 + i * 19) * u, { size: 17 * u, tint: SOFT, layer: LAYER.card + 1, align: "center" }));
}

/** How far the circle is open, from 0 to 1. It closes around a caught cat and opens when a level starts. */
export function openness({ phase, clock, guards }: State): number {
  if (phase === "won") return 1;
  if (phase === "playing") return Math.min(1, clock / 34);
  const carrier = guards.find(({ doing }) => doing === "carry");
  return carrier ? Math.min(1, Math.max(0, (carrier.wait - 8) / (GUARD.carry - GUARD.show * 0.7))) : 1;
}

/** With less motion, the light goes out and on again instead. */
export function drawCircleOfNight(state: State, center: Point, { width, height }: Size, lessMotion: boolean): void {
  const open = openness(state);
  if (open >= 1) return;
  const most = Math.hypot(width, height);
  const radius = most * open ** 1.7;
  const cover = (a = 1): void => drawRect(0, 0, width, height, { color: { ...NIGHT, a }, layer: LAYER.circle, screenSpace: true });
  if (lessMotion) cover(1 - open);
  else if (radius < 1) cover();
  else withMask(() => drawCircle(center.x, center.y, radius, { screenSpace: true }), cover, { invert: true });
}
