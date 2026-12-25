/**
 * Shape drawing primitives: circle, ellipse, ring, line, triangle, arc,
 * sector, capsule, and polygon.
 *
 * Every shape becomes triangles or thick lines in the frame. A window draws them in the geometry
 * pipeline.
 *
 * @example
 * ```ts
 * import { drawCircle, drawLine, drawTriangle } from "@arcane/runtime/ui";
 *
 * drawCircle(100, 100, 30, { color: { r: 1, g: 0, b: 0, a: 1 } });
 * drawLine(0, 0, 200, 150, { color: { r: 0, g: 1, b: 0, a: 1 }, thickness: 3 });
 * drawTriangle(50, 10, 10, 90, 90, 90, { color: { r: 0, g: 0, b: 1, a: 1 } });
 * ```
 */

import type { Color, ShapeOptions, LineOptions, ArcOptions, SectorOptions, EllipseOptions, RingOptions, CapsuleOptions, PolygonOptions } from "./types.ts";
import { _warnColor } from "./colors.ts";
import { resolveScreenSpace } from "../rendering/context.ts";
import { checkLayer, drawPass } from "../host/frame.ts";

const WHITE: Color = { r: 1, g: 1, b: 1, a: 1 };

// Number of segments for circle approximation (64 gives smooth circles)
const CIRCLE_SEGMENTS = 64;

// Layout of a shape, which op_submit_shapes in geometry_ops.rs reads:
// kind, layer, r, g, b, a, then the corners of a triangle or the ends and thickness of a line.
const TRIANGLE = 0;
const LINE = 1;

function pushTriangle(
  x1: number, y1: number, x2: number, y2: number, x3: number, y3: number,
  r: number, g: number, b: number, a: number, layer: number, screenSpace: boolean,
): void {
  pushShape(TRIANGLE, x1, y1, x2, y2, x3, y3, r, g, b, a, layer, screenSpace);
}

function pushLine(
  x1: number, y1: number, x2: number, y2: number, thickness: number,
  r: number, g: number, b: number, a: number, layer: number, screenSpace: boolean,
): void {
  pushShape(LINE, x1, y1, x2, y2, thickness, 0, r, g, b, a, layer, screenSpace);
}

function pushShape(
  kind: number, p0: number, p1: number, p2: number, p3: number, p4: number, p5: number,
  r: number, g: number, b: number, a: number, layer: number, screenSpace: boolean,
): void {
  checkLayer(layer);
  const { shapes } = drawPass(screenSpace);
  const i = shapes.add();
  const { floats } = shapes;
  floats[i] = kind;
  floats[i + 1] = layer;
  floats[i + 2] = r;
  floats[i + 3] = g;
  floats[i + 4] = b;
  floats[i + 5] = a;
  floats[i + 6] = p0;
  floats[i + 7] = p1;
  floats[i + 8] = p2;
  floats[i + 9] = p3;
  floats[i + 10] = p4;
  floats[i + 11] = p5;
}

/**
 * Draw a filled circle as a triangle fan via the geometry pipeline.
 *
 * @param cx - Center X position.
 * @param cy - Center Y position.
 * @param radius - Circle radius.
 * @param options - Color, layer, screenSpace.
 *
 * @example
 * drawCircle(200, 150, 40, { color: { r: 1, g: 0, b: 0, a: 1 } });
 */
export function drawCircle(
  cx: number,
  cy: number,
  radius: number,
  options?: ShapeOptions,
): void {
  const layer = options?.layer ?? 0;
  const ss = resolveScreenSpace(options?.screenSpace);

  _warnColor(options?.color, "drawCircle");

  const color = options?.color ?? WHITE;
  const r = color.r;
  const g = color.g;
  const b = color.b;
  const a = color.a ?? 1;
  const step = (Math.PI * 2) / CIRCLE_SEGMENTS;

  for (let i = 0; i < CIRCLE_SEGMENTS; i++) {
    const a0 = step * i;
    const a1 = step * (i + 1);
    pushTriangle(
      cx, cy,
      cx + Math.cos(a0) * radius, cy + Math.sin(a0) * radius,
      cx + Math.cos(a1) * radius, cy + Math.sin(a1) * radius,
      r, g, b, a,
      layer, ss,
    );
  }
}

