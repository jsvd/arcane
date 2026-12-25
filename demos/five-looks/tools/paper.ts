/**
 * Cuts everything of the look "Paper" out of colored sheets: assets/paper.png, and looks/paper-frames.ts,
 * which says where on it each piece is, and its shadow.
 *
 *   node demos/five-looks/tools/paper.ts        a few seconds
 *
 * A piece is polygons on top of each other. Each of them gets a bright edge where the light falls on the cut, and a small
 * shadow on the one below. The grain of the paper comes later, from a shader.
 */
import { writeFileSync } from "node:fs";
import { encodePng } from "../../../runtime/assets/png.mjs";
import type { Picture } from "./sculpt.ts";
import { pngOf, sheetOf } from "./sheet.ts";

type Color = readonly [number, number, number];
type Ring = readonly (readonly [number, number])[];
/** Rings inside of others are holes. */
type Sheet = Readonly<{ rings: readonly Ring[]; color: Color; /** Lies flat on the one below, as if printed. */ printed?: boolean }>;
type Piece = Readonly<{ sheets: readonly Sheet[]; /** White paper that sticks out all around. */ rim?: number; res?: number }>;

const hex = (text: string): Color => [0, 2, 4].map((i) => parseInt(text.slice(i, i + 2), 16)) as unknown as Color;
const points = (text: string): Ring => text.trim().split(/\s+/).map((pair) => { const [x, y] = pair.split(",").map(Number); return [x, y] as const; });
/** Straight cuts. `|` begins a hole. */
const cut = (text: string, color: string, printed = false): Sheet => ({ rings: text.split("|").map(points), color: hex(color), printed });
/** One cut that goes round, a little angular, as scissors do it. */
function curved(ring: Ring, steps = 5): Ring {
  const n = ring.length;
  return ring.flatMap((b, i) => {
    const a = ring[(i + n - 1) % n], c = ring[(i + 1) % n], d = ring[(i + 2) % n];
    return Array.from({ length: steps }, (_, k) => {
      const t = k / steps;
      const at = (j: 0 | 1): number => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t);
      return [at(0), at(1)] as const;
    });
  });
}
const curve = (text: string, color: string, printed = false): Sheet => ({ rings: text.split("|").map((part) => curved(points(part))), color: hex(color), printed });
const disc = (x: number, y: number, r: number, color: string, printed = false, n = 16, ry = r): Sheet => ({ rings: [Array.from({ length: n }, (_, i) => [x + Math.cos((i / n) * 6.2832) * r, y + Math.sin((i / n) * 6.2832) * ry] as const)], color: hex(color), printed });
const star = (x: number, y: number, n: number, outer: number, inner: number, color: string, turn = -Math.PI / 2): Sheet => ({ rings: [Array.from({ length: n * 2 }, (_, i) => { const r = i % 2 ? inner : outer, a = turn + (i / (n * 2)) * 6.2832; return [x + Math.cos(a) * r, y + Math.sin(a) * r] as const; })], color: hex(color) });

// --- The pieces. The foot of each is at 0, 0, and y goes down ---

const CREAM = "fff4dc", BLACK = "2a2233", RED = "e0463e", GOLD = "f4b731", PINK = "f08a86", BROWN = "8a5238";
const zigzag = (left: number, right: number, y: number, teeth: number, deep: number): string => Array.from({ length: teeth * 2 + 1 }, (_, i) => `${(right + ((left - right) * i) / (teeth * 2)).toFixed(1)},${i % 2 ? y - deep : y}`).join(" ");
const fir = (lean: number, wide: number): Piece => ({
  sheets: [
    cut("-4,0 -3.4,-13 3.4,-13 4.4,0", "6b4236"),
    cut(`${lean},-46 ${zigzag(-25 * wide, 25 * wide, -9, 6, 4.5)}`, "0f4a52"), cut(`${lean * 1.2},-60 ${zigzag(-20.5 * wide, 21 * wide, -25, 5, 4.5)}`, "186068"), cut(`${lean * 1.4},-72 ${zigzag(-15 * wide, 15.5 * wide, -42, 4, 4)}`, "23797c"),
  ],
});
const strip = (seed: number): Piece => {
  const top = Array.from({ length: 24 }, (_, i) => [-225 + (i * 450) / 23, Math.sin(i * 0.9 + seed * 2) * 1.8 + Math.sin(i * 0.37 + seed) * 1.6 - 1] as const);
  const line = top.flatMap((b, i) => { const c = top[Math.min(23, i + 1)]; return [b, [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2 - 0.4] as const]; });
  return { sheets: [{ rings: [[...line, [225, 78], [-225, 78]]], color: [255, 255, 255] }], res: 2 };
};
const wave = (color: string, light: string): Piece => {
  const crest = (dy: number): Ring => [...Array.from({ length: 81 }, (_, i) => { const x = -120 + i * 3, k = ((x + 1200) % 24) / 24; return [x, dy - Math.abs(Math.sin(k * Math.PI)) ** 0.7 * 6] as const; }), [120, 46] as const, [-120, 46] as const];
  return { sheets: [{ rings: [crest(0)], color: hex(light) }, { rings: [crest(4)], color: hex(color) }] };
};
const FOLD = ["8e1f2f", "b22c38", "cf3b41", "a82836"];

