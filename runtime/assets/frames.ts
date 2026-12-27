import type { FrameSheetClip, FrameSheetFile } from "../rendering/framesheet.ts";
import { createImage } from "./image.ts";
import type { Image } from "./image.ts";
import { AssetError } from "./manifest.ts";

/** What `frames.json` in the folder of the drawings can say. Everything has a default. All places are pixels from the top left. */
export type FrameSettings = Readonly<{
  /** The point that is drawn at the position of the figure. Default: the middle of the bottom edge. */
  pivot?: Readonly<{ x: number; y: number }>;
  /** Default: 1. 0.5 needs a quarter of the memory. */
  scale?: number;
  /** For clips that do not have their own. Default: 12. */
  fps?: number;
  clips?: Readonly<Record<string, Readonly<{
    fps?: number;
    /** Default: true. */
    loop?: boolean;
    /** Named places, one for each frame. null where a frame does not have it. */
    points?: Readonly<Record<string, readonly (readonly [number, number] | null)[]>>;
  }>>>;
}>;

/** A drawing on a canvas that has the same size in all frames. */
export type Drawing = Readonly<{ clip: string; image: Image }>;

export type PackedFrames = Readonly<{
  file: FrameSheetFile;
  pages: readonly Image[];
  /** How far a color of the result is from that of the drawings, on average, from 0 to 255. 0 if there were at most 255 colors. */
  error: number;
}>;

/** Height of a strip. Lower ones leave out more empty space, and need more draws. */
const STRIP = 96;
/** Pixels around each strip that repeat its neighbours, for smooth edges when it is drawn at another size. */
const BORDER = 2;
/** The rows of a page that hold its colors. */
const COLOR_ROWS = 2;
const LARGEST = 2048;

/** Light by sRGB value, and back in steps that are finer than one value. */
const LIGHT = Float64Array.from({ length: 256 }, (_, i) => (i <= 10.31475 ? i / 3294.6 : ((i / 255 + 0.055) / 1.055) ** 2.4));
const STEPS = 1 << 16;
const VALUE = Uint8Array.from({ length: STEPS + 1 }, (_, i) => {
  const light = i / STEPS;
  return Math.round(255 * (light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055));
});

/**
 * Pack drawings into a frame sheet. The order of the drawings is that of the frames in each clip.
 * Throws an `AssetError` that names everything that is wrong.
 */
