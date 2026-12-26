/** Everything in the museum, as solids. Units of space: a tile is 64 wide. Whoever has a face looks along +x. */
import { atan2, ball, both, box, clay, cos, lathe, limb, part, placed, sin, without } from "../../../runtime/assets/sculpt.ts";
import type { Color, Paint, Part, Solid, Vec } from "../../../runtime/assets/sculpt.ts";

const mix = (a: Color, b: Color, t: number): Color => {
  const s = Math.max(0, Math.min(1, t));
  return [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s];
};
// `**` and most of `Math` have another last digit on another computer. Multiplying has not.
export const square = (x: number): number => x * x;
export const power = (x: number, times: number): number => { let all = 1; for (let i = 0; i < times; i++) all *= x; return all; };
/** The same number for the same place, from 0 to 1. */
export const grain = (x: number, y: number): number => { const s = sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };

// --- The cat ---

const GINGER: Color = [240, 146, 58];
const STRIPE: Color = [190, 88, 32];
const CREAM: Color = [255, 236, 208];
const PINK: Color = [244, 140, 140];

export type CatPose = Readonly<{
  /** How far each leg is in front of its place, and how high its paw is: front left, front right, back left, back right. */
  legs?: readonly (readonly [ahead: number, up: number])[];
  /** Body and head lower than usual. */
  crouch?: number;
  /** Side to side, -1 to 1. */
  tail?: number;
  tailUp?: number;
  bob?: number;
  eyes?: "open" | "closed" | "wide";
  mouth?: boolean;
  headUp?: number;
  /** A front paw that reaches out, from 0 to 1. */
  reach?: number;
}>;

export function catHead([x, y, z]: Vec, { eyes = "open", mouth = false }: CatPose, flat = 0): Part[] {
  const at = (ax: number, ay: number, az: number): Vec => [x + ax, y + ay, z + az];
  const skull = clay(5, ball(at(0, 0, 0), [11.5, 13, 10.6]), ball(at(4, 5, -4), [7, 6, 5]), ball(at(4, -5, -4), [7, 6, 5]));
  const fur: Paint = (px, py, pz) => {
    const [u, v, h] = [px - x, py - y, pz - z];
    if (u > 6 && h < 0.5 + 1.2 * cos(v * 0.6) && Math.abs(v) < 9) return CREAM;
    if (h > 5 && (Math.abs(v) < 1.3 || Math.abs(Math.abs(v) - 4.6) < 1.1) && u > -5) return STRIPE;
    if (Math.abs(v) > 9.5 && Math.abs(h - 0.5) < 1 && u > -3) return STRIPE;
    return GINGER;
  };
  const parts = [part(skull, fur)];
  for (const side of [-1, 1]) {
    const tip = at(-1.5 - flat * 5, side * (10 + flat * 4), 15.5 - flat * 6);
    const ear = clay(3, limb(at(-1, side * 5, 7.5), tip, 4.6, 1.3), limb(at(-0.5, side * 9.8, 4.5), tip, 3.8, 1.3));
    parts.push(part(ear, (px, py, pz) => (px - x > 1.9 - flat * 3 && pz - z > 8 && pz - z < 14.5 && Math.abs(Math.abs(py - y) - 7.6) < 3.4 ? PINK : GINGER)));
    const [ex, ey, ez] = at(8.6, side * 5.4, 1.8);
    if (eyes === "closed") {
      parts.push(part(limb([ex + 1.2, ey - 2.6, ez - 0.6], [ex + 1.2, ey + 2.6, ez - 0.6], 0.8), [70, 34, 26]));
    } else {
      const big = eyes === "wide" ? 1.22 : 1;
      parts.push(part(ball([ex, ey, ez], [3.6, 3.9 * big, 4.6 * big]), (px, py, pz) => {
        const [v, h] = [py - ey, pz - ez];
        if (square(v - 1.1) + square(h - 1.7) < 1.3) return [255, 255, 255];
        return square(v / (eyes === "wide" ? 2.7 : 2)) + square(h / 3.3) < 1 ? [20, 18, 26] : [196, 232, 92];
      }, { glow: 0.35 }));
    }
  }
  parts.push(part(clay(2, ball(at(10.6, 2.2, -3.6), [3.4, 3.4, 2.8]), ball(at(10.6, -2.2, -3.6), [3.4, 3.4, 2.8])), CREAM));
  parts.push(part(ball(at(13.4, 0, -1.6), [1.5, 2, 1.3]), [226, 104, 112]));
  if (mouth) parts.push(part(ball(at(11.4, 0, -7), [2.6, 2.8, 3]), [140, 40, 50]));
  return parts;
}

const stripes = (from: number) => (x: number, y: number, z: number): Color => {
  if (z < from) return CREAM;
  return sin(x * 0.72 + Math.abs(y) * 0.16 + 0.6) > 0.5 && z > from + 4.5 ? STRIPE : GINGER;
};

const tailOf = (points: readonly Vec[], thick = 3.1): Part =>
  part(clay(2, ...points.slice(1).map((p, i) => limb(points[i], p, thick, i === points.length - 2 ? thick * 0.9 : thick))),
    (_x, _y, z) => (sin(z * 1.05) > 0.45 ? STRIPE : GINGER));

