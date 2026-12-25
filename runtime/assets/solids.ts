/**
 * What a figure is made of: solids as formulas, and paint. x runs to the right, y toward the viewer or down on a map,
 * z up. 64 units are a tile, as in runtime/spatial. A figure stands on the point (0, 0, 0) and looks along +x.
 *
 * Only operations that are exact on every computer are used here, so that a picture has the same bytes everywhere.
 */
import { cos, sin } from "../sim/trig.ts";

export type Vec = readonly [x: number, y: number, z: number];
/** Red, green and blue as in a color picker, from 0 to 255. */
export type Color = readonly [r: number, g: number, b: number];
/** One color, or a color for each place on the thing. */
export type Paint = Color | ((x: number, y: number, z: number) => Color);
/** How far a place is from the surface, below 0 inside, and a ball around it all, so that far things cost nothing. */
export type Solid = Readonly<{ d: (x: number, y: number, z: number) => number; c: Vec; r: number }>;
export type Part = Readonly<{
  solid: Solid;
  paint: Paint;
  /** 0 is dull and 1 polished. Only in painted light. */
  shine?: number;
  /** How much it shines by itself, from 0 to 1. */
  glow?: number;
}>;

export const len = (x: number, y: number, z: number): number => Math.sqrt(x * x + y * y + z * z);

/**
 * A solid with its paint. A figure is a list of these.
 * @example part(ball([0, 0, 20], 12), [200, 60, 60], { shine: 0.5 })
 */
export const part = (solid: Solid, paint: Paint, { shine, glow }: Pick<Part, "shine" | "glow"> = {}): Part => ({ solid, paint, shine, glow });

/**
 * A ball, or an egg with a radius for each axis.
 * @example ball([0, 0, 20], [12, 9, 14])
 */
export function ball([cx, cy, cz]: Vec, radius: number | Vec): Solid {
  const [a, b, c] = typeof radius === "number" ? [radius, radius, radius] : radius;
  const a2 = a * a, b2 = b * b, c2 = c * c;
  return {
    d(x, y, z) {
      const px = x - cx, py = y - cy, pz = z - cz;
      const k = len(px / a, py / b, pz / c);
      return k < 1e-6 ? -Math.min(a, b, c) : (k * (k - 1)) / len(px / a2, py / b2, pz / c2);
    },
    c: [cx, cy, cz], r: Math.max(a, b, c),
  };
}

/**
 * From one place to another with round ends, as thick as `from` at the first and `to` at the second: legs, tails, sticks.
 * @example limb([0, 5, 20], [4, 5, 3], 4, 2.5)
 */
export function limb(a: Vec, b: Vec, from: number, to = from): Solid {
  const [ax, ay, az] = a;
  const vx = b[0] - ax, vy = b[1] - ay, vz = b[2] - az;
  const vv = vx * vx + vy * vy + vz * vz || 1e-9;
  return {
    d(x, y, z) {
      const px = x - ax, py = y - ay, pz = z - az;
      const h = Math.min(1, Math.max(0, (px * vx + py * vy + pz * vz) / vv));
      return len(px - vx * h, py - vy * h, pz - vz * h) - (from + (to - from) * h);
    },
    c: [ax + vx / 2, ay + vy / 2, az + vz / 2], r: Math.sqrt(vv) / 2 + Math.max(from, to),
  };
}

/**
 * A box from its middle, with half of its length along each axis. `round` is the radius of its edges.
 * @example box([0, 0, 10], [16, 12, 10], 2)
 */
export function box([cx, cy, cz]: Vec, [hx, hy, hz]: Vec, round = 1): Solid {
  return {
    d(x, y, z) {
      const px = Math.abs(x - cx) - hx + round, py = Math.abs(y - cy) - hy + round, pz = Math.abs(z - cz) - hz + round;
      return len(Math.max(px, 0), Math.max(py, 0), Math.max(pz, 0)) + Math.min(Math.max(px, py, pz), 0) - round;
    },
    c: [cx, cy, cz], r: len(hx, hy, hz),
  };
}

