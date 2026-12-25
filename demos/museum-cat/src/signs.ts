/** Signs in the world: what a guard has noticed and where he goes to look, where to go home, and which key pats a vase. */
import { drawSprite } from "../../../runtime/rendering/index.ts";
import { spaceToPixels } from "../../../runtime/spatial/index.ts";
import { drawCircle, drawEllipse, drawLine, drawTriangle, rgb, withAlpha } from "../../../runtime/ui/index.ts";
import type { Color } from "../../../runtime/ui/index.ts";
import type { Bounds } from "./camera.ts";
import type { Device } from "./device.ts";
import { lampInReach, vaseInReach } from "./cat.ts";
import { CAT, DOG, GUARD, JUMP, NOTICE, T, VIEW } from "./config.ts";
import { landingOf, onArc } from "./jump.ts";
import type { Landing } from "./jump.ts";
import { lampSpot, levelOf } from "./level.ts";
import { slice, spot, widthOf, write } from "./pen.ts";
import { drawFrame } from "./pictures.ts";
import { sees } from "./sight.ts";
import { distance } from "./state.ts";
import type { Clue, Dog, Guard, State } from "./state.ts";

const INK = rgb(44, 32, 48);
const PAPER = rgb(255, 250, 238);
const TRACK = rgb(214, 204, 196);
const YELLOW = rgb(255, 190, 40);
const RED = rgb(232, 56, 48);
const GOLD = rgb(255, 214, 120);
const SKY = rgb(206, 240, 255);
const LOUD = rgb(255, 190, 150);
const KEY_SIDE = rgb(150, 138, 150);

/** A short text with its middle at x, y. */
const centered = (text: string, x: number, y: number, size: number, tint: Color, layer: number, onGlass = false): void =>
  write(text, x, y, { size, tint, layer, align: "center", world: !onGlass });

function drawPaw(x: number, y: number, size: number, color: Color, layer: number): void {
  drawEllipse(x, y + size * 0.3, size * 0.5, size * 0.4, { color, layer });
  for (const [dx, dy] of [[-0.55, -0.12], [-0.2, -0.45], [0.2, -0.45], [0.55, -0.12]]) {
    drawEllipse(x + dx * size, y + dy * size, size * 0.17, size * 0.22, { color, layer });
  }
}

/** What he has on his mind. */
function drawClue(what: Clue["what"], x: number, y: number, layer: number): void {
  switch (what) {
    case "cat": return drawFrame("face", x, y + 2, { layer, scale: 0.72 });
    case "meow": return drawFrame("face.meow", x, y + 2, { layer, scale: 0.72 });
    case "steps": return drawPaw(x, y, 9, INK, layer);
    case "scrape": return drawFrame("vase", x, y + 7, { layer, scale: 0.72 });
    case "crash": return drawFrame("shards", x, y + 2, { layer, scale: 0.44 });
    case "bark": return drawFrame("face.dog", x, y + 2, { layer, scale: 0.62 });
    case "click": {
      drawCircle(x, y - 2, 5.6, { color: YELLOW, layer });
      drawSprite({ color: INK, x: x - 2.6, y: y + 3.4, w: 5.2, h: 1.6, layer });
      return drawSprite({ color: INK, x: x - 2, y: y + 5.8, w: 4, h: 1.6, layer });
    }
  }
}

/** A bubble with a ring around it that is filled from 0 to 1, or without one. What is in it goes two layers above `layer`. */
function drawBalloon(x: number, y: number, r: number, layer: number, ring: { full: number; color: Color } | null): void {
  drawTriangle(x - 6, y + r * 0.7, x + 6, y + r * 0.7, x, y + r + (ring ? 11 : 8), { color: INK, layer: layer - 1 });
  if (ring) {
    spot(x, y, r + 7, { color: INK, layer, world: true });
    spot(x, y, r + 5.5, { color: TRACK, layer, world: true });
    slice(x, y, r + 5.5, ring.full, { color: ring.color, layer });
  }
  spot(x, y, r + 1.5, { color: INK, layer, world: true });
  spot(x, y, r, { color: PAPER, layer, world: true });
}