/** On four legs. */
export function cat(pose: CatPose = {}): Part[] {
  const { legs = [[0, 0], [0, 0], [0, 0], [0, 0]], crouch = 0, tail = 0, tailUp = 1, bob = 0, headUp = 0, reach = 0 } = pose;
  const z = 15.5 - crouch * 5 + bob;
  const body = clay(8, ball([7, 0, z], [10.5, 8.6, 8.4]), ball([-9, 0, z + 0.5 - crouch], [11, 9.6, 9]), ball([13, 0, z + 4 - crouch * 3], [6.5, 6.5, 6.5]));
  const parts = [part(body, stripes(z - 4.6))];
  const places: Vec[] = [[10, -5.4, z - 2], [10, 5.4, z - 2], [-12, -6.2, z - 2], [-12, 6.2, z - 2]];
  places.forEach(([x, y, top], i) => {
    const [ahead, up] = legs[i];
    let foot: Vec = [x + ahead + (i < 2 ? 1 : 0), y, 2.8 + up];
    if (i === 1 && reach > 0) foot = [x + 6 + 14 * reach, y - 3 * reach, 8 + 20 * reach];
    const leg = clay(3, limb([x, y, top], foot, 4.4, 3), ball([foot[0] + 1.4, foot[1], foot[2] - 0.2], [4, 3.3, 2.8]));
    parts.push(part(leg, (px, py, pz) => (square(px - foot[0]) + square(py - foot[1]) + square(pz - foot[2]) < 30 ? CREAM : GINGER)));
  });
  const sway = tail * 7;
  parts.push(tailUp > 0.5
    ? tailOf([[-18, 0, z + 2], [-25, sway * 0.2, z + 7], [-28, sway * 0.6, z + 16], [-25, sway, z + 24]])
    : tailOf([[-18, 0, z + 1], [-27, sway * 0.4, z - 1], [-36, sway, z + 1], [-42, sway * 1.5, z + 5]]));
  parts.push(...catHead([19 + crouch * 5, 0, z + 11.5 - crouch * 6.5 + headUp], pose, crouch));
  return parts;
}

/** In the air: on its way up with the front paws ahead, or coming down on them. */
export function jumpingCat(up: boolean): Part[] {
  const pose: CatPose = up
    ? { legs: [[11, 11], [12, 9], [-10, 3], [-9, 5]], tailUp: 0, tail: 0.3, headUp: 1, bob: 1 }
    : { legs: [[8, 0], [9, 2], [-3, 9], [-2, 8]], tail: 0.4, headUp: 2, bob: 1 };
  // Around a point 15 above the floor
  const tilt = up ? 0.42 : -0.3;
  return placed(cat(pose), { tilt, at: [15 * sin(tilt), 0, 15 * (1 - cos(tilt))] });
}

/** On its bottom, with the tail around its paws. */
export function sittingCat(pose: CatPose = {}): Part[] {
  const body = clay(8, ball([-6, 0, 10], [11.5, 11, 10]), ball([1, 0, 18], [8.4, 8.2, 11]), ball([3, 0, 25], [6, 6.4, 6]));
  const parts = [part(body, (x, y, z) => (x > 4.5 && Math.abs(y) < 5.5 ? CREAM : stripes(2)(x, y, z)))];
  for (const y of [-4, 4]) {
    parts.push(part(clay(2, limb([6, y, 16], [9.6, y, 3], 3.7, 3), ball([11, y, 2.7], [4.2, 3.3, 2.8])), (_x, _y, z) => (z < 6.5 ? CREAM : GINGER)));
    parts.push(part(ball([1, y * 2.5, 5], [9, 4.6, 5]), GINGER));
  }
  // Its tip gets up and goes to the side.
  const sway = (pose.tail ?? 0) * 6;
  parts.push(tailOf([[-15, 3, 4], [-13, 13, 3.6], [-3, 17.5 + sway * 0.45, 3.4 + sway * 0.12], [8 - sway * 0.35, 14.5 + sway, 3.4 + sway * 1.25]]));
  parts.push(...catHead([6, 0, 36.5 + (pose.headUp ?? 0)], pose));
  return parts;
}

/** Rolled up. `breath` goes from 0 to 1. */
export function sleepingCat(breath: number): Part[] {
  const h = 8 + breath * 0.9;
  const solids: Solid[] = [];
  for (let i = 0; i < 7; i++) {
    const a = 0.9 + i * 0.62;
    solids.push(ball([cos(a) * 10.5, sin(a) * 10.5, h], [9, 9, i === 3 || i === 4 ? h + 1.6 : h]));
  }
  const parts = [part(clay(7, ...solids), (x, y, z) => {
    const a = atan2(y, x);
    return z > 8 && sin(a * 9 + 1) > 0.35 ? STRIPE : GINGER;
  })];
  const tail: Vec[] = [];
  for (let i = 0; i < 6; i++) { const a = -0.75 - i * 0.33 + 6.28; tail.push([cos(a) * 17.5, sin(a) * 17.5, 5.4]); }
  parts.push(part(clay(2, ...tail.slice(1).map((p, i) => limb(tail[i], p, 3.6))), (x, y) => (sin(atan2(y, x) * 14) > 0.4 ? STRIPE : GINGER)));
  parts.push(...placed(catHead([13, 5, 12.5 + breath * 0.5], { eyes: "closed" }), { turn: 0.12 }));
  return parts;
}

