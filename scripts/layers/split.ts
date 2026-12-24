/**
 * Split a flattened picture into ordered layers with plain algorithms and marks that a person sets. For #105.
 *
 * This is NOT the method of the Bunraku paper, which trains models for this. It keeps only what goes in and what comes
 * out: one picture, and ordered RGBA layers whose hidden parts are filled.
 */
import { createImage, pixel } from "../../runtime/assets/image.ts";
import type { Image } from "../../runtime/assets/image.ts";

type Color = readonly [number, number, number];
type Point = readonly [x: number, y: number];

/** What a person marks on the flattened picture. The splitter guesses none of it. */
export type Marks = Readonly<{
  /** Color of the outlines, such as "#241c2c". */
  ink: string;
  /** From back to front. */
  layers: readonly Readonly<{
    id: string;
    /** Lines over the visible areas of the layer. One is enough for areas that no outline divides. */
    strokes: readonly (readonly Point[])[];
    /** Discs where the layer goes on behind others. A color says what is there if it is not what lies next to it. */
    hidden?: readonly Readonly<{ x: number; y: number; r: number; color?: string }>[];
  }>[];
}>;

/** Cost of a step between two pixels for each unit of color, so that areas end at outlines. */
const COLOR_COST = 0.5;
/** Extra cost of a pixel of outline. Without it a layer runs along the outlines of all others. */
const INK_COST = 60;
/** Colors closer to the ink than this count as outline. */
const INK_RANGE = 48;
/** How many pixels of outline a layer takes back from the layer behind it. */
const CLAIM = 2;
/** Width of the outline that is drawn around a filled part. */
const LINE = 1.8;
/** Visible pixels this close to the hidden part decide its shape. */
const NEAR = 6;
const SMOOTHING = 80;

const parse = (hex: string): Color => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as unknown as Color;
const share = (value: number) => Math.max(0, Math.min(1, value));
const difference = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const AROUND = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => [dx, dy] as const)).filter(([dx, dy]) => dx || dy);

