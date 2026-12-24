import { cellRect } from "./sheet.ts";
import { createImage, crop, paste, pixel } from "./image.ts";
import type { Image } from "./image.ts";
import type { AssetManifest } from "./manifest.ts";

/** Something a generator reads. The name is the source ID or the file. */
export type Input = Readonly<{ name: string } & ({ text: string } | { image: Image })>;

/** A tool that makes an image from its inputs and settings, and from nothing else. */
export type Generator = Readonly<{
  version: string;
  generate: (inputs: readonly Input[], params: Readonly<Record<string, unknown>>, frame: AssetManifest["frame"]) => Image;
}>;

/** Join cells in one row. */
function strip(cells: readonly Image[], frame: AssetManifest["frame"]): Image {
  const image = createImage(cells.length * frame.w, frame.h);
  cells.forEach((cell, i) => paste(image, cell, i * frame.w, 0));
  return image;
}

function color(text: unknown, name: string): number[] {
  const match = typeof text === "string" && /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(text);
  if (!match) throw new Error(`the color of "${name}" must look like #40a0ff or #40a0ff80, not ${JSON.stringify(text)}`);
  return (match[1] + (match[2] ?? "ff")).match(/../g)!.map((part) => parseInt(part, 16));
}

/**
 * Cells drawn as text, one letter for each pixel. A line that starts with "=" begins a cell. `colors` maps letters
 * to colors and "." is transparent. Letters without a color are an error, unless `others` is "transparent".
 * That is how one drawing also gives the channels: read it again with other colors.
 */
function pixelText(inputs: readonly Input[], params: Readonly<Record<string, unknown>>, frame: AssetManifest["frame"]): Image {
  const [input] = inputs;
  if (inputs.length !== 1 || !("text" in input)) throw new Error("it needs one text file as input");
  const colors = new Map(Object.entries((params.colors ?? {}) as object).map(([letter, value]) => [letter, color(value, letter)]));
  if (colors.size === 0) throw new Error('params.colors must map letters to colors, for example { "k": "#202030" }');
  const cells: { image: Image; line: number; rows: number }[] = [];
  input.text.split(/\r?\n/).forEach((line, i) => {
    const at = `${input.name}, line ${i + 1}`;
    if (line.startsWith("=")) {
      cells.push({ image: createImage(frame.w, frame.h), line: i + 1, rows: 0 });
      return;
    }
    const cell = cells.at(-1);
    if (!cell) return; // Notes above the first cell
    if (line.trim() === "") return;
    if (line.length !== frame.w) throw new Error(`${at}: ${line.length} pixels in a frame that is ${frame.w} wide`);
    if (cell.rows < frame.h) {
      [...line].forEach((letter, x) => {
        const rgba = colors.get(letter);
        if (rgba) cell.image.data.set(rgba, (cell.rows * frame.w + x) * 4);
        else if (letter !== "." && params.others !== "transparent") throw new Error(`${at}: "${letter}" has no color`);
      });
    }
    cell.rows++;
  });
  if (cells.length === 0) throw new Error(`${input.name} has no cell. A line that starts with "=" begins one`);
  const wrong = cells.find((cell) => cell.rows !== frame.h);
  if (wrong) throw new Error(`${input.name}: the cell at line ${wrong.line} has ${wrong.rows} rows in a frame that is ${frame.h} high`);
  return strip(cells.map((cell) => cell.image), frame);
}

/** Mix two frames. Where only one is visible, the result is half transparent. */
function blend(a: Image, b: Image): Image {
  const result = createImage(a.width, a.height);
  for (let at = 0; at < result.data.length; at += 4) {
    const [alphaA, alphaB] = [a.data[at + 3], b.data[at + 3]];
    const total = alphaA + alphaB;
    if (total === 0) continue;
    for (let i = 0; i < 3; i++) result.data[at + i] = Math.round((a.data[at + i] * alphaA + b.data[at + i] * alphaB) / total);
    result.data[at + 3] = Math.round(total / 2);
  }
  return result;
}

/** How far a pixel may move between two frames, in each direction, is twice this. */
const REACH = 3;
/** Cost of each pixel of movement, so that flat areas stay where they are. */
const MOVE_COST = 400;

/**
 * Find for each pixel the movement that explains both frames best, and take its color from the first.
 * It compares 3 x 3 pixels that lie at equal distances before and after the pixel. No color is mixed.
 */
function follow(a: Image, b: Image): Image {
  const result = createImage(a.width, a.height);
  const moves: { x: number; y: number }[] = [];
  for (let y = -REACH; y <= REACH; y++) for (let x = -REACH; x <= REACH; x++) moves.push({ x, y });
  // Shortest first, and the first of equal costs wins
  moves.sort((m, n) => m.x * m.x + m.y * m.y - (n.x * n.x + n.y * n.y) || m.y - n.y || m.x - n.x);
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      let best = { cost: Infinity, x: 0, y: 0 };
      for (const move of moves) {
        let cost = (Math.abs(move.x) + Math.abs(move.y)) * MOVE_COST;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const before = pixel(a, x - move.x + dx, y - move.y + dy);
            const after = pixel(b, x + move.x + dx, y + move.y + dy);
            for (let i = 0; i < 4; i++) cost += (before[i] - after[i]) ** 2;
          }
        }
        if (cost < best.cost) best = { cost, x: move.x, y: move.y };
      }
      result.data.set(pixel(a, x - best.x, y - best.y), (y * a.width + x) * 4);
    }
  }
  return result;
}

/** The frame halfway between two others. `pairs` lists the cells and `method` is "blend" or "follow". */
function interpolate(inputs: readonly Input[], params: Readonly<Record<string, unknown>>, frame: AssetManifest["frame"]): Image {
  const [input] = inputs;
  if (inputs.length !== 1 || !("image" in input)) throw new Error("it needs one image as input");
  const { image } = input;
  const count = Math.floor(image.width / frame.w) * Math.floor(image.height / frame.h);
  const { pairs, method } = params as { pairs?: unknown; method?: unknown };
  const isCell = (cell: unknown) => Number.isInteger(cell) && (cell as number) >= 0 && (cell as number) < count;
  if (!Array.isArray(pairs) || !pairs.length || !pairs.every((pair) => Array.isArray(pair) && pair.length === 2 && pair.every(isCell))) {
    throw new Error(`params.pairs must be a list of two cells each, from the ${count} cells of ${input.name}`);
  }
  if (method !== "blend" && method !== "follow") throw new Error('params.method must be "blend" or "follow"');
  const between = method === "blend" ? blend : follow;
  const cell = (index: number) => crop(image, cellRect(image, frame, index));
  return strip((pairs as number[][]).map(([from, to]) => between(cell(from), cell(to))), frame);
}

/**
 * The generators that come with the engine. They give the same pixels for the same inputs, so a build runs them again
 * when an input changes. Raise the version when the pixels change. Any other tool runs only when someone asks for it.
 */
export const GENERATORS: Readonly<Record<string, Generator>> = {
  "pixel-text": { version: "1", generate: pixelText },
  interpolate: { version: "1", generate: interpolate },
};
