import type { FrameSheetClip, FrameSheetFile } from "../rendering/framesheet.ts";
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

/**
 * A drawing on a canvas that has the same size in all frames. `image` is read once, so a getter can decode it then: large
 * drawings with their empty canvas take gigabytes together.
 */
export type Drawing = Readonly<{ clip: string; image: Image }>;

type Size = Readonly<{ width: number; height: number }>;

/** One byte for each pixel. The first four rows are the colors: red, green and blue times alpha, and alpha. The rest are their numbers. */
export type FramePage = Readonly<{ width: number; height: number; data: Uint8Array }>;

export type PackedFrames = Readonly<{
  file: FrameSheetFile;
  /** The size of the drawings. */
  canvas: Size;
  pages: readonly FramePage[];
  /** How far a color of the result is from that of the drawings, on average, from 0 to 255. 0 if there were at most 255 colors. */
  error: number;
}>;

/** Empty space in pixels that one more strip has to save. Less makes smaller sheets, and more draws for each frame. */
const STRIP_COST = 2000;
/** A drawing is cut between rows at multiples of this, and a strip is no taller than that. */
const [STEP, TALLEST_STRIP] = [8, 256];
/** Parts next to each other, such as two legs, are strips of their own if so many columns between them are empty. */
const GAP = 16;
/** Pixels around each strip that repeat its neighbours, for smooth edges when it is drawn at another size. */
const BORDER = 2;
/** The rows of a page that hold its colors. */
const COLOR_ROWS = 4;
/** Every device takes this. A page is a file and a draw call of its own, so it may be twice as tall as it is wide. */
const [WIDEST, TALLEST] = [2048, 4096];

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
  const { scale = 1 } = settings;
  const canvases: Size[] = [];
  const pictures = drawings.map(({ image }) => {
    canvases.push({ width: image.width, height: image.height });
    return cropped(premultiplied(image, scale > 0 && scale <= 1 ? scale : 1));
  });
  const problems = settingsProblems(drawings, canvases, settings);
  if (problems.length) throw new AssetError(problems);
  const [canvas] = canvases;
  const { pivot = { x: canvas.width / 2, y: canvas.height } } = settings;

  const { palette, exact } = choosePalette(pictures);
  let [sum, count] = [0, 0];
  const nearest = createSearch(palette);
  const numbered = pictures.map(({ left, top, width, height, colors }) => {
    const numbers = new Uint8Array(width * height);
    for (let i = 0; i < colors.length; i++) {
      if (!colors[i]) continue;
      const found = nearest(colors[i]);
      numbers[i] = found.number;
      sum += found.distance;
      count++;
    }
    return { left, top, width, height, numbers };
  });

  const strips: Strip[] = [];
  const known = new Map<string, Strip[]>();
  const frames = numbered.map((picture) => {
    const own: { strip: Strip; dx: number; dy: number }[] = [];
    for (const { x, y, w, h } of findStrips(picture)) {
      const cut = cutStrip(picture, x, y, w, h);
      // A pose that is held, or legs that stand still, are in the sheet once
      const alike = known.get(cut.key) ?? [];
      known.set(cut.key, alike);
      let strip = alike.find((other) => other.w === cut.w && other.pixels.every((value, i) => value === cut.pixels[i]));
      if (!strip) {
        strip = cut;
        alike.push(cut);
        strips.push(cut);
      }
      own.push({ strip, dx: picture.left + x - pivot.x * scale, dy: picture.top + y - pivot.y * scale });
    }
    return own;
  });
  const { width: pageWidth, heights } = place(strips);

  const pages = heights.map((height) => {
    const data = new Uint8Array(pageWidth * height);
    palette.forEach((color, number) => channels(color).forEach((value, row) => { data[row * pageWidth + number] = value; }));
    return { width: pageWidth, height, data };
  });
  for (const { page, x, y, w, h, pixels } of strips) {
    const columns = w + 2 * BORDER;
    for (let row = 0; row < h + 2 * BORDER; row++) {
      pages[page].data.set(pixels.subarray(row * columns, (row + 1) * columns), (y - BORDER + row) * pageWidth + x - BORDER);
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
        parts.flatMap(({ strip: { page, x, y, w, h }, dx, dy }) => [page, x, y, w, h, round(dx), round(dy)])),
    };
  }
  return {
    file: {
      format: "arcane.frames", version: 2, colors: 256, width: pageWidth, scale,
      pages: heights.map((height, i) => ({ file: `${name}-${i}.png`, height })), clips,
    },
    canvas, pages, error: exact ? 0 : Math.sqrt(sum / 4 / Math.max(count, 1)),
  };
}