/** Long, limp and offended, held under its front legs. */
export function hangingCat([x, y, z]: Vec, swing: number): Part[] {
  const at = (ax: number, ay: number, az: number): Vec => [x + ax, y + ay + swing * (-az / 40) * 5, z + az];
  const body = clay(8, ball(at(0, 0, 0), [7.5, 8, 9]), ball(at(0, 0, -14), [7.5, 8, 12]), ball(at(-1, 0, -27), [8.5, 9.4, 9]));
  const parts = [part(body, (px, py, pz) => (px > x + 3.5 && Math.abs(py - y) < 6 ? CREAM : sin(pz * 0.75) > 0.5 ? STRIPE : GINGER))];
  for (const side of [-1, 1]) {
    parts.push(part(limb(at(2, side * 6, 3), at(11, side * 8.5, 6), 3.3), (px) => (px > x + 8 ? CREAM : GINGER)));
    parts.push(part(limb(at(0, side * 5.5, -31), at(5, side * 6, -41), 3.9, 3.2), (_x, _y, pz) => (pz < z - 38 ? CREAM : GINGER)));
  }
  parts.push(tailOf([at(-7, 0, -31), at(-10, swing * 3, -39), at(-8, swing * 6, -48)]));
  parts.push(...catHead(at(3, 0, 15), { eyes: "wide" }));
  return parts;
}

// --- The guard ---

const NAVY: Color = [52, 74, 128];
const DARK: Color = [30, 36, 62];
const BRASS: Color = [246, 196, 82];
const SKIN: Color = [246, 190, 156];
const HAIR: Color = [214, 214, 222];

export type GuardPose = Readonly<{
  legs?: readonly [number, number];
  bob?: number;
  /** Turns his lamp hand a little. */
  swing?: number;
  carries?: boolean;
  /** One hand at his cap: there was something, or was there? */
  puzzled?: boolean;
  brows?: number;
}>;

export function guard({ legs = [0, 0], bob = 0, swing = 0, carries = false, puzzled = false, brows = 0 }: GuardPose = {}): Part[] {
  const parts: Part[] = [];
  [-1, 1].forEach((side, i) => {
    const ahead = legs[i];
    const up = Math.max(0, ahead) * 0.18;
    const foot: Vec = [ahead, side * 9.5, 4 + up];
    parts.push(part(limb([0, side * 9, 30 + bob], [foot[0] - 1, foot[1], foot[2] + 4], 8.4, 6.6), DARK));
    parts.push(part(ball([foot[0] + 3.5, foot[1], foot[2]], [10, 6.4, 4.8]), [26, 22, 28], { shine: 0.35 }));
  });
  const b = (x: number, y: number, z: number): Vec => [x, y, z + bob];
  const coat = clay(10, ball(b(0, 0, 44), [21, 23.5, 21]), ball(b(-1, 0, 58), [17, 21, 14]));
  parts.push(part(coat, (x, y, z) => {
    const h = z - bob;
    if (Math.abs(h - 38) < 3) return Math.abs(y) < 4.5 && x > 10 ? BRASS : [32, 28, 36];
    if (Math.abs(y) < 0.8 && x > 5) return DARK;
    return NAVY;
  }));
  for (const h of [47, 55, 62]) parts.push(part(ball(b(h > 60 ? 15.4 : 20.2 - (h - 47) * 0.22, 4.6, h), 1.9), BRASS, { shine: 0.8 }));
  parts.push(part(ball(b(14.5, -10.5, 57), [2, 4, 4.6]), BRASS, { shine: 0.8 }));
  // Head, with a nose and a moustache that can be seen from far above.
  parts.push(part(ball(b(2, 0, 78), [14.5, 15, 13.6]), (x, y, z) => (z - bob < 79 && x < 2 && Math.abs(y) > 6 ? HAIR : SKIN)));
  parts.push(part(ball(b(17.5, 0, 77.5), [4.6, 4.4, 4.2]), [240, 146, 122]));
  parts.push(part(clay(3, ...[-1, 1].flatMap((s) => [ball(b(15.4, s * 4.4, 72.6), [4.2, 5.4, 3.2]), ball(b(13, s * 10.2, 74), [3, 4, 2.2])])), HAIR));
  for (const s of [-1, 1]) {
    parts.push(part(ball(b(14.6, s * 5.8, 82), [1.8, 2.1, 2.7]), [24, 22, 32]));
    parts.push(part(limb(b(15, s * 3.4, 86 + brows * (s > 0 ? 1.2 : 0.2)), b(12.6, s * 9.4, 86 + brows), 1.5), HAIR));
    parts.push(part(ball(b(0, s * 15, 78), [3.4, 2.4, 4]), SKIN));
  }
  parts.push(part(clay(2, lathe(b(0.5, 0, 87), [[0, 15.4], [5, 15.8]]), ball(b(-0.5, 0, 97), [18.4, 18.8, 5.6])), (_x, _y, z) => (z - bob < 92.5 ? DARK : NAVY)));
  parts.push(part(both(ball(b(12, 0, 88), [11.5, 13.5, 2.6]), box(b(20, 0, 88), [13, 20, 10], 0)), [22, 22, 32], { shine: 0.6 }));
  parts.push(part(ball(b(16.4, 0, 94), [2.4, 3.6, 3.6]), BRASS, { shine: 0.8 }));

  const sleeve = (from: Vec, elbow: Vec, hand: Vec): void => {
    parts.push(part(clay(3, limb(from, elbow, 7.2, 6.2), limb(elbow, hand, 6.2, 5.2)), NAVY));
    parts.push(part(ball(hand, 5.4), SKIN));
  };
  if (carries) {
    for (const s of [-1, 1]) sleeve(b(2, s * 20, 60), b(14, s * 21, 54), b(28, s * 9, 58));
    return parts;
  }
  if (puzzled) sleeve(b(0, -20.5, 61), b(8, -32, 72), b(5, -19, 91));
  else sleeve(b(0, -20.5, 60), b(-2 - swing * 6, -26, 47), b(3 - swing * 10, -26, 35));
  sleeve(b(0, 20.5, 60), b(10, 26, 50), b(24, 20, 49 + swing));
  parts.push(...lantern(b(26.5, 20, 33 + swing)));
  return parts;
}

