/**
 * Prototype for #106: make the frame at time `t` between two sprite frames by following movement from coarse to fine.
 * Modeled on arXiv 2610.16423, without its network. docs/audits/sprite-inbetweening.md lists every departure.
 */
import { createImage } from "../../runtime/assets/image.ts";
import type { Image } from "../../runtime/assets/image.ts";

export type Options = Readonly<{
  /** `"soft"` mixes sub-pixel samples. `"hard"` takes whole pixels, solid or clear, in colors of the two frames. */
  pixels: "soft" | "hard";
  /** Pull the mask to an even mix where the warped frames are transparent. Default: true, as in the paper. */
  gate?: boolean;
  /** Halvings of the picture, counting the full size. Default: 3, as in the paper. */
  levels?: number;
}>;

/** RGBA from 0 to 1, with color multiplied by alpha, so that clear pixels have no color to bleed. */
type Plane = Readonly<{ width: number; height: number; data: Float32Array }>;
/** For each pixel, how far it moves to the other frame, and how badly it fits there. */
type Flow = Readonly<{ x: Float32Array; y: Float32Array; cost: Float32Array }>;

// Chosen on the three cases of the knight, before the smith was measured.
/** Search distance on the smallest picture, in its pixels. */
const REACH = 6;
/** Half the side of the squares that are compared. */
const PATCH = 1;
/** Cost of a pixel of movement, so that flat areas stay. */
const MOVE_COST = 0.02;
/** Cost of a pixel of difference to the movement of the neighbors. */
const ROUGH_COST = 0.05;
/** Difference in pixels at which a movement and the way back stop agreeing. */
const TOLERANCE = 1.5;

function toPlane({ width, height, data }: Image): Plane {
  const plane = new Float32Array(data.length);
  for (let at = 0; at < data.length; at += 4) {
    const alpha = data[at + 3] / 255;
    for (let i = 0; i < 3; i++) plane[at + i] = (data[at + i] / 255) * alpha;
    plane[at + 3] = alpha;
  }
  return { width, height, data: plane };
}

function halve(plane: Plane): Plane {
  const [width, height] = [Math.ceil(plane.width / 2), Math.ceil(plane.height / 2)];
  const data = new Float32Array(width * height * 4);
  for (let y = 0; y < plane.height; y++) {
    for (let x = 0; x < plane.width; x++) {
      const [from, to] = [(y * plane.width + x) * 4, ((y >> 1) * width + (x >> 1)) * 4];
      for (let i = 0; i < 4; i++) data[to + i] += plane.data[from + i] / 4;
    }
  }
  return { width, height, data };
}

/** Bilinear sample. Outside the picture everything is clear. */
function sample({ width, height, data }: Plane, x: number, y: number, channel: number): number {
  const [left, top] = [Math.floor(x), Math.floor(y)];
  const [fx, fy] = [x - left, y - top];
  const at = (px: number, py: number) => px < 0 || py < 0 || px >= width || py >= height ? 0 : data[(py * width + px) * 4 + channel];
  if (fx === 0 && fy === 0) return at(left, top);
  return (at(left, top) * (1 - fx) + at(left + 1, top) * fx) * (1 - fy) + (at(left, top + 1) * (1 - fx) + at(left + 1, top + 1) * fx) * fy;
}

/** Squared difference of the squares around (x, y) in `a` and around its target in `b`. Alpha counts like a color. */
function mismatch(a: Plane, b: Plane, x: number, y: number, dx: number, dy: number, limit: number): number {
  let sum = 0;
  for (let oy = -PATCH; oy <= PATCH; oy++) {
    for (let ox = -PATCH; ox <= PATCH; ox++) {
      for (let i = 0; i < 4; i++) sum += (sample(a, x + ox, y + oy, i) - sample(b, x + ox + dx, y + oy + dy, i)) ** 2;
    }
    if (sum >= limit) return sum;
  }
  return sum;
}