/**
 * Turned on a wheel around an upright axis: pots, bottles, hats, wheels, columns. `profile` lists heights above `at` and
 * the radius there, from the bottom up.
 * @example lathe([0, 0, 0], [[0, 6], [9, 12], [20, 5], [24, 7]])
 */
export function lathe([cx, cy, cz]: Vec, profile: readonly (readonly [height: number, radius: number])[], round = 0.6): Solid {
  const heights = profile.map(([z]) => z);
  const low = Math.min(...heights), high = Math.max(...heights), wide = Math.max(...profile.map(([, r]) => r));
  const ring = [[heights[0], 0], ...profile, [heights[heights.length - 1], 0]] as const;
  return {
    d(x, y, z) {
      const px = x - cx, py = y - cy;
      const pr = Math.sqrt(px * px + py * py), pz = z - cz;
      let best = Infinity, inside = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [zi, ri] = ring[i], [zj, rj] = ring[j];
        const ez = zj - zi, er = rj - ri, wz = pz - zi, wr = pr - ri;
        const h = Math.min(1, Math.max(0, (wz * ez + wr * er) / (ez * ez + er * er || 1e-9)));
        const dz = wz - ez * h, dr = wr - er * h;
        best = Math.min(best, dz * dz + dr * dr);
        if ((zi > pz) !== (zj > pz) && pr < ((rj - ri) * (pz - zi)) / (zj - zi) + ri) inside = !inside;
      }
      return (inside ? -1 : 1) * Math.sqrt(best) - round;
    },
    c: [cx, cy, cz + (low + high) / 2], r: len((high - low) / 2, wide, 0) + round,
  };
}

/** A ball around the balls of several solids. */
function around(solids: readonly Solid[]): Pick<Solid, "c" | "r"> {
  const from = [0, 1, 2].map((i) => Math.min(...solids.map(({ c, r }) => c[i] - r)));
  const to = [0, 1, 2].map((i) => Math.max(...solids.map(({ c, r }) => c[i] + r)));
  const [cx, cy, cz] = [0, 1, 2].map((i) => (from[i] + to[i]) / 2);
  return { c: [cx, cy, cz], r: Math.max(...solids.map(({ c: [x, y, z], r }) => len(x - cx, y - cy, z - cz) + r)) };
}

/**
 * One soft body out of several solids. `soft` is how far they flow into each other: 2 for a seam, 8 for a belly.
 * @example clay(6, ball([0, 0, 12], 11), ball([4, 0, 28], 8))
 */
export function clay(soft: number, ...solids: Solid[]): Solid {
  // Where all surfaces meet, each one swells the body a little more
  let swollen = 0;
  for (let i = 1; i < solids.length; i++) { const h = 1 - swollen / soft; swollen += (h * h * soft) / 4; }
  const { c, r } = around(solids);
  return {
    d(x, y, z) {
      let d = solids[0].d(x, y, z);
      for (let i = 1; i < solids.length; i++) {
        const e = solids[i].d(x, y, z);
        const h = Math.max(soft - Math.abs(d - e), 0) / soft;
        d = Math.min(d, e) - (h * h * soft) / 4;
      }
      return d;
    },
    c, r: r + swollen,
  };
}

/**
 * Only where both solids are: a slice, half a ball.
 * @example both(ball([0, 0, 0], 10), box([0, 0, 5], [10, 10, 5], 0))   // a dome
 */
export const both = (a: Solid, b: Solid): Solid => ({
  d: (x, y, z) => Math.max(a.d(x, y, z), b.d(x, y, z)), ...(a.r < b.r ? { c: a.c, r: a.r } : { c: b.c, r: b.r }),
});

/**
 * The first solid with a hole where the second one is.
 * @example without(lathe([0, 0, 0], [[0, 8], [14, 9]]), ball([0, 0, 16], 7))   // a cup
 */