const PIECES: Record<string, Piece> = {
  // A hare in a yellow coat
  "hero.leg": { rim: 1.5, sheets: [curve("-3.5,-11 3.5,-11 4.5,-3 10,-2 10,0.5 -3,0.5", "4d6a9a")] },
  "hero.body": { rim: 1.7, sheets: [curve("-8,-31 0,-35 8,-31 12,-17 16,-6 0,-4.5 -16,-6 -12,-17", GOLD), cut("1.5,-32 3.5,-32 6.5,-5.5 4.5,-5.2", "d99518", true), disc(8, -14, 1.4, BLACK, true, 8), disc(7, -20, 1.4, BLACK, true, 8), curve("-9,-33 0,-31 9,-33 9,-28 0,-26 -9,-28", RED)] },
  "hero.tail": { rim: 1.5, sheets: [disc(-14, -11, 5, CREAM, false, 10)] },
  "hero.arm": { rim: 1.5, sheets: [curve("-4,-3 3,-4 7,6 12,10 9,15 2,11 -3,5", "e39f1f"), disc(10.5, 12.5, 3.6, CREAM, false, 9)] },
  "hero.head": { rim: 1.7, sheets: [curve("-3,-12 -11,-24 -12,-36 -6,-38 0,-28 3,-14", CREAM), curve("-4,-15 -9,-25 -9.5,-33 -6.5,-34 -2,-26 0,-15", PINK, true), curve("1,-13 -1,-28 3,-40 8,-39 9,-27 6,-13", CREAM), curve("2.6,-15 1.8,-27 4.4,-36 6.6,-35.5 7,-27 5,-15", PINK, true), curve("-8,-3 -9,-11 -2,-17 7,-16 13,-10 17,-5 14,1 4,3 -4,2", CREAM), disc(8.4, -7.6, 1.9, BLACK, true, 10), disc(5.4, -2.6, 2.6, "f7b9ac", true, 9), curve("15,-6.5 18.5,-5.6 16.8,-3", PINK, true)] },
  // A wolf
  "hunter.leg": { rim: 1.5, sheets: [curve("-5,-20 5,-20 4,-10 5,-3 10,-2.4 10,0.5 -2,0.5 -3,-9", "4b3f63")] },
  "hunter.tail": { rim: 1.5, sheets: [curve("2,-4 -9,-9 -21,-6 -29,4 -22,3 -26,9 -15,5 -9,7 2,4", "5d4f79"), curve("-21,-5 -29,4 -22,3 -26,9 -17,5", CREAM, true)] },
  "hunter.body": { rim: 1.7, sheets: [curve("-27,-29 -12,-35 6,-36 15,-28 13,-16 -4,-14 -22,-15 -30,-21", "5d4f79"), cut("-20,-33 -16,-38 -13,-34 -8,-40 -5,-35 1,-41 4,-35", "4b3f63"), curve("-2,-33 10,-36 17,-26 12,-13 2,-16", "7f6f9f")] },
  "hunter.head": { rim: 1.7, sheets: [cut("-7,-10 -9,-25 1,-13", "4b3f63"), curve("-8,-2 -9,-11 0,-16 11,-12 26,-6 28,-1 14,1 0,3", "5d4f79"), cut("0,-13 2,-27 9,-12", "5d4f79"), cut("2.4,-15 3,-22 6.4,-13.4", PINK, true), cut("5,-8 13,-6.6 7,-4.4", GOLD, true), disc(9.4, -6.5, 1.3, BLACK, true, 8), curve("23,-7.4 29,-5 27.5,-1.6 23.6,-3", BLACK, true), cut("11,0.6 13,5.6 15,0.4 17.4,5 19.4,0 21.6,4.4 23.6,-0.6", CREAM, true)] },
  "hunter.jaw": { rim: 1.5, sheets: [curve("-5,-3 8,-1 22,-1 21,3 8,6 -3,5", "4b3f63"), cut("9,0 11,-4.6 13,-0.4 15.4,-4.4 17.4,-0.4 19,-3.6 20.4,0", CREAM, true), curve("-2,-1 8,-1.4 14,0.6 8,2.4 -1,2", RED, true)] },
  // An owl on a stump
  "shooter.stump": { rim: 1.5, sheets: [curve("-15,1 -11,-7 -11,-16 11,-16 11,-7 16,1", BROWN), disc(0, -16, 11.4, "d9a066", false, 14, 3.6), disc(0, -16, 6, "b97a45", true, 12, 1.8), cut("-7,-12 -5.6,-12 -6,-3 -7.4,-3", "6b3f2c", true), cut("4,-11 5.4,-11 5.8,-4 4.4,-4", "6b3f2c", true)] },
  "shooter.body": { rim: 1.7, sheets: [curve("-11,-1 -14,-18 -12,-30 0,-34 12,-30 14,-18 11,-1 0,2", "d8622c"), curve("-8,-1 -9.4,-13 0,-18 9.4,-13 8,-1 0,0.6", CREAM), ...[[-4, -9], [4, -9], [0, -5], [-4.6, -2.4], [4.6, -2.4]].map(([x, y]) => cut(`${x - 2.6},${y - 2} ${x + 2.6},${y - 2} ${x},${y + 1.4}`, "e79a5e", true)), cut("-6,1 -4,-1 -2,1 -3,4 -5,4", GOLD), cut("2,1 4,-1 6,1 5,4 3,4", GOLD)] },
  "shooter.wing": { rim: 1.5, sheets: [curve("-3,-3 4,-3 7,8 5,20 1,25 -3,15", "b04a1f"), curve("-1,2 3,2 4.6,10 3,18 0,14", "8f3a18", true)] },
  "shooter.head": { rim: 1.7, sheets: [cut("-12,-4 -13,-19 -4,-12 4,-12 13,-19 12,-4 0,4", "b04a1f"), curve("-13,-2 -10,-11 0,-13 10,-11 13,-2 7,5 0,6 -7,5", "d8622c"), disc(-6, -3, 6.6, CREAM), disc(6, -3, 6.6, CREAM), cut("0,-2 3,2 0,7.4 -3,2", GOLD)] },
  "shooter.eyes": { sheets: [disc(-5, 0, 2.9, BLACK, true, 11), disc(7, 0, 2.9, BLACK, true, 11), disc(-4, -1, 0.9, CREAM, true, 7), disc(8, -1, 0.9, CREAM, true, 7)] },
  "shooter.angry": { sheets: [disc(-5, 0, 3.4, RED, true, 11), disc(7, 0, 3.4, RED, true, 11), disc(-5, 0, 1.4, BLACK, true, 8), disc(7, 0, 1.4, BLACK, true, 8), cut("-13,-7.5 -0.5,-2.4 -1,-6 -12,-10.6", "8f3a18"), cut("13,-7.5 0.5,-2.4 1,-6 12,-10.6", "8f3a18")] },
  feather: { rim: 1.2, sheets: [curve("-17,0 -7,-4.6 9,-4 19,0 9,4 -7,4.6", "d8622c"), cut("-22,-0.8 15,-0.4 15,0.4 -22,0.8", CREAM, true)] },
  // Scenery
  "tree.0": fir(1.5, 1), "tree.1": fir(-2, 0.94), "tree.2": fir(3, 1.04),
  bush: { sheets: [curve("-40,12 -42,-14 -30,-32 -14,-29 -4,-42 14,-40 24,-26 38,-20 42,12", "0f4a52"), curve("-34,12 -35,-6 -22,-18 -8,-14 2,-26 16,-24 24,-10 36,12", "186068")] },
  "strip.0": strip(0), "strip.1": strip(1.7), "strip.2": strip(3.1),
  "wave.0": wave("2f7fb8", "8fd3e8"), "wave.1": wave("1f5f9a", "5fb4d8"),
  reed: { sheets: [curve("-7,2 -6,-14 -10,-27 -3,-15 -2,2", "2f7d6b"), curve("7,2 6,-10 11,-21 3,-12 2,2", "2f7d6b"), curve("-3,3 -2,-20 1,-34 2,-18 4,3", "1f6459"), cut("4,-18 5,-18 5,-30 4,-30", "1f6459"), curve("2.4,-28 2.4,-38 4.5,-40 6.6,-38 6.6,-28 4.5,-26", "8a5238")] },
  disc: { sheets: [disc(0, 0, 50, "ffffff", true, 60)], res: 1 },
  moon: { rim: 2, sheets: [disc(0, 0, 46, "ffe9ae", false, 40), disc(-14, -12, 9, "f7d98c", true, 16), disc(16, 8, 13, "f7d98c", true, 18), disc(-8, 22, 6, "f7d98c", true, 12), disc(12, -24, 5, "f7d98c", true, 12)] },
  cloud: { rim: 1.5, sheets: [curve("-44,10 -48,0 -36,-8 -26,-6 -18,-18 0,-20 10,-10 22,-14 36,-8 46,2 40,10", "d9ecec"), curve("-34,10 -36,4 -22,-2 -8,-8 8,-2 24,-4 34,4 32,10", "f7fbf6")] },
  hills: { sheets: [cut("-230,40 -230,-14 -188,-44 -160,-22 -118,-66 -84,-30 -52,-50 -14,-12 30,-58 66,-24 104,-74 146,-28 178,-46 230,-8 230,40", "3f8f94"), cut("-230,40 -230,8 -176,-18 -130,4 -92,-22 -40,10 12,-20 58,6 120,-30 168,2 230,-16 230,40", "62b0a8")], res: 2 },
  // Things
  chest: { rim: 1.7, sheets: [cut("-19,0 -20,-17 20,-17 19,0", "a05c33"), curve("-21,-16 -20,-26 -10,-31 10,-31 20,-26 21,-16", "c47a3f"), cut("-13,0 -13.6,-30 -8.6,-31 -8,0", GOLD), cut("13,0 13.6,-30 8.6,-31 8,0", GOLD), cut("-20.6,-18.5 20.6,-18.5 20.6,-15.5 -20.6,-15.5", "6b3f2c"), cut("-5,-20 5,-20 4.4,-9 0,-6.6 -4.4,-9", GOLD), disc(0, -15, 1.7, BLACK, true, 9), cut("-1,-14 1,-14 1.5,-9.4 -1.5,-9.4", BLACK, true)] },
  "chest.open": { rim: 1.7, sheets: [curve("-21,-26 -20,-38 -10,-43 10,-43 20,-38 21,-26", "c47a3f"), cut("-17,-16 -18,-29 18,-29 17,-16", "4a2432"), cut("-13,-26 -13.6,-42 -8.6,-43 -8,-26", GOLD), cut("13,-26 13.6,-42 8.6,-43 8,-26", GOLD), cut("-19,0 -20,-17 20,-17 19,0", "a05c33"), cut("-13,0 -13.4,-17 -8.4,-17 -8,0", GOLD), cut("13,0 13.4,-17 8.4,-17 8,0", GOLD)] },
  lamp: { rim: 1.7, sheets: [cut("-10,0 -7,-5 -2.4,-6 -2.2,-36 2.2,-36 2.4,-6 7,-5 10,0", "2f3d63"), cut("-11,-60 -7,-36 7,-36 11,-60", "7d8ba6"), cut("-14,-59 -5,-70 5,-70 14,-59", "2f3d63"), cut("-1,-60 1,-60 1,-36 -1,-36", "2f3d63", true), disc(0, -72, 2.6, "2f3d63", false, 8)] },
  "lamp.lit": { rim: 1.7, sheets: [cut("-10,0 -7,-5 -2.4,-6 -2.2,-36 2.2,-36 2.4,-6 7,-5 10,0", "2f3d63"), cut("-11,-60 -7,-36 7,-36 11,-60", "ffd45e"), curve("0,-57 5,-48 3,-40 -3,-40 -5,-48", "fff6d2"), curve("0,-51 2.4,-46 1.4,-41 -1.4,-41 -2.4,-46", "f58a3a"), cut("-14,-59 -5,-70 5,-70 14,-59", "2f3d63"), disc(0, -72, 2.6, "2f3d63", false, 8)] },
  rays: { sheets: [star(0, 0, 14, 62, 26, "fff0b8")] },
  potion: { rim: 1.7, sheets: [curve("-4,-24 -4,-31 4,-31 4,-24 13,-12 11,0 0,1 -11,0 -13,-12", "f7d9d4"), curve("-11.6,-13 -5,-15 5,-11 11.6,-14 10,-1 0,0 -10,-1", RED, true), cut("-4.4,-36 4.4,-36 3.6,-29 -3.6,-29", BROWN), disc(-4, -7, 1.8, "ffc9c0", true, 8), disc(3, -4, 1.3, "ffc9c0", true, 8)] },
  sword: { rim: 1.7, sheets: [cut("-3.6,-20 0,2 3.6,-20 3.6,-42 -3.6,-42", "e4ebf2"), cut("0,2 3.6,-20 3.6,-42 0,-42", "b5c4d6", true), cut("-11,-46 11,-46 10,-41 -10,-41", GOLD), cut("-2.4,-55 2.4,-55 2.4,-45 -2.4,-45", BROWN), disc(0, -56, 3.6, GOLD, false, 10)] },
  key: { rim: 1.7, sheets: [{ rings: [disc(0, -28, 9, GOLD, false, 14).rings[0], disc(0, -28, 4, GOLD, false, 10).rings[0]], color: hex(GOLD) }, cut("-2.6,-20 2.6,-20 2.6,-9 9,-9 9,-4.6 2.6,-4.6 2.6,-2 8,-2 8,2 -2.6,2", GOLD)] },
  door: { rim: 1.7, sheets: [curve("-21,0 -21,-34 -13,-50 0,-55 13,-50 21,-34 21,0", "8794b8"), curve("-15,0 -15,-32 -9,-43 0,-47 9,-43 15,-32 15,0", "4a2432"), ...[-10, 0, 10].map((x) => cut(`${x - 4},0 ${x - 4},${x ? -39 : -44} ${x + 4},${x ? -39 : -44} ${x + 4},0`, x ? "a05c33" : "b86d3c")), cut("-15,-31 15,-31 15,-27 -15,-27", "6b3f2c"), cut("-15,-9 15,-9 15,-5 -15,-5", "6b3f2c"), { rings: [disc(0, -23, 5, GOLD, false, 10).rings[0], disc(0, -23, 2.6, GOLD, false, 8).rings[0]], color: hex("c9d3de") }, cut("-7,-22 7,-22 6,-11 -6,-11", GOLD), disc(0, -17.6, 1.6, BLACK, true, 8), cut("-0.8,-17 0.8,-17 1.3,-13 -1.3,-13", BLACK, true)] },
  "door.open": { rim: 1.7, sheets: [curve("-21,0 -21,-34 -13,-50 0,-55 13,-50 21,-34 21,0", "8794b8"), curve("-15,0 -15,-32 -9,-43 0,-47 9,-43 15,-32 15,0", "ffe08a"), cut("-15,0 -15,-7 15,-7 15,0", "f4b04a"), cut("-12,-7 -12,-14 12,-14 12,-7", "f7bf5c"), cut("-9,-14 -9,-21 9,-21 9,-14", "facc72"), cut("-6.5,-21 -6.5,-28 6.5,-28 6.5,-21", "fcd988")] },
  spot: { rim: 1.2, sheets: [{ rings: [Array.from({ length: 28 }, (_, i) => { const r = i % 2 ? 0.78 : 1, a = (i / 28) * 6.2832; return [Math.cos(a) * 22 * r, Math.sin(a) * 6.4 * r] as const; })], color: hex(RED) }] },
  arrow: { rim: 1.6, sheets: [cut("-5,-26 5,-26 5,-13 12,-13 0,0 -12,-13 -5,-13", RED)] },
  dot: { rim: 1.2, sheets: [cut("-9,0 0,-3.6 9,0 0,3.6", RED)] },
  hp: { rim: 1.1, sheets: [star(0, 0, 5, 4.6, 2.2, RED)] },
  star: { rim: 1.7, sheets: [star(0, 0, 5, 14, 6.6, GOLD), star(0, 0.4, 5, 7, 3.3, "ffd970")] },
  bang: { rim: 1.7, sheets: [star(0, 0, 11, 30, 17, RED, 0.2), star(0, 0, 10, 20, 11, GOLD, 0.6), star(0, 0, 9, 11, 6, CREAM, 0.1)] },
  scrap: { sheets: [cut("-3,-2 2,-3 3,2 -2,3", "ffffff")] },
  stick: { sheets: [cut("-1.6,0 1.6,0 1.6,40 -1.6,40", "c99a62")] },
  string: { sheets: [cut("-0.6,0 0.6,0 0.6,40 -0.6,40", "f2e3c4")] },
  // The theatre
  fold: { sheets: [cut("-15,0 15,0 15,40 -15,40", FOLD[0]), cut("-9,0 13,0 13,40 -9,40", FOLD[1]), cut("-4,0 7,0 7,40 -4,40", FOLD[2])] },
  hem: { sheets: [cut("-15,-5 15,-5 15,4 11.2,10 7.5,4 3.7,10 0,4 -3.7,10 -7.5,4 -11.2,10 -15,4", GOLD), cut("-15,-3 15,-3 15,-1 -15,-1", "d99518", true)] },
  swag: { sheets: [curve("-37,-30 37,-30 37,-2 24,14 0,21 -24,14 -37,-2", FOLD[0]), curve("-35,-30 35,-30 32,-4 20,7 0,13 -20,7 -32,-4", FOLD[1]), curve("-32,-30 32,-30 27,-9 15,0 0,4 -15,0 -27,-9", FOLD[2]), curve("-28,-30 28,-30 20,-15 0,-7 -20,-15", FOLD[1])] },
  tassel: { sheets: [cut("-4,0 4,0 5,6 6.4,24 3,21 0,25 -3,21 -6.4,24 -5,6", GOLD), disc(0, 0, 5.4, "d99518", false, 11)] },
  apron: { sheets: [cut("-225,0 225,0 225,120 -225,120", "7b3b2e"), cut("-225,0 225,0 225,6 -225,6", GOLD), cut(`-225,6 225,6 ${Array.from({ length: 41 }, (_, i) => `${225 - i * 11.25},${i % 2 ? 15 : 10}`).join(" ")}`, "9c4d38")], res: 2 },
  shell: { rim: 1.2, sheets: [curve("-11,3 -10,-6 0,-11 10,-6 11,3", GOLD), cut("-1,-10 1,-10 2,3 -2,3", "d99518", true), cut("-6,-7 -4.4,-8 -3,3 -6.4,3", "d99518", true), cut("6,-7 4.4,-8 3,3 6.4,3", "d99518", true)] },
  tag: { rim: 1.5, sheets: [cut("-27,-20 -22,-25 23,-24 28,-19 27,20 23,25 -23,24 -28,20", "ffffff")] },
  banner: { rim: 2, sheets: [cut("-150,-26 -120,-24 -120,26 -152,24 -140,0", "b22c38"), cut("150,-24 120,-26 120,24 151,26 140,0", "b22c38"), curve("-128,-34 0,-38 128,-33 127,32 0,36 -127,33", CREAM)] },
};