/** Split `flat` into one image of the same size for each layer, from back to front. Without `fill`, hidden parts stay empty. */
export function splitLayers(flat: Image, marks: Marks, { fill = true } = {}): Image[] {
  const { width, height } = flat;
  const ink = parse(marks.ink);
  const count = width * height;
  const colors = Array.from({ length: count }, (_, at) => pixel(flat, at % width, Math.floor(at / width)));
  const isInk = colors.map((color) => color[3] > 0 && difference(color, ink) < INK_RANGE);
  const neighbors = (at: number) => AROUND.flatMap(([dx, dy]) => {
    const [x, y] = [at % width + dx, Math.floor(at / width) + dy];
    return x < 0 || y < 0 || x >= width || y >= height ? [] : [y * width + x];
  });

  const owner = claimOutlines(growStrokes());

  /** 1. Every visible pixel goes to the stroke that is nearest over similar colors. */
  function growStrokes(): Int8Array {
    const owners = new Int8Array(count).fill(-1);
    const cost = new Float64Array(count).fill(Infinity);
    let open = new Set<number>();
    marks.layers.forEach(({ id, strokes }, layer) => {
      for (const stroke of strokes) {
        for (const at of pixelsOf(stroke, width)) {
          if (!colors[at]?.[3]) throw new Error(`a stroke of "${id}" leaves the picture at ${at % width}, ${Math.floor(at / width)}`);
          owners[at] = layer;
          cost[at] = 0;
          open.add(at);
        }
      }
    });
    while (open.size) {
      const next = new Set<number>();
      for (const at of open) {
        for (const to of neighbors(at)) {
          if (colors[to][3] === 0) continue;
          const through = cost[at] + 1 + COLOR_COST * difference(colors[at], colors[to]) + (isInk[to] ? INK_COST : 0);
          if (through >= cost[to]) continue;
          cost[to] = through;
          owners[to] = owners[at];
          next.add(to);
        }
      }
      open = next;
    }
    return owners;
  }

  /** 2. The outline between two layers belongs to the one in front. */
  function claimOutlines(owners: Int8Array): Int8Array {
    for (let layer = marks.layers.length - 1; layer > 0; layer--) {
      for (let step = 0; step < CLAIM; step++) {
        const taken = [...owners.keys()].filter((at) =>
          isInk[at] && owners[at] >= 0 && owners[at] < layer && neighbors(at).some((to) => owners[to] === layer));
        for (const at of taken) owners[at] = layer;
      }
    }
    return owners;
  }

  /** The nearest color of a layer that is not outline. */
  function cleanColor(layer: number, at: number): Color | null {
    let best: { distance: number; color: Color } | null = null;
    const [x, y] = [at % width, Math.floor(at / width)];
    for (let dy = -NEAR; dy <= NEAR; dy++) {
      for (let dx = -NEAR; dx <= NEAR; dx++) {
        const to = (y + dy) * width + x + dx;
        if (x + dx < 0 || x + dx >= width || owner[to] !== layer || isInk[to] || onBorder(to)) continue;
        const distance = Math.hypot(dx, dy);
        if (!best || distance < best.distance) best = { distance, color: colors[to].slice(0, 3) as unknown as Color };
      }
    }
    return best?.color ?? null;
  }
  function onBorder(at: number): boolean {
    return neighbors(at).some((to) => owner[to] >= 0 && owner[to] !== owner[at]);
  }

  const layers = marks.layers.map(() => createImage(width, height));
  /** For each layer: 1 where it is seen, 0 where another layer may hide it, -1 where the picture shows that it is not there. */
  const seen = marks.layers.map((_, layer) => Int8Array.from(owner, (other) => (other === layer ? 1 : other > layer ? 0 : -1)));
  const put = (layer: number, at: number, color: readonly number[], alpha: number) =>
    layers[layer].data.set([...color.slice(0, 3).map(Math.round), Math.round(alpha)], at * 4);

  for (let at = 0; at < count; at++) if (owner[at] >= 0) put(owner[at], at, colors[at], colors[at][3]);
  // 3. Pixels on a border mix the outline in front with what is behind. Take them apart
  for (let at = 0; at < count; at++) {
    if (owner[at] < 0 || colors[at][3] < 255) continue;
    const around = neighbors(at).map((to) => owner[to]).concat(owner[at]).filter((layer) => layer >= 0);
    const front = Math.max(...around);
    const back = Math.max(-1, ...around.filter((layer) => layer < front));
    if (back < 0 || (owner[at] !== front && owner[at] !== back)) continue;
    const behind = cleanColor(back, at);
    if (!behind) continue;
    const span = difference(ink, behind);
    const amount = share(ink.reduce((sum, value, i) => sum + (colors[at][i] - behind[i]) * (value - behind[i]), 0) / (span * span));
    const mixed = behind.map((value, i) => value + (ink[i] - value) * amount);
    if (difference(mixed, colors[at]) > INK_RANGE / 2 || amount > 0.95 || (amount < 0.05 && owner[at] === back)) continue;
    put(front, at, ink, amount * 255);
    put(back, at, behind, 255);
    seen[front][at] = 1;
    seen[back][at] = 1;
  }
  // 4. Fill what is hidden
  if (fill) layers.forEach((image, layer) => fillHidden(image, seen[layer], marks.layers[layer].hidden ?? [], ink));
  return layers;
}

/**
 * The hidden part is the hull around the marked discs and the visible pixels next to it. Its colors spread from the
 * visible ones, and it gets an outline where it ends.
 */