/**
 * Draw a filled ellipse as a triangle fan via the geometry pipeline.
 *
 * @param cx - Center X position.
 * @param cy - Center Y position.
 * @param rx - Horizontal radius.
 * @param ry - Vertical radius.
 * @param options - Color, layer, screenSpace.
 *
 * @example
 * drawEllipse(200, 150, 60, 30, { color: { r: 0, g: 0.5, b: 1, a: 1 } });
 */
export function drawEllipse(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  options?: EllipseOptions,
): void {
  const layer = options?.layer ?? 0;
  const ss = resolveScreenSpace(options?.screenSpace);


  const color = options?.color ?? WHITE;
  const r = color.r;
  const g = color.g;
  const b = color.b;
  const a = color.a ?? 1;
  const step = (Math.PI * 2) / CIRCLE_SEGMENTS;

  for (let i = 0; i < CIRCLE_SEGMENTS; i++) {
    const a0 = step * i;
    const a1 = step * (i + 1);
    pushTriangle(
      cx, cy,
      cx + Math.cos(a0) * rx, cy + Math.sin(a0) * ry,
      cx + Math.cos(a1) * rx, cy + Math.sin(a1) * ry,
      r, g, b, a,
      layer, ss,
    );
  }
}

/**
 * Draw a filled ring (annulus) via the geometry pipeline.
 * The ring is the area between innerRadius and outerRadius.
 *
 * @param cx - Center X position.
 * @param cy - Center Y position.
 * @param innerRadius - Inner radius (hole).
 * @param outerRadius - Outer radius.
 * @param options - Color, layer, screenSpace.
 *
 * @example
 * drawRing(200, 200, 30, 50, { color: { r: 1, g: 1, b: 0, a: 0.8 } });
 */
export function drawRing(
  cx: number,
  cy: number,
  innerRadius: number,
  outerRadius: number,
  options?: RingOptions,
): void {
  const layer = options?.layer ?? 0;
  const ss = resolveScreenSpace(options?.screenSpace);


  const color = options?.color ?? WHITE;
  const r = color.r;
  const g = color.g;
  const b = color.b;
  const a = color.a ?? 1;
  const step = (Math.PI * 2) / CIRCLE_SEGMENTS;

  // Each segment of the ring is a quad (2 triangles) between inner and outer arcs
  for (let i = 0; i < CIRCLE_SEGMENTS; i++) {
    const a0 = step * i;
    const a1 = step * (i + 1);
    const cos0 = Math.cos(a0);
    const sin0 = Math.sin(a0);
    const cos1 = Math.cos(a1);
    const sin1 = Math.sin(a1);

    const ox0 = cx + cos0 * outerRadius;
    const oy0 = cy + sin0 * outerRadius;
    const ox1 = cx + cos1 * outerRadius;
    const oy1 = cy + sin1 * outerRadius;
    const ix0 = cx + cos0 * innerRadius;
    const iy0 = cy + sin0 * innerRadius;
    const ix1 = cx + cos1 * innerRadius;
    const iy1 = cy + sin1 * innerRadius;

    // Two triangles per segment: (outer0, outer1, inner0) and (inner0, outer1, inner1)
    pushTriangle(ox0, oy0, ox1, oy1, ix0, iy0, r, g, b, a, layer, ss);
    pushTriangle(ix0, iy0, ox1, oy1, ix1, iy1, r, g, b, a, layer, ss);
  }
}

/**
 * Draw a line between two points as a thick quad via the geometry pipeline.
 *
 * @param x1 - Start X.
 * @param y1 - Start Y.
 * @param x2 - End X.
 * @param y2 - End Y.
 * @param options - Color, thickness, layer, screenSpace.
 *
 * @example
 * drawLine(10, 10, 200, 150, { color: { r: 0, g: 1, b: 0, a: 1 }, thickness: 2 });
 */