// --- Letters that were cut out with a few straight cuts, 14 high ---

const O = "3,0 7,0 10,3.5 10,10.5 7,14 3,14 0,10.5 0,3.5|5,3.4 3.6,5 3.6,9 5,10.7 6.4,9 6.4,5";
const LETTERS: Record<string, string> = {
  A: "0,14 3,0 7,0 10,14 6.5,14 6,11 4,11 3.5,14|4.3,8 5.7,8 5,4.5", B: "0,0 7,0 9,2.5 8,6.5 10,10 7.5,14 0,14|3.5,3 5.5,3 5.5,5 3.5,5.2|3.5,8.5 6,8.3 6,11 3.5,11",
  C: "9.5,3.5 6.5,4.3 5.5,3 3.8,4.5 3.6,9.5 5.5,11 6.8,9.6 9.8,10.6 7.5,14 2.8,14 0,10.5 0,3.5 3,0 7.5,0", D: "0,0 6,0 10,4 10,10 6,14 0,14|3.5,3.4 3.5,10.8 5.2,10.5 6.5,8.5 6.5,5.2 5.2,3.5",
  E: "0,0 9,0 8.6,3.4 3.6,3.2 3.6,5.4 7.8,5.3 7.6,8.6 3.6,8.5 3.6,10.7 9,10.6 9.4,14 0,14", F: "0,0 9,0 8.6,3.4 3.6,3.2 3.6,5.8 7.6,5.7 7.4,9 3.6,9 3.7,14 0,14",
  G: "9.6,3.6 6.6,4.4 5.4,3.1 3.8,4.5 3.6,9.6 5.4,11 6.5,10.4 6.5,9.4 5,9.4 5,6.7 10,6.7 10,11.5 7,14 2.8,14 0,10.5 0,3.5 3,0 7.5,0", H: "0,0 3.6,0 3.6,5.2 6.4,5.2 6.4,0 10,0 10,14 6.4,14 6.4,8.6 3.6,8.6 3.6,14 0,14",
  I: "0,0 3.8,0 3.6,14 0.1,14", J: "4,0 7.8,0 7.8,10.5 5.5,14 2,14 0,11 2.8,9.4 3.8,10.6 4.2,10", K: "0,0 3.6,0 3.6,5 6.2,0 10,0 6.8,6.4 10,14 6,14 3.6,8.6 3.6,14 0,14", L: "0,0 3.7,0 3.7,10.6 8.6,10.4 8.8,14 0,14",
  M: "0,14 0.6,0 4,0 6,5.5 8,0 11.4,0 12,14 8.6,14 8.4,6.5 6.8,11 5.2,11 3.6,6.5 3.4,14", N: "0,0 3.4,0 6.6,7 6.6,0 10,0 10,14 6.8,14 3.4,7 3.4,14 0,14", O, P: "0,0 7,0 10,3 9.6,7 6.8,9.4 3.6,9.4 3.7,14 0,14|3.6,3.2 3.6,6.4 5.6,6.2 6.2,4.6 5.5,3.2",
  Q: "3,0 7,0 10,3.5 10,9.5 11,13 8.5,15 7,14 3,14 0,10.5 0,3.5|5,3.4 3.6,5 3.6,9 5,10.7 6.4,9 6.4,5", R: "0,0 7,0 9.8,3 9.2,6.6 7.4,8.4 10,14 6.2,14 4.2,9 3.6,9 3.6,14 0,14|3.6,3.2 3.6,6.2 5.6,6 6.1,4.6 5.5,3.2",
  S: "9,0.6 8.4,4 5,3.3 3.8,4.3 9,7.5 9.4,11 6.6,14 1.6,14 0,10.6 3,9.8 4.6,10.9 5.8,10.2 0.6,6.8 0.4,3 3.2,0", T: "0,0 10,0 9.7,3.5 6.8,3.4 6.7,14 3.2,14 3.2,3.4 0.2,3.5", U: "0,0 3.6,0 3.6,9 5,10.6 6.4,9 6.4,0 10,0 10,10.4 7,14 3,14 0,10.4",
  V: "0,0 3.7,0 5.2,8 6.6,0 10.2,0 7,14 3.4,14", W: "0,0 3.4,0 4,7.5 5.6,2 7.4,2 9,7.5 9.6,0 13,0 11.4,14 8,14 6.5,8.5 5,14 1.6,14", X: "0,0 3.9,0 5.2,4 6.6,0 10.2,0 7.2,6.8 10.4,14 6.4,14 5.1,9.8 3.7,14 0,14 3,7",
  Y: "0,0 3.8,0 5.2,4.6 6.6,0 10.2,0 7,8.4 7,14 3.4,14 3.4,8.4", Z: "0.4,0 9.6,0 9.4,3.4 4.4,10.6 9.6,10.5 9.8,14 0,14 0.2,10.8 5.2,3.5 0.5,3.6",
  0: O, 1: "0,2.6 3,0 5,0 5,14 1.5,14 1.5,4.6 0.4,5", 2: "0.2,3.6 2.6,0 7.2,0 9.4,3 9,6 4.8,10.6 9.6,10.5 9.8,14 0,14 0.1,10.8 5.7,5.2 5.4,3.4 3.4,4.8", 3: "0.4,0 9.2,0 9,3 6.6,5.6 9.4,8 9,11.6 6.4,14 1.6,14 0,11.2 2.8,10 4.4,11 5.6,9.6 4.6,8 2.6,7.6 2.8,5.4 5,3.3 0.6,3.4",
  4: "5,0 8.4,0 8.4,7.8 10,7.8 10,10.8 8.4,10.8 8.4,14 5.2,14 5.2,10.8 0,10.8 0,8|5.2,4.6 3.2,7.8 5.2,7.8", 5: "0.6,0 9,0 8.7,3.3 3.8,3.2 3.7,5 7,5 9.6,8 9,11.8 6.4,14 1.4,14 0,11.2 2.8,10 4.4,11 5.9,9.6 5.2,8 0.5,8.2",
  6: "7.4,0 8,3 5,4 3.8,5.4 7,5.2 9.8,8 9.4,11.6 7,14 3,14 0,11 0,5 3,1|5,8 3.6,9.4 5,11 6.3,9.5", 7: "0,0 9.6,0 9.4,3.2 5.4,14 1.7,14 5.4,3.5 0.2,3.6", 8: "3,0 7,0 9.4,2.8 8.2,6.6 10,10 7.4,14 2.6,14 0,10 1.8,6.6 0.6,2.8|5,2.9 3.9,4 5,5.2 6.1,4|5,8.2 3.6,9.8 5,11.2 6.4,9.8",
  9: "2.6,14 2,11 5,10 6.2,8.6 3,8.8 0.2,6 0.6,2.4 3,0 7,0 10,3 10,9 7,13|5,6 6.4,4.6 5,3 3.7,4.5", "!": "0.2,0 3.8,0 3,9 1,9|0.6,10.8 3.2,10.6 3.4,14 0.5,14", "'": "0,0 3,0 2,4.5 0.4,4.5",
};
for (const [char, text] of Object.entries(LETTERS)) PIECES[`letter.${char}`] = { sheets: [cut(text, "ffffff")], res: 3 };