function lantern([x, y, z]: Vec): Part[] {
  const brass = { shine: 0.6 };
  return [
    part(limb([x, y, z + 9], [x, y, z + 15], 1.2), [70, 56, 50]),
    part(lathe([x, y, z + 6], [[0, 6.4], [3.4, 3]]), BRASS, brass),
    part(lathe([x, y, z - 6], [[0, 4.6], [6, 5.6], [12, 4.6]]), [255, 236, 160], { glow: 1 }),
    part(lathe([x, y, z - 8.5], [[0, 6.6], [2.6, 6.2]]), BRASS, brass),
  ];
}

// --- The dog ---

const BROWN: Color = [178, 116, 66];
const COCOA: Color = [104, 62, 40];
const SNOW: Color = [250, 240, 224];

export type DogPose = Readonly<{
  /** As those of the cat. */
  legs?: CatPose["legs"];
  tail?: number;
  /** Body and head lower in front, as dogs do when they stretch, and when they want to play. */
  bow?: number;
  mouth?: boolean;
  eyes?: "open" | "closed";
  headUp?: number;
  bob?: number;
}>;

/** Long ears, a white nose, and eyebrows that are always sorry. The founder of the museum had the same. */
export function dogHead([x, y, z]: Vec, { mouth = false, eyes = "open" }: DogPose, swing = 0): Part[] {
  const at = (ax: number, ay: number, az: number): Vec => [x + ax, y + ay, z + az];
  const skull = clay(6, ball(at(0, 0, 0), [12.5, 12, 11.4]), ball(at(12, 0, -4), [9.5, 8, 7]));
  const parts = [part(skull, (px, py, pz) => {
    const [u, v, h] = [px - x, py - y, pz - z];
    return u > 9.5 || (Math.abs(v) < 2.6 && h > -2 && u > 0) ? SNOW : BROWN;
  })];
  for (const side of [-1, 1]) {
    parts.push(part(clay(3, limb(at(-2, side * 10, 6), at(-1, side * 15, -3), 4, 5), limb(at(-1, side * 15, -3), at(1 + swing * 3, side * (15.5 + Math.abs(swing) * 3), -13), 5, 5.6)), COCOA));
    const eye = at(9.4, side * 6, 3.4);
    if (eyes === "closed") parts.push(part(limb([eye[0] + 0.6, eye[1] - 2.4, eye[2] - 0.6], [eye[0] + 0.6, eye[1] + 2.4, eye[2] - 0.6], 0.8), [60, 34, 26]));
    else parts.push(part(ball(eye, [2.6, 2.8, 3.2]), (_px, py, pz) => (square(py - eye[1] - 0.8) + square(pz - eye[2] - 1.1) < 0.9 ? [255, 255, 255] : [32, 22, 26]), { glow: 0.2 }));
    parts.push(part(limb(at(9.4, side * 3.4, 9), at(7.6, side * 8.4, 7.6), 1.3), COCOA));
  }
  parts.push(part(ball(at(21, 0, -1), [3.2, 4, 3]), [34, 26, 32], { shine: 0.8 }));
  if (mouth) parts.push(part(clay(2, ball(at(14, 0, -11), [6, 5.4, 3.4])), SNOW), part(ball(at(16, 0, -9), [5, 4.4, 2.4]), [150, 44, 56]), part(ball(at(19, 0, -10.4), [4.4, 3.2, 1.5]), [240, 128, 138]));
  return parts;
}

const patches: Paint = (x, y, z) => (z < 11 || (x > 9 && z < 21) ? SNOW : sin(x * 0.16 + 1.1) + 0.7 * sin(y * 0.24 + 0.4) > 0.75 ? COCOA : BROWN);
const dogTail = (points: readonly Vec[]): Part => part(clay(2, ...points.slice(1).map((p, i) => limb(points[i], p, 3.4 - i * 0.5, 2.9 - i * 0.5))), (_x, _y, z) => (z > points[points.length - 1][2] - 4 ? SNOW : BROWN));

/** On four short legs. */
export function dog(pose: DogPose = {}): Part[] {
  const { legs = [[0, 0], [0, 0], [0, 0], [0, 0]], tail = 0, bow = 0, bob = 0, headUp = 0 } = pose;
  const back = 19 + bob, front = 19 + bob - bow * 9;
  const parts = [part(clay(9, ball([11, 0, front], [13, 11.5, 11]), ball([-13, 0, back], [13, 11, 10.5]), ball([0, 0, (front + back) / 2 - 1], [15, 10.4, 9.6])), patches)];
  const places: Vec[] = [[15, -7, front - 3], [15, 7, front - 3], [-17, -7.4, back - 3], [-17, 7.4, back - 3]];
  places.forEach(([x, y, top], i) => {
    const [ahead, up] = legs[i];
    const foot: Vec = [x + ahead + (i < 2 ? 1 + bow * 12 : 0), y, 3.6 + up];
    parts.push(part(clay(3, limb([x, y, top], foot, 5.4, 4), ball([foot[0] + 2, foot[1], foot[2] - 0.4], [5.4, 4.4, 3.4])), SNOW));
  });
  parts.push(dogTail([[-24, 0, back + 4], [-30, tail * 4, back + 11], [-31, tail * 10, back + 20], [-28, tail * 13, back + 25]]));
  parts.push(...dogHead([25 + bow * 6, 0, front + 14 - bow * 4 + headUp], pose, tail * 0.6));
  return parts;
}

