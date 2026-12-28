import type { PuppetFile } from "../rig/puppet.ts";
import type { SkeletonSource } from "../rig/types.ts";
import { createImage, encodeLight, shrinkLight, visibleBounds } from "./image.ts";
import type { Image } from "./image.ts";
import { AssetError } from "./manifest.ts";

type Point = readonly [x: number, y: number];

/** How to cut a painting. All places are pixels of the painting, from the top left. */
export type CutSettings = Readonly<{
  /** Files by name, next to this one. The first is the painting, and others have what is behind a part. All have one size. */
  pictures: Readonly<Record<string, string>>;
  /** The point that is drawn at the position of the figure, such as the ground between the feet. */
  origin: Point;
  /** Size in the game: how many units one pixel of the painting has. Default: 1. */
  scale?: number;
  /** How many pixels of texture one of the painting gets. Default: twice `scale`, for sharp screens, and at most 1. */
  detail?: number;
  /** For paintings without transparency: the color behind the figure, such as "#ff00ff". */
  background?: string;
  bones: Readonly<Record<string, Readonly<{
    parent?: string;
    /** Where the bone turns, and where it ends. */
    at: Point;
    to: Point;
    /** How far it reaches compared with other bones, for a thick part. Default: 1. */
    reach?: number;
  }>>>;
  /** The last bones of legs and arms with two bones and an end, such as `front-foot`. See `placePuppet()`. */
  limbs?: readonly string[];
  /** From the back to the front. */
  layers: readonly (CutLayer | LayerCopy)[];
}>;

export type CutLayer = Readonly<{
  id: string;
  /** Which of the pictures. Default: the first. */
  picture?: string;
  /** What is cut out. Default: everything. */
  outline?: readonly Point[];
  /** Pixels over which the edge gets soft where the outline goes through the painting, such as at a shoulder. Default: 0. */
  fade?: number;
  /** The bones that bend it. */
  bones: readonly string[];
  /** 2 bends as softly as cloth, 8 only at the joints. Default: 5. */
  stiff?: number;
  /** Distance of the points that bend. Default: 34. */
  grid?: number;
  /** Not drawn. Only there to be copied. */
  hidden?: boolean;
}>;

/** The leg on the far side is the near one again, darker and a little to the side. Its bones are copied too: `copy` in their names becomes `id`. */
export type LayerCopy = Readonly<{
  id: string;
  copy: string;
  shift?: Point;
  /** Red, green and blue, from 0 to 1. */
  tint?: readonly [number, number, number];
}>;

export type Cutout = Readonly<{ file: PuppetFile; picture: Image }>;

/** Clear pixels between two parts in the texture. */
const GAP = 2;
const LARGEST = 2048;
const isPoint = (value: unknown): value is Point => Array.isArray(value) && value.length === 2 && value.every(Number.isFinite);

/**
 * Cut a painting into layers of triangles that bones bend.
 * Throws an `AssetError` that names everything that is wrong.
 *
 * @param pictures - By the names in `settings.pictures`.
 */
