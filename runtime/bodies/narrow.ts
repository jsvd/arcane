// Where two bodies touch. A port of core/src/physics/narrowphase.rs.
import type { Kind, Point } from "./types.ts";

/** A body while a tick is worked out. Only `solve.ts` sees it. */
export type Mover = {
  readonly kind: Kind;
  readonly free: boolean;
  readonly invMass: number;
  readonly invInertia: number;
  /** Corners as x, y, x, y. Empty for a circle. */
  readonly corners: Float64Array;
  /** The same in the world. Read them with `placed()`. */
  readonly world: Float64Array;
  moved: boolean;
  x: number; y: number; angle: number;
  cos: number; sin: number;
  vx: number; vy: number; spin: number;
  still: number; asleep: boolean;
};

/** The last answer of `touch()`: a direction from a to b, and one or two spots. One is enough, so nothing is thrown away. */
export const hit = {
  nx: 0, ny: 0, count: 0,
  spots: [{ x: 0, y: 0, depth: 0, corner: 0 }, { x: 0, y: 0, depth: 0, corner: 0 }],
};
/** Any corner of a circle. */
const ROUND = 0xffff00;

export function placed(body: Mover): Float64Array {
  const { corners, world, cos, sin, x, y } = body;
  if (body.moved) {
    for (let i = 0; i < corners.length; i += 2) {
      world[i] = corners[i] * cos - corners[i + 1] * sin + x;
      world[i + 1] = corners[i] * sin + corners[i + 1] * cos + y;
    }
    body.moved = false;
  }
  return world;
}

export function cornersOf({ shape }: Kind): Float64Array {
  if (shape.type === "circle") return new Float64Array(0);
  return new Float64Array((shape.type === "polygon" ? shape.points : boxPoints(shape.halfW, shape.halfH)).flat());
}

export const boxPoints = (halfW: number, halfH: number): Point[] =>
  [[-halfW, -halfH], [halfW, -halfH], [halfW, halfH], [-halfW, halfH]];

function answer(nx: number, ny: number): true {
  hit.nx = nx;
  hit.ny = ny;
  hit.count = 0;
  return true;
}
function spot(x: number, y: number, depth: number, corner: number): void {
  const at = hit.spots[hit.count++];
  at.x = x;
  at.y = y;
  at.depth = depth;
  at.corner = corner;
}

/** Whether two bodies touch or are less than `margin` apart. The answer is in `hit`. */
export function touch(a: Mover, b: Mover, margin: number): boolean {
  const [shapeA, shapeB] = [a.kind.shape, b.kind.shape];
  if (shapeA.type === "circle") {
    if (shapeB.type === "circle") return circles(a, b, shapeA.radius, shapeB.radius, margin);
    if (shapeB.type === "box") return circleOnBox(a, b, shapeA.radius, shapeB.halfW, shapeB.halfH, margin, false);
    return circleOnPolygon(a, b, shapeA.radius, margin, false);
  }
  if (shapeB.type === "circle") {
    if (shapeA.type === "box") return circleOnBox(b, a, shapeB.radius, shapeA.halfW, shapeA.halfH, margin, true);
    return circleOnPolygon(b, a, shapeB.radius, margin, true);
  }
  if (shapeA.type === "box" && shapeB.type === "box") {
    return boxes(a, b, shapeA.halfW, shapeA.halfH, shapeB.halfW, shapeB.halfH, margin);
  }
  // Every way to touch needs these, so they are worked out once
  farthestSide(placed(a), placed(b), sideA);
  if (sideA.apart > margin) return false;
  farthestSide(placed(b), placed(a), sideB);
  if (sideB.apart > margin) return false;
  if (shapeB.type === "box") {
    // The box goes first, as in Rust, because the first one wins when two sides are equally good
    if (polygons(b, a, sideB, sideA, 0)) {
      hit.nx = -hit.nx;
      hit.ny = -hit.ny;
      return true;
    }
  } else if (polygons(a, b, sideA, sideB, 0)) return true;
  return polygons(a, b, sideA, sideB, margin) || corner(a, b, margin);
}

function circles(a: Mover, b: Mover, radiusA: number, radiusB: number, margin: number): boolean {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const squared = dx * dx + dy * dy;
  const radii = radiusA + radiusB;
  const distance = Math.sqrt(squared);
  const overlap = squared < radii * radii;
  if (!overlap && !(distance - radii >= 0 && distance - radii <= margin)) return false;
  const [nx, ny] = distance > 1e-8 ? [dx / distance, dy / distance] : [1, 0];
  const depth = overlap ? radii - distance : -(distance - radii);
  const reach = overlap ? radiusA - depth * 0.5 : radiusA;
  answer(nx, ny);
  spot(a.x + nx * reach, a.y + ny * reach, depth, ROUND);
  return true;
}

