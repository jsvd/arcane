import { _byId } from "./query.ts";
import type { Area, Point3, Volume } from "./types.ts";

/** The largest coordinate, positive or negative, that the ends of a segment may have. It is half a million tiles. */
export const TRACE_LIMIT = 2 ** 25;

/** A stretch of a segment inside a volume. */
export type SegmentHit<V extends Volume = Volume> = Readonly<{
  volume: V;
  /** How far along the segment it starts, from 0 to 1. Rounded, but in the same order as the exact values. */
  t: number;
  /** Where it starts, rounded once. */
  at: Point3;
  /** Where it leaves the volume, or where the segment ends inside. */
  exit: Point3;
  /**
   * The direction that the face it went in through looks to, such as `{ x: 0, y: 0, z: 1 }` for a top.
   * Null if the segment starts inside, or goes in at an edge or a corner.
   */
  normal: Point3 | null;
}>;

// A segment crosses a face at the fraction n / d of its length. The face itself belongs to the side with
// the larger coordinate, so a rising segment changes sides just before n / d, and a falling one just after.
// The limit keeps d at 2^26 or less and n at d or less. So the products of n and d are exact.
type Cut = Readonly<{ n: number; d: number; after: 0 | 1 }>;
type Span = Readonly<{ start: Cut; end: Cut }>;

const START: Cut = { n: 0, d: 1, after: 0 };
const ALL: Span = { start: START, end: { n: 1, d: 1, after: 1 } };

const distance = (a: Cut, b: Cut) => a.n * b.d - b.n * a.d;
const order = (a: Cut, b: Cut) => distance(a, b) || a.after - b.after;
const later = (a: Cut, b: Cut) => order(a, b) < 0 ? b : a;
const earlier = (a: Cut, b: Cut) => order(a, b) > 0 ? b : a;

/** The part of a segment with `lo <= coordinate < hi` on one axis, where it runs from `a` to `b`. */
function clip(span: Span, a: number, b: number, lo: number, hi: number): Span | null {
  if ((a < lo && b < lo) || (a >= hi && b >= hi)) return null;
  const cut = (face: number): Cut => ({ n: Math.abs(face - a), d: Math.abs(b - a), after: b < a ? 1 : 0 });
  let { start, end } = span;
  if (a < lo) start = later(start, cut(lo));
  if (a >= hi) start = later(start, cut(hi));
  if (b >= hi) end = earlier(end, cut(hi));
  if (b < lo) end = earlier(end, cut(lo));
  return order(start, end) < 0 ? { start, end } : null;
}

const clipArea = (span: Span, from: Point3, to: Point3, { x0, y0, x1, y1 }: Area): Span | null => {
  const inX = clip(span, from.x, to.x, x0, x1);
  return inX && clip(inX, from.y, to.y, y0, y1);
};

/** The parts of a segment inside a volume, in order. */
function spansIn({ area, bottom, top, holes }: Volume, from: Point3, to: Point3): Span[] {
  const inArea = clipArea(ALL, from, to, area);
  const box = inArea && clip(inArea, from.z, to.z, bottom, top);
  if (!box) return [];
  if (!holes) return [box];
  const open = holes.map((hole) => clipArea(box, from, to, hole)).filter((span) => span !== null);
  open.sort((a, b) => order(a.start, b.start));

  const spans: Span[] = [];
  let { start } = box;
  for (const hole of open) {
    if (order(start, hole.start) < 0) spans.push({ start, end: hole.start });
    start = later(start, hole.end);
  }
  if (order(start, box.end) < 0) spans.push({ start, end: box.end });
  return spans;
}

// Only the division rounds. Adding 0 turns -0 into 0, which would count as different in a recording.
const between = (a: number, b: number, { n, d }: Cut) => (a * d + (b - a) * n) / d + 0;