/** Flat on its side of the blanket, nose between the paws. */
export function sleepingDog(breath: number): Part[] {
  const h = 9.5 + breath * 1.2;
  const parts = [part(clay(9, ball([-12, 0, h], [14, 13, h]), ball([6, 1, h], [15, 12, h - 0.6])), patches)];
  for (const side of [-1, 1]) {
    parts.push(part(clay(3, limb([14, side * 8, 6], [30, side * 9, 3.6], 4.6, 3.8), ball([32, side * 9, 3.4], [5, 4.2, 3.3])), SNOW));
    parts.push(part(ball([-16, side * 11, 5.4], [9, 5, 5.4]), BROWN));
  }
  parts.push(dogTail([[-24, 3, 6], [-31, 9, 4], [-29, 18, 3.4], [-22, 22, 3.2]]));
  parts.push(...dogHead([22, 0, 13.5 + breath * 0.5], { eyes: "closed" }));
  return parts;
}

/** Its blanket: checked wool with a bone on it. */
export const blanket = (): Part[] => [
  part(box([0, 0, 1.6], [31, 27, 1.6], 1.2), (x, y) => {
    if (Math.abs(x) > 28.6 || Math.abs(y) > 24.6) return [232, 206, 150];
    const a = Math.floor((x + 100) / 9) % 2, b = Math.floor((y + 100) / 9) % 2;
    return a && b ? [40, 74, 98] : a || b ? [70, 112, 128] : [120, 160, 160];
  }),
];

// --- Things ---

const WHITE: Color = [240, 240, 246];
const BLUE: Color = [38, 74, 168];
/** White and blue, with a ring of flowers. */
const porcelain: Paint = (x, y, z) => {
  const a = atan2(y, x);
  if (Math.abs(z - 3.4) < 0.9 || Math.abs(z - 8) < 0.7 || Math.abs(z - 23.4) < 0.7 || Math.abs(z - 33.2) < 1) return BLUE;
  const petals = 6;
  const u = ((((a / (2 * Math.PI)) * petals) % 1) + 1) % 1 - 0.5, v = (z - 15.6) / 11.5;
  const far = Math.sqrt(square(u * 1.25) + v * v), angle = atan2(v, u * 1.25);
  if (far < 0.09) return [226, 170, 60];
  if (far < 0.24 + 0.15 * cos(angle * 5)) return BLUE;
  if (z > 25 && z < 31 && sin(a * 12) > 0.35) return [92, 128, 206];
  return WHITE;
};
export const vase = (): Part[] => [
  part(lathe([0, 0, 0], [[0, 5.6], [2, 6.2], [5, 6], [9, 9.6], [14, 12.4], [18, 12.2], [22, 9], [26, 5.2], [30, 5], [33, 7.4], [34, 7.6], [34, 6]]), porcelain, { shine: 0.9 }),
];

export function shards(): Part[] {
  const [whole] = vase();
  const parts: Part[] = [];
  const shell = without(whole.solid, lathe([0, 0, 2], [[0, 4], [3, 4.4], [7, 8], [12, 10.8], [16, 10.6], [20, 7.4], [24, 3.8], [40, 3.6]], 0.4));
  const cuts: [Vec, Vec, Vec, number, number][] = [
    [[0, 0, 3], [14, 14, 5], [0, 0, 0], 0, 0.3],
    [[10, 0, 14], [8, 9, 7], [18, -8, 0], 1.1, 1.5],
    [[-10, 0, 14], [8, 9, 7], [-19, 7, 0], 2.4, 1.5],
    [[0, 10, 14], [8, 8, 8], [6, 21, 0], 0.4, 1.4],
    [[0, -10, 18], [7, 8, 7], [-9, -19, 0], 3.6, -1.5],
    [[0, 0, 30], [9, 9, 5], [26, 13, 0], 0.7, 1.2],
    [[6, 6, 24], [5, 5, 4], [-26, -9, 0], 5, 0.6],
  ];
  for (const [middle, size, to, yaw, tip] of cuts) {
    const piece: Part = { ...whole, solid: both(shell, box(middle, size, 0)) };
    const low = Math.abs(sin(tip)) * size[1] * 0.35 + Math.abs(cos(tip)) * size[2] * 0.4 + 0.6;
    parts.push(...placed(placed([piece], { at: [-middle[0], -middle[1], -middle[2]] }), { tip, turn: yaw, at: [to[0], to[1], low] }));
  }
  return parts;
}

const MARBLE: Paint = (x, y, z) => mix([226, 220, 212], [176, 172, 180], Math.max(0, power(sin(x * 0.14 + z * 0.2 + 2.4 * sin(y * 0.11 + z * 0.07)), 8)));

