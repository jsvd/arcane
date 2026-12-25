/**
 * Sculpts everything of the look "Clay" and photographs it: assets/clay-*.png, and looks/clay-frames.ts, which says
 * where on them each picture is.
 *
 *   node demos/five-looks/tools/clay.ts                 everything, about 10 minutes on two processors
 *   node demos/five-looks/tools/clay.ts figures things  only some: room0 room1 room2 figures shadows things letters
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { Worker, isMainThread, parentPort } from "node:worker_threads";
import { encodePng } from "../../../runtime/assets/png.mjs";
import { HIGH, ROOMS, WIDE } from "../game.ts";
import { linesOf, widthOf } from "../letters.ts";
import { TO_VIEWER, TURNED, ball, box, clay, lathe, limb, paint, placed, project, without } from "./sculpt.ts";
import type { Color, Light, Paint, Part, Picture, Solid, Vec } from "./sculpt.ts";
import { pngOf, sheetOf, trimmed } from "./sheet.ts";

const T = 64;
const part = (solid: Solid, color: Paint, more: Partial<Part> = {}): Part => ({ solid, paint: color, ...more });
const chance = (x: number, y: number, z = 0): number => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
const mix = (a: Color, b: Color, t: number): Color => { const s = Math.max(0, Math.min(1, t)); return [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s]; };

const CREAM: Color = [250, 232, 200], BLACK: Color = [44, 34, 44], WHITE: Color = [255, 250, 240], ORANGE: Color = [240, 132, 40], RED: Color = [216, 62, 52];
const BLUE: Color = [78, 150, 214], NAVY: Color = [52, 104, 172], PLUM: Color = [150, 62, 124], PLUM_DARK: Color = [104, 38, 92], PINK: Color = [246, 146, 150];
const LEAF: Color = [98, 170, 84], POT: Color = [206, 104, 66], YELLOW: Color = [248, 200, 66], WOOD: Color = [168, 104, 62], STEEL: Color = [186, 200, 214];

// --- Who lives there. All look along +x ---

type BirdPose = Readonly<{ hop?: number; peck?: number; hurt?: boolean; blink?: boolean; sword?: boolean; tall?: number; sway?: number }>;
function bird({ hop = 0, peck = 0, hurt = false, blink = false, sword = false, tall = 0, sway = 0 }: BirdPose = {}): Part[] {
  const up = hop * 10, lean = peck * 12 + (hurt ? -7 : 0) + hop * 3, high = tall + hop * 5 - (hurt ? 6 : 0);
  const head: Vec = [2 + lean, sway * 2, 43 + up + high - peck * 7];
  const feathers: Paint = (x, y, z) => {
    const belly = (x - lean * 0.5) - Math.abs(y) * 0.9 + (z - up - 20) * -0.16;
    return belly > 8 ? CREAM : z < 12 + up ? NAVY : BLUE;
  };
  const parts: Part[] = [
    part(clay(9, ball([-1, 0, 20 + up], [17 + (hurt ? 3 : 0), 17 + (hurt ? 3 : 0), 17 + high * 0.6]), ball(head, 13), limb([-14, 0, 20 + up], [-27, 0, 30 + up + hop * 5], 6, 2.5)), feathers),
    part(limb([head[0] + 11, head[1], head[2] - 2], [head[0] + 21, head[1], head[2] - 4 - peck * 2], 5, 1.6), ORANGE),
    // A red scarf with an end that flies
    part(clay(3, ...Array.from({ length: 9 }, (_, i): Solid => { const a = (i / 9) * 2 * Math.PI; return ball([lean * 0.7 + Math.cos(a) * 12.5, Math.sin(a) * 12.5, 32 + up + high * 0.8], 4.4); }), limb([-10 + lean * 0.5, 7, 32 + up], [-22, 13, 29 + up + hop * 11], 4, 2.6)), RED),
  ];
  for (const side of [-1, 1]) {
    const flap = hop * 13 + (hurt ? 12 : 0);
    parts.push(part(limb([0, side * 15, 25 + up], [-7, side * (18 + flap * 0.8), 13 + up + flap], 6, 3.4), NAVY));
    parts.push(part(limb([1, side * 7, 9 + up], [hop ? -5 : 3, side * 7, 2.5 + up * 0.7], 2.4), ORANGE), part(ball([hop ? -3 : 6, side * 7, 2.4 + up * 0.7], [6, 4, 2.4]), ORANGE));
    const eye: Vec = [head[0] + 9.6, head[1] + side * 6.6, head[2] + 3.4];
    if (hurt || blink) parts.push(part(limb([eye[0] + 0.6, eye[1] - 2.4, eye[2] + (hurt ? side * 1.6 : 0)], [eye[0] + 0.4, eye[1] + 2.4, eye[2] - (hurt ? side * 1.6 : 0)], 1.1), BLACK, { rough: 0 }));
    else parts.push(part(ball(eye, 2.9), BLACK, { shine: 0.9, rough: 0 }), part(ball([eye[0] + 2.2, eye[1] + 0.6, eye[2] + 1.4], 0.9), WHITE, { rough: 0 }));
  }
  if (sword) {
    const hand: Vec = [12 + lean * 1.2, 20, 22 + up], tip: Vec = [18 + peck * 38, 22 - peck * 10, 60 + up - peck * 34];
    parts.push(...blade(hand, tip));
  }
  return parts;
}
function blade(hand: Vec, tip: Vec): Part[] {
  const along = (t: number, side = 0): Vec => [hand[0] + (tip[0] - hand[0]) * t, hand[1] + (tip[1] - hand[1]) * t + side, hand[2] + (tip[2] - hand[2]) * t];
  return [
    part(limb(along(0.16), along(1), 4.6, 1.6), STEEL, { shine: 0.5, rough: 0.6 }),
    part(limb(along(0.18, -8), along(0.18, 8), 2.6), YELLOW), part(limb(along(-0.14), along(0.14), 2.9), WOOD), part(ball(along(-0.18), 4), YELLOW),
  ];
}

/** Round spots, one in some of the boxes that are so large. */
function spotted(x: number, y: number, z: number, size: number): boolean {
  const [i, j, k] = [Math.floor(x / size), Math.floor(y / size), Math.floor(z / size)];
  const r = size * (0.2 + 0.24 * chance(i, j, k));
  return chance(i, j, k + 50) > 0.45 && Math.hypot(x - (i + 0.5) * size, y - (j + 0.5) * size, (z - (k + 0.5) * size) * 0.7) < r;
}
type BeastPose = Readonly<{ open?: number; hop?: number; bite?: number; hurt?: boolean; tall?: number }>;
/** A mouth on two feet. */
function beast({ open = 0.12, hop = 0, bite = 0, hurt = false, tall = 0 }: BeastPose = {}): Part[] {
  const up = hop * 13, ahead = bite * 14 - (hurt ? 5 : 0), h = tall - (hurt ? 5 : 0);
  const lift = open * 27, back = open * 9;
  const skinOf: Paint = (x, y, z) => (spotted(x + 40, y + 40, z - up, 15) || z < 8 + up ? PLUM_DARK : PLUM);
  const jaw = ball([ahead, 0, 13 + up], [25, 25, 12]);
  const skull = ball([ahead - back, 0, 24 + up + lift + h], [25, 24, 16]);
  const parts: Part[] = [
    part(without(clay(4, jaw, ball([ahead - 13, 0, 20 + up + lift * 0.5], [14, 20, 12 + lift * 0.5])), ball([ahead + 6, 0, 25 + up], [22, 20, 9])), skinOf),
    part(without(skull, ball([ahead - back + 7, 0, 12 + up + lift + h], [23, 20, 9])), skinOf),
    part(ball([ahead + 1, 0, 15 + up], [21, 19, 7]), RED, { shine: 0.3 }),
    part(clay(3, limb([ahead - 4, 0, 19 + up], [ahead + 17 + bite * 8, 2, 20 + up + open * 3], 7, 5)), PINK, { shine: 0.3 }),
  ];
  for (let i = 0; i < 7; i++) {
    const a = ((i - 3) / 3) * 1.15;
    const [tx, ty] = [ahead + Math.cos(a) * 21, Math.sin(a) * 21];
    if (i !== 3) parts.push(part(limb([tx, ty, 21 + up], [tx - 1, ty, 29 + up], 3.4, 0.8), CREAM, { rough: 0.4 }));
    if (i % 2 === 1) parts.push(part(limb([tx - back - 1, ty, 20 + up + lift + h], [tx - back, ty, 11 + up + lift + h], 3.6, 0.8), CREAM, { rough: 0.4 }));
  }
  for (const side of [-1, 1]) {
    const eye: Vec = [ahead - back + 11, side * 11, 37 + up + lift + h];
    parts.push(part(ball(eye, 7.6), WHITE, { shine: 0.5, rough: 0.2 }), part(ball([eye[0] + (hurt ? 4 : 5.6), eye[1] + (hurt ? side * 3 : 0), eye[2] + (hurt ? 4 : 0.8)], 3.3), BLACK, { shine: 0.8, rough: 0 }));
    parts.push(part(limb([eye[0] + 2, eye[1] - side * 7, eye[2] + (open > 0.3 ? 4 : 7)], [eye[0], eye[1] + side * 6, eye[2] + 9.6], 2.6), PLUM_DARK));
    parts.push(part(limb([ahead - back - 7, side * 13, 36 + up + lift + h], [ahead - back - 13, side * 21, 50 + up + lift + h], 5, 1.2), CREAM));
    parts.push(part(clay(3, limb([ahead - 4, side * 15, 6 + up], [ahead + 2, side * 18, 4 + up * 0.6], 6), ball([ahead + 8, side * 18, 3.6 + up * 0.6], [9, 7, 3.8])), PLUM_DARK));
  }
  return parts;
}