export function drawLine(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  options?: LineOptions,
): void {
  const thickness = options?.thickness ?? 1;
  const layer = options?.layer ?? 0;
  const ss = resolveScreenSpace(options?.screenSpace);

  _warnColor(options?.color, "drawLine");

  const color = options?.color ?? WHITE;
  pushLine(
    x1, y1, x2, y2, thickness,
    color.r, color.g, color.b, color.a ?? 1,
    layer, ss,
  );
}

/**
 * Draw a filled triangle via the geometry pipeline (single triangle).
 *
 * @param x1 - First vertex X.
 * @param y1 - First vertex Y.
 * @param x2 - Second vertex X.
 * @param y2 - Second vertex Y.
 * @param x3 - Third vertex X.
 * @param y3 - Third vertex Y.
 * @param options - Color, layer, screenSpace.
 *
 * @example
 * drawTriangle(100, 10, 50, 90, 150, 90, { color: { r: 0, g: 0, b: 1, a: 1 } });
 */
export function drawTriangle(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
  options?: ShapeOptions,
): void {
  const layer = options?.layer ?? 0;
  const ss = resolveScreenSpace(options?.screenSpace);

  _warnColor(options?.color, "drawTriangle");

  const color = options?.color ?? WHITE;
  pushTriangle(
    x1, y1, x2, y2, x3, y3,
    color.r, color.g, color.b, color.a ?? 1,
    layer, ss,
  );
}

/**
 * Draw an arc (partial circle outline) using line segments.
 *
 * Angles are in radians, measured clockwise from the positive X axis.
 *
 * @param cx - Center X.
 * @param cy - Center Y.
 * @param radius - Arc radius.
 * @param startAngle - Start angle in radians.
 * @param endAngle - End angle in radians.
 * @param options - Color, thickness, layer, screenSpace.
 *
 * @example
 * drawArc(player.x, player.y, 24, -Math.PI * 0.75, -Math.PI * 0.25, {
 *   color: { r: 0.3, g: 0.8, b: 1, a: 0.8 }, thickness: 3,
 * });
 */
export function drawArc(
  cx: number,
  cy: number,
  radius: number,
  startAngle: number,
  endAngle: number,
  options?: ArcOptions,
): void {
  const layer = options?.layer ?? 0;
  const ss = resolveScreenSpace(options?.screenSpace);
  const thickness = options?.thickness ?? 2;


  const color = options?.color ?? WHITE;
  const r = color.r;
  const g = color.g;
  const b = color.b;
  const a = color.a ?? 1;

  const sweep = Math.abs(endAngle - startAngle);
  const segments = Math.max(8, Math.ceil(sweep * radius * 0.5));
  const step = (endAngle - startAngle) / segments;

  let prevX = cx + Math.cos(startAngle) * radius;
  let prevY = cy + Math.sin(startAngle) * radius;

  for (let i = 1; i <= segments; i++) {
    const angle = startAngle + step * i;
    const nextX = cx + Math.cos(angle) * radius;
    const nextY = cy + Math.sin(angle) * radius;

    pushLine(prevX, prevY, nextX, nextY, thickness, r, g, b, a, layer, ss);

    prevX = nextX;
    prevY = nextY;
  }
}

/**
 * Draw a filled sector (pie/cone shape) using a triangle fan.
 *
 * Angles are in radians, measured clockwise from the positive X axis.
 *
 * @param cx - Center X.
 * @param cy - Center Y.
 * @param radius - Sector radius.
 * @param startAngle - Start angle in radians.
 * @param endAngle - End angle in radians.
 * @param options - Color, layer, screenSpace.
 *
 * @example
 * drawSector(player.x, player.y, 60, -Math.PI / 4, Math.PI / 4, {
 *   color: { r: 1, g: 0.2, b: 0.2, a: 0.3 }, layer: 2,
 * });
 */