/**
 * The bubble over a guard. The ring around it fills with what he has seen of the cat: when it is full, he has it.
 * Inside is why: a noise that he heard, or the cat itself. If he is outside of the window, it waits at its edge.
 */
export function drawBubble(guard: Guard, sinceSurprise: number, time: number, layer: number, view: Bounds): void {
  const { doing, notice, clue } = guard;
  if (doing === "carry" || ((doing === "round" || !clue) && notice === 0)) return;
  const at = spaceToPixels(guard.x, guard.y, GUARD.height, VIEW);
  const pop = sinceSurprise < 0.22 ? 0.5 + (sinceSurprise / 0.22) * 0.75 : sinceSurprise < 0.34 ? 1.25 - ((sinceSurprise - 0.22) / 0.12) * 0.25 : 1;
  const sure = notice >= NOTICE.sure;
  const shake = sure && doing !== "fetch" ? Math.sin(time * 50) * 0.8 : 0;
  const r = 14 * pop, edge = 24;
  const x = Math.min(view.x1 - edge, Math.max(view.x0 + edge, at.x + shake));
  const y = Math.min(view.y1 - edge, Math.max(view.y0 + edge, at.y - 24 - Math.sin(time * 3) * 0.8));
  drawBalloon(x, y, r, layer, notice > 0 ? { full: notice / NOTICE.full, color: sure ? RED : YELLOW } : null);
  if (doing === "fetch") centered("!", x, y, 28, RED, layer + 1);
  else if (doing === "stare") centered("?", x, y, 26, INK, layer + 1);
  else if (clue) drawClue(clue.what, x, y, layer + 1);
}

const HEART = rgb(240, 84, 110);
/** What the dog has on its mind: sleep, less and less of it, or love. */
export function drawDogBubble(dog: Dog, time: number, layer: number): void {
  const { x, y: ground } = spaceToPixels(dog.x, dog.y, 40, VIEW);
  const y = ground - 20;
  if (dog.doing === "sleeps" && dog.stir === 0) {
    for (const i of [0, 1, 2]) {
      const t = (time * 0.35 + i / 3) % 1;
      centered("z", x + 10 + t * 16 + Math.sin(t * 9) * 2, y + 12 - t * 24, 14 + Math.floor(t * 4) * 3, withAlpha(SKY, Math.sin(t * Math.PI)), layer);
    }
    return;
  }
  if (dog.doing === "home") return;
  const r = 12;
  const stirs = dog.doing === "sleeps" || dog.doing === "wakes";
  drawBalloon(x, y, r, layer, stirs ? { full: dog.stir / DOG.full, color: dog.stir > DOG.full * 0.6 ? RED : YELLOW } : null);
  if (stirs) {
    centered(dog.doing === "wakes" ? "!" : "z", x, y - (dog.doing === "wakes" ? 0 : 2), 22, INK, layer + 1);
    return;
  }
  const beat = 1 + 0.14 * Math.sin(time * 12);
  drawCircle(x - 2.7 * beat, y - 1.6, 3.4 * beat, { color: HEART, layer: layer + 1 });
  drawCircle(x + 2.7 * beat, y - 1.6, 3.4 * beat, { color: HEART, layer: layer + 1 });
  drawTriangle(x - 5.7 * beat, y, x + 5.7 * beat, y, x, y + 6.6 * beat, { color: HEART, layer: layer + 1 });
}