function settingsProblems(drawings: readonly Drawing[], canvases: readonly Size[], { scale = 1, clips = {} }: FrameSettings): string[] {
  if (!drawings.length) return ["There are no drawings"];
  const problems: string[] = [];
  const { width, height } = canvases[0];
  const counts = new Map<string, number>();
  for (const [i, { clip }] of drawings.entries()) {
    const image = canvases[i];
    const number = counts.get(clip) ?? 0;
    counts.set(clip, number + 1);
    if (image.width !== width || image.height !== height) {
      problems.push(`${clip}, frame ${number}, has ${image.width} x ${image.height} pixels, and the first drawing ${width} x ${height}. Draw all on a canvas of one size`);
    }
  }
  if (!(scale > 0 && scale <= 1)) problems.push(`scale must be more than 0 and at most 1, not ${scale}`);
  if (width * scale > WIDEST - 2 * BORDER) problems.push(`A drawing is ${width} pixels wide. The most is ${WIDEST - 2 * BORDER}. Use a scale of ${Math.floor((WIDEST - 2 * BORDER) / width * 100) / 100}`);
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

/** What is seen of a picture, and how far it is from the edges of the canvas. */
type Cropped = Premultiplied & Readonly<{ left: number; top: number }>;

function cropped({ width, height, colors }: Premultiplied): Cropped {
  let [left, top, right, bottom] = [width, height, 0, 0];
  for (let y = 0; y < height; y++) {
    const start = y * width;
    let x = 0;
    while (x < width && !colors[start + x]) x++;
    if (x === width) continue;
    left = Math.min(left, x);
    for (x = width; !colors[start + x - 1];) x--;
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = y + 1;
  }
  if (!bottom) return { left: 0, top: 0, width: 0, height: 0, colors: new Uint32Array(0) };
  const [w, h] = [right - left, bottom - top];
  const seen = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) seen.set(colors.subarray((top + y) * width + left, (top + y) * width + right), y * w);
  return { left, top, width: w, height: h, colors: seen };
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

type Numbered = Readonly<{ left: number; top: number; width: number; height: number; numbers: Uint8Array }>;
type Rect = Readonly<{ x: number; y: number; w: number; h: number }>;
/** `pixels` has a border around it. `x` and `y` are the first pixel inside of the border. */
type Strip = { page: number; x: number; y: number; w: number; h: number; pixels: Uint8Array; key: string };

/**
 * Where to cut a drawing, so that its strips hold little that is empty. Of all ways to cut it between rows it takes the
 * one with the least area and strips. What an arm needs is not what a leg needs, so strips of one height waste a lot.
 */
function findStrips({ width, height, numbers }: Numbered): Rect[] {
  const seen = (from: number, to: number) => {
    const columns = new Uint8Array(width);
    for (let at = from * width; at < Math.min(to, height) * width; at++) if (numbers[at]) columns[at % width] = 1;
    return columns;
  };
  const count = Math.ceil(height / STEP);
  const rows = Array.from({ length: count }, (_, i) => seen(i * STEP, (i + 1) * STEP));
  // The least cost of everything above each cut, and where the strips that end there begin
  const best = Array.from({ length: count + 1 }, (_, i) => ({ cost: i ? Infinity : 0, from: 0 }));
  for (let from = 0; from < count; from++) {
    const columns = new Uint8Array(width);
    for (let to = from + 1; to <= Math.min(count, from + TALLEST_STRIP / STEP); to++) {
      rows[to - 1].forEach((value, x) => { if (value) columns[x] = 1; });
      const tall = Math.min(height, to * STEP) - from * STEP + 2 * BORDER;
      const cost = partsOf(columns).reduce((sum, [left, right]) => sum + (right - left + 2 * BORDER) * tall + STRIP_COST, best[from].cost);
      if (cost < best[to].cost) best[to] = { cost, from };
    }
  }
  const strips: Rect[] = [];
  for (let to = count; to > 0; to = best[to].from) {
    const [from, end] = [best[to].from * STEP, Math.min(height, to * STEP)];
    for (const [left, right] of partsOf(seen(from, end))) {
      const isEmpty = (y: number) => numbers.subarray(y * width + left, y * width + right).every((value) => !value);
      let [y, below] = [from, end];
      while (isEmpty(y)) y++;
      while (isEmpty(below - 1)) below--;
      strips.push({ x: left, y, w: right - left, h: below - y });
    }
  }
  return strips.reverse();
}

/** From and to of the columns that have something. Small gaps between them are left in. */
function partsOf(columns: Uint8Array): [number, number][] {
  const parts: [number, number][] = [];
  for (let x = columns.indexOf(1); x >= 0;) {
    const gap = columns.indexOf(0, x);
    const end = gap < 0 ? columns.length : gap;
    const last = parts.at(-1);
    if (last && x - last[1] < GAP) last[1] = end;
    else parts.push([x, end]);
    x = columns.indexOf(1, end);
  }
  return parts;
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
  return { page: 0, x: 0, y: 0, w, h, pixels, key: `${w} ${h} ${hash}` };
}

/** Give each strip a place, in pages of the size that takes the least memory. */
function place(strips: Strip[]): { width: number; heights: number[] } {
  strips.sort((a, b) => b.h - a.h || b.w - a.w);
  const widest = Math.max(...strips.map(({ w }) => w), 256 - 2 * BORDER) + 2 * BORDER;
  const tallest = COLOR_ROWS + Math.max(...strips.map(({ h }) => h), 0) + 2 * BORDER;
  let best = { width: 0, height: 0, cost: Infinity };
  for (let width = 256; width <= WIDEST; width *= 2) {
    if (width < widest) continue;
    for (let height = 256; height <= TALLEST; height += 64) {
      if (height < tallest) continue;
      const heights = shelve(strips, width, height);
      // Each page is a file and a draw call of its own, so another one has to save at least a quarter of a megabyte
      const cost = heights.reduce((sum, h) => sum + h, 0) * width + heights.length * 0.25 * 2 ** 20;
      if (cost < best.cost) best = { width, height, cost };
    }
  }
  return { width: best.width, heights: shelve(strips, best.width, best.height) };
}

/** Put the strips on shelves, those of one height next to each other. Returns the heights of the pages. */
function shelve(strips: readonly Strip[], width: number, height: number): number[] {
  const pages: { used: number; shelves: { y: number; h: number; x: number }[] }[] = [];
  for (const strip of strips) {
    const [w, h] = [strip.w + 2 * BORDER, strip.h + 2 * BORDER];
    let done = false;
    for (let i = 0; !done; i++) {
      const page = pages[i] ??= { used: COLOR_ROWS, shelves: [] };
      let shelf = page.shelves.find((one) => one.h >= h && one.x + w <= width);
      if (!shelf && page.used + h <= height) {
        shelf = { y: page.used, h, x: 0 };
        page.shelves.push(shelf);
        page.used += h;
      }
      if (!shelf) continue;
      Object.assign(strip, { page: i, x: shelf.x + BORDER, y: shelf.y + BORDER });
      shelf.x += w;
      done = true;
    }
  }
  return pages.map(({ used }) => used);
}