export const without = (a: Solid, b: Solid): Solid => ({ d: (x, y, z) => Math.max(a.d(x, y, z), -b.d(x, y, z)), c: a.c, r: a.r });

/** Angles are in radians. A thing is tipped first, then tilted, then turned, all around (0, 0, 0), and moved last. */
export type Where = Readonly<{
  at?: Vec;
  /** Around the upright axis. Positive goes from +x to +y: clockwise, seen from above. */
  turn?: number;
  /** Lifts what is in front, at +x. */
  tilt?: number;
  /** Leans to the side: what is on top goes to -y. */
  tip?: number;
}>;

/** From a place in the picture back to the place before it was moved, and the other way for the middle. */
function mover({ at: [mx, my, mz] = [0, 0, 0], turn = 0, tilt = 0, tip = 0 }: Where) {
  const ct = cos(turn), st = sin(turn), ci = cos(tilt), si = sin(tilt), cp = cos(tip), sp = sin(tip);
  // The columns of the matrix: where the axes go
  const xx = ct * ci, xy = st * ci, xz = si;
  const yx = -st * cp - ct * si * sp, yy = ct * cp - st * si * sp, yz = ci * sp;
  const zx = st * sp - ct * si * cp, zy = -ct * sp - st * si * cp, zz = ci * cp;
  return {
    back<T>(use: (x: number, y: number, z: number) => T): (x: number, y: number, z: number) => T {
      return (x, y, z) => {
        const px = x - mx, py = y - my, pz = z - mz;
        return use(px * xx + py * xy + pz * xz, px * yx + py * yy + pz * yz, px * zx + py * zy + pz * zz);
      };
    },
    to: ([x, y, z]: Vec): Vec => [x * xx + y * yx + z * zx + mx, x * xy + y * yy + z * zy + my, x * xz + y * yz + z * zz + mz],
  };
}

/**
 * A solid somewhere else, or turned. For one inside `clay`, `both` or `without`. Move finished parts with `placed`.
 * @example without(ball([0, 0, 10], 10), moved(box([0, 0, 0], [20, 3, 3]), { at: [0, 0, 10], turn: 0.8 }))
 */
export function moved({ d, c, r }: Solid, where: Where): Solid {
  const { back, to } = mover(where);
  return { d: back(d), c: to(c), r };
}

/**
 * Parts somewhere else, or turned. Their paint moves with them.
 * @example ...placed(sword(), { at: [14, 9, 24], tilt: 0.6 })
 */
export function placed(parts: readonly Part[], where: Where): Part[] {
  const { back } = mover(where);
  return parts.map((one) => ({ ...one, solid: moved(one.solid, where), paint: typeof one.paint === "function" ? back(one.paint) : one.paint }));
}

/** Tangent of pi / 8. */
const EIGHTH = Math.SQRT2 - 1;

/**
 * The angle of a place around the origin, from -pi to pi: stripes and petals around a pot. As `Math.atan2`, whose last
 * digit differs between computers.
 * @example (x, y) => (sin(atan2(y, x) * 8) > 0 ? RED : WHITE)
 */
export function atan2(y: number, x: number): number {
  const a = Math.abs(x), b = Math.abs(y);
  if (a === 0 && b === 0) return 0;
  // From 0 to 1, then to within pi / 8 of an angle that is known
  const slope = Math.min(a, b) / Math.max(a, b);
  const [t, known] = slope > EIGHTH ? [(slope - 1) / (slope + 1), Math.PI / 4] : [slope, 0];
  let sum = 0;
  for (let n = 41; n > 0; n -= 2) sum = 1 / n - t * t * sum;
  let angle = known + t * sum;
  if (b > a) angle = Math.PI / 2 - angle;
  if (x < 0) angle = Math.PI - angle;
  return y < 0 ? -angle : angle;
}
