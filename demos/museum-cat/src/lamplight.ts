/** The light of a guard's lamp: exactly the floor on which he would see the cat, by the same function that the rules are tested with. */
import { drawSprite, uploadRgbaTexture, withMask } from "../../../runtime/rendering/index.ts";
import { spaceToPixels } from "../../../runtime/spatial/index.ts";
import type { Volume } from "../../../runtime/spatial/index.ts";
import { drawPolygon } from "../../../runtime/ui/index.ts";
import type { Color } from "../../../runtime/ui/index.ts";
import { GUARD, NOTICE, T, VIEW } from "./config.ts";
import type { Direction, Level, Point } from "./level.ts";
import { relight } from "./relight.ts";
import type { Lamp } from "./relight.ts";
import { crossing, litStretches, radians, sightOf } from "./sight.ts";
import type { Guard } from "./state.ts";

const RAYS = 100;
/** Two rays that end less than this apart, in units, end at the same thing. */
const SAME = 26;
/** Each piece lies a little over the next one, in radians. Edge to edge, dark dots show between them. */
const LAP = 0.0012;
/** Rays for the light on a wall, which has a soft edge and hides nothing. */
const WALL_RAYS = 40;
const HALF = radians(GUARD.cone);
const SIZE = 256;

/** Bright near the lamp, and with an edge where the light ends, because the end matters to the player. */
function glowTexture(): number {
  const pixels = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const r = Math.sqrt((x + 0.5 - SIZE / 2) ** 2 + (y + 0.5 - SIZE / 2) ** 2) / (SIZE / 2);
    const light = r > 1 ? 0 : 0.34 + 0.66 * (1 - r) ** 1.5 + (r > 0.965 ? 0.22 : 0);
    pixels.set([255, 255, 255, Math.round(255 * Math.min(1, light))], (y * SIZE + x) * 4);
  }
  return uploadRgbaTexture("lamplight", SIZE, SIZE, pixels, { filtering: "linear" });
}
let glow: number | null = null;

/** As if his lamp hung here, for what it does to walls. In his hand it is lower, but he has a light on his mind too. */
const LAMP_HIGH = 58;
const WALL = 2 * T;
const WARM = [11, 7.2, 2.5] as const;
const RED = [11.5, 3.2, 1.6] as const;

const CALM: Color = { r: 1, g: 0.8, b: 0.42, a: 1 };
const ALARM: Color = { r: 1, g: 0.36, b: 0.2, a: 1 };
const blend = (a: Color, b: Color, t: number): Color => ({ r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t, a: 1 });

/** The lit floor as four-sided pieces, in pixels. With `on`, the lit part of the top of that thing. */
export function litPieces(level: Level, guard: Guard, on?: Volume): [number, number][][] {
  const z = on?.top ?? 0;
  const middle = Math.atan2(guard.dy, guard.dx);
  const at = (angle: number, far: number): [number, number] => {
    const { x, y } = spaceToPixels(guard.x + Math.cos(angle) * far, guard.y + Math.sin(angle) * far, z, VIEW);
    return [x, y];
  };
  const pieces: [number, number][][] = [];
  const wide = (2 * HALF) / RAYS;
  /** Where one ray is lit, from here to there. */
  const litOn = (angle: number): (readonly [number, number])[] => {
    const ray = { dx: Math.cos(angle), dy: Math.sin(angle) };
    const [first, last] = on ? crossing(on, guard, ray) ?? [0, 0] : [0, Infinity];
    if (last === 0) return [];
    return litStretches(level, guard, ray, z).map(([a, b]) => [Math.max(a, first), Math.min(b, last)] as const).filter(([a, b]) => a < b);
  };
  let from = middle - HALF, here = litOn(from);
  for (let i = 0; i < RAYS; i++) {
    const to = from + wide, next = litOn(to);
    if (here.length === next.length && here.every(([a, b], k) => Math.abs(a - next[k][0]) < SAME && Math.abs(b - next[k][1]) < SAME)) {
      // Along the side of a thing or a wall the edge of the light is a straight line.
      here.forEach(([a, b], k) => pieces.push([at(from, a), at(from, b), at(to + LAP, next[k][1]), at(to + LAP, next[k][0])]));
    } else {
      // Past a corner it jumps. The ray between them decides for this piece.
      for (const [a, b] of litOn(from + wide / 2)) pieces.push([at(from, a), at(from, b), at(to + LAP, b), at(to + LAP, a)]);
    }
    from = to;
    here = next;
  }
  return pieces;
}

