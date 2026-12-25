/**
 * Makes the letters of the game, thin and bold: assets/letters.png, assets/letters-bold.png and src/letters.ts. And three
 * discs, assets/disc-*.png, which are buttons, bubbles and the corners of all plates. A large one that is drawn small has a
 * rough edge, so there is one for each size.
 *
 *   node demos/museum-cat/tools/font.ts
 *
 * Each letter is a path that a round pen follows, on a field 100 high: 10 is the top of capitals, 34 of small letters, 76 the
 * line that they stand on, 97 the lowest point of a p. The picture holds the distance to that path instead of the letter
 * itself, so the engine draws it sharp at every size. A new letter is a line in LETTERS, with the width that it takes.
 *
 *   M x y   L x y   Q cx cy x y           as in SVG
 *   E cx cy rx ry from to                 part of an ellipse, in degrees: 0 is right, 90 down, 180 left, 270 up
 */
import { writeFileSync } from "node:fs";
import { encodePng } from "../../../runtime/assets/png.mjs";

const LETTERS: Readonly<Record<string, readonly [width: number, path: string]>> = {
  " ": [27, ""],
  A: [62, "M7 76 L31 10 L55 76 M16 54 L46 54"],
  B: [55, "M10 76 L10 10 L27 10 E27 25.5 15 15.5 270 450 L10 41 M10 41 L29 41 E29 58.5 17 17.5 270 450 L10 76"],
  C: [60, "E35 43 26 33 312 48"],
  D: [64, "M10 76 L10 10 L24 10 E24 43 30 33 270 450 L10 76"],
  E: [51, "M44 10 L10 10 L10 76 L44 76 M10 42 L39 42"],
  F: [48, "M43 10 L10 10 L10 76 M10 43 L38 43"],
  G: [68, "E35 43 26 33 312 5 L61 46 L41 46"],
  H: [62, "M10 10 L10 76 M52 10 L52 76 M10 42 L52 42"],
  I: [20, "M10 10 L10 76"],
  J: [45, "M35 10 L35 58 E21 58 14 18 0 160"],
  K: [55, "M10 10 L10 76 M47 10 L10 48 M23 35 L49 76"],
  L: [46, "M10 10 L10 76 L42 76"],
  M: [74, "M10 76 L10 10 L37 52 L64 10 L64 76"],
  N: [64, "M10 76 L10 10 L54 76 L54 10"],
  O: [70, "E35 43 27 33 0 360"],
  P: [53, "M10 76 L10 10 L28 10 E28 28 16 18 270 450 L10 46"],
  Q: [70, "E35 43 27 33 0 360 M44 60 L62 80"],
  R: [55, "M10 76 L10 10 L28 10 E28 28 16 18 270 450 L10 46 M29 46 L48 76"],
  S: [51, "E25 26.5 16 16.5 325 90 E25 59.5 17 16.5 270 515"],
  T: [52, "M5 10 L47 10 M26 10 L26 76"],
  U: [62, "M10 10 L10 52 E31 52 21 24 180 0 L52 10"],
  V: [58, "M6 10 L29 76 L52 10"],
  W: [84, "M6 10 L24 76 L42 18 L60 76 L78 10"],
  X: [56, "M8 10 L48 76 M48 10 L8 76"],
  Y: [54, "M5 10 L27 44 L49 10 M27 44 L27 76"],
  Z: [54, "M8 10 L46 10 L8 76 L47 76"],
  a: [52, "E25 55 17 21 0 360 M42 34 L42 76"],
  b: [51, "M10 8 L10 76 E27 55 17 21 0 360"],
  c: [44, "E25 55 17 21 310 50"],
  d: [52, "M42 8 L42 76 E25 55 17 21 0 360"],
  e: [50, "M9 54 L42 54 E25 55 17 21 357 48"],
  f: [33, "E27 22 11 13 290 180 L16 76 M5 35 L28 35"],
  g: [52, "E25 55 17 21 0 360 M42 34 L42 80 E26 80 16 16 0 150"],
  h: [50, "M10 8 L10 76 E25 50 15 16 180 360 L40 76"],
  i: [20, "M10 35 L10 76 M10 16 L10 16.1"],
  j: [22, "M12 35 L12 84 E2 84 10 12 0 90 M12 16 L12 16.1"],
  k: [46, "M10 8 L10 76 M38 35 L10 60 M21 50 L40 76"],
  l: [25, "M10 8 L10 66 E18 66 8 10 180 90"],
  m: [74, "M10 34 L10 76 E23.5 48 13.5 14 180 360 L37 76 E50.5 48 13.5 14 180 360 L64 76"],
  n: [50, "M10 34 L10 76 E25 50 15 16 180 360 L40 76"],
  o: [52, "E26 55 18 21 0 360"],
  p: [51, "M10 34 L10 97 E27 55 17 21 0 360"],
  q: [52, "M42 34 L42 97 E25 55 17 21 0 360"],
  r: [34, "M10 34 L10 76 E24 50 14 16 180 300"],
  s: [42, "E21 44.5 12 10.5 325 90 E21 65.5 13 10.5 270 515"],
  t: [34, "M15 16 L15 62 E26 62 11 14 180 80 M5 35 L28 35"],
  u: [50, "M10 34 L10 60 E25 60 15 16 180 0 L40 34 M40 34 L40 76"],
  v: [44, "M6 34 L22 76 L38 34"],
  w: [64, "M6 34 L19 76 L32 40 L45 76 L58 34"],
  x: [44, "M7 34 L37 76 M37 34 L7 76"],
  y: [44, "M6 34 L23 74 M39 34 L17 97"],
  z: [44, "M8 35 L36 35 L7 76 L38 76"],
  0: [52, "E26 43 18 33 0 360"],
  1: [52, "M13 24 L29 10 L29 76"],
  2: [52, "E26 28 17 18 195 395 L9 76 L44 76"],
  3: [52, "E25 26.5 15 16.5 215 450 E25 59.5 17 16.5 270 510"],
  4: [52, "M35 76 L35 10 L7 56 L46 56"],
  5: [52, "M41 10 L15 10 L11 43 E26 55 17 21 215 505"],
  6: [52, "E26 56 17 20 0 360 M37 11 Q12 26 9 56"],
  7: [52, "M8 10 L44 10 L21 76"],
  8: [52, "E26 26 14.5 16 0 360 E26 59 17.5 17 0 360"],
  9: [52, "E26 30 17 20 0 360 M15 75 Q40 60 43 30"],
  ".": [20, "M10 75 L10 75.1"],
  ",": [20, "M11 74 L7 86"],
  ":": [20, "M10 40 L10 40.1 M10 75 L10 75.1"],
  "!": [22, "M11 10 L11 54 M11 75 L11 75.1"],
  "?": [46, "E22 26 14 16 190 440 L22 55 M22 75 L22 75.1"],
  "'": [18, "M9 10 L8 24"],
  "-": [36, "M8 53 L28 53"],
  "+": [48, "M8 50 L40 50 M24 34 L24 66"],
  "/": [40, "M6 82 L34 6"],
  "(": [28, "E34 46 22 44 228 132"],
  ")": [28, "E-6 46 22 44 312 408"],
  "%": [70, "E18 24 11 14 0 360 E52 62 11 14 0 360 M54 10 L16 76"],
  "×": [44, "M9 40 L35 66 M35 40 L9 66"],
  "·": [24, "M12 50 L12 50.1"],
};