type CactusPose = Readonly<{ ready?: number; fire?: number; hurt?: boolean; tall?: number; lean?: number }>;
/** It cannot walk, but it can spit. */
function cactus({ ready = 0, fire = 0, hurt = false, tall = 0, lean = 0 }: CactusPose = {}): Part[] {
  const tip = -ready * 7 + fire * 9 - (hurt ? 8 : 0) + lean, r = 13.5 + ready * 3;
  const top: Vec = [tip, lean, 52 + tall - (hurt ? 6 : 0) - ready * 2];
  const body = clay(5, limb([0, 0, 20], top, r, r - 1.5), limb([tip * 0.5, 12, 34], [tip * 0.6, 24, 38], 6, 5.6), limb([tip * 0.6, 24, 38], [tip * 0.8, 25, 50 + ready * 4], 5.8, 5), limb([tip * 0.4, -12, 29], [tip * 0.5, -23, 33], 5.6, 5), limb([tip * 0.5, -23, 33], [tip * 0.7, -24, 43 + ready * 4], 5, 4.4));
  const parts: Part[] = [
    part(lathe([0, 0, 0], [[0, 13], [15, 18], [15, 21], [21, 21], [21, 17], [18, 16]], 1.4), POT), part(ball([0, 0, 18], [16, 16, 4]), [94, 62, 50]),
    part(body, (x, y, z) => (Math.sin(Math.atan2(y, x - tip * (z / 52)) * 7) > 0.72 ? [70, 138, 70] : LEAF)),
    ...[0, 1, 2, 3, 4].map((i) => { const a = (i / 5) * 6.283; return part(ball([top[0] - 2 + Math.cos(a) * 5.4, top[1] + Math.sin(a) * 5.4, top[2] + r - 0.5], [4.4, 4.4, 2.8]), PINK); }),
    part(ball([top[0] - 2, top[1], top[2] + r + 1.6], 3), YELLOW),
  ];
  for (let i = 0; i < 26; i++) {
    const a = chance(i, 1) * 6.283, z = 25 + chance(i, 2) * 32;
    const mid = tip * ((z - 20) / 32);
    if (Math.cos(a) > 0.45 && z > 34) continue;
    parts.push(part(limb([mid + Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9, z], [mid + Math.cos(a) * (r + 5), Math.sin(a) * (r + 5), z + 2], 1.1, 0.4), CREAM, { rough: 0 }));
  }
  const face = top[0] + r - 1.5, fz = top[2] - 4;
  for (const side of [-1, 1]) {
    if (hurt) parts.push(part(limb([face - 0.6, side * 6 - 2.4, fz + side * 2], [face - 0.6, side * 6 + 2.4, fz - side * 2], 1.2), BLACK, { rough: 0 }));
    else parts.push(part(ball([face - 1.2, side * 6, fz + 1], 3.1), BLACK, { shine: 0.9, rough: 0 }), part(ball([face + 1.2, side * 6 + 0.6, fz + 2.3], 1), WHITE, { rough: 0 }));
    if (ready || fire) parts.push(part(limb([face + 0.6, side * 2.6, fz + 4], [face - 1.6, side * 10, fz + 8], 1.5), [48, 96, 50], { rough: 0 }));
  }
  const mouth = 2 + ready * 2.4 + fire * 4;
  parts.push(part(ball([face - 0.4 + ready * 1.5, 0, fz - 6.5], [2.6 + fire * 3, mouth + 1, mouth]), fire || ready ? [120, 24, 36] : BLACK, { rough: 0 }));
  return parts;
}