/** The parts of the wall behind the room, north or west, that his lamp reaches past everything that stands in front of it. */
function wallPieces(level: Level, guard: Guard, kind: "north" | "west"): [number, number][][] {
  const middle = Math.atan2(guard.dy, guard.dx), wide = (2 * HALF) / WALL_RAYS, reach = sightOf();
  const north = kind === "north", off = (north ? guard.y : guard.x) - T;
  const pieces: [number, number][][] = [];
  if (off > reach) return pieces;
  for (let i = 0; i < WALL_RAYS; i++) {
    const from = middle - HALF + i * wide, way = { dx: Math.cos(from + wide / 2), dy: Math.sin(from + wide / 2) };
    const ends = [from, from + wide * 1.02].map((angle) => { const go = north ? -Math.sin(angle) : -Math.cos(angle); return go < 0.05 ? Infinity : off / go; });
    const far = Math.max(...ends);
    if (far > reach) continue;
    let bottom = 0;
    for (const { solid } of Object.values(level.things)) {
      const hit = crossing(solid, guard, way);
      if (hit && hit[0] < far) bottom = Math.max(bottom, LAMP_HIGH + ((solid.top - LAMP_HIGH) * far) / Math.max(8, solid.top > LAMP_HIGH ? hit[0] : hit[1]));
    }
    if (bottom >= WALL) continue;
    const [a, b] = ends.map((end, k) => { const angle = k === 0 ? from : from + wide * 1.02; return { x: guard.x + Math.cos(angle) * end, y: guard.y + Math.sin(angle) * end }; });
    const at = ({ x, y }: Point, z: number): [number, number] => { const p = spaceToPixels(x, y, z, VIEW); return [p.x, p.y]; };
    pieces.push([at(a, bottom), at(b, bottom), at(b, WALL), at(a, WALL)]);
  }
  return pieces;
}

/** How his lamp makes the stone look: warm, and red the more he has seen. A flame is never quite still, but its reach is. */
export function lampOf(guard: Guard, time: number): Lamp {
  const seen = Math.min(1, guard.notice / NOTICE.sure);
  const flicker = 1 + 0.035 * Math.sin(time * 11 + guard.id.length) * Math.sin(time * 4.3) + 0.02 * Math.sin(time * 23);
  const gain = [0, 1, 2].map((i) => (WARM[i] + (RED[i] - WARM[i]) * seen) * flicker) as [number, number, number];
  return { x: guard.x, y: guard.y, z: LAMP_HIGH, reach: sightOf(), cone: { dx: guard.dx, dy: guard.dy, cos: Math.cos(HALF), sin: Math.sin(HALF) }, gain, near: 1, far: 0.42, edge: 0.55 };
}

/** The light of a guard on the floor, which is where he would see the cat, and on the walls behind the room. */
export function drawGuardLight(level: Level, guard: Guard, time: number, layer: number): void {
  // One mask for all of it: each is a pass of its own for a graphics card.
  const pieces = [...litPieces(level, guard), ...wallPieces(level, guard, "north"), ...wallPieces(level, guard, "west")];
  relight(level.data.id, lampOf(guard, time), 1, layer, () => { for (const piece of pieces) drawPolygon(piece, { layer }); });
}