/** Pixels of the picture for a field, and how far the distance is known, in pixels. */
const SIZE = 48, RANGE = 7;
const WIDTH = 512;
/** How thick the pen is, in units of a field, and how much wider the letters are made for it. */
const WEIGHTS = { letters: { pen: 11.5, wider: 1 }, "letters-bold": { pen: 14.6, wider: 1.08 } } as const;

type Segment = readonly [x0: number, y0: number, x1: number, y1: number];
function segments(path: string): Segment[] {
  const out: Segment[] = [];
  let x = 0, y = 0;
  const to = (nx: number, ny: number): void => { out.push([x, y, nx, ny]); x = nx; y = ny; };
  for (const [, letter, rest] of path.matchAll(/([MLQE])([^MLQE]*)/g)) {
    const n = rest.trim().split(/[\s,]+/).map(Number);
    if (letter === "M") [x, y] = n;
    if (letter === "L") to(n[0], n[1]);
    if (letter === "Q") { const [px, py] = [x, y]; for (let i = 1; i <= 16; i++) { const t = i / 16; to((1 - t) ** 2 * px + 2 * t * (1 - t) * n[0] + t * t * n[2], (1 - t) ** 2 * py + 2 * t * (1 - t) * n[1] + t * t * n[3]); } }
    if (letter === "E") {
      const [cx, cy, rx, ry, from, until] = n;
      const at = (i: number): readonly [number, number] => { const a = ((from + (until - from) * (i / 40)) * Math.PI) / 180; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; };
      [x, y] = at(0);
      for (let i = 1; i <= 40; i++) to(...at(i));
    }
  }
  return out;
}
const distanceTo = (px: number, py: number, [x0, y0, x1, y1]: Segment): number => {
  const dx = x1 - x0, dy = y1 - y0, long = dx * dx + dy * dy;
  const t = long === 0 ? 0 : Math.min(1, Math.max(0, ((px - x0) * dx + (py - y0) * dy) / long));
  return Math.hypot(px - x0 - t * dx, py - y0 - t * dy);
};