// --- Scissors ---

const FINE = 4;
/** How much of each pixel lies inside, from 0 to 1. A point is inside if a line from it crosses the rings an odd number of times. */
function covered(rings: readonly Ring[], x0: number, y0: number, w: number, h: number, res: number): Float32Array {
  const area = new Float32Array(w * h);
  for (let j = 0; j < h * FINE; j++) {
    const y = y0 + (j + 0.5) / (res * FINE);
    const crossings: number[] = [];
    for (const ring of rings) for (let i = 0; i < ring.length; i++) {
      const [ax, ay] = ring[i], [bx, by] = ring[(i + 1) % ring.length];
      if ((ay > y) !== (by > y)) crossings.push((ax + ((y - ay) / (by - ay)) * (bx - ax) - x0) * res * FINE);
    }
    crossings.sort((a, b) => a - b);
    for (let k = 0; k + 1 < crossings.length; k += 2) for (let i = Math.max(0, Math.ceil(crossings[k] - 0.5)); i < Math.min(w * FINE, crossings[k + 1] - 0.5); i++) area[(j >> 2) * w + (i >> 2)] += 1 / (FINE * FINE);
  }
  return area;
}
/** As far as `r` around, softly at the end. */
function widened(area: Float32Array, w: number, h: number, r: number): Float32Array {
  const out = new Float32Array(area.length), n = Math.ceil(r);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let most = 0;
    for (let j = -n; j <= n && most < 1; j++) for (let i = -n; i <= n; i++) {
      const [px, py] = [x + i, y + j];
      if (px >= 0 && py >= 0 && px < w && py < h && area[py * w + px] > 0) most = Math.max(most, area[py * w + px] * Math.min(1, Math.max(0, r + 0.5 - Math.hypot(i, j))));
    }
    out[y * w + x] = most;
  }
  return out;
}
function blurred(area: Float32Array, w: number, h: number, r: number): Float32Array {
  let from = area;
  for (let pass = 0; pass < 2; pass++) for (const [dx, dy] of [[1, 0], [0, 1]]) {
    const to = new Float32Array(area.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) { const px = x + dx * k, py = y + dy * k; if (px >= 0 && py >= 0 && px < w && py < h) sum += from[py * w + px]; }
      to[y * w + x] = sum / (2 * r + 1);
    }
    from = to;
  }
  return from;
}