export function packFrames(name: string, drawings: readonly Drawing[], settings: FrameSettings = {}): PackedFrames {
  const problems = settingsProblems(drawings, settings);
  if (problems.length) throw new AssetError(problems);
  const { width, height } = drawings[0].image;
  const { scale = 1, pivot = { x: width / 2, y: height } } = settings;

  const pictures = drawings.map(({ image }) => premultiplied(image, scale));
  const { palette, exact } = choosePalette(pictures);
  let [sum, count] = [0, 0];
  const nearest = createSearch(palette);
  const numbered = pictures.map(({ width, height, colors }) => {
    const numbers = new Uint8Array(width * height);
    for (let i = 0; i < colors.length; i++) {
      if (!colors[i]) continue;
      const found = nearest(colors[i]);
      numbers[i] = found.number;
      sum += found.distance;
      count++;
    }
    return { width, height, numbers };
  });

  const strips: Strip[] = [];
  const known = new Map<string, Strip[]>();
  const frames = numbered.map((picture) => {
    const own: { strip: Strip; dx: number; dy: number }[] = [];
    for (let y = 0; y < picture.height; y += STRIP) {
      const h = Math.min(STRIP, picture.height - y);
      const [from, to] = visibleColumns(picture, y, h);
      if (to < from) continue;
      const cut = cutStrip(picture, from, y, to - from + 1, h);
      // A pose that is held, or legs that stand still, are in the sheet once
      const alike = known.get(cut.key) ?? [];
      known.set(cut.key, alike);
      let strip = alike.find((other) => other.w === cut.w && other.pixels.every((value, i) => value === cut.pixels[i]));
      if (!strip) {
        strip = cut;
        alike.push(cut);
        strips.push(cut);
      }
      own.push({ strip, dx: from - pivot.x * scale, dy: y - pivot.y * scale });
    }
    return own;
  });
  const { width: pageWidth, heights } = place(strips);

  const pages = heights.map((height) => {
    const page = createImage(pageWidth, height);
    for (let i = 3; i < page.data.length; i += 4) page.data[i] = 255;
    palette.forEach((color, number) => {
      page.data.set([color >>> 24, (color >>> 16) & 255, (color >>> 8) & 255], number * 4);
      page.data.fill(color & 255, (pageWidth + number) * 4, (pageWidth + number) * 4 + 3);
    });
    return page;
  });
  for (const { page, channel, x, y, w, h, pixels } of strips) {
    const { data } = pages[page];
    for (let row = 0; row < h + 2 * BORDER; row++) {
      for (let column = 0; column < w + 2 * BORDER; column++) {
        data[((y - BORDER + row) * pageWidth + x - BORDER + column) * 4 + channel] = pixels[row * (w + 2 * BORDER) + column];
      }
    }
  }

  const round = (value: number) => Math.round(value * 100) / 100;
  const clips: Record<string, FrameSheetClip> = {};
  for (const clip of new Set(drawings.map((drawing) => drawing.clip))) {
    const own = settings.clips?.[clip] ?? {};
    const points = Object.entries(own.points ?? {}).map(([key, places]) =>
      [key, places.map((place) => place && [round(place[0] - pivot.x), round(place[1] - pivot.y)] as const)] as const);
    clips[clip] = {
      fps: own.fps ?? settings.fps ?? 12, loop: own.loop ?? true,
      ...(points.length && { points: Object.fromEntries(points) }),
      frames: frames.filter((_, i) => drawings[i].clip === clip).map((parts) =>
        parts.flatMap(({ strip: { page, channel, x, y, w, h }, dx, dy }) => [page, channel, x, y, w, h, round(dx), round(dy)])),
    };
  }
  return {
    file: {
      format: "arcane.frames", version: 1, colors: 256, width: pageWidth, scale,
      pages: heights.map((height, i) => ({ file: `${name}-${i}.png`, height })), clips,
    },
    pages, error: exact ? 0 : Math.sqrt(sum / 4 / Math.max(count, 1)),
  };
}

function settingsProblems(drawings: readonly Drawing[], { scale = 1, clips = {} }: FrameSettings): string[] {
  if (!drawings.length) return ["There are no drawings"];
  const problems: string[] = [];
  const { width, height } = drawings[0].image;
  const counts = new Map<string, number>();
  for (const { clip, image } of drawings) {
    const number = counts.get(clip) ?? 0;
    counts.set(clip, number + 1);
    if (image.width !== width || image.height !== height) {
      problems.push(`${clip}, frame ${number}, has ${image.width} x ${image.height} pixels, and the first drawing ${width} x ${height}. Draw all on a canvas of one size`);
    }
  }
  if (!(scale > 0 && scale <= 1)) problems.push(`scale must be more than 0 and at most 1, not ${scale}`);
  if (width * scale > LARGEST - 2 * BORDER) problems.push(`A drawing is ${width} pixels wide. The most is ${LARGEST - 2 * BORDER}. Use a scale of ${Math.floor((LARGEST - 2 * BORDER) / width * 100) / 100}`);
  for (const [clip, { points = {} }] of Object.entries(clips)) {
    const count = counts.get(clip);
    if (count === undefined) problems.push(`clips.${clip}: there are no drawings of it. There are ${[...counts.keys()].join(", ")}`);
    else for (const [point, places] of Object.entries(points)) {
      if (places.length !== count) problems.push(`clips.${clip}.points.${point} has ${places.length} places for ${count} frames`);
    }
  }
  return problems;
}

/** Colors times their alpha, each as one number: red, green, blue and alpha from the highest byte. 0 is nothing. */
type Premultiplied = Readonly<{ width: number; height: number; colors: Uint32Array }>;

function premultiplied(image: Image, scale: number): Premultiplied {
  return scale === 1 ? premultiply(image) : shrink(image, scale);
}