export function cutPuppet(id: string, pictures: Readonly<Record<string, Image>>, settings: CutSettings): Cutout {
  const problems = cutProblems(pictures, settings);
  if (problems.length) throw new AssetError(problems);
  const { origin, scale = 1, detail = Math.min(1, scale * 2), background, limbs = [] } = settings;
  const first = Object.keys(settings.pictures)[0];
  const clear = Object.fromEntries(Object.entries(pictures).map(([name, image]) => [name, background ? withoutBackground(image, background) : image]));

  const bones = new Map(Object.entries(settings.bones));
  const ends = [...limbs];
  const layers = settings.layers.map((layer) => {
    if (!("copy" in layer)) return { ...layer, shift: [0, 0] as Point, tint: undefined };
    const { id, copy, shift = [0, 0], tint } = layer;
    const original = settings.layers.find((other): other is CutLayer => other.id === copy)!;
    const renamed = (name: string) => name.replace(copy, id);
    for (const name of original.bones) {
      const { parent, at, to, reach } = bones.get(name)!;
      const moved = ([x, y]: Point): Point => [x + shift[0], y + shift[1]];
      bones.set(renamed(name), { parent: parent !== undefined && original.bones.includes(parent) ? renamed(parent) : parent, at: moved(at), to: moved(to), reach });
      if (limbs.includes(name)) ends.push(renamed(name));
    }
    return { ...original, id, bones: original.bones.map(renamed), shift, tint, hidden: false };
  }).filter(({ hidden }) => !hidden);

  const parts = layers.map((layer) => {
    const { outline, fade = 0, picture = first, tint, shift, grid = 34, stiff = 5 } = layer;
    let image = outline ? cutOut(clear[picture], outline, fade) : clear[picture];
    const bounds = visibleBounds(image);
    if (!bounds) throw new AssetError([`layers.${layer.id}: there is nothing of the painting inside its outline`]);
    // One clear pixel around it, so that its edge is as smooth as in the painting
    const [x, y, w, h] = [bounds.x - 1, bounds.y - 1, bounds.w + 2, bounds.h + 2];
    image = part(image, x, y, w, h, tint);
    const { points, triangles } = net(image, grid);
    return { id: layer.id, image: shrunk(image, detail), points, triangles, w, h, weights: weightsOf(points.map(([px, py]) => [px + x + shift[0], py + y + shift[1]]), layer.bones.map((name) => bones.get(name)!), stiff), at: [x + shift[0], y + shift[1]], bones: layer.bones };
  });
  const { width, height, places } = shelves(parts.map(({ image }) => image));
  if (height > LARGEST) throw new AssetError([`The parts need a texture of ${width} x ${height} pixels, and the most is ${LARGEST}. Use a detail of less than ${detail}`]);
  const picture = createImage(width, height);
  parts.forEach(({ image }, i) => {
    const { x, y } = places[i];
    for (let row = 0; row < image.height; row++) {
      picture.data.set(image.data.subarray(row * image.width * 4, (row + 1) * image.width * 4), ((y + row) * width + x) * 4);
    }
  });
  bleed(picture);

  const round = (value: number, digits: number) => Number(value.toFixed(digits));
  return {
    picture,
    file: {
      format: "arcane.puppet", version: 1, picture: `${id}.png`, limbs: ends,
      skeleton: skeletonOf(id, bones, origin, scale),
      layers: parts.map(({ id, points, triangles, weights, at, w, h, image, bones }, i) => ({
        id, bones,
        positions: points.flatMap(([x, y]) => [round((x + at[0] - origin[0]) * scale, 2), round((y + at[1] - origin[1]) * scale, 2)]),
        uvs: points.flatMap(([x, y]) => [round((places[i].x + x / w * image.width) / width, 5), round((places[i].y + y / h * image.height) / height, 5)]),
        triangles: triangles.flat(),
        weights: weights.flat().map((weight) => round(weight, 3)),
      })),
    },
  };
}