/** How near a noise has to be to wake a dog: a circle around it that shows when the cat comes near. */
export function drawEars({ cat, dogs, phase }: State, time: number, layer: number): void {
  if (phase !== "playing" || cat.asleep) return;
  for (const dog of dogs) {
    if (dog.doing !== "sleeps") continue;
    const near = Math.min(1, (DOG.ears + 2 * T - distance(dog, cat)) / T);
    if (near <= 0) continue;
    const loud = dog.stir > 0;
    floorRing(dog.x, dog.y, DOG.ears + (loud ? Math.sin(time * 30) * 1.5 : 0), 2, withAlpha(loud ? LOUD : SKY, (loud ? 0.9 : 0.5) * near), layer, 0, true);
  }
}

function floorRing(x: number, y: number, radius: number, thickness: number, color: Color, layer: number, z = 0, dashed = false): void {
  let from = spaceToPixels(x + radius, y, z, VIEW);
  const sides = dashed ? 72 : 40;
  for (let i = 1; i <= sides; i++) {
    const angle = (i / sides) * 2 * Math.PI;
    const to = spaceToPixels(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius, z, VIEW);
    if (!dashed || i % 2 === 0) drawLine(from.x, from.y, to.x, to.y, { color, thickness, layer });
    from = to;
  }
}

/** While its paw is out, the cat has something else in mind. */
const shownLanding = (state: State): Landing | null => (state.cat.paw > 0 ? null : landingOf(state));

export const isLoud = (state: State): boolean => shownLanding(state)?.loud === true;
/** How far a deep jump will be heard, on the floor as the noise itself. */
export function drawLoudness(state: State, layer: number): void {
  const landing = shownLanding(state);
  if (landing?.loud) floorRing(landing.x, landing.y, JUMP.heard, 2, withAlpha(LOUD, 0.6), layer, 0, true);
}

/**
 * Where a jump would land, before the player jumps: a dotted arc, and a paw in a ring on the floor or on the thing.
 * It is orange if the jump is so deep that it will be heard, and an eye instead of a paw if a guard would see the cat there.
 */
export function drawLanding(state: State, time: number, layer: number, key: string | null): void {
  const landing = shownLanding(state);
  if (!landing) return;
  const { cat } = state;
  const level = levelOf(state);
  const seen = state.guards.some((guard) => sees(level, guard, { x: landing.x, y: landing.y, z: landing.z + CAT.middle }));
  const color = seen ? RED : landing.loud ? LOUD : SKY;
  const dots = 9;
  for (let i = 1; i < dots; i++) {
    const spot = onArc({ from: cat, to: landing, lift: landing.lift }, (i + ((time * 1.6) % 1) - 0.5) / dots);
    const { x, y } = spaceToPixels(spot.x, spot.y, spot.z + 3, VIEW);
    drawCircle(x, y, 2.6, { color: withAlpha(INK, 0.55), layer });
    drawCircle(x, y, 1.7, { color, layer });
  }
  const wide = 15 + Math.sin(time * 6) * 1.2;
  floorRing(landing.x, landing.y, wide, 4.4, withAlpha(INK, 0.5), layer, landing.z);
  floorRing(landing.x, landing.y, wide, 2.2, color, layer, landing.z);
  const { x, y } = spaceToPixels(landing.x, landing.y, landing.z, VIEW);
  if (seen) {
    drawEllipse(x, y, 9, 5, { color: PAPER, layer });
    drawCircle(x, y, 3.8, { color: RED, layer });
    drawCircle(x, y, 1.8, { color: INK, layer });
  } else drawPaw(x, y, 5.4, color, layer);
  if (key) drawKey(key, x, y - 30, layer + 2);
}