const toNumber = (r: number, g: number, b: number, a: number) => ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
const encode = (light: number) => VALUE[Math.round(Math.min(light, 1) * STEPS)];

function premultiply({ width, height, data }: Image): Premultiplied {
  const colors = new Uint32Array(width * height);
  for (let i = 0; i < colors.length; i++) {
    const at = i * 4;
    const alpha = data[at + 3];
    if (alpha === 255) {
      colors[i] = toNumber(data[at], data[at + 1], data[at + 2], 255);
    } else if (alpha) {
      const part = alpha / 255;
      colors[i] = toNumber(encode(LIGHT[data[at]] * part), encode(LIGHT[data[at + 1]] * part), encode(LIGHT[data[at + 2]] * part), alpha);
    }
  }
  return { width, height, colors };
}

/** Make a picture smaller. A pixel becomes the average of the light that falls on it. */
function shrink({ width, height, data }: Image, scale: number): Premultiplied {
  const [w, h] = [Math.max(1, Math.ceil(width * scale)), Math.max(1, Math.ceil(height * scale))];
  // First each row, and then each column
  const rows = new Float32Array(w * height * 4);
  const covers = (size: number) => {
    const parts: { from: number; weights: number[] }[] = [];
    for (let i = 0; i < size; i++) {
      const [start, end] = [i / scale, (i + 1) / scale];
      const from = Math.floor(start);
      const weights: number[] = [];
      for (let k = from; k < end; k++) weights.push((Math.min(end, k + 1) - Math.max(start, k)) * scale);
      parts.push({ from, weights });
    }
    return parts;
  };
  covers(w).forEach(({ from, weights }, x) => {
    for (let y = 0; y < height; y++) {
      const to = (y * w + x) * 4;
      for (let k = 0; k < weights.length && from + k < width; k++) {
        const at = (y * width + from + k) * 4;
        const alpha = data[at + 3] / 255 * weights[k];
        if (!alpha) continue;
        rows[to] += LIGHT[data[at]] * alpha;
        rows[to + 1] += LIGHT[data[at + 1]] * alpha;
        rows[to + 2] += LIGHT[data[at + 2]] * alpha;
        rows[to + 3] += alpha;
      }
    }
  });
  const colors = new Uint32Array(w * h);
  covers(h).forEach(({ from, weights }, y) => {
    for (let x = 0; x < w; x++) {
      let [r, g, b, a] = [0, 0, 0, 0];
      for (let k = 0; k < weights.length && from + k < height; k++) {
        const at = ((from + k) * w + x) * 4;
        r += rows[at] * weights[k];
        g += rows[at + 1] * weights[k];
        b += rows[at + 2] * weights[k];
        a += rows[at + 3] * weights[k];
      }
      const alpha = Math.round(a * 255);
      if (alpha) colors[y * w + x] = toNumber(encode(r), encode(g), encode(b), alpha);
    }
  });
  return { width: w, height: h, colors };
}