export function drawSector(
  cx: number,
  cy: number,
  radius: number,
  startAngle: number,
  endAngle: number,
  options?: SectorOptions,
): void {
  const layer = options?.layer ?? 0;
  const ss = resolveScreenSpace(options?.screenSpace);


  const color = options?.color ?? WHITE;
  const r = color.r;
  const g = color.g;
  const b = color.b;
  const a = color.a ?? 1;

  const sweep = Math.abs(endAngle - startAngle);
  const segments = Math.max(8, Math.ceil(sweep * radius * 0.5));
  const step = (endAngle - startAngle) / segments;

  for (let i = 0; i < segments; i++) {
    const a0 = startAngle + step * i;
    const a1 = startAngle + step * (i + 1);
    pushTriangle(
      cx, cy,
      cx + Math.cos(a0) * radius, cy + Math.sin(a0) * radius,
      cx + Math.cos(a1) * radius, cy + Math.sin(a1) * radius,
      r, g, b, a,
      layer, ss,
    );
  }
}

/**
 * Draw a filled capsule (rectangle with half-circle caps).
 *
 * The capsule extends from (x1,y1) to (x2,y2) with the given radius.
 *
 * @param x1 - Start center X.
 * @param y1 - Start center Y.
 * @param x2 - End center X.
 * @param y2 - End center Y.
 * @param radius - Cap radius (and half-width of the body).
 * @param options - Color, layer, screenSpace.
 *
 * @example
 * drawCapsule(100, 200, 300, 200, 15, { color: { r: 0, g: 0.8, b: 0.2, a: 1 } });
 */
export function drawCapsule(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  radius: number,
  options?: CapsuleOptions,
): void {
  const layer = options?.layer ?? 0;
  const ss = resolveScreenSpace(options?.screenSpace);


  const color = options?.color ?? WHITE;
  const r = color.r;
  const g = color.g;
  const b = color.b;
  const a = color.a ?? 1;

  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.sqrt(dx * dx + dy * dy);

  // Perpendicular direction
  let nx: number, ny: number;
  if (len < 1e-8) {
    // Degenerate case: just draw a circle
    const step = (Math.PI * 2) / CIRCLE_SEGMENTS;
    for (let i = 0; i < CIRCLE_SEGMENTS; i++) {
      const a0 = step * i;
      const a1 = step * (i + 1);
      pushTriangle(
        x1, y1,
        x1 + Math.cos(a0) * radius, y1 + Math.sin(a0) * radius,
        x1 + Math.cos(a1) * radius, y1 + Math.sin(a1) * radius,
        r, g, b, a, layer, ss,
      );
    }
    return;
  }

  nx = -dy / len;
  ny = dx / len;

  // Rectangle body (2 triangles)
  const rx1 = x1 + nx * radius;
  const ry1 = y1 + ny * radius;
  const rx2 = x1 - nx * radius;
  const ry2 = y1 - ny * radius;
  const rx3 = x2 - nx * radius;
  const ry3 = y2 - ny * radius;
  const rx4 = x2 + nx * radius;
  const ry4 = y2 + ny * radius;

  pushTriangle(rx1, ry1, rx2, ry2, rx3, ry3, r, g, b, a, layer, ss);
  pushTriangle(rx1, ry1, rx3, ry3, rx4, ry4, r, g, b, a, layer, ss);

  // Half-circle cap at (x1, y1): faces away from (x2, y2)
  const halfSegs = CIRCLE_SEGMENTS / 2;
  const baseAngle = Math.atan2(ny, nx); // angle of perpendicular
  const capStep = Math.PI / halfSegs;

  // Cap at start: semicircle from baseAngle to baseAngle + PI
  for (let i = 0; i < halfSegs; i++) {
    const a0 = baseAngle + capStep * i;
    const a1 = baseAngle + capStep * (i + 1);
    pushTriangle(
      x1, y1,
      x1 + Math.cos(a0) * radius, y1 + Math.sin(a0) * radius,
      x1 + Math.cos(a1) * radius, y1 + Math.sin(a1) * radius,
      r, g, b, a, layer, ss,
    );
  }

  // Cap at end: semicircle from baseAngle + PI to baseAngle + 2*PI
  for (let i = 0; i < halfSegs; i++) {
    const a0 = baseAngle + Math.PI + capStep * i;
    const a1 = baseAngle + Math.PI + capStep * (i + 1);
    pushTriangle(
      x2, y2,
      x2 + Math.cos(a0) * radius, y2 + Math.sin(a0) * radius,
      x2 + Math.cos(a1) * radius, y2 + Math.sin(a1) * radius,
      r, g, b, a, layer, ss,
    );
  }
}