function cutProblems(images: Readonly<Record<string, Image>>, { pictures, origin, scale = 1, detail = 1, background, bones, limbs = [], layers }: CutSettings): string[] {
  const problems: string[] = [];
  const names = Object.keys(pictures ?? {});
  if (!names.length) return ["pictures: there has to be at least one, such as { \"front\": \"fox.png\" }"];
  const { width, height } = images[names[0]];
  for (const name of names) {
    if (images[name].width !== width || images[name].height !== height) problems.push(`pictures.${name} has ${images[name].width} x ${images[name].height} pixels, and ${names[0]} ${width} x ${height}. All need one size`);
  }
  if (!isPoint(origin)) problems.push("origin: has to be two numbers, such as [560, 900]");
  if (!(scale > 0)) problems.push(`scale: has to be more than 0, not ${scale}`);
  if (!(detail > 0 && detail <= 1)) problems.push(`detail: has to be more than 0 and at most 1, not ${detail}`);
  if (background !== undefined && !/^#[0-9a-f]{6}$/i.test(background)) problems.push(`background: has to be a color such as "#ff00ff", not ${JSON.stringify(background)}`);
  if (!bones || !Object.keys(bones).length) return [...problems, "bones: there has to be at least one"];
  const known = Object.keys(bones).join(", ");
  for (const [id, { parent, at, to, reach = 1 }] of Object.entries(bones)) {
    if (parent !== undefined && !Object.hasOwn(bones, parent)) problems.push(`bones.${id}.parent: there is no bone "${parent}". Known: ${known}`);
    for (const [key, point] of [["at", at], ["to", to]] as const) if (!isPoint(point)) problems.push(`bones.${id}.${key}: has to be two numbers`);
    if (isPoint(at) && isPoint(to) && at[0] === to[0] && at[1] === to[1]) problems.push(`bones.${id}: it ends where it begins`);
    if (!(reach > 0)) problems.push(`bones.${id}.reach: has to be more than 0, not ${reach}`);
    const path = [id];
    for (let next = parent; next !== undefined && Object.hasOwn(bones, next); next = bones[next].parent) {
      if (path.includes(next)) {
        if (next === id) problems.push(`bones.${id}: the bones hang on each other in a circle: ${[...path, id].join(" -> ")}`);
        break;
      }
      path.push(next);
    }
  }
  for (const id of limbs) {
    if (!Object.hasOwn(bones, id)) problems.push(`limbs: there is no bone "${id}". Known: ${known}`);
    else if (bones[bones[id].parent ?? ""]?.parent === undefined) problems.push(`limbs: "${id}" has to be the last of three bones, such as a thigh, a shin and a foot`);
  }
  if (!Array.isArray(layers) || !layers.length) return [...problems, "layers: there has to be at least one"];
  const cut = new Map(layers.filter((layer): layer is CutLayer => !("copy" in layer)).map((layer) => [layer.id, layer]));
  const seen = new Set<string>();
  for (const layer of layers) {
    const at = `layers.${layer.id}`;
    if (seen.has(layer.id)) problems.push(`${at}: there are two layers with this id`);
    seen.add(layer.id);
    if ("copy" in layer) {
      const original = cut.get(layer.copy);
      if (!original) problems.push(`${at}.copy: there is no layer "${layer.copy}" to copy. Known: ${[...cut.keys()].join(", ")}`);
      else for (const name of original.bones) {
        if (!name.includes(layer.copy)) problems.push(`${at}.copy: the bone "${name}" has no "${layer.copy}" in its name, so its copy would have the same name`);
      }
      continue;
    }
    const { picture = names[0], outline, bones: own, fade = 0, stiff = 5, grid = 34 } = layer;
    if (!names.includes(picture)) problems.push(`${at}.picture: there is no "${picture}". Known: ${names.join(", ")}`);
    if (outline !== undefined && !(Array.isArray(outline) && outline.length >= 3 && outline.every(isPoint))) problems.push(`${at}.outline: has to be at least three points`);
    if (!Array.isArray(own) || !own.length) problems.push(`${at}.bones: there has to be at least one`);
    else for (const name of own) if (!Object.hasOwn(bones, name)) problems.push(`${at}.bones: there is no bone "${name}". Known: ${known}`);
    if (!(fade >= 0)) problems.push(`${at}.fade: has to be 0 or more, not ${fade}`);
    if (!(stiff > 0)) problems.push(`${at}.stiff: has to be more than 0, not ${stiff}`);
    if (!(grid >= 4)) problems.push(`${at}.grid: has to be at least 4, not ${grid}`);
  }
  return problems;
}

/** Each bone begins at the end of the path from its parent, and its x axis runs along it. So `scaleX` makes it longer. */
function skeletonOf(id: string, bones: ReadonlyMap<string, CutSettings["bones"][string]>, origin: Point, scale: number): SkeletonSource {
  const angle = ({ at, to }: CutSettings["bones"][string]) => Math.atan2(to[1] - at[1], to[0] - at[0]);
  const round = (value: number) => Number(value.toFixed(4));
  return {
    id,
    bones: [...bones].map(([name, bone]) => {
      const parent = bone.parent === undefined ? undefined : bones.get(bone.parent)!;
      const [from, turn] = parent ? [parent.at, angle(parent)] : [origin, 0];
      const [dx, dy] = [(bone.at[0] - from[0]) * scale, (bone.at[1] - from[1]) * scale];
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      return { id: name, ...(bone.parent !== undefined && { parent: bone.parent }), x: round(dx * c + dy * s), y: round(dy * c - dx * s), rotation: round(angle(bone) - turn) };
    }),
  };
}

/** Make the color behind a figure clear, and take it out of the edges. */
function withoutBackground({ width, height, data }: Image, color: string): Image {
  const back = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
  const result = createImage(width, height);
  for (let i = 0; i < data.length; i += 4) {
    const far = Math.hypot(data[i] - back[0], data[i + 1] - back[1], data[i + 2] - back[2]);
    const alpha = Math.max(0, Math.min(1, (far - 40) / 110)) * data[i + 3] / 255;
    if (!alpha) continue;
    for (let k = 0; k < 3; k++) result.data[i + k] = Math.max(0, Math.min(255, back[k] + (data[i + k] - back[k]) / Math.max(alpha, 0.2)));
    result.data[i + 3] = Math.round(alpha * 255);
  }
  return result;
}

/** What is inside of an outline. The edge gets soft only next to parts of the painting that were cut off. */
function cutOut({ width, height, data }: Image, outline: readonly Point[], fade: number): Image {
  const inside = coverage(width, height, outline);
  let soft: Float32Array | null = null;
  if (fade > 0) {
    const off = new Uint8Array(width * height);
    for (let i = 0; i < off.length; i++) off[i] = inside[i] <= 0.5 && data[i * 4 + 3] > 127 ? 1 : 0;
    soft = distances(width, height, withoutSpecks(width, height, off));
  }
  const result: Image = { width, height, data: new Uint8Array(data) };
  for (let i = 0; i < inside.length; i++) {
    let part = inside[i];
    if (part && soft) {
      const t = Math.min(1, soft[i] / fade);
      part *= t * t * (3 - 2 * t);
    }
    result.data[i * 4 + 3] = Math.round(data[i * 4 + 3] * part);
  }
  return result;
}

/** How much of each pixel is inside of a polygon, from 0 to 1. Four lines in each row, and exact along them. */
function coverage(width: number, height: number, outline: readonly Point[]): Float32Array {
  const LINES = 4;
  const result = new Float32Array(width * height);
  for (let line = 0; line < height * LINES; line++) {
    const y = (line + 0.5) / LINES;
    const crossings: number[] = [];
    outline.forEach(([x1, y1], i) => {
      const [x2, y2] = outline[(i + 1) % outline.length];
      if (y1 <= y !== y2 <= y) crossings.push(x1 + (y - y1) / (y2 - y1) * (x2 - x1));
    });
    crossings.sort((a, b) => a - b);
    const row = Math.floor(line / LINES) * width;
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      const [from, to] = [Math.max(0, crossings[i]), Math.min(width, crossings[i + 1])];
      for (let x = Math.floor(from); x < to; x++) result[row + x] += (Math.min(to, x + 1) - Math.max(from, x)) / LINES;
    }
  }
  return result;
}