// --- Things ---

const chest = (open: boolean): Part[] => {
  const parts: Part[] = [part(without(box([0, 0, 13], [23, 16, 13], 3), box([0, 0, 24], [19, 12, 12], 2)), WOOD)];
  for (const x of [-15, 15]) parts.push(part(box([x, 0, 13], [3.4, 17.4, 13], 1.6), YELLOW));
  if (!open) {
    const lid: Solid = { d: (x, y, z) => Math.max(Math.hypot(y / 1.25, z - 26) - 13.5, Math.abs(x) - 23.5, 25 - z) - 0.6, c: [0, 0, 30], r: 32 };
    parts.push(part(lid, [188, 120, 72]));
    for (const x of [-15, 15]) parts.push(part({ ...lid, d: (px, y, z) => Math.max(Math.hypot(y / 1.25, z - 26) - 15, Math.abs(px - x) - 3, 25 - z) - 0.6 }, YELLOW));
    parts.push(part(box([0, 18, 22], [5.5, 3, 6.5], 2.4), YELLOW, { shine: 0.4 }), part(ball([0, 21, 23], [1.8, 1.5, 1.8]), BLACK, { rough: 0 }), part(box([0, 21, 20], [0.9, 1, 2.8], 0.6), BLACK, { rough: 0 }));
  } else {
    parts.push(part(ball([0, 0, 13], [18, 11, 4]), [70, 36, 40]));
    parts.push(part(box([0, -21, 35], [23, 4, 13], 3), [188, 120, 72]), ...[-15, 15].map((x) => part(box([x, -20.4, 35], [3, 5, 13.6], 1.6), YELLOW)));
  }
  return parts;
};
/** A mushroom that glows. */
const lamp = (lit: boolean): Part[] => {
  const cap: Color = lit ? [255, 206, 92] : [176, 150, 124];
  const parts: Part[] = [
    part(clay(5, lathe([0, 0, 0], [[0, 12], [6, 9], [30, 6.4], [44, 7]], 1), ball([0, 0, 3], [15, 15, 5])), CREAM),
    part(without(ball([0, 0, 44], [27, 27, 23]), box([0, 0, 28], [40, 40, 16], 2)), cap, { glow: lit ? 0.72 : 0 }),
    part(ball([0, 0, 44], [24, 24, 3.5]), lit ? [255, 236, 170] : [150, 128, 112], { glow: lit ? 0.9 : 0 }),
  ];
  for (const [a, up] of [[0.3, 0.5], [1.5, 0.75], [2.7, 0.45], [3.8, 0.7], [5.2, 0.55], [0.9, 1.3]]) {
    const [r, z] = [Math.cos(up) * 26, 44 + Math.sin(up) * 22];
    parts.push(part(ball([Math.cos(a) * r, Math.sin(a) * r, z], [5.4, 5.4, 4]), lit ? WHITE : [208, 194, 176], { glow: lit ? 0.7 : 0 }));
  }
  return parts;
};
const potion: Part[] = [
  part(lathe([0, 0, 0], [[0, 11], [4, 16], [14, 17], [24, 9], [30, 6], [36, 6]], 1), (_x, _y, z) => (z < 21 ? [238, 82, 120] : [250, 208, 214]), { shine: 1, rough: 0.35 }),
  part(lathe([0, 0, 0], [[33, 7.4], [37, 7.4]], 1.2), CREAM), part(ball([0, 0, 40], [5.4, 5.4, 5]), WOOD),
  part(clay(2, ball([12, 8, 13], 3.4), ball([13.6, 4.4, 13], 3.4), limb([13.4, 6.4, 12], [13.6, 6.2, 7], 3.2, 0.8)), WHITE, { rough: 0 }),
];
const sword: Part[] = [
  part(clay(6, ball([0, 0, 4], [19, 15, 9]), ball([10, 7, 3], [9, 8, 6]), ball([-9, 8, 3], [8, 7, 5])), [150, 132, 150]),
  part(box([0, 0, 28], [6.6, 2.6, 24], 2.2), STEEL, { shine: 0.5, rough: 0.5 }), part(box([0, 2.4, 30], [1.2, 1, 20], 0.8), [150, 168, 190], { rough: 0 }),
  part(box([0, 0, 52], [15, 4.4, 3.6], 3), YELLOW, { shine: 0.3 }), part(limb([0, 0, 54], [0, 0, 66], 4), WOOD), part(ball([0, 0, 71], 5.4), YELLOW, { shine: 0.3 }),
];
const key: Part[] = [part(clay(2, ...Array.from({ length: 9 }, (_, i): Solid => { const a = (i / 9) * 6.283; return ball([Math.cos(a) * 9, 0, 40 + Math.sin(a) * 9], 4); }), limb([0, 0, 31], [0, 0, 4], 3.8), limb([0, 0, 6], [10, 0, 6], 3.4), limb([0, 0, 15], [8, 0, 15], 3.2)), YELLOW, { shine: 0.5 })];
/** Lies over the stairs until somebody has the key. */
const lid: Part[] = [
  ...[-20, 0, 20].map((x, i) => part(box([x, 0, 4], [9.4, 29, 4.5], 2.4), i === 1 ? WOOD : [152, 92, 56])), part(box([0, -14, 9], [30, 4, 2.4], 1.6), [128, 76, 48]), part(box([0, 14, 9], [30, 4, 2.4], 1.6), [128, 76, 48]),
  part(clay(2, ...Array.from({ length: 7 }, (_, i): Solid => { const a = (i / 6) * Math.PI; return ball([Math.cos(a) * 6, -3 - Math.sin(a) * 8, 13], 2.4); })), STEEL), part(box([0, 3, 13], [9.5, 8, 4.4], 2.6), YELLOW, { shine: 0.5 }), part(ball([0, 2, 17.4], [2.2, 2.2, 1]), BLACK, { rough: 0 }), part(box([0, 5.5, 17.2], [1, 2.6, 0.8], 0.5), BLACK, { rough: 0 }),
];
const needle: Part[] = [part(limb([-15, 0, 0], [15, 0, 0], 3.6, 0.8), CREAM), part(limb([-15, 0, 0], [-6, 0, 0], 4.4, 3.8), LEAF)];
/** Around the tile that will be hit, and on the way of a shot. */
const ring: Part[] = [part(clay(3, ...([[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]] as const).map(([ax, ay, bx, by]) => limb([ax * 25, ay * 25, 3.5], [bx * 25, by * 25, 3.5], 4))), RED, { shine: 0.2 })];
const pellet: Part[] = [part(ball([0, 0, 6], [6.4, 6.4, 6]), RED, { shine: 0.5 })];
const lily: Part[] = [
  part(without({ d: (x, y, z) => Math.max(Math.hypot(x, y) - 19, Math.abs(z) - 1.6) - 1.2, c: [0, 0, 0], r: 21 }, box([16, 0, 0], [14, 4, 8], 1)), LEAF),
  ...[0, 1, 2, 3, 4, 5].map((i) => part(ball([-5 + Math.cos(i * 1.047) * 5, Math.sin(i * 1.047) * 5, 4.5], [4.6, 4.6, 3.6]), WHITE)), part(ball([-5, 0, 6.5], 3.4), YELLOW),
];
/** One of six for its HP, and what a thumb leaves of it. */
const life: Part[] = [part(clay(4, limb([-7.5, -7, 0], [0, 8, 0], 9.5, 3.5), limb([7.5, -7, 0], [0, 8, 0], 9.5, 3.5)), RED, { shine: 0.5 })];
const spent: Part[] = [part(without(clay(5, limb([-9, -8, -4], [0, 10, -4], 11, 5), limb([9, -8, -4], [0, 10, -4], 11, 5)), ball([1, -2, 11], [13, 13, 9])), [196, 118, 108])];
/** What lies on the table: a tool of wood, and clay that was not needed. */
const tool: Part[] = [part(clay(4, limb([-46, 0, 5], [16, 0, 5], 5, 6), ball([34, 0, 5], [24, 8, 4])), [214, 160, 104])];
const lumps: Part[] = [part(clay(6, ball([0, 0, 13], [22, 19, 14]), ball([12, 8, 10], 11)), BLUE), part(ball([-34, 12, 8], 9), RED), part(ball([-22, 26, 6], 7), YELLOW), part(limb([26, 24, 5], [44, 6, 5], 5.4), LEAF)];
const crumb: Part[] = [part(clay(4, ball([0, 0, 0], [5, 4, 4]), ball([3, 2, 1], 3)), CREAM)];
/** What is left of somebody who was pressed flat. */
const splat = (color: Color, dark: Color): Part[] => [
  part(without(clay(7, ball([0, 0, 0], [28, 25, 6]), ...[0, 1, 2, 3, 4, 5, 6].map((i): Solid => ball([Math.cos(i * 0.9) * (22 + chance(i, 4) * 9), Math.sin(i * 0.9) * (20 + chance(i, 5) * 9), 0], [9, 9, 4]))), ball([2, 0, 11], [17, 14, 9])), (x, y) => (spotted(x + 40, y + 40, 0, 14) ? dark : color)),
  ...[-1, 1].map((side) => part(clay(1, limb([12, side * 8 - 4, 4], [16, side * 8 + 4, 4], 1.4), limb([12, side * 8 + 4, 4], [16, side * 8 - 4, 4], 1.4)), BLACK, { rough: 0 })),
];
const slab = (color: Color, pressed: boolean): Part[] => [part(pressed ? without(box([0, 0, 5], [47, 40, 7], 6), box([0, 0, 13], [40, 33, 6], 4)) : box([0, 0, 6], [47, 40, 9], 7), color)];