/** Box of a thing in units, with its middle over 0, 0. */
type Size = readonly [w: number, d: number, h: number];
export const THINGS: Readonly<Record<string, (size: Size) => Part[]>> = {
  stand: ([w, d, h]) => [
    part(box([0, 0, 4], [w / 2, d / 2, 4], 1), MARBLE),
    part(box([0, 0, h / 2], [w / 2 - 4, d / 2 - 4, h / 2 - 2], 1.5), (x, y, z) => (Math.abs(z - h * 0.6) < 5 && (Math.abs(x) < 9 || Math.abs(y) < 9) ? BRASS : [150, 44, 56])),
    part(box([0, 0, h - 3], [w / 2, d / 2, 3], 1), MARBLE, { shine: 0.2 }),
  ],
  // An old stone from Egypt. The signs on it are all about cats.
  stone: ([w, d, h]) => [
    part(box([0, 0, 5], [w / 2, d / 2, 5], 1), [96, 78, 74]),
    part(box([0, 0, h / 2 + 4], [w / 2 - 4, d / 2 - 4, h / 2 - 4], 3), (x, y, z) => {
      const base = mix([222, 184, 124], [198, 156, 98], grain(Math.floor(x / 3), Math.floor((y + z) / 3)) * 0.7);
      const onFront = d / 2 - 4 - y < 1.2;
      const u = onFront ? x : -y, half = onFront ? w / 2 - 4 : d / 2 - 4;
      if (z > h - 2) return base;
      const cell = 15, i = Math.floor((u + half - 4) / cell), j = Math.floor((z - 14) / cell);
      if (u + half < 4 || half - u < 4 || z < 14 || z > h - 8) return z > h - 8 || z < 14 ? [70, 116, 150] : base;
      const a = ((u + half - 4) % cell) - cell / 2, b = ((z - 14) % cell) - cell / 2;
      return sign((i * 7 + j * 3 + (onFront ? 0 : 2)) % 5, a, b) ? [104, 58, 44] : base;
    }),
  ],
  bench: ([w, d, h]) => [
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sy) => part(limb([sx * (w / 2 - 7), sy * (d / 2 - 5), h - 6], [sx * (w / 2 - 5), sy * (d / 2 - 4), 1.5], 2.6, 1.8), [104, 62, 38]))),
    part(box([0, 0, h - 8], [w / 2 - 1, d / 2 - 1, 2], 1), [128, 78, 46]),
    ...[-1, 0, 1].map((i) => part(box([(i * w) / 3, 0, h - 3.4], [w / 6, d / 2, 3.6], 3), [186, 52, 66])),
  ],
  // Round, for people who look at one picture for an hour. And for cats.
  stool: ([w, , h]) => [
    ...[0, 1, 2, 3].map((i): Part => {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      return part(limb([cos(a) * w * 0.3, sin(a) * w * 0.3, h - 5], [cos(a) * w * 0.4, sin(a) * w * 0.4, 1.5], 2.2, 1.7), [104, 62, 38]);
    }),
    part(lathe([0, 0, h - 9], [[0, w * 0.42], [3, w * 0.44]]), BRASS, { shine: 0.6 }),
    part(clay(3, lathe([0, 0, h - 6], [[0, w * 0.44], [3.4, w * 0.46], [5.4, w * 0.4]]), ball([0, 0, h - 1.6], [w * 0.3, w * 0.3, 1.8])), (x, y) => (Math.sqrt(x * x + y * y) < 2.2 ? BRASS : [186, 52, 66])),
  ],
  // A showcase: glass between brass, with treasures that a cat would keep.
  case: ([w, d, h]) => {
    const [a, b] = [w / 2 - 2.5, d / 2 - 2.5];
    const floor = 27;
    return [
      part(box([0, 0, 3], [w / 2, d / 2, 3], 1), [62, 38, 32]),
      part(box([0, 0, floor / 2 + 1], [w / 2 - 2, d / 2 - 2, floor / 2 - 1], 1.5), (x, y, z) => {
        const u = d / 2 - y < 3.5 ? x : y, half = d / 2 - y < 3.5 ? w / 2 - 2 : d / 2 - 2;
        return z > 8 && z < floor - 4 && half - Math.abs(u) > 4 && Math.abs(u) > 1.6 ? [128, 78, 52] : [92, 54, 40];
      }),
      part(box([0, 0, floor], [w / 2 - 3, d / 2 - 3, 1.2], 0.5), [34, 104, 92]),
      ...[-1, 1].flatMap((sx) => [-1, 1].map((sy) => part(box([sx * a, sy * b, (floor + h) / 2], [1.5, 1.5, (h - floor) / 2], 0.5), BRASS, { shine: 0.6 }))),
      // The far panes, a little brighter than what is behind them, and the pane on top.
      part(box([0, -b, (floor + h) / 2], [a, 0.6, (h - floor) / 2], 0), [58, 92, 112]),
      part(box([-a, 0, (floor + h) / 2], [0.6, b, (h - floor) / 2], 0), [50, 82, 104]),
      part(box([0, 0, h - 2.2], [w / 2, d / 2, 2.2], 1), (x, y) => (Math.abs(x) > w / 2 - 4 || Math.abs(y) > d / 2 - 4 ? BRASS : Math.abs(((x - y) % 34 + 34) % 34 - 12) < 3.4 ? [216, 238, 244] : [150, 194, 208]), { shine: 0.5 }),
      // A golden fish, a ball of wool, and a mouse of clockwork.
      part(clay(2, ball([-w * 0.24, 0, floor + 15], [9.5, 3, 6]), limb([-w * 0.24 - 8, 0, floor + 15], [-w * 0.24 - 14, 0, floor + 20], 1.4, 2.2), limb([-w * 0.24 - 8, 0, floor + 15], [-w * 0.24 - 14, 0, floor + 10], 1.4, 2.2)), [250, 204, 92], { shine: 0.8, glow: 0.12 }),
      part(limb([-w * 0.24, 0, floor], [-w * 0.24, 0, floor + 11], 1.3), [70, 44, 36]),
      part(ball([w * 0.08, 2, floor + 9], 8.2), (x, y, z) => (sin(z * 1.5 + x * 0.8) > 0.5 || sin(y * 1.6 - z * 0.7) > 0.8 ? [150, 60, 130] : [212, 104, 178])),
      part(clay(2, ball([w * 0.32, 2, floor + 5], [7, 4.4, 4.4]), ball([w * 0.32 + 5, 2, floor + 4.6], [4, 2.8, 2.8])), [176, 180, 196], { shine: 0.5 }),
      ...[-2.4, 2.4].map((side) => part(ball([w * 0.32 + 3, 2 + side, floor + 9], [1, 2.4, 2.4]), [214, 150, 156])),
      // Light on the near panes.
      ...[[-0.3, 0.12], [-0.22, 0.2]].map(([from, to]) => part(limb([w * from, d / 2 - 1.4, floor + 4], [w * to, d / 2 - 1.4, h - 7], 0.35), [214, 236, 246], { glow: 0.5 })),
    ];
  },
  // Green glass over a brass foot, with a cord for whoever has a hand or a paw.
  lamp: (size) => lamp(size, true),
  "lamp-off": (size) => lamp(size, false),
  // Dark wood, three boards, and things from everywhere. Its front is the long side.
  shelf: ([w, d, h]) => {
    const long = Math.max(w, d), deep = Math.min(w, d);
    const columns = Math.max(1, Math.round(long / 52)), rows = 3;
    const foot = 9, head = 9, wall = 4.5;
    const wide = (long - 2 - wall) / columns, high = (h - foot - head) / rows;
    const openings: Vec[] = [];
    for (let i = 0; i < columns; i++) for (let j = 0; j < rows; j++) openings.push([-long / 2 + 1 + wall / 2 + (i + 0.5) * wide, deep / 2, foot + (j + 0.5) * high]);
    const half: Vec = [(wide - wall) / 2, deep * 0.62, (high - 3.6) / 2];
    const body = box([0, 0, h / 2], [long / 2 - 1, deep / 2 - 1, h / 2 - 0.5], 1);
    const holes = openings.map((middle) => box(middle, half, 0));
    const cabinet: Solid = { ...body, d: (x, y, z) => { let hole = Infinity; for (const { d: at } of holes) hole = Math.min(hole, at(x, y, z)); return Math.max(body.d(x, y, z), -hole); } };
    const parts: Part[] = [
      part(cabinet, (x, y, z) => {
        const inside = y < deep / 2 - 3 && openings.some(([ox, , oz]) => Math.abs(x - ox) < half[0] + 0.6 && Math.abs(z - oz) < half[2] + 0.6);
        if (inside) return [66, 74, 84];
        const vein = 0.93 + 0.07 * sin(z * 0.5 + 3 * sin(x * 0.09 + y * 0.12));
        const panel = x > long / 2 - 2.5 && Math.abs(y) < deep / 2 - 7 && z > 14 && z < h - 16 && Math.abs(z - h / 2) > 3;
        return panel ? [98 * vein, 58 * vein, 42 * vein] : [128 * vein, 78 * vein, 52 * vein];
      }),
      part(box([0, 0, 3.5], [long / 2, deep / 2, 3.5], 1), [74, 44, 36]),
      part(box([0, 0, h - 3], [long / 2, deep / 2, 3], 1.2), (_x, _y, z) => (z > h - 1.5 ? [168, 108, 70] : [150, 96, 62])),
      part(box([0, 0, h - 8], [long / 2 - 0.4, deep / 2 - 0.4, 1], 0.4), BRASS, { shine: 0.5 }),
    ];
    openings.forEach(([x, , z], i) => {
      const y = deep / 2 - 11, low = z - half[2];
      const what = (i * 5 + (i >> 2)) % 6;
      const at = (dx: number, dz: number): Vec => [x + dx, y, low + dz];
      if (what === 0) parts.push(part(lathe(at(-6, 0), [[0, 5], [6, 9], [13, 8], [18, 4], [22, 5.4]]), (_x, _y, pz) => (Math.abs(pz - low - 9) < 2 ? [40, 34, 48] : [206, 112, 66])), part(lathe(at(11, 0), [[0, 3.6], [5, 5.6], [10, 3.4], [13, 4]]), [92, 146, 150], { shine: 0.5 }));
      else if (what === 1) for (let k = 0; k < 6; k++) parts.push(part(box([x - 14 + k * 5.2, y, low + 9 + (k * 3) % 4], [2.3, 7, 9 + (k * 3) % 4], 0.6), ([[176, 58, 62], [60, 104, 128], [214, 176, 96], [84, 122, 84], [122, 76, 130], [196, 108, 62]] as const)[(k + i) % 6]));
      else if (what === 2) parts.push(part(ball(at(0, 15), 9.6), (px, py, pz) => (sin(px * 0.55 + sin(pz * 0.5) * 1.6 + py * 0.2) > 0.25 ? [112, 156, 92] : [82, 138, 184]), { shine: 0.4 }), part(lathe(at(0, 0), [[0, 6], [2, 5], [4, 1.6], [6, 2]]), BRASS));
      else if (what === 3) parts.push(part(clay(3, ball(at(0, 7), [6, 6, 8]), ball(at(0, 17), [4.6, 5, 4.4]), limb(at(-3, 20), at(-3.6, 24), 1.6, 0.6), limb(at(3, 20), at(3.6, 24), 1.6, 0.6)), [44, 40, 56], { shine: 0.8 }), part(lathe(at(0, 16), [[0, 0.1], [1, 0.1]]), BRASS));
      else if (what === 4) parts.push(part(ball(at(-2, 11), [9, 5, 10.5]), (px, _y, pz) => { const u = Math.abs(px - x + 2), v = pz - low; return square(u - 3.6) + square(v - 13) < 4 || (u < 3.4 && Math.abs(v - 6) < 1.5) ? [40, 28, 30] : v > 17 ? [70, 128, 124] : [222, 168, 92]; }));
      else parts.push(part(box(at(-5, 5), [8, 6, 5], 1), [112, 66, 46]), part(box(at(-5, 9), [8.4, 6.4, 1.6], 0.8), BRASS, { shine: 0.5 }), part(lathe(at(11, 0), [[0, 4], [2, 1.4], [9, 1.4], [11, 5], [17, 6]]), [232, 196, 104], { shine: 0.8 }));
    });
    return w >= d ? parts : placed(parts, { turn: -Math.PI / 2 });
  },
  plant: ([w, , h]) => {
    const parts = [
      part(lathe([0, 0, 0], [[0, w * 0.3], [18, w * 0.42], [22, w * 0.46], [25, w * 0.46], [25, w * 0.38]]), (_x, _y, z) => (z > 20 ? [214, 122, 78] : Math.abs(z - 11) < 2.5 ? [244, 214, 160] : [196, 100, 62])),
      part(ball([0, 0, 24], [w * 0.38, w * 0.38, 3]), [70, 48, 40]),
      part(clay(2, limb([0, 0, 22], [2, 1, 44], 3.4, 2.6), limb([2, 1, 44], [0, 0, 62], 2.6, 2)), [128, 92, 60]),
    ];
    for (let i = 0; i < 16; i++) {
      const a = i * 2.4, up = 1 - i / 18;
      const reach = 11 + (1 - up) * 9 + (i % 3) * 1.5;
      const [c, s] = [cos(a), sin(a)];
      const high = 58 + up * (h - 60);
      const bend: Vec = [c * reach * 0.7, s * reach * 0.7, high], tip: Vec = [c * reach * 1.65, s * reach * 1.65, high - 9 - (1 - up) * 8];
      parts.push(part(clay(2, limb([0, 0, 60], bend, 1.2, 2.5), limb(bend, tip, 2.5, 0.4)), i % 3 === 0 ? [104, 178, 98] : i % 3 === 1 ? [74, 150, 92] : [52, 120, 84]));
    }
    return parts;
  },
};