/** Leaves out what is thinner than five pixels: an outline that runs along the edge of the painting cuts off slivers of it. */
function withoutSpecks(width: number, height: number, on: Uint8Array): Uint8Array {
  const spread = (from: Uint8Array, wanted: 0 | 1) => {
    // A pixel keeps `wanted` only if it, or one near it, has it: first in rows, then in columns
    let now = from;
    for (const [step, size] of [[1, width], [width, height]]) {
      const next = new Uint8Array(now);
      for (let i = 0; i < now.length; i++) {
        const at = step === 1 ? i % width : Math.floor(i / width);
        for (let d = -2; d <= 2; d++) if (at + d >= 0 && at + d < size && now[i + d * step] === wanted) next[i] = wanted;
      }
      now = next;
    }
    return now;
  };
  return spread(spread(on, 0), 1);
}

/** How far each pixel is from the nearest one that is on. In two passes, and at most a few percent wrong. */
function distances(width: number, height: number, on: Uint8Array): Float32Array {
  const far = Float32Array.from(on, (value) => (value ? 0 : 1e6));
  const near = (i: number, x: number, y: number, dx: number, dy: number) => {
    if (x + dx >= 0 && x + dx < width && y + dy >= 0 && y + dy < height) far[i] = Math.min(far[i], far[i + dy * width + dx] + Math.hypot(dx, dy));
  };
  const before = [[-1, 0], [0, -1], [-1, -1], [1, -1], [-2, -1], [2, -1], [-1, -2], [1, -2]];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) for (const [dx, dy] of before) near(y * width + x, x, y, dx, dy);
  for (let y = height - 1; y >= 0; y--) for (let x = width - 1; x >= 0; x--) for (const [dx, dy] of before) near(y * width + x, x, y, -dx, -dy);
  return far;
}