/** Movement of every visible pixel of `a` to `b`: a full search on the smallest picture, then refined on each larger one. */
function findFlow(as: readonly Plane[], bs: readonly Plane[]): Flow {
  let flow: Flow | null = null;
  for (let level = as.length - 1; level >= 0; level--) {
    const [a, b]: Plane[] = [as[level], bs[level]];
    const coarse: Flow | null = flow;
    const { width, height } = a;
    const [fx, fy, cost]: Float32Array[] = [0, 0, 0].map(() => new Float32Array(width * height));
    const coarseWidth = Math.ceil(width / 2);
    if (coarse) {
      for (let i = 0; i < fx.length; i++) {
        const from = (Math.floor(i / width) >> 1) * coarseWidth + ((i % width) >> 1);
        [fx[i], fy[i]] = [coarse.x[from] * 2, coarse.y[from] * 2];
      }
    }
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < fx.length; i++) {
        if (a.data[i * 4 + 3] === 0) {
          [fx[i], fy[i]] = [0, 0];
          continue;
        }
        const [x, y] = [i % width, Math.floor(i / width)];
        const around: number[] = [];
        for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          const [nx, ny] = [x + ox, y + oy];
          if (nx >= 0 && ny >= 0 && nx < width && ny < height && a.data[(ny * width + nx) * 4 + 3] > 0) around.push(ny * width + nx);
        }
        const moves: [number, number][] = [[0, 0]];
        if (!coarse && pass === 0) {
          for (let my = -REACH; my <= REACH; my++) for (let mx = -REACH; mx <= REACH; mx++) moves.push([mx, my]);
        } else {
          for (const n of [i, ...around]) for (let my = -1; my <= 1; my++) for (let mx = -1; mx <= 1; mx++) moves.push([fx[n] + mx, fy[n] + my]);
        }
        let best = { cost: Infinity, x: 0, y: 0 };
        for (const [mx, my] of moves) {
          let total = Math.hypot(mx, my) * MOVE_COST;
          // The first full search has no neighbors to agree with yet.
          if (coarse || pass > 0) for (const n of around) total += Math.hypot(mx - fx[n], my - fy[n]) * ROUGH_COST;
          if (total < best.cost) total += mismatch(a, b, x, y, mx, my, best.cost - total);
          if (total < best.cost) best = { cost: total, x: mx, y: my };
        }
        [fx[i], fy[i], cost[i]] = [best.x, best.y, best.cost];
      }
    }
    flow = { x: fx, y: fy, cost };
  }
  return flow!;
}

/** Movement through each pixel at time `t`: every visible pixel of both frames is sent there, and the best fit stays. */
function flowAt(t: number, a: Plane, b: Plane, forward: Flow, back: Flow): Flow {
  const { width, height } = a;
  const [x, y] = [new Float32Array(width * height), new Float32Array(width * height)];
  const cost = new Float32Array(width * height).fill(Infinity);
  for (const [plane, flow, part, sign] of [[a, forward, t, 1], [b, back, 1 - t, -1]] as const) {
    for (let i = 0; i < x.length; i++) {
      if (plane.data[i * 4 + 3] === 0) continue;
      const to = [Math.round((i % width) + flow.x[i] * part), Math.round(Math.floor(i / width) + flow.y[i] * part)];
      if (to[0] < 0 || to[1] < 0 || to[0] >= width || to[1] >= height) continue;
      const target = to[1] * width + to[0];
      if (flow.cost[i] < cost[target]) [cost[target], x[target], y[target]] = [flow.cost[i], flow.x[i] * sign, flow.y[i] * sign];
    }
  }
  // Rounding leaves single holes inside a moving part. They move like the best of their neighbors.
  const holes = [...cost.keys()].filter((i) => cost[i] === Infinity).map((i) => {
    const around = [-1, 0, 1].flatMap((oy) => [-1, 0, 1].map((ox) => [(i % width) + ox, Math.floor(i / width) + oy]))
      .filter(([nx, ny]) => nx >= 0 && ny >= 0 && nx < width && ny < height).map(([nx, ny]) => ny * width + nx)
      .filter((n) => cost[n] < Infinity).sort((m, n) => cost[m] - cost[n]);
    return [i, around] as const;
  }).filter(([, around]) => around.length >= 5);
  for (const [i, [n]] of holes) [x[i], y[i]] = [x[n], y[n]];
  return { x, y, cost };
}