/** The light on top of a thing. It goes less far than on the floor: a cat up there is seen exactly in it. */
export function drawLamplight(level: Level, guard: Guard, layer: number, on: Volume, depth: number): void {
  glow ??= glowTexture();
  const z = on.top;
  const radius = sightOf(z);
  const { x0, y0, x1, y1 } = on.area;
  const wayX = Math.max(0, x0 - guard.x, guard.x - x1), wayY = Math.max(0, y0 - guard.y, guard.y - y1);
  if (wayX * wayX + wayY * wayY >= radius * radius) return;
  const center = spaceToPixels(guard.x, guard.y, z, VIEW);
  // A circle on the floor is an ellipse on the screen.
  const w = (radius * Math.SQRT2 * VIEW.tileW) / 128, h = (radius * Math.SQRT2 * VIEW.tileH) / 128;
  const pieces = litPieces(level, guard, on);
  if (pieces.length === 0) return;
  withMask(() => { for (const piece of pieces) drawPolygon(piece, { layer }); }, () => {
    drawSprite({
      textureId: glow!, x: center.x - w, y: center.y - h, w: w * 2, h: h * 2, layer, depth, blendMode: "additive",
      tint: blend(CALM, ALARM, Math.min(1, guard.notice / NOTICE.sure)), opacity: 0.5,
    });
  });
}

/** A soft shine around a lamp at some height. */
export function drawHalo(at: Point, z: number, size: number, strength: number, depth: number, layer: number): void {
  halo ??= uploadRgbaTexture("halo", 64, 64, Uint8Array.from({ length: 64 * 64 * 4 }, (_, i) => {
    if (i % 4 !== 3) return 255;
    const p = i >> 2;
    return Math.round(255 * Math.max(0, 1 - Math.sqrt(((p % 64) - 31.5) ** 2 + (Math.floor(p / 64) - 31.5) ** 2) / 31) ** 2);
  }), { filtering: "linear" });
  const { x, y } = spaceToPixels(at.x, at.y, z, VIEW);
  drawSprite({ textureId: halo, x: x - size, y: y - size, w: size * 2, h: size * 2, layer, depth, blendMode: "additive", tint: CALM, opacity: strength });
}

/** The shine around the lantern in his hand. */
export function drawLantern(guard: Guard, depth: number, layer: number): void {
  const [ahead, aside, high] = LANTERN;
  // Behind him when he looks away from the player.
  const toViewer = guard.dx * (ahead + aside) + guard.dy * (ahead - aside);
  const at = { x: guard.x + guard.dx * ahead - guard.dy * aside, y: guard.y + guard.dy * ahead + guard.dx * aside };
  drawHalo(at, high, 26, 0.55, toViewer < 0 ? depth - 0.5 : depth + 0.25, layer);
}
/** Where the lantern is in tools/models.ts: ahead of the guard, to his side, and up. */
const LANTERN = [26.5, 20, 33] as const;
let halo: number | null = null;

/** How much of the lamp falls on something at a point with some width, from 0 to 1. Only for how bright it is drawn. */
export function lampOn(level: Level, guard: Guard, { x, y }: Point, half: number, z = 0): number {
  const wayX = x - guard.x, wayY = y - guard.y;
  const far = Math.sqrt(wayX * wayX + wayY * wayY);
  const radius = sightOf(z);
  if (far < 1 || far - half > radius) return 0;
  const way: Direction = { dx: wayX / far, dy: wayY / far };
  const aside = Math.acos(Math.max(-1, Math.min(1, way.dx * guard.dx + way.dy * guard.dy))) - HALF - Math.atan(half / far) * 0.6;
  if (aside > 0) return 0;
  const reaches = litStretches(level, guard, way, z).some(([a, b]) => far - half - 3 >= a - 1 && far - half - 3 <= b + 1);
  return reaches ? Math.min(1, 0.45 + 0.55 * (1 - far / radius)) * Math.min(1, -aside / 0.12) : 0;
}