function part({ width, height, data }: Image, left: number, top: number, w: number, h: number, tint: readonly number[] = [1, 1, 1]): Image {
  const result = createImage(w, h);
  for (let y = Math.max(0, -top); y < h && top + y < height; y++) {
    for (let x = Math.max(0, -left); x < w && left + x < width; x++) {
      const [from, to] = [((top + y) * width + left + x) * 4, (y * w + x) * 4];
      for (let k = 0; k < 3; k++) result.data[to + k] = data[from + k] * tint[k];
      result.data[to + 3] = data[from + 3];
    }
  }
  return result;
}

/** Points on a grid, and triangles over every cell that has something in it. */
function net(image: Image, grid: number): { points: Point[]; triangles: [number, number, number][] } {
  const [columns, rows] = [Math.max(1, Math.round(image.width / grid)), Math.max(1, Math.round(image.height / grid))];
  const [w, h] = [image.width / columns, image.height / rows];
  const numbers = new Map<number, number>();
  const points: Point[] = [];
  const triangles: [number, number, number][] = [];
  const point = (column: number, row: number) => {
    const key = row * (columns + 1) + column;
    if (!numbers.has(key)) numbers.set(key, points.push([column * w, row * h]) - 1);
    return numbers.get(key)!;
  };
  const isEmpty = (column: number, row: number) => {
    for (let y = Math.floor(row * h); y < Math.min(image.height, Math.ceil((row + 1) * h)); y++) {
      for (let x = Math.floor(column * w); x < Math.min(image.width, Math.ceil((column + 1) * w)); x++) {
        if (image.data[(y * image.width + x) * 4 + 3] > 4) return false;
      }
    }
    return true;
  };
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      if (isEmpty(column, row)) continue;
      const [a, b, c, d] = [point(column, row), point(column + 1, row), point(column, row + 1), point(column + 1, row + 1)];
      triangles.push(...((column + row) % 2 ? [[a, b, c], [b, d, c]] : [[a, b, d], [a, d, c]]) as [number, number, number][]);
    }
  }
  return { points, triangles };
}

/** Each point goes with the bones that are near. */
function weightsOf(points: readonly Point[], bones: readonly CutSettings["bones"][string][], stiff: number): number[][] {
  return points.map(([x, y]) => {
    let weights = bones.map(({ at: [ax, ay], to: [bx, by], reach = 1 }) => {
      const [dx, dy] = [bx - ax, by - ay];
      const along = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
      return (Math.hypot(x - ax - dx * along, y - ay - dy * along) / reach + 6) ** -stiff;
    });
    // One that hardly counts is left out
    for (const least of [0.04, 0]) {
      const sum = weights.reduce((a, b) => a + b);
      weights = weights.map((weight) => (weight / sum < least ? 0 : weight / sum));
    }
    return weights;
  });
}

function shrunk(image: Image, detail: number): Image {
  if (detail === 1) return image;
  const { width, height, light } = shrinkLight(image, detail);
  const result = createImage(width, height);
  for (let i = 0; i < light.length; i += 4) {
    const alpha = light[i + 3];
    if (!alpha) continue;
    for (let k = 0; k < 3; k++) result.data[i + k] = encodeLight(light[i + k] / alpha);
    result.data[i + 3] = Math.round(alpha * 255);
  }
  return result;
}