function circleOnBox(circle: Mover, box: Mover, radius: number, halfW: number, halfH: number, margin: number, boxFirst: boolean): boolean {
  const [x, y] = [circle.x - box.x, circle.y - box.y];
  const [nearX, nearY] = [clamp(x, -halfW, halfW), clamp(y, -halfH, halfH)];
  const [dx, dy] = [x - nearX, y - nearY];
  const squared = dx * dx + dy * dy;
  const distance = Math.sqrt(squared);
  let nx: number, ny: number, depth: number;
  if (squared >= radius * radius) {
    if (!(distance - radius >= 0 && distance - radius <= margin)) return false;
    [nx, ny] = distance > 1e-8 ? [dx / distance, dy / distance] : [1, 0];
    depth = -(distance - radius);
  } else if (Math.abs(x) < halfW && Math.abs(y) < halfH) {
    const [overlapX, overlapY] = [halfW - Math.abs(x), halfH - Math.abs(y)];
    if (overlapX < overlapY) [nx, ny, depth] = [x >= 0 ? 1 : -1, 0, overlapX + radius];
    else [nx, ny, depth] = [0, y >= 0 ? 1 : -1, overlapY + radius];
  } else {
    [nx, ny] = distance > 1e-8 ? [dx / distance, dy / distance] : [1, 0];
    depth = radius - distance;
  }
  if (boxFirst) answer(nx, ny);
  else answer(-nx, -ny);
  spot(box.x + nearX, box.y + nearY, depth, ROUND);
  return true;
}

function boxes(a: Mover, b: Mover, aW: number, aH: number, bW: number, bH: number, margin: number): boolean {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const [overlapX, overlapY] = [aW + bW - Math.abs(dx), aH + bH - Math.abs(dy)];
  if (overlapX <= -margin || overlapY <= -margin) return false;
  if (overlapX < overlapY) {
    const x = dx >= 0 ? a.x + aW : a.x - aW;
    answer(dx >= 0 ? 1 : -1, 0);
    spot(x, Math.max(a.y - aH, b.y - bH), overlapX, 0);
    spot(x, Math.min(a.y + aH, b.y + bH), overlapX, 1);
  } else {
    const y = dy >= 0 ? a.y + aH : a.y - aH;
    answer(0, dy >= 0 ? 1 : -1);
    spot(Math.max(a.x - aW, b.x - bW), y, overlapY, 0x010100);
    spot(Math.min(a.x + aW, b.x + bW), y, overlapY, 0x010101);
  }
  return true;
}

/** The side of a body that the other one is farthest in front of. `apart` is negative if they overlap. */
type Side = { apart: number; index: number };
/** The last answers of `farthestSide()` in `touch()`: of a, and of b. */
const sideA: Side = { apart: 0, index: 0 }, sideB: Side = { apart: 0, index: 0 };
function farthestSide(a: Float64Array, b: Float64Array, side: Side): void {
  let apart = -Infinity;
  let index = 0;
  for (let i = 0; i < a.length; i += 2) {
    const next = i + 2 < a.length ? i + 2 : 0;
    const x = a[i], y = a[i + 1];
    const ex = a[next] - x, ey = a[next + 1] - y;
    const length = Math.sqrt(ex * ex + ey * ey);
    if (length < 1e-8) continue;
    const nx = ey / length, ny = -ex / length;
    let least = Infinity;
    for (let j = 0; j < b.length; j += 2) {
      const d = (b[j] - x) * nx + (b[j + 1] - y) * ny;
      if (d < least) least = d;
    }
    if (least > apart) {
      apart = least;
      index = i;
    }
  }
  side.apart = apart;
  side.index = index;
}

/** The side that faces against a direction most. */
function facingSide(corners: Float64Array, nx: number, ny: number): number {
  let best = 0;
  let least = Infinity;
  for (let i = 0; i < corners.length; i += 2) {
    const next = i + 2 < corners.length ? i + 2 : 0;
    const ex = corners[next] - corners[i], ey = corners[next + 1] - corners[i + 1];
    const length = Math.sqrt(ex * ex + ey * ey);
    if (length < 1e-8) continue;
    const dot = ey / length * nx + -ex / length * ny;
    if (dot < least) {
      least = dot;
      best = i;
    }
  }
  return best;
}

/** Let the direction go from a to b. */
function pointAcross(a: Mover, b: Mover, nx: number, ny: number): void {
  if ((b.x - a.x) * nx + (b.y - a.y) * ny < 0) answer(-nx, -ny);
  else answer(nx, ny);
}

const clipped = new Float64Array(6);
/** Keep the part of a line in front of a border. Returns how many numbers of `clipped` are used. */
function clip(x0: number, y0: number, x1: number, y1: number, atX: number, atY: number, nx: number, ny: number): number {
  const d0 = (x0 - atX) * nx + (y0 - atY) * ny;
  const d1 = (x1 - atX) * nx + (y1 - atY) * ny;
  let count = 0;
  if (d0 >= 0) {
    clipped[count++] = x0;
    clipped[count++] = y0;
  }
  if (d1 >= 0) {
    clipped[count++] = x1;
    clipped[count++] = y1;
  }
  if (d0 * d1 < 0) {
    const t = d0 / (d0 - d1);
    clipped[count++] = x0 + t * (x1 - x0);
    clipped[count++] = y0 + t * (y1 - y0);
  }
  return count;
}