/** Marks on the floor: the place that a guard goes to look at, and the way home when all vases are broken. */
export function drawMarkers(state: State, time: number, layer: number): void {
  if (state.phase !== "playing") return;
  for (const { doing, clue } of state.guards) {
    if (!clue || (doing !== "listen" && doing !== "search")) continue;
    const beat = 0.5 + 0.5 * Math.sin(time * 7);
    floorRing(clue.x, clue.y, 13 + beat * 4, 2, withAlpha(clue.what === "cat" ? RED : GOLD, 0.85), layer);
    floorRing(clue.x, clue.y, 5, 2, withAlpha(clue.what === "cat" ? RED : GOLD, 0.85), layer);
  }
  if (state.vases.every(({ phase }) => phase === "broken")) {
    const { cushion } = levelOf(state);
    for (const shift of [0, 0.5]) {
      const t = (time * 0.7 + shift) % 1;
      floorRing(cushion.x, cushion.y, (1.5 - t * 0.9) * T, 2.4, withAlpha(GOLD, 0.9 * Math.sin(t * Math.PI)), layer);
    }
  }
}

/** Signs that stand over everything: the way home, and the key for the paw. */
export function drawPointers(state: State, time: number, layer: number, device: Device): void {
  if (state.phase !== "playing") return;
  const bounce = Math.abs(Math.sin(time * 4)) * 6;
  if (state.vases.every(({ phase }) => phase === "broken")) {
    const { cushion } = levelOf(state);
    const { x, y } = spaceToPixels(cushion.x, cushion.y, 34, VIEW);
    drawTriangle(x - 11, y - 14 - bounce, x + 11, y - 14 - bounce, x, y + 2 - bounce, { color: INK, layer });
    drawTriangle(x - 8, y - 12.5 - bounce, x + 8, y - 12.5 - bounce, x, y - 1 - bounce, { color: GOLD, layer: layer + 1 });
    return;
  }
  const vase = device === "touch" ? null : vaseInReach(state);
  if (vase) {
    const { x, y } = spaceToPixels(vase.x, vase.y, vase.z + (state.cat.z === vase.z ? 78 : 52), VIEW);
    drawKey(device === "pad" ? "X" : "E", x, y, layer, { down: state.cat.paw > 14 });
  }
  const light = device === "touch" || vase ? -1 : lampInReach(state);
  const lamp = light < 0 ? null : lampSpot(levelOf(state).lights[light]);
  if (lamp) {
    const { x, y } = spaceToPixels(lamp.x, lamp.y, 112, VIEW);
    drawKey(device === "pad" ? "X" : "E", x, y, layer, { down: state.cat.paw > 34 });
  }
}

/** A key as on a keyboard, with its middle at x, y. Returns its width. */
export function drawKey(
  label: string, x: number, y: number, layer: number,
  { scale = 1, alpha = 1, down = false, screenSpace = false }: { scale?: number; alpha?: number; down?: boolean; screenSpace?: boolean } = {},
): number {
  const text = 14 * scale;
  const arrow = ARROWS[label];
  const w = Math.max(18 * scale, arrow ? 0 : widthOf(label, text) + 10 * scale), h = 17 * scale;
  const top = y - h / 2 + (down ? 2.4 * scale : 0);
  const plate = (color: Color, px: number, py: number, pw: number, ph: number): void =>
    drawSprite({ color, x: px, y: py, w: pw, h: ph, layer, screenSpace, opacity: alpha });
  plate(INK, x - w / 2 - 1.5 * scale, top - 1.5 * scale, w + 3 * scale, y + h / 2 + 5 * scale - top);
  plate(KEY_SIDE, x - w / 2, top, w, y + h / 2 + 2.6 * scale - top);
  plate(PAPER, x - w / 2, top, w, h);
  if (arrow) {
    const [dx, dy] = arrow, r = 4.6 * scale, cy = top + h / 2;
    drawTriangle(x + dx * r, cy + dy * r, x - dx * r * 0.7 - dy * r, cy - dy * r * 0.7 - dx * r, x - dx * r * 0.7 + dy * r, cy - dy * r * 0.7 + dx * r,
      { color: withAlpha(INK, alpha), layer: layer + 1, screenSpace });
  } else {
    centered(label, x, top + h / 2, text, withAlpha(INK, alpha), layer + 1, screenSpace);
  }
  return w;
}
const ARROWS: Readonly<Record<string, readonly [number, number]>> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