/** At most 256 colors for all pictures. The first is nothing. If the pictures have no more, they are exactly theirs. */
function choosePalette(pictures: readonly Premultiplied[]): { palette: number[]; exact: boolean } {
  const all = new Set<number>([0]);
  search: for (const { colors } of pictures) {
    for (const color of colors) {
      if (all.add(color).size > 256) break search;
    }
  }
  if (all.size <= 256) return { palette: chain([...all]), exact: true };

  const counts = new Map<number, number>();
  let total = 0;
  // A sample is enough. The step has no factor in common with the width of most pictures
  const step = pictures.reduce((sum, { colors }) => sum + colors.length, 0) > 4e6 ? 7 : 1;
  for (const { colors } of pictures) {
    for (let i = 0; i < colors.length; i += step) {
      if (!colors[i]) continue;
      counts.set(colors[i], (counts.get(colors[i]) ?? 0) + 1);
      total++;
    }
  }
  // Flat areas show a wrong color most, so the colors that cover much stay as they are
  const flat = [...counts].filter(([, count]) => count > total / 500).sort((a, b) => b[1] - a[1]).slice(0, 64).map(([color]) => color);
  const near = new Map<number, { sums: number[]; weight: number }>();
  for (const [color, count] of counts) {
    const key = (color >>> 2) & 0x3f3f3f3f;
    const group = near.get(key) ?? { sums: [0, 0, 0, 0], weight: 0 };
    near.set(key, group);
    channels(color).forEach((value, i) => { group.sums[i] += value * count; });
    group.weight += count;
  }
  // The square root, so that small things such as eyes keep their colors
  const groups = [...near.values()].map(({ sums, weight }) => ({ at: sums.map((sum) => sum / weight), weight: Math.sqrt(weight) }))
    .sort((a, b) => b.weight - a.weight).slice(0, 40000);
  const free = medianCut(groups, 255 - flat.length);
  const centers = [...flat.map(channels), ...free];
  for (let round = 0; round < 5; round++) {
    const sums = centers.map(() => [0, 0, 0, 0, 0]);
    for (const { at, weight } of groups) {
      const sum = sums[closest(centers, at)];
      for (let i = 0; i < 4; i++) sum[i] += at[i] * weight;
      sum[4] += weight;
    }
    for (let i = flat.length; i < centers.length; i++) if (sums[i][4]) centers[i] = sums[i].slice(0, 4).map((value) => value / sums[i][4]);
  }
  const palette = new Set([0, ...centers.map(([r, g, b, a]) => toNumber(Math.round(r), Math.round(g), Math.round(b), Math.round(a)))]);
  return { palette: chain([...palette]), exact: false };
}

const channels = (color: number) => [color >>> 24, (color >>> 16) & 255, (color >>> 8) & 255, color & 255];

function closest(centers: readonly number[][], [r, g, b, a]: readonly number[]): number {
  let [best, distance] = [0, Infinity];
  for (let i = 0; i < centers.length; i++) {
    const center = centers[i];
    const d = (center[0] - r) ** 2 + (center[1] - g) ** 2 + (center[2] - b) ** 2 + (center[3] - a) ** 2;
    if (d < distance) [best, distance] = [i, d];
  }
  return best;
}

/** Split the group that is spread most, again and again. */
function medianCut(groups: readonly { at: number[]; weight: number }[], count: number): number[][] {
  const measure = (members: readonly { at: number[]; weight: number }[]) => {
    const weight = members.reduce((sum, one) => sum + one.weight, 0);
    const mean = [0, 1, 2, 3].map((i) => members.reduce((sum, one) => sum + one.at[i] * one.weight, 0) / weight);
    const spread = [0, 1, 2, 3].map((i) => members.reduce((sum, one) => sum + (one.at[i] - mean[i]) ** 2 * one.weight, 0));
    return { members, mean, axis: spread.indexOf(Math.max(...spread)), spread: Math.max(...spread) };
  };
  const boxes = [measure(groups)];
  while (boxes.length < count) {
    const widest = boxes.reduce((best, box, i) => (box.spread > boxes[best].spread ? i : best), 0);
    const { members, mean, axis, spread } = boxes[widest];
    if (!spread) break;
    const low = members.filter(({ at }) => at[axis] <= mean[axis]);
    const high = members.filter(({ at }) => at[axis] > mean[axis]);
    if (!low.length || !high.length) break;
    boxes.splice(widest, 1, measure(low), measure(high));
  }
  return boxes.map(({ mean }) => mean);
}

/** Colors that look alike get numbers next to each other, which makes the files smaller. 0 stays the first. */
function chain(colors: number[]): number[] {
  const left = colors.filter(Boolean).map(channels);
  const order = [[0, 0, 0, 0]];
  while (left.length) order.push(...left.splice(closest(left, order.at(-1)!), 1));
  return order.map(([r, g, b, a]) => toNumber(r, g, b, a));
}