/** One side of each faces the other, and the shorter one is cut to where they lie in front of each other. */
function polygons(a: Mover, b: Mover, ofA: Side, ofB: Side, margin: number): boolean {
  if (ofA.apart > margin || ofB.apart > margin) return false;

  const flip = !(ofA.apart > ofB.apart - 0.001);
  const main = placed(flip ? b : a), other = placed(flip ? a : b), from = flip ? ofB.index : ofA.index;
  const to = (from + 2) % main.length;
  const x0 = main[from], y0 = main[from + 1], x1 = main[to], y1 = main[to + 1];
  const ex = x1 - x0, ey = y1 - y0;
  const length = Math.sqrt(ex * ex + ey * ey);
  if (length < 1e-8) return false;
  const nx = ey / length, ny = -ex / length, tx = ex / length, ty = ey / length;

  const facing = facingSide(other, nx, ny);
  const end = (facing + 2) % other.length;
  let count = clip(other[facing], other[facing + 1], other[end], other[end + 1], x0, y0, tx, ty);
  if (count === 0) return false;
  if (count >= 4) count = clip(clipped[0], clipped[1], clipped[2], clipped[3], x1, y1, -tx, -ty);

  if (flip) pointAcross(a, b, -nx, -ny);
  else pointAcross(a, b, nx, ny);
  for (let i = 0; i < count; i += 2) {
    const apart = (clipped[i] - x0) * nx + (clipped[i + 1] - y0) * ny;
    // Rounding must not lose a spot
    if (apart <= margin + 0.02) spot(clipped[i], clipped[i + 1], -apart, from / 2 << 16 | facing / 2 << 8 | i / 2);
  }
  return hit.count > 0;
}

/** Two polygons that have no sides in front of each other: the corner that is nearest. Reads what `touch()` worked out. */
function corner(a: Mover, b: Mover, margin: number): boolean {
  const apart = Math.max(sideA.apart, sideB.apart);
  if (apart < 0 || apart > margin) return false;

  const flip = !(sideA.apart >= sideB.apart);
  const main = placed(flip ? b : a), other = placed(flip ? a : b), from = flip ? sideB.index : sideA.index;
  const to = (from + 2) % main.length;
  const [ex, ey] = [main[to] - main[from], main[to + 1] - main[from + 1]];
  const length = Math.sqrt(ex * ex + ey * ey);
  if (length < 1e-8) return false;
  const [nx, ny] = [ey / length, -ex / length];
  let nearest = 0;
  let least = Infinity;
  for (let i = 0; i < other.length; i += 2) {
    const d = (other[i] - main[from]) * nx + (other[i + 1] - main[from + 1]) * ny;
    if (d < least) {
      least = d;
      nearest = i;
    }
  }
  if (flip) pointAcross(a, b, -nx, -ny);
  else pointAcross(a, b, nx, ny);
  spot(other[nearest], other[nearest + 1], -apart, from / 2 << 16);
  return true;
}

function circleOnPolygon(circle: Mover, polygon: Mover, radius: number, margin: number, polygonFirst: boolean): boolean {
  const corners = placed(polygon);
  const { x, y } = circle;
  let squared = Infinity;
  let nearX = 0;
  let nearY = 0;
  let inside = false;
  for (let i = 0; i < corners.length; i += 2) {
    const next = (i + 2) % corners.length;
    const ax = corners[i], ay = corners[i + 1], bx = corners[next], by = corners[next + 1];
    const ex = bx - ax, ey = by - ay;
    const length = ex * ex + ey * ey;
    const t = length < 1e-12 ? 0 : clamp(((x - ax) * ex + (y - ay) * ey) / length, 0, 1);
    const px = ax + ex * t, py = ay + ey * t;
    const dx = x - px, dy = y - py;
    const d = dx * dx + dy * dy;
    if (d < squared) {
      squared = d;
      nearX = px;
      nearY = py;
    }
    // Each side that a ray to the right crosses. The same sums as in Rust, which goes from b to a
    if (by > y !== ay > y && x < (ax - bx) * (y - by) / (ay - by) + bx) inside = !inside;
  }
  const distance = Math.sqrt(squared);
  const [dx, dy] = [x - nearX, y - nearY];
  let nx: number, ny: number, depth: number;
  if (inside) {
    [nx, ny, depth] = distance > 1e-8 ? [-dx / distance, -dy / distance, radius + distance] : [1, 0, radius];
  } else if (distance < radius) {
    [nx, ny] = distance > 1e-8 ? [dx / distance, dy / distance] : [1, 0];
    depth = radius - distance;
  } else {
    if (!(distance - radius >= 0 && distance - radius <= margin)) return false;
    [nx, ny] = distance > 1e-8 ? [dx / distance, dy / distance] : [1, 0];
    depth = -(distance - radius);
  }
  if (polygonFirst) pointAcross(polygon, circle, -nx, -ny);
  else pointAcross(circle, polygon, nx, ny);
  spot(nearX, nearY, depth, ROUND);
  return true;
}

export const clamp = (x: number, low: number, high: number): number => x < low ? low : x > high ? high : x;