// --- The rooms ---

const WALLS: readonly Color[] = [[58, 132, 142], [66, 142, 148], [50, 122, 136]];
function room(index: number): Part[] {
  const map = ROOMS[index];
  const is = (x: number, y: number, kind: string): boolean => map[y]?.[x] === kind;
  const at = (x: number, y: number): [number, number] => [(x + 0.5 - WIDE / 2) * T, (y + 0.5 - HIGH / 2) * T];
  const [w, h] = [(WIDE * T) / 2, (HIGH * T) / 2];
  const holes: Solid[] = [];
  const parts: Part[] = [];
  // The slab under everything, and a rolled edge around it
  let slabSolid: Solid = box([0, 0, -26], [w + 22, h + 22, 24], 9);
  for (let y = 0; y < HIGH; y++) for (let x = 0; x < WIDE; x++) {
    const [cx, cy] = at(x, y);
    const kind = map[y][x];
    if (kind === "~") {
      holes.push(box([cx + (is(x + 1, y, "~") ? 3 : 0), cy + (is(x, y + 1, "~") ? 3 : 0), 0], [T / 2 + (is(x + 1, y, "~") || is(x - 1, y, "~") ? 2 : -2), T / 2 + (is(x, y + 1, "~") || is(x, y - 1, "~") ? 2 : -2), 18], 5));
      parts.push(part(box([cx, cy, -14], [T / 2 + 1, T / 2 + 1, 8], 1), (px, py) => { const s = Math.sin(px * 0.09 + Math.sin(py * 0.07) * 2.2) + Math.sin(py * 0.12 + px * 0.03); return s > 1.1 ? [168, 222, 236] : s > 0.2 ? [70, 160, 208] : [48, 132, 190]; }, { shine: 0.8, rough: 0.9 }));
      continue;
    }
    if (kind === ">") {
      holes.push(box([cx, cy, 0], [26, 27, 44], 3));
      for (let i = 0; i < 4; i++) parts.push(part(box([cx - 18 + i * 13, cy, -9 - i * 10 - 20], [7.5, 27, 20], 2), i % 2 ? [236, 190, 120] : [246, 206, 140]));
      continue;
    }
    if (kind === "#") {
      // A hedge: a core, and lumps that were pressed on it
      const solids: Solid[] = [box([cx, cy, 12], [25, 25, 14], 9)];
      if (is(x + 1, y, "#")) solids.push(box([cx + T / 2, cy, 12], [14, 24, 14], 8));
      if (is(x, y + 1, "#")) solids.push(box([cx, cy + T / 2, 12], [24, 14, 14], 8));
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
        const wide = 19 + (chance(x, y, i * 3 + j) - 0.5) * 5;
        solids.push(ball([cx + (i - 1) * wide, cy + (j - 1) * wide, 20 + chance(x, y, i * 3 + j + 20) * 7], 10 + chance(x, y, i * 3 + j + 40) * 3.5));
        if (i !== 1 && j !== 1) solids.push(ball([cx + (i - 1) * 21, cy + (j - 1) * 21, 7], 10));
      }
      const block = clay(3.4, ...solids);
      parts.push(part(block, WALLS[Math.floor(chance(x, y, 3) * 3)]));
      continue;
    }
    const low = -3 + (chance(x, y, 1) - 0.5) * 1.6;
    parts.push(part(box([cx, cy, low - 6], [30.6, 30.6, 9], 5), mix((x + y) % 2 ? [250, 234, 206] : [240, 212, 176], [226, 186, 150], chance(x, y, 2) * 0.35)));
  }
  for (const hole of holes) slabSolid = without(slabSolid, hole);
  parts.push(part(slabSolid, [222, 158, 126]));
  const edge = (a: Vec, b: Vec): Part => part(limb(a, b, 10.5), (x, y) => ((Math.floor((x + y) / 26) & 1) ? [66, 142, 148] : [58, 132, 142]));
  const [ew, eh] = [w + 11, h + 11];
  parts.push(edge([-ew, -eh, 5], [ew, -eh, 5]), edge([ew, -eh, 5], [ew, eh, 5]), edge([ew, eh, 5], [-ew, eh, 5]), edge([-ew, eh, 5], [-ew, -eh, 5]));
  return parts;
}
const middleOf = (index: number, sign: string): [number, number] => {
  const y = ROOMS[index].findIndex((row) => row.includes(sign));
  return [(ROOMS[index][y].indexOf(sign) + 0.5 - WIDE / 2) * T, (y + 0.5 - HIGH / 2) * T];
};
/** Only the light of the lamp, to be added over the room while it burns. */
const lampLight = (index: number): Light => {
  const [lx, ly] = middleOf(index, "l");
  return ({ x, y, z, n, open, shadow }) => {
    const [dx, dy, dz] = [lx - x, ly - y, 58 - z];
    const far = Math.hypot(dx, dy, dz), to: Vec = [dx / far, dy / far, dz / far];
    const facing = Math.max(0, n[0] * to[0] + n[1] * to[1] + n[2] * to[2]);
    const light = facing > 0 ? (3 * (0.25 + 0.75 * facing) * open * shadow(to, far - 26, 6)) / (1 + (far / 92) ** 2) : 0;
    return [light, light * 0.62, light * 0.26];
  };
};