const k = SIZE / 100;
const root = new URL("..", import.meta.url);
/** Draws all letters of one weight, and returns what the engine needs to know about the picture. */
function make(file: string, pen: number, wider: number): string {
  const cells = Object.entries(LETTERS).map(([char, [advance, path]]) => {
    const lines = segments(path).map(([x0, y0, x1, y1]): Segment => [x0 * wider, y0, x1 * wider, y1]);
    const xs = lines.flatMap(([a, , b]) => [a, b]), ys = lines.flatMap(([, a, , b]) => [a, b]);
    const left = lines.length ? Math.floor((Math.min(...xs) - pen / 2) * k) : 0, top = lines.length ? Math.floor((Math.min(...ys) - pen / 2) * k) : 0;
    const right = lines.length ? Math.ceil((Math.max(...xs) + pen / 2) * k) : 0, bottom = lines.length ? Math.ceil((Math.max(...ys) + pen / 2) * k) : 0;
    return { char, advance: advance * wider + (pen - 11.5) * 0.4, lines, left, top, w: lines.length ? right - left + 2 * RANGE : 0, h: lines.length ? bottom - top + 2 * RANGE : 0 };
  });
  let [x, y, row] = [0, 0, 0];
  const at = cells.map(({ w, h }) => {
    if (x + w > WIDTH) { x = 0; y += row; row = 0; }
    const place = [x, y] as const;
    x += w; row = Math.max(row, h);
    return place;
  });
  const height = y + row;
  const pixels = new Uint8Array(WIDTH * height * 4).fill(0);
  for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
  cells.forEach(({ char, lines, left, top, w, h }, i) => {
    // The engine takes a cell of about this size for one of its own font, and draws it too large.
    if (Math.abs(w - SIZE) <= 1 && Math.abs(h - SIZE) <= 1) throw new Error(`"${char}" is as large as a whole field. Change RANGE a little`);
    for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
      const ux = (px + 0.5 - RANGE + left) / k, uy = (py + 0.5 - RANGE + top) / k;
      const inside = (pen / 2 - Math.min(...lines.map((line) => distanceTo(ux, uy, line)))) * k;
      const value = Math.round(255 * Math.min(1, Math.max(0, 0.5 + inside / (2 * RANGE))));
      pixels.fill(value, ((at[i][1] + py) * WIDTH + at[i][0] + px) * 4, ((at[i][1] + py) * WIDTH + at[i][0] + px) * 4 + 3);
    }
  });
  writeFileSync(new URL(`assets/${file}.png`, root), encodePng({ width: WIDTH, height, data: pixels }));
  console.log(`assets/${file}.png  ${WIDTH} x ${height}, ${cells.length} letters`);
  const chars = cells.map(({ char, advance, left, top, w, h }, i) =>
    `    { id: ${char.codePointAt(0)}, x: ${at[i][0]}, y: ${at[i][1]}, width: ${w}, height: ${h}, xoffset: ${left}, yoffset: ${top}, xadvance: ${Math.round(advance * k * 100) / 100} },`);
  return `JSON.stringify({
  info: { size: ${SIZE} }, common: { lineHeight: ${SIZE}, scaleW: ${WIDTH}, scaleH: ${height} }, distanceField: { distanceRange: ${RANGE} },
  chars: [
${chars.join("\n")}
  ],
})`;
}

const [thin, bold] = Object.entries(WEIGHTS).map(([file, { pen, wider }]) => make(file, pen, wider));
writeFileSync(new URL("src/letters.ts", root), `/** Made by tools/font.ts. Do not edit: change LETTERS there and run it again. */

/** Height of a line at scale 1. The capitals take two thirds of it. */
export const LINE = ${SIZE};
/** What the engine needs to know about assets/letters.png, as msdf-bmfont writes it. */
export const LETTERS = ${thin};
/** The same for assets/letters-bold.png. */
export const BOLD_LETTERS = ${bold};
`);

for (const size of [48, 96, 192]) {
  const disc = Uint8Array.from({ length: size * size * 4 }, (_, i) => {
    if (i % 4 !== 3) return 255;
    const p = i >> 2;
    return Math.round(255 * Math.min(1, Math.max(0, size / 2 - Math.hypot((p % size) + 0.5 - size / 2, Math.floor(p / size) + 0.5 - size / 2))));
  });
  writeFileSync(new URL(`assets/disc-${size}.png`, root), encodePng({ width: size, height: size, data: disc }));
}
