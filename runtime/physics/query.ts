// Questions about where bodies are. They change nothing, so rules, drawing and tests can ask them.
import { placed } from "./narrow.ts";
import type { Mover } from "./narrow.ts";
import { edgesOf, moverOf } from "./solve.ts";
import type { Physics, RayHit } from "./types.ts";

type Choice = Readonly<{
  /** Only bodies with a `layer` that has a bit in common with this. All of them by default. */
  mask?: number;
  /** Bodies that do not count, such as the one that asks. */
  ignore?: readonly string[];
}>;

function chosen({ bodies }: Physics, { mask = -1, ignore = [] }: Choice): Physics["bodies"] {
  return bodies.filter(({ id, kind }) => (kind.layer & mask) !== 0 && !ignore.includes(id));
}

/**
 * The first body that a straight line meets, or null. A body that the line starts in is met at once, with a distance of 0.
 *
 * @example
 * // Does the hero stand on something?
 * const ground = castRay(s.physics, hero.x, hero.y, 0, 1, 20, { ignore: ["hero"] });
 */
export function castRay(physics: Physics, x: number, y: number, dirX: number, dirY: number, length = Infinity, choice: Choice = {}): RayHit | null {
  const size = Math.sqrt(dirX * dirX + dirY * dirY);
  if (!(size > 0)) throw new Error("A ray needs a direction");
  const [dx, dy] = [dirX / size, dirY / size];
  let first: RayHit | null = null;
  for (const body of chosen(physics, choice)) {
    const found = meet(moverOf(body), x, y, dx, dy);
    if (!found || found.distance > length || (first && found.distance >= first.distance)) continue;
    // Without `+ 0` a side that faces straight on has a -0, which is not equal to 0 in a state
    first = { id: body.id, x: x + dx * found.distance, y: y + dy * found.distance, distance: found.distance, nx: found.nx + 0, ny: found.ny + 0 };
  }
  return first;
}

type Meeting = { distance: number; nx: number; ny: number };
function meet(m: Mover, x: number, y: number, dx: number, dy: number): Meeting | null {
  if (contains(m, x, y)) return { distance: 0, nx: -dx, ny: -dy };
  if (m.kind.shape.type === "circle") {
    const { radius } = m.kind.shape;
    const [fx, fy] = [x - m.x, y - m.y];
    const b = fx * dx + fy * dy;
    const root = b * b - (fx * fx + fy * fy - radius * radius);
    if (b >= 0 || root < 0) return null;
    const distance = -b - Math.sqrt(root);
    return { distance, nx: (fx + dx * distance) / radius, ny: (fy + dy * distance) / radius };
  }
  const corners = placed(m);
  let best: Meeting | null = null;
  for (let i = 0; i < corners.length; i += 2) {
    const next = (i + 2) % corners.length;
    const [ex, ey] = [corners[next] - corners[i], corners[next + 1] - corners[i + 1]];
    const across = dx * ey - dy * ex;
    if (across === 0) continue; // Along the side
    const [ax, ay] = [corners[i] - x, corners[i + 1] - y];
    const distance = (ax * ey - ay * ex) / across;
    const share = (ax * dy - ay * dx) / across;
    if (distance < 0 || share < 0 || share > 1 || (best && distance >= best.distance)) continue;
    const side = Math.sqrt(ex * ex + ey * ey);
    const toRay = ey * dx - ex * dy > 0 ? -1 : 1;
    best = { distance, nx: ey / side * toRay, ny: -ex / side * toRay };
  }
  return best;
}

function contains(m: Mover, x: number, y: number): boolean {
  if (m.kind.shape.type === "circle") {
    const [dx, dy] = [x - m.x, y - m.y];
    return dx * dx + dy * dy <= m.kind.shape.radius * m.kind.shape.radius;
  }
  const corners = placed(m);
  let inside = false;
  for (let i = 0; i < corners.length; i += 2) {
    const next = (i + 2) % corners.length;
    const [ax, ay, bx, by] = [corners[i], corners[i + 1], corners[next], corners[next + 1]];
    if (ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

/** The bodies under a spot, such as a finger, in their order. */
export function bodiesAt(physics: Physics, x: number, y: number, choice: Choice = {}): string[] {
  return chosen(physics, choice).filter((body) => contains(moverOf(body), x, y)).map(({ id }) => id);
}

/** The bodies whose outer edges reach into a rectangle, in their order. For a turned one, its corner may still be outside. */
export function bodiesIn(physics: Physics, { x, y, w, h }: Readonly<{ x: number; y: number; w: number; h: number }>, choice: Choice = {}): string[] {
  return chosen(physics, choice).filter((body) => {
    const { x0, y0, x1, y1 } = edgesOf(moverOf(body));
    return x0 <= x + w && x1 >= x && y0 <= y + h && y1 >= y;
  }).map(({ id }) => id);
}