/** The frame at time `t` from 0 (`a`) to 1 (`b`). Reads nothing but its arguments. */
export function inbetween(a: Image, b: Image, t: number, { pixels, gate = true, levels = 3 }: Options): Image {
  if (a.width !== b.width || a.height !== b.height) throw new Error("both frames must have the same size");
  if (!(t > 0 && t < 1)) throw new Error(`the time must lie between 0 and 1, not ${t}`);
  const { width, height } = a;
  const pyramid = (image: Image) => {
    const planes = [toPlane(image)];
    while (planes.length < levels) planes.push(halve(planes.at(-1)!));
    return planes;
  };
  const [as, bs] = [pyramid(a), pyramid(b)];
  const [forward, back] = [findFlow(as, bs), findFlow(bs, as)];
  const between = flowAt(t, as[0], bs[0], forward, back);
  const place = pixels === "hard" ? Math.round : (value: number) => value;
  // How well the movement at the source pixel agrees with the one that led here.
  const trust = (flow: Flow, x: number, y: number, dx: number, dy: number) => {
    const [px, py] = [Math.round(x), Math.round(y)];
    const i = px < 0 || py < 0 || px >= width || py >= height ? -1 : py * width + px;
    const [fx, fy] = i < 0 ? [0, 0] : [flow.x[i], flow.y[i]];
    return Math.exp(-((fx - dx) ** 2 + (fy - dy) ** 2) / (2 * TOLERANCE ** 2)) + 1e-6;
  };
  const colors = pixels === "hard" ? solidColors([a, b]) : [];
  const result = createImage(width, height);
  for (let i = 0; i < width * height; i++) {
    const [x, y, dx, dy] = [i % width, Math.floor(i / width), between.x[i], between.y[i]];
    const [ax, ay, bx, by] = [x - dx * t, y - dy * t, x + dx * (1 - t), y + dy * (1 - t)].map(place);
    const [trustA, trustB] = [trust(forward, ax, ay, dx, dy) * (1 - t), trust(back, bx, by, -dx, -dy) * t];
    const [alphaA, alphaB] = [sample(as[0], ax, ay, 3), sample(bs[0], bx, by, 3)];
    let mask = trustA / (trustA + trustB);
    // The paper's rule for t = 0.5: m a + 0.5 (1 - a), with a the mean of both warped alphas.
    const visible = (alphaA + alphaB) / 2;
    if (gate) mask = mask * visible + (1 - t) * (1 - visible);
    const alpha = alphaA * mask + alphaB * (1 - mask);
    // Below half a step of 8 bits a pixel is clear, and a clear pixel has no color.
    if (alpha < (pixels === "hard" ? 0.5 : 0.5 / 255)) continue;
    const color = [0, 1, 2].map((c) => (sample(as[0], ax, ay, c) * mask + sample(bs[0], bx, by, c) * (1 - mask)) / alpha * 255);
    result.data.set(pixels === "hard" ? nearest(colors, color) : [...color, alpha * 255].map(Math.round), i * 4);
  }
  return result;
}

function solidColors(images: readonly Image[]): number[][] {
  const found = new Map<string, number[]>();
  for (const { data } of images) {
    for (let at = 0; at < data.length; at += 4) if (data[at + 3] === 255) found.set(data.subarray(at, at + 4).join(), [...data.subarray(at, at + 4)]);
  }
  return [...found.values()];
}

function nearest(colors: readonly number[][], color: readonly number[]): number[] {
  const distance = (one: readonly number[]) => (one[0] - color[0]) ** 2 + (one[1] - color[1]) ** 2 + (one[2] - color[2]) ** 2;
  return colors.reduce((best, one) => (distance(one) < distance(best) ? one : best));
}