type Cut = Readonly<{ picture: Picture; shadow: Picture; x0: number; y0: number; res: number }>;
function make({ sheets, rim = 0, res = 2.5 }: Piece): Cut {
  const all = sheets.flatMap(({ rings }) => rings.flat()), pad = rim + 5;
  const [x0, y0] = [Math.min(...all.map(([x]) => x)) - pad, Math.min(...all.map(([, y]) => y)) - pad];
  const w = Math.ceil((Math.max(...all.map(([x]) => x)) + pad - x0) * res), h = Math.ceil((Math.max(...all.map(([, y]) => y)) + pad - y0) * res);
  const pixels = new Uint8Array(w * h * 4), rgb = new Float32Array(w * h * 3), alpha = new Float32Array(w * h);
  const lay = (area: Float32Array, color: Color, printed: boolean): void => {
    const shade = printed ? null : blurred(area, w, h, 2);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (shade && alpha[i] > 0) { const dark = 1 - 0.42 * (shade[Math.max(0, y - 3) * w + Math.max(0, x - 2)] ?? 0) * (1 - area[i]); for (let c = 0; c < 3; c++) rgb[i * 3 + c] *= dark; }
      if (area[i] === 0) continue;
      // Light comes from the upper left, so cuts on that side shine
      const at = (dx: number, dy: number): number => area[Math.min(h - 1, Math.max(0, y + dy)) * w + Math.min(w - 1, Math.max(0, x + dx))];
      const slope = printed ? 0 : at(2, 2) + at(1, 1) - at(-2, -2) - at(-1, -1);
      const a = area[i];
      for (let c = 0; c < 3; c++) {
        const lit = slope > 0 ? color[c] + (255 - color[c]) * Math.min(0.55, slope * 0.3) : color[c] * (1 + slope * 0.09);
        rgb[i * 3 + c] = rgb[i * 3 + c] * (1 - a) + lit * a;
        if (alpha[i] < a) rgb[i * 3 + c] = alpha[i] === 0 ? lit : rgb[i * 3 + c];
      }
      alpha[i] = alpha[i] + a * (1 - alpha[i]);
    }
  };
  const areas = sheets.map(({ rings }) => covered(rings, x0, y0, w, h, res));
  if (rim) {
    const together = new Float32Array(w * h);
    for (const area of areas) area.forEach((a, i) => { together[i] = Math.max(together[i], a); });
    lay(widened(together, w, h, rim * res), [255, 250, 238], false);
  }
  sheets.forEach(({ color, printed = false }, i) => lay(areas[i], color, printed));
  for (let i = 0; i < w * h; i++) pixels.set([...rgb.subarray(i * 3, i * 3 + 3)].map(Math.round).concat(Math.round(alpha[i] * 255)), i * 4);
  // The shadow is half as large and soft
  const [sw, sh] = [w >> 1, h >> 1], small = new Float32Array(sw * sh);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) small[y * sw + x] = (alpha[y * 2 * w + x * 2] + alpha[y * 2 * w + x * 2 + 1] + alpha[(y * 2 + 1) * w + x * 2] + alpha[(y * 2 + 1) * w + x * 2 + 1]) / 4;
  const soft = blurred(small, sw, sh, 1), shadow = new Uint8Array(sw * sh * 4);
  soft.forEach((a, i) => { shadow[i * 4 + 3] = Math.round(a * 255); });
  return { picture: { w, h, pixels }, shadow: { w: sw, h: sh, pixels: shadow }, x0, y0, res };
}