/** Rows of pictures, the tallest first, in the width that needs the least memory. */
function shelves(images: readonly Image[]): { width: number; height: number; places: { x: number; y: number }[] } {
  const order = images.map((_, i) => i).sort((a, b) => images[b].height - images[a].height || a - b);
  const widest = Math.max(...images.map(({ width }) => width)) + 2 * GAP;
  let best: ReturnType<typeof shelves> | undefined;
  for (let width = Math.ceil(widest / 64) * 64; width <= Math.max(LARGEST, widest); width += 64) {
    const places = images.map(() => ({ x: 0, y: 0 }));
    let [x, y, row] = [0, 0, 0];
    for (const i of order) {
      const [w, h] = [images[i].width + 2 * GAP, images[i].height + 2 * GAP];
      if (x + w > width) [x, y, row] = [0, y + row, 0];
      places[i] = { x: x + GAP, y: y + GAP };
      x += w;
      row = Math.max(row, h);
    }
    const height = Math.ceil((y + row) / 4) * 4;
    if (!best || width * height < best.width * best.height) best = { width, height, places };
  }
  return best!;
}

/** Clear pixels next to an edge get its color. The GPU mixes them in when it draws the picture smaller, and they were black. */
function bleed({ width, height, data }: Image): void {
  let edge: number[] = [];
  const known = new Uint8Array(width * height);
  for (let i = 0; i < known.length; i++) known[i] = data[i * 4 + 3] ? 1 : 0;
  for (let round = 0; round < 2 * GAP; round++) {
    edge = [];
    for (let i = 0; i < known.length; i++) {
      if (known[i]) continue;
      const [x, y] = [i % width, Math.floor(i / width)];
      const near = [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, y > 0 ? i - width : -1, y < height - 1 ? i + width : -1].filter((at) => at >= 0 && known[at]);
      if (!near.length) continue;
      for (let k = 0; k < 3; k++) data[i * 4 + k] = near.reduce((sum, at) => sum + data[at * 4 + k], 0) / near.length;
      edge.push(i);
    }
    for (const i of edge) known[i] = 1;
  }
}

/** The painting with the outlines of all layers and the bones over it, to see whether they fit. */
export function drawLook(pictures: Readonly<Record<string, Image>>, settings: CutSettings): Image {
  const problems = cutProblems(pictures, settings);
  if (problems.length) throw new AssetError(problems);
  const { width, height, data } = pictures[Object.keys(settings.pictures)[0]];
  const look = createImage(width, height);
  for (let i = 0; i < data.length; i += 4) {
    // Pale, over gray
    for (let k = 0; k < 3; k++) look.data[i + k] = 150 + (data[i + k] - 150) * data[i + 3] / 255 * 0.6;
    look.data[i + 3] = 255;
  }
  const line = ([x1, y1]: Point, [x2, y2]: Point, color: readonly number[], thick: number) => {
    const count = Math.ceil(Math.hypot(x2 - x1, y2 - y1)) + 1;
    for (let i = 0; i <= count; i++) dot(x1 + (x2 - x1) * i / count, y1 + (y2 - y1) * i / count, color, thick);
  };
  const dot = (cx: number, cy: number, color: readonly number[], radius: number) => {
    for (let y = Math.max(0, Math.ceil(cy - radius)); y <= Math.min(height - 1, cy + radius); y++) {
      for (let x = Math.max(0, Math.ceil(cx - radius)); x <= Math.min(width - 1, cx + radius); x++) {
        if ((x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2) look.data.set(color, (y * width + x) * 4);
      }
    }
  };
  const COLORS = [[230, 60, 60], [40, 130, 220], [220, 170, 20], [150, 70, 210], [30, 160, 90], [230, 120, 30]];
  settings.layers.forEach((layer, i) => {
    if ("copy" in layer) return;
    layer.outline?.forEach((point, k, all) => line(point, all[(k + 1) % all.length], COLORS[i % COLORS.length], 1.5));
  });
  for (const { at, to } of Object.values(settings.bones)) {
    line(at, to, [255, 255, 255], 5);
    line(at, to, [20, 20, 30], 3);
    dot(...at, [255, 255, 255], 9);
    dot(...at, [230, 0, 90], 6);
  }
  return look;
}
