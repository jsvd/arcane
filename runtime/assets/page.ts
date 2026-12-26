/** Everything on one picture, so that a person or an agent can look at it: `node runtime/assets/build.mjs --page look.png`. */
import type { FrameDef, PackDefinition } from "../rendering/atlas.ts";
import { createImage, crop, visibleBounds } from "./image.ts";
import type { Image, Rect } from "./image.ts";

/** A sprite of a sheet, and its frames in their order. */
export type Shown = Readonly<{ sheet: string; name: string; pictures: readonly Image[] }>;

/** Letters of 3 x 5 pixels. Each has five rows as octal digits, from the top: 4 is the left pixel, 2 the middle, 1 the right. */
const LETTERS: Readonly<Record<string, string>> = {
  a: "25755", b: "65656", c: "34443", d: "65556", e: "74647", f: "74644", g: "34553", h: "55755", i: "72227", j: "11152", k: "55655", l: "44447", m: "57755",
  n: "65555", o: "25552", p: "65644", q: "25563", r: "65655", s: "34216", t: "72222", u: "55557", v: "55552", w: "55775", x: "55255", y: "55222", z: "71247",
  0: "75557", 1: "26227", 2: "71747", 3: "71317", 4: "55711", 5: "74717", 6: "74757", 7: "71122", 8: "75757", 9: "75717", ".": "00002", "-": "00700", " ": "00000",
};
const BACKDROP = [96, 100, 110, 255], INK = [255, 255, 255, 255];
const WIDTH = 1400, GAP = 10, LINE = 14;
/** Sheets with small sprites are enlarged by a whole number, up to about this height, with the original size below. */
const ENLARGED = 110;
/** A larger picture, such as a whole room, is shown with every second pixel, or every third. */
const LARGEST = 460;

/** Put a picture over the page, each of its pixels `scale` pixels wide. */
function stamp(page: Image, { width, height, data }: Image, x: number, y: number, scale: number): void {
  for (let py = 0; py < Math.floor(height * scale); py++) for (let px = 0; px < Math.floor(width * scale); px++) {
    const from = (Math.floor(py / scale) * width + Math.floor(px / scale)) * 4, to = ((y + py) * page.width + x + px) * 4;
    const alpha = data[from + 3] / 255;
    for (let c = 0; c < 3; c++) page.data[to + c] = Math.round(data[from + c] * alpha + page.data[to + c] * (1 - alpha));
  }
}

function write(page: Image, text: string, x: number, y: number): void {
  [...text.toLowerCase()].forEach((letter, i) => [...(LETTERS[letter] ?? "77777")].forEach((row, j) => {
    for (let bit = 0; bit < 3; bit++) {
      if (!(Number(row) & (4 >> bit))) continue;
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const [px, py] = [x + (i * 4 + bit) * 2 + dx, y + j * 2 + dy];
        if (px < page.width) page.data.set(INK, (py * page.width + px) * 4);
      }
    }
  }));
}

/** Sprites one after the other, as text in a book. A long animation goes on in the next line. */
export function pageOf(sprites: readonly Shown[]): Image {
  const largest: Record<string, { w: number; h: number }> = {};
  for (const { sheet, pictures } of sprites) for (const { width, height } of pictures) {
    const { w, h } = largest[sheet] ?? { w: 1, h: 1 };
    largest[sheet] = { w: Math.max(w, width), h: Math.max(h, height) };
  }
  const places: { text: string; pictures: Image[]; scale: number; x: number; y: number; high: number }[] = [];
  let [x, y, row] = [GAP, GAP, 0];
  for (const { sheet, name, pictures } of sprites) {
    const { w, h } = largest[sheet];
    const scale = Math.max(1, Math.min(6, Math.floor(ENLARGED / h))) / Math.max(1, Math.ceil(h / LARGEST), Math.ceil(w / (WIDTH - 2 * GAP)));
    const text = `${sheet} ${name}`;
    const widthOf = (some: readonly Image[]): number => Math.max(text.length * 8, some.reduce((sum, { width }) => sum + Math.ceil(width * scale) + 2, 0));
    const lines: Image[][] = [[]];
    for (const picture of pictures) {
      const line = lines[lines.length - 1];
      if (line.length > 0 && widthOf([...line, picture]) > WIDTH - 2 * GAP) lines.push([picture]);
      else line.push(picture);
    }
    for (const line of lines) {
      const width = widthOf(line), high = Math.max(...line.map(({ height }) => height));
      if (x > GAP && x + width > WIDTH - GAP) { x = GAP; y += row + GAP; row = 0; }
      places.push({ text, pictures: line, scale, x, y, high });
      x += width + 2 * GAP;
      row = Math.max(row, LINE + Math.ceil(high * scale) + (scale > 1 ? high + 4 : 0));
    }
  }
  const page = createImage(WIDTH, y + row + GAP);
  for (let i = 0; i < page.data.length; i += 4) page.data.set(BACKDROP, i);
  for (const { text, pictures, scale, x, y, high } of places) {
    write(page, text, x, y);
    pictures.reduce((at, picture) => { stamp(page, picture, at, y + LINE, scale); return at + Math.ceil(picture.width * scale) + 2; }, x);
    if (scale > 1) pictures.reduce((at, picture) => { stamp(page, picture, at, y + LINE + high * scale + 4, 1); return at + picture.width + 2; }, x);
  }
  return page;
}

/** The sprites of a built sheet, without the empty pixels around them, each with its first frame from the other channels. */
export function picturesOf({ id, primarySheet, channels = {}, sprites }: PackDefinition, sheetOf: (file: string) => Image | null): Shown[] {
  const need = (file: string): Image => {
    const sheet = sheetOf(file);
    if (!sheet) throw new Error(`There is no ${file}`);
    return sheet;
  };
  const color = need(primarySheet), others = Object.values(channels).map(need);
  return Object.entries(sprites).map(([name, sprite]) => {
    const frames = ("frames" in sprite ? sprite.frames : [sprite]).map(({ x, y, w = 0, h = 0 }: FrameDef): Rect => ({ x, y, w, h }));
    // The same part of every frame, so that one sees how it moves
    const seen = frames.map((rect) => visibleBounds(crop(color, rect))).filter((rect) => rect !== null);
    const [left, top] = [Math.min(...seen.map(({ x }) => x)), Math.min(...seen.map(({ y }) => y))];
    const part = { w: Math.max(...seen.map(({ x, w }) => x + w)) - left, h: Math.max(...seen.map(({ y, h }) => y + h)) - top };
    const cut = (sheet: Image, { x, y }: Rect): Image => crop(sheet, { x: x + left, y: y + top, ...part });
    return { sheet: id, name, pictures: [...frames.map((rect) => cut(color, rect)), ...others.map((sheet) => cut(sheet, frames[0]))] };
  });
}