/** Little signs in a square of 15: a cat, an eye, a fish, water, the sun. */
function sign(which: number, a: number, b: number): boolean {
  switch (which) {
    case 0: return square((a + 1) / 3) + square((b + 2.4) / 3.4) < 1 || square(a - 1.4) + square(b - 2.6) < 4.6 || (Math.abs(a - 1.4) > 0.8 && Math.abs(a - 1.4) < 2 && b > 2.6 && b < 6) || (Math.abs(a + 4.4) < 0.8 && b < 1 && b > -5);
    case 1: return Math.abs(square(a / 6) + square(b / 3) - 0.8) < 0.3 || a * a + b * b < 2.6 || (Math.abs(b + 4.2 + a * 0.3) < 0.7 && a > -1);
    case 2: return square((a - 0.8) / 4.2) + square(b / 2.4) < 1 || (a < -2.6 && a > -6 && Math.abs(b) < (-a - 2) * 0.8);
    case 3: return [-3, 0, 3].some((r) => Math.abs(b - r - sin(a * 1.3) * 0.9) < 0.75) && Math.abs(a) < 5.6;
    default: { const f = Math.sqrt(a * a + b * b); return f < 2.6 || (f > 3.8 && f < 6 && cos(atan2(b, a) * 8) > 0.45); }
  }
}