const pointAt = (from: Point3, to: Point3, cut: Cut): Point3 =>
  ({ x: between(from.x, to.x, cut), y: between(from.y, to.y, cut), z: between(from.z, to.z, cut) });

/**
 * The face that a segment goes in through. Take the points just before and just inside. If they swap one
 * coordinate and it alone decides which of the two is inside, whatever the others are, it is that axis.
 */
function normalAt({ area, bottom, top, holes = [] }: Volume, from: Point3, to: Point3, cut: Cut): Point3 | null {
  if (order(cut, START) === 0) return null;
  const { n, d, after } = cut;
  const axes = [[from.x, to.x], [from.y, to.y], [from.z, to.z]].map(([a, b]) =>
    ({ at: a * d + (b - a) * n, sign: Math.sign(b - a) }));
  // A face far outside the limit may round here, but `at` is small, so the comparison is still right.
  const holds = (axis: number, passed: number, lo: number, hi: number) => {
    const { at, sign } = axes[axis];
    const side = passed & 1 << axis ? sign * after : -sign;
    return (at - lo * d || side) >= 0 && (at - hi * d || side) < 0;
  };
  const inArea = (passed: number, { x0, y0, x1, y1 }: Area) => holds(0, passed, x0, x1) && holds(1, passed, y0, y1);

  let faces = 0b111;
  for (let passed = 1; passed < 8; passed++) {
    const inside = holds(2, passed, bottom, top) && inArea(passed, area) && !holes.some((hole) => inArea(passed, hole));
    faces &= inside ? passed : ~passed;
  }
  if (faces === 0) return null;
  const facing = (axis: number) => faces & 1 << axis ? -axes[axis].sign : 0;
  return { x: facing(0), y: facing(1), z: facing(2) };
}

function checkEnds(from: Point3, to: Point3): void {
  for (const [name, { x, y, z }] of [["start", from], ["end", to]] as const) {
    if ([x, y, z].every((value) => isWhole(value) && Math.abs(value) <= TRACE_LIMIT)) continue;
    throw new Error(`The ${name} of a segment must be in whole units of at most ${TRACE_LIMIT}, not (${x}, ${y}, ${z})`);
  }
}

const isWhole = Number.isInteger;
const isWholeArea = ({ x0, y0, x1, y1 }: Area) => isWhole(x0) && isWhole(y0) && isWhole(x1) && isWhole(y1);

function checkVolume({ id, area, bottom, top, holes }: Volume): void {
  if (isWholeArea(area) && isWhole(bottom) && isWhole(top) && (!holes || holes.every(isWholeArea))) return;
  throw new Error(`"${id}" is not in whole units. Round its box before you trace a segment`);
}

/**
 * Everything that a straight line from one point to another goes through, nearest first.
 * Volumes at the same distance are sorted by ID.
 *
 * A volume is hit if a point of the segment is in it, both ends included. So a line along the top of a
 * floor misses the floor. A volume with holes can be hit more than once. Coordinates must be whole.
 *
 * It ignores `passes`. Ask {@link checkLine} for the first thing that stops sight or a projectile.
 *
 * @example
 * const [first] = traceSegment(space.solids, { x: 32, y: 32, z: 60 }, { x: 300, y: 32, z: 60 });
 */
export function traceSegment<V extends Volume>(volumes: readonly V[], from: Point3, to: Point3): SegmentHit<V>[] {
  checkEnds(from, to);
  const met: { volume: V; start: Cut; end: Cut }[] = [];
  for (const volume of volumes) {
    checkVolume(volume);
    for (const { start, end } of spansIn(volume, from, to)) met.push({ volume, start, end });
  }
  return met
    .sort((a, b) => distance(a.start, b.start) || _byId(a.volume, b.volume))
    .map(({ volume, start, end }) => ({
      volume,
      t: start.n / start.d,
      at: pointAt(from, to, start),
      exit: pointAt(from, to, end),
      normal: normalAt(volume, from, to, start),
    }));
}