function fillHidden(image: Image, seen: Int8Array, discs: NonNullable<Marks["layers"][number]["hidden"]>, ink: Color): void {
  const { width, data } = image;
  const place = (at: number): Point => [at % width + 0.5, Math.floor(at / width) + 0.5];
  const visible = [...seen.keys()].filter((at) => seen[at] === 1 && data[at * 4 + 3] >= 128);
  const isNear = (at: number) => {
    for (let dy = -NEAR; dy <= NEAR; dy++) for (let dx = -NEAR; dx <= NEAR; dx++) if (seen[at + dy * width + dx] === 0) return true;
    return false;
  };
  const near = visible.filter(isNear);
  const rims = discs.flatMap(({ x, y, r }) => Array.from({ length: 24 }, (_, i): Point =>
    [x + r * Math.cos((i * Math.PI) / 12), y + r * Math.sin((i * Math.PI) / 12)]));
  const corners = near.flatMap((at): Point[] => {
    const [x, y] = place(at);
    return [[x - 0.5, y - 0.5], [x + 0.5, y - 0.5], [x - 0.5, y + 0.5], [x + 0.5, y + 0.5]];
  });
  const outline = hull([...corners, ...rims]);
  if (outline.length < 3) return;

  const sources = new Map<number, Color>();
  for (const at of near) {
    const color = [data[at * 4], data[at * 4 + 1], data[at * 4 + 2]] as const;
    if (difference(color, ink) >= INK_RANGE * 1.5) sources.set(at, color);
  }
  const inside: { at: number; distance: number }[] = [];
  seen.forEach((state, at) => {
    if (state !== 0) return;
    const [x, y] = place(at);
    const distance = hullDistance(outline, x, y);
    if (distance >= 0.5) return;
    inside.push({ at, distance });
    const disc = discs.find(({ x: cx, y: cy, r, color }) => color && Math.hypot(x - cx, y - cy) < r);
    if (disc) sources.set(at, parse(disc.color!));
  });
  if (sources.size === 0) return;

  const colors = new Map(sources);
  for (const { at } of inside) {
    if (colors.has(at)) continue;
    const [x, y] = place(at);
    let best: { distance: number; color: Color } = { distance: Infinity, color: [0, 0, 0] };
    for (const [from, color] of sources) {
      const [sx, sy] = place(from);
      const distance = (sx - x) ** 2 + (sy - y) ** 2;
      if (distance < best.distance) best = { distance, color };
    }
    colors.set(at, best.color);
  }
  const free = inside.filter(({ at }) => !sources.has(at));
  for (let round = 0; round < SMOOTHING; round++) {
    const next = free.map(({ at }) => {
      const around = [at - 1, at + 1, at - width, at + width].flatMap((to) => colors.get(to) ?? []);
      return [0, 1, 2].map((i) => around.reduce((sum, value, k) => (k % 3 === i ? sum + value : sum), 0) / (around.length / 3)) as unknown as Color;
    });
    free.forEach(({ at }, i) => { if (Number.isFinite(next[i][0])) colors.set(at, next[i]); });
  }
  for (const { at, distance } of inside) {
    const line = share(distance + LINE + 0.5);
    const color = colors.get(at)!.map((value, i) => Math.round(value * (1 - line) + ink[i] * line));
    data.set([...color, Math.round(share(0.5 - distance) * 255)], at * 4);
  }
}

function pixelsOf(stroke: readonly Point[], width: number): number[] {
  return stroke.flatMap(([x, y], i) => {
    const [fromX, fromY] = stroke[Math.max(0, i - 1)];
    const steps = Math.max(1, Math.abs(x - fromX), Math.abs(y - fromY));
    return Array.from({ length: Math.ceil(steps) + 1 }, (_, k) => {
      const t = k / Math.ceil(steps);
      return Math.round(fromY + (y - fromY) * t) * width + Math.round(fromX + (x - fromX) * t);
    });
  });
}

/** Corners of the smallest convex shape around all points. */
function hull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: readonly Point[]) => {
    const chain: Point[] = [];
    for (const point of list) {
      while (chain.length > 1) {
        const [a, b] = [chain[chain.length - 2], chain[chain.length - 1]];
        if ((b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0]) > 0) break;
        chain.pop();
      }
      chain.push(point);
    }
    return chain.slice(0, -1);
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

/** Distance to the edge of a convex shape, below 0 inside. */
function hullDistance(corners: readonly Point[], x: number, y: number): number {
  let [nearest, inside] = [Infinity, true];
  corners.forEach(([ax, ay], i) => {
    const [bx, by] = corners[(i + 1) % corners.length];
    const [dx, dy] = [bx - ax, by - ay];
    const t = share(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy));
    nearest = Math.min(nearest, Math.hypot(x - ax - dx * t, y - ay - dy * t));
    if (dx * (y - ay) - dy * (x - ax) < 0) inside = false;
  });
  return inside ? -nearest : nearest;
}