function lamp([w, , h]: Size, on: boolean): Part[] {
  const wide = w * 0.62;
  return [
    part(lathe([0, 0, 0], [[0, w * 0.5], [2.5, w * 0.48], [5, w * 0.2], [7, 2]]), BRASS, { shine: 0.7 }),
    part(limb([0, 0, 5], [0, 0, h - 12], 1.7), BRASS, { shine: 0.7 }),
    part(ball([0, 0, h - 40], 3), BRASS, { shine: 0.7 }),
    part(lathe([0, 0, h - 24], [[0, wide + 2], [2, wide + 1.6], [13, wide * 0.55], [17, wide * 0.34], [19, 2]]), (_x, _y, z) =>
      (z < h - 21.6 ? (on ? [255, 244, 190] : [206, 196, 150]) : on ? mix([120, 214, 150], [70, 176, 120], (z - h + 22) / 18) : mix([34, 84, 66], [24, 62, 52], (z - h + 22) / 18)), on ? { glow: 0.9 } : { shine: 0.5 }),
    part(ball([0, 0, h - 4], 2.4), BRASS, { shine: 0.7 }),
    part(limb([5, 7, h - 23], [5, 7, h - 42], 0.7), [226, 206, 150]),
    part(ball([5, 7, h - 44], 2.4), [204, 44, 72]),
  ];
}

const VELVET: Color = [204, 44, 72];
/** Where the cat lives. */
export const cushion = (): Part[] => [
  part(clay(4, box([0, 0, 5], [22, 22, 4.4], 4.4)), (x, y) => (Math.abs(Math.abs(x) - 13) < 1 || Math.abs(Math.abs(y) - 13) < 1 ? BRASS : VELVET)),
  ...[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([x, y]) => part(clay(1, ball([x * 21.5, y * 21.5, 5], 2.8), limb([x * 22, y * 22, 5], [x * 26, y * 26, 2], 1.6, 2.6)), BRASS)),
];