const root = new URL("..", import.meta.url);
const names = Object.keys(PIECES);
const cuts = names.map((name) => make(PIECES[name]));
// The shadows are on the same sheet, so that a whole stage is a few draw calls
const sheet = sheetOf([...cuts.map(({ picture }) => picture), ...cuts.map(({ shadow }) => shadow)], 1600);
writeFileSync(new URL("assets/paper.png", root), encodePng(pngOf(sheet.sheet)));
const round = (n: number): number => Math.round(n * 100) / 100;
writeFileSync(new URL("looks/paper-frames.ts", root), `/** Made by tools/paper.ts. Do not edit. */
/** Width and height of the sheet. */
export const SIZE = ${JSON.stringify([sheet.sheet.w, sheet.sheet.h])} as const;
/** Where a piece is on the sheet, where its upper left corner is, seen from its foot, its pixels for each unit, and where its shadow is. */
export type Frame = readonly [x: number, y: number, w: number, h: number, left: number, top: number, res: number, shadowX: number, shadowY: number];
export const FRAMES: Readonly<Record<string, Frame>> = {
${names.map((name, i) => `  ${JSON.stringify(name)}: ${JSON.stringify([...sheet.at[i], cuts[i].picture.w, cuts[i].picture.h, round(cuts[i].x0), round(cuts[i].y0), cuts[i].res, ...sheet.at[names.length + i]])},`).join("\n")}
};
`);
console.log(`paper.png ${sheet.sheet.w} x ${sheet.sheet.h}, ${names.length} pieces`);