// --- Letters are rolled ---

const LETTER = 5.2;
const letter = (char: string, color: Color): Part[] => [part(clay(1.5, ...linesOf(char).flatMap((line) => (line.length === 1 ? [line[0], line[0]] : line).slice(1).map(([x, y], i): Solid => {
  const [a, b] = [line[i] ?? line[0], [x, y]];
  return limb([a[0] * LETTER, a[1] * LETTER, 0], [b[0] * LETTER, b[1] * LETTER, 0], 3.7);
}))), color, { shine: 0.15 })];

// --- What to photograph ---

type Shot = { picture: Picture; x0: number; y0: number; res: number };
type Job = Readonly<{ sheet: string; name: string; make: () => Shot }>;
const FIGURE = { x0: -62, y0: -76, x1: 62, y1: 46 };
const RES = 1.6;
const DIRECTIONS = ["right", "down", "left", "up"];

/** What was made on x and y, turned so that it faces the camera. */
const upright = (each: Part): Part => ({ ...each, solid: { ...each.solid, d: (x, y, z) => { const [px, py] = project(x, y, z); return each.solid.d(px, py, x * TO_VIEWER[0] + y * TO_VIEWER[1] + z * TO_VIEWER[2]); }, c: [0, 0, 0], r: 60 } });

function jobs(): Job[] {
  const list: Job[] = [];
  const figure = (name: string, parts: () => Part[], { turned = true, shadow = true, flat = false } = {}): void => {
    for (let d = 0; d < (turned ? 4 : 1); d++) {
      // What does not lie in the room lies straight on the screen
      const yaw = turned ? (d * Math.PI) / 2 : flat ? -TURNED : 0, full = turned ? `${name}.${DIRECTIONS[d]}` : name;
      list.push({ sheet: "figures", name: full, make: () => ({ picture: paint({ parts: parts(), yaw, frame: FIGURE, res: RES, top: 92 }), x0: FIGURE.x0, y0: FIGURE.y0, res: RES }) });
      const wide = { x0: -70, y0: -50, x1: 130, y1: 60 }, res = 0.5;
      if (shadow) list.push({ sheet: "shadows", name: `${full}.shadow`, make: () => ({ picture: paint({ parts: parts(), yaw, frame: wide, res, top: 92, onlyShadow: true }), x0: wide.x0, y0: wide.y0, res }) });
    }
  };
  for (const sword of [false, true]) {
    const armed = sword ? "armed." : "hero.";
    figure(`${armed}idle0`, () => bird({ sword }));
    figure(`${armed}idle1`, () => bird({ sword, tall: 1.8, sway: 0.6, blink: false }));
    figure(`${armed}blink`, () => bird({ sword, blink: true }));
    figure(`${armed}hop`, () => bird({ sword, hop: 1 }));
    figure(`${armed}peck`, () => bird({ sword, peck: 1 }));
    figure(`${armed}hurt`, () => bird({ sword, hurt: true }));
  }
  figure("hunter.idle0", () => beast());
  figure("hunter.idle1", () => beast({ open: 0.2, tall: 1.6 }));
  figure("hunter.hop", () => beast({ hop: 1, open: 0.3 }));
  figure("hunter.ready0", () => beast({ open: 0.95 }));
  figure("hunter.ready1", () => beast({ open: 0.8, tall: 1 }));
  figure("hunter.bite", () => beast({ bite: 1, open: 0 }));
  figure("hunter.hurt", () => beast({ hurt: true, open: 0.35 }));
  figure("shooter.idle0", () => cactus());
  figure("shooter.idle1", () => cactus({ tall: 1.6, lean: 1.2 }));
  figure("shooter.ready0", () => cactus({ ready: 1 }));
  figure("shooter.ready1", () => cactus({ ready: 0.85, tall: 1.5 }));
  figure("shooter.fire", () => cactus({ fire: 1 }));
  figure("shooter.hurt", () => cactus({ hurt: true }));
  // Flat on the screen, as the letters
  for (const [name, parts] of [["life", life], ["spent", spent]] as const) list.push({ sheet: "letters", name, make: () => ({ picture: paint({ parts: parts.map(upright), frame: { x0: -26, y0: -26, x1: 26, y1: 26 }, res: 1.6, top: 60 }), x0: -26, y0: -26, res: 1.6 }) });
  const thing = (name: string, parts: Part[], options = {}): void => figure(name, () => parts, { turned: false, ...options });
  thing("chest", chest(false)); thing("chest.open", chest(true)); thing("lamp", lamp(false)); thing("lamp.lit", lamp(true), { shadow: false });
  thing("potion", potion); thing("sword", sword, { flat: true }); thing("lid", lid); thing("key", key, { shadow: false, flat: true }); thing("tool", tool); thing("lumps", lumps); thing("crumb", crumb, { shadow: false });
  figure("needle", () => needle, { shadow: false }); thing("ring", ring); thing("pellet", pellet); thing("lily", lily); thing("splat.hero", splat(BLUE, NAVY), { shadow: false }); thing("splat.hunter", splat(PLUM, PLUM_DARK), { shadow: false }); thing("splat.shooter", splat(LEAF, POT), { shadow: false });
  thing("slab", slab([246, 224, 190], false), { shadow: false, flat: true }); thing("slab.on", slab(YELLOW, true), { shadow: false, flat: true }); thing("slab.new", slab([236, 128, 110], false), { shadow: false, flat: true });
  for (const [set, color] of [["dark", [92, 52, 62]], ["light", WHITE]] as const) for (const char of "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!'") {
    const wide = widthOf(char) * LETTER;
    list.push({ sheet: "letters", name: `${set}.${char}`, make: () => ({ picture: paint({ parts: letter(char, color).map(upright), frame: { x0: -6, y0: -6, x1: wide + 6, y1: 6 * LETTER + 8 }, res: 1, top: 60 }), x0: -6, y0: -6, res: 1 }) });
  }
  ROOMS.forEach((_, i) => {
    const [cx] = project((-WIDE / 2) * T - 26, (HIGH / 2) * T + 26, 0), [, dy] = project((WIDE / 2) * T + 26, (HIGH / 2) * T + 26, -50), [ex] = project((WIDE / 2) * T + 26, (-HIGH / 2) * T - 26, 0), [, fy] = project((-WIDE / 2) * T - 26, (-HIGH / 2) * T - 26, 34);
    const frame = { x0: Math.floor(cx) - 2, y0: Math.floor(fy) - 2, x1: Math.ceil(ex) + 2, y1: Math.ceil(dy) + 2 };
    list.push({ sheet: `room${i}`, name: `room${i}`, make: () => ({ picture: paint({ parts: room(i), frame, res: 1.25, top: 46 }), x0: frame.x0, y0: frame.y0, res: 1.25 }) });
    list.push({ sheet: `glow${i}`, name: `glow${i}`, make: () => ({ picture: paint({ parts: room(i).map((each) => ({ ...each, shine: 0, rough: 0.5 })), ghosts: [placed(chest(false)[0], [...middleOf(i, "c"), 0])], frame, res: 0.75, top: 46, light: lampLight(i) }), x0: frame.x0, y0: frame.y0, res: 0.75 }) });
  });
  return list;
}