/** Finds the number of the nearest color, and remembers it. */
function createSearch(palette: readonly number[]) {
  const centers = palette.map(channels);
  const found = new Map<number, { number: number; distance: number }>();
  return (color: number) => {
    let result = found.get(color);
    if (!result) {
      const at = channels(color);
      const number = closest(centers, at);
      result = { number, distance: centers[number].reduce((sum, value, i) => sum + (value - at[i]) ** 2, 0) };
      found.set(color, result);
    }
    return result;
  };
}

type Numbered = Readonly<{ width: number; height: number; numbers: Uint8Array }>;
/** `pixels` has a border around it. `x` and `y` are the first pixel inside of the border. */
type Strip = { page: number; channel: number; x: number; y: number; w: number; h: number; pixels: Uint8Array; key: string };

/** The first and the last column that has something, between two rows. */
function visibleColumns({ width, numbers }: Numbered, y: number, h: number): [number, number] {
  let [from, to] = [width, -1];
  for (let row = y; row < y + h; row++) {
    const start = row * width;
    for (let x = 0; x < from; x++) if (numbers[start + x]) from = x;
    for (let x = width - 1; x > to; x--) if (numbers[start + x]) to = x;
  }
  return [from, to];
}

function cutStrip({ width, height, numbers }: Numbered, x: number, y: number, w: number, h: number): Strip {
  const [columns, rows] = [w + 2 * BORDER, h + 2 * BORDER];
  const pixels = new Uint8Array(columns * rows);
  let hash = 2166136261;
  for (let row = 0; row < rows; row++) {
    const from = y - BORDER + row;
    if (from < 0 || from >= height) continue;
    for (let column = 0; column < columns; column++) {
      const at = x - BORDER + column;
      if (at < 0 || at >= width) continue;
      const value = numbers[from * width + at];
      pixels[row * columns + column] = value;
      if (value) hash = Math.imul(hash ^ (value + row * 7919 + column * 104729), 16777619);
    }
  }
  return { page: 0, channel: 0, x: 0, y: 0, w, h, pixels, key: `${w} ${h} ${hash}` };
}

/** Give each strip a place, in pages of the size that takes the least memory. */
function place(strips: Strip[]): { width: number; heights: number[] } {
  strips.sort((a, b) => b.h - a.h || b.w - a.w);
  const widest = Math.max(...strips.map(({ w }) => w), 256 - 2 * BORDER) + 2 * BORDER;
  let best = { width: 0, height: 0, cost: Infinity };
  for (let width = 256; width <= LARGEST; width *= 2) {
    if (width < widest) continue;
    for (let height = 256; height <= LARGEST; height += 32) {
      const heights = shelve(strips, width, height);
      // Each page is a file and a draw call of its own, so another one has to save at least a quarter of a megabyte
      const cost = heights.reduce((sum, h) => sum + h, 0) * width + heights.length * 65536;
      if (cost < best.cost) best = { width, height, cost };
    }
  }
  return { width: best.width, heights: shelve(strips, best.width, best.height) };
}

/** Put the strips on shelves, those of one height next to each other. Returns the heights of the pages. */
function shelve(strips: readonly Strip[], width: number, height: number): number[] {
  const planes: { used: number; shelves: { y: number; h: number; x: number }[] }[] = [];
  for (const strip of strips) {
    const [w, h] = [strip.w + 2 * BORDER, strip.h + 2 * BORDER];
    let done = false;
    for (let i = 0; !done; i++) {
      const plane = planes[i] ??= { used: COLOR_ROWS, shelves: [] };
      let shelf = plane.shelves.find((one) => one.h >= h && one.x + w <= width);
      if (!shelf && plane.used + h <= height) {
        shelf = { y: plane.used, h, x: 0 };
        plane.shelves.push(shelf);
        plane.used += h;
      }
      if (!shelf) continue;
      Object.assign(strip, { page: Math.floor(i / 3), channel: i % 3, x: shelf.x + BORDER, y: shelf.y + BORDER });
      shelf.x += w;
      done = true;
    }
  }
  const heights: number[] = [];
  planes.forEach(({ used }, i) => { heights[Math.floor(i / 3)] = Math.max(heights[Math.floor(i / 3)] ?? 0, used); });
  return heights;
}