/**
 * Draw a filled rectangle via two triangles in the geometry pipeline.
 *
 * This is the geometry-pipeline equivalent of drawRect() but uses layer 0
 * by default (same as other shapes), not layer 90.
 *
 * @param x - Top-left X position.
 * @param y - Top-left Y position.
 * @param w - Width.
 * @param h - Height.
 * @param options - Color, layer, screenSpace.
 *
 * @example
 * drawRectangle(100, 50, 200, 100, { color: rgb(220, 50, 50) });
 */
export function drawRectangle(
  x: number,
  y: number,
  w: number,
  h: number,
  options?: ShapeOptions,
): void {
  const layer = options?.layer ?? 0;
  const ss = resolveScreenSpace(options?.screenSpace);

  _warnColor(options?.color, "drawRectangle");

  const color = options?.color ?? WHITE;
  const r = color.r;
  const g = color.g;
  const b = color.b;
  const a = color.a ?? 1;


  // Two triangles: (p0, p1, p2) and (p0, p2, p3)
  pushTriangle(x, y, x + w, y, x + w, y + h, r, g, b, a, layer, ss);
  pushTriangle(x, y, x + w, y + h, x, y + h, r, g, b, a, layer, ss);
}

type Corner = readonly [number, number];

/** Above 0 if the way from a over b to c turns to one side, below 0 for the other side, and 0 on a line. */
const turn = (a: Corner, b: Corner, c: Corner): number =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

/** Cut corners off until no dent is left, and return the rest. `side` is where the whole shape turns to: 1 or -1. */
function cutCorners(corners: readonly Corner[], side: number, cut: (a: Corner, b: Corner, c: Corner) => void): readonly Corner[] {
  const left = [...corners];
  while (left.length > 3) {
    const around = (i: number) => [left.at(i - 1)!, left[i], left[(i + 1) % left.length]] as const;
    const next = left.findIndex((_, i) => {
      const [a, b, c] = around(i);
      const out = turn(a, b, c) * side;
      // Another corner on the cut counts as in the way. The rest would touch itself there.
      const inTheWay = (p: Corner): boolean => ![a, b, c].some(([x, y]) => x === p[0] && y === p[1]) &&
        turn(a, b, p) * side >= 0 && turn(b, c, p) * side >= 0 && turn(c, a, p) * side >= 0;
      return out === 0 || (out > 0 && !left.some(inTheWay));
    });
    if (next < 0) break; // Only where edges cross
    cut(...around(next));
    left.splice(next, 1);
  }
  return left;
}

/**
 * Draw a filled polygon. It may have dents, but its edges must not cross.
 *
 * Vertices should be in order (CW or CCW).
 *
 * @param vertices - Array of [x, y] pairs.
 * @param options - Color, layer, screenSpace.
 *
 * @example
 * drawPolygon([[100,50],[150,150],[50,150]], { color: { r: 1, g: 0.5, b: 0, a: 1 } });
 */
export function drawPolygon(
  vertices: [number, number][],
  options?: PolygonOptions,
): void {
  const layer = options?.layer ?? 0;
  const ss = resolveScreenSpace(options?.screenSpace);

  _warnColor(options?.color, "drawPolygon");
  if (vertices.length < 3) return;

  const color = options?.color ?? WHITE;
  const r = color.r;
  const g = color.g;
  const b = color.b;
  const a = color.a ?? 1;
  const fill = (p: Corner, q: Corner, s: Corner): void =>
    pushTriangle(p[0], p[1], q[0], q[1], s[0], s[1], r, g, b, a, layer, ss);

  // Triangles from the first corner fill the shape if they all turn to the same side.
  let least = 0, most = 0, sum = 0;
  for (let i = 2; i < vertices.length; i++) {
    const side = turn(vertices[0], vertices[i - 1], vertices[i]);
    least = Math.min(least, side);
    most = Math.max(most, side);
    sum += side;
  }
  const rest = least < 0 && most > 0 ? cutCorners(vertices, Math.sign(sum), fill) : vertices;
  for (let i = 2; i < rest.length; i++) fill(rest[0], rest[i - 1], rest[i]);
}