type Made = Readonly<{ index: number; picture: Picture; left: number; top: number; res: number }>;
if (isMainThread) {
  const root = new URL("..", import.meta.url);
  const only = process.argv.slice(2);
  const all = jobs();
  const wanted = all.map((job, index) => ({ job, index })).filter(({ job }) => only.length === 0 || only.some((name) => job.sheet === name || job.name.startsWith(name)));
  const queue = wanted.map(({ index }) => index);
  const made = new Map<number, Made>();
  const began = performance.now();
  await Promise.all(Array.from({ length: Math.min(availableParallelism(), queue.length) }, () => new Promise<void>((done, failed) => {
    const worker = new Worker(new URL(import.meta.url));
    const next = (): void => { const index = queue.shift(); if (index === undefined) { void worker.terminate(); done(); } else worker.postMessage(index); };
    worker.on("message", (result: Made) => { made.set(result.index, result); next(); });
    worker.on("error", failed);
    next();
  })));
  mkdirSync(new URL("assets/", root), { recursive: true });
  const file = new URL("looks/clay-frames.ts", root);
  let frames: Record<string, unknown[]> = {}, sheets: Record<string, number[]> = {};
  try {
    const old = readFileSync(file, "utf8");
    sheets = JSON.parse(/SHEETS = (\{.*\}) as/.exec(old)![1]);
    for (const line of old.matchAll(/^ {2}("[^"]+"): (\[.*\]),$/gm)) frames[JSON.parse(line[1])] = JSON.parse(line[2]);
  } catch { /* The first time there is no file. */ }
  const round = (n: number): number => Math.round(n * 100) / 100;
  for (const sheet of new Set(wanted.map(({ job }) => job.sheet))) {
    const here = wanted.filter(({ job }) => job.sheet === sheet);
    const pictures = here.map(({ index }) => made.get(index)!.picture);
    const area = pictures.reduce((sum, { w, h }) => sum + (w + 2) * (h + 2), 0);
    const packed = here.length === 1 ? { sheet: pictures[0], at: [[0, 0]] } : sheetOf(pictures, Math.max(256, Math.ceil(Math.sqrt(area * 1.06) / 64) * 64));
    writeFileSync(new URL(`assets/clay-${sheet}.png`, root), encodePng(pngOf(packed.sheet)));
    sheets[sheet] = [packed.sheet.w, packed.sheet.h];
    const names = new Set(all.filter((job) => job.sheet === sheet).map(({ name }) => name));
    frames = Object.fromEntries(Object.entries(frames).filter(([name, [on]]) => on !== sheet || names.has(name)));
    here.forEach(({ job, index }, i) => { const { picture, left, top, res } = made.get(index)!; frames[job.name] = [sheet, ...packed.at[i], picture.w, picture.h, round(left), round(top), res]; });
    console.log(`clay-${sheet}.png  ${packed.sheet.w} x ${packed.sheet.h}, ${here.length} pictures`);
  }
  const lines = Object.entries(frames).sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, frame]) => `  ${JSON.stringify(name)}: ${JSON.stringify(frame)},`);
  writeFileSync(file, `/** Made by tools/clay.ts. Do not edit. */
/** Width and height of each sheet. */
export const SHEETS = ${JSON.stringify(sheets)} as const;
export type Sheet = keyof typeof SHEETS;
/** Where a picture is on its sheet, where its upper left corner is, seen from its place on the floor, and its pixels for each 64th of a tile. */
export type Frame = readonly [sheet: Sheet, x: number, y: number, w: number, h: number, left: number, top: number, res: number];
export const FRAMES: Readonly<Record<string, Frame>> = {
${lines.join("\n")}
};
`);
  console.log(`${lines.length} pictures, ${Math.round((performance.now() - began) / 1000)} s`);
} else {
  const all = jobs();
  parentPort!.on("message", (index: number) => {
    const { picture, x0, y0, res } = all[index].make();
    const cut = trimmed(picture);
    parentPort!.postMessage({ index, picture: cut.picture, left: x0 + cut.left / res, top: y0 + cut.top / res, res } satisfies Made);
  });
}
