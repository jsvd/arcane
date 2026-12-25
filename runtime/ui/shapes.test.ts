import { describe, it, assert } from "../testing/harness.ts";
import { createRng } from "../state/rng.ts";
import { recordFrame, type DrawnShape } from "../testing/frames.ts";
import {
  drawCircle, drawEllipse, drawRing, drawLine, drawTriangle, drawArc, drawSector, drawCapsule, drawPolygon,
  drawRectangle,
} from "./shapes.ts";
import type { ShapeOptions } from "./types.ts";

const shapesOf = (draw: () => void) => recordFrame(draw).shapes;

/** Left, top, right and bottom, to a hundredth. */
function bounds(shapes: DrawnShape[]): number[] {
  const points = shapes.flatMap((shape) => shape.points);
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map((n) => Math.round(n * 100) / 100);
}

/** Total area of the triangles. Overlap would count twice. */
function area(shapes: DrawnShape[]): number {
  return shapes.reduce((sum, { points: [[ax, ay], [bx, by], [cx, cy]] }) =>
    sum + Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2, 0);
}

/** Circles are 64-sided polygons, which are 0.2% smaller. */
function closeTo(actual: number, expected: number): void {
  assert.ok(Math.abs(actual - expected) < expected * 0.005, `${actual} is not close to ${expected}`);
}

describe("shapes", () => {
  it("drawCircle covers the disc", () => {
    const shapes = shapesOf(() => drawCircle(100, 200, 30));
    assert.deepEqual(bounds(shapes), [70, 170, 130, 230]);
    closeTo(area(shapes), Math.PI * 30 * 30);
  });

  it("drawEllipse covers the ellipse", () => {
    const shapes = shapesOf(() => drawEllipse(100, 200, 60, 30));
    assert.deepEqual(bounds(shapes), [40, 170, 160, 230]);
    closeTo(area(shapes), Math.PI * 60 * 30);
  });

  it("drawRing leaves the middle open", () => {
    const shapes = shapesOf(() => drawRing(200, 200, 30, 50));
    assert.deepEqual(bounds(shapes), [150, 150, 250, 250]);
    closeTo(area(shapes), Math.PI * (50 * 50 - 30 * 30));
    const inner = Math.min(...shapes.flatMap((s) => s.points).map(([x, y]) => Math.hypot(x - 200, y - 200)));
    closeTo(inner, 30);
  });

  it("drawLine submits one line, 1 thick by default", () => {
    const [line, ...rest] = shapesOf(() => drawLine(10, 20, 200, 150));
    assert.equal(rest.length, 0);
    assert.deepEqual([line.type, line.points, line.thickness], ["line", [[10, 20], [200, 150]], 1]);
    assert.equal(shapesOf(() => drawLine(0, 0, 50, 50, { thickness: 5 }))[0].thickness, 5);
  });

  it("drawTriangle submits one triangle", () => {
    const [triangle, ...rest] = shapesOf(() => drawTriangle(50, 10, 10, 90, 90, 90));
    assert.equal(rest.length, 0);
    assert.deepEqual([triangle.type, triangle.points], ["triangle", [[50, 10], [10, 90], [90, 90]]]);
  });

  it("drawArc covers a band around the angles, 2 thick by default", () => {
    const shapes = shapesOf(() => drawArc(100, 200, 30, 0, Math.PI));
    assert.deepEqual(bounds(shapes), [69, 200, 131, 231]); // Angles run clockwise, because y points down
    closeTo(area(shapes), Math.PI * (31 * 31 - 29 * 29) / 2);
    closeTo(area(shapesOf(() => drawArc(0, 0, 20, 1, 0, { thickness: 5 }))), (22.5 * 22.5 - 17.5 * 17.5) / 2);
    // Thicker than there is room for, it is a slice
    closeTo(area(shapesOf(() => drawArc(0, 0, 20, 0, 1, { thickness: 60 }))), 50 * 50 / 2);
  });

  it("have pieces that share their corners, so that nothing shows between them", () => {
    /** Sides that only one triangle has, which are the edge of the whole. */
    const edge = (shapes: DrawnShape[]) => {
      const sides = new Map<string, number>();
      // A window draws whole 256ths of a pixel
      const name = ([x, y]: readonly number[]) => `${Math.round(x * 256)},${Math.round(y * 256)}`;
      for (const { points } of shapes) points.forEach((p, i) => {
        const side = [name(p), name(points[(i + 1) % points.length])].sort().join(" ");
        sides.set(side, (sides.get(side) ?? 0) + 1);
      });
      assert.ok([...sides.values()].every((count) => count <= 2), "three triangles have one side");
      return [...sides].filter(([, count]) => count === 1).length;
    };
    const turn = Math.PI * 2;
    assert.equal(edge(shapesOf(() => drawCircle(10, 20, 30))), 64);
    assert.equal(edge(shapesOf(() => drawRing(10, 20, 30, 40))), 2 * 64);
    assert.equal(edge(shapesOf(() => drawCapsule(10, 20, 50, 37, 15))), 64 + 2);
    assert.equal(edge(shapesOf(() => drawArc(10, 20, 15, 0.1, 0.1 + turn / 4, { thickness: 4 }))), 2 * 16 + 2);
    assert.equal(edge(shapesOf(() => { drawSector(10, 20, 30, 0.3, 0.3 + turn / 2); drawSector(10, 20, 30, 0.3 + turn / 2, 0.3 + turn); })), 2 * 48);
  });

  it("have a round edge at any size", () => {
    /** How far the middle of a straight piece is from the round edge. */
    const flat = (radius: number, shapes: DrawnShape[]) => Math.max(...shapes.map(({ points: [, [ax, ay], [bx, by]] }) =>
      radius - Math.hypot((ax + bx) / 2, (ay + by) / 2)));
    for (const radius of [3, 100, 700, 5000]) {
      assert.ok(flat(radius, shapesOf(() => drawCircle(0, 0, radius))) < 0.13, `circle ${radius}`);
      assert.ok(flat(radius, shapesOf(() => drawSector(0, 0, radius, 1, 2))) < 0.13, `sector ${radius}`);
    }
    assert.equal(shapesOf(() => drawCircle(0, 0, Infinity)).length, 1024);
  });

  it("drawSector covers the slice", () => {
    const shapes = shapesOf(() => drawSector(100, 200, 50, 0, Math.PI / 2));
    assert.deepEqual(bounds(shapes), [100, 200, 150, 250]);
    closeTo(area(shapes), Math.PI * 50 * 50 / 4);
  });

  it("drawCapsule covers a box and two half discs", () => {
    const shapes = shapesOf(() => drawCapsule(100, 200, 300, 200, 15));
    assert.deepEqual(bounds(shapes), [85, 185, 315, 215]);
    closeTo(area(shapes), 200 * 30 + Math.PI * 15 * 15);
    // Without a length it is a circle
    closeTo(area(shapesOf(() => drawCapsule(50, 50, 50, 50, 10))), Math.PI * 100);
  });

  it("drawRectangle covers the rectangle", () => {
    const shapes = shapesOf(() => drawRectangle(100, 50, 200, 100));
    assert.deepEqual(bounds(shapes), [100, 50, 300, 150]);
    assert.equal(area(shapes), 200 * 100);
  });

  it("drawPolygon covers the polygon and needs three corners", () => {
    const shapes = shapesOf(() => drawPolygon([[0, 0], [10, 0], [10, 10], [0, 10]]));
    assert.deepEqual([bounds(shapes), area(shapes)], [[0, 0, 10, 10], 100]);
    assert.equal(shapesOf(() => drawPolygon([[0, 0], [10, 0]])).length, 0);
  });

  describe("drawPolygon with dents", () => {
    type Points = [number, number][];
    const turned = (points: Points, by: number): Points => [...points.slice(by), ...points.slice(0, by)];
    const covering = (shapes: DrawnShape[], x: number, y: number) => shapes.filter(({ points: [a, b, c] }) => {
      const sides = [[a, b], [b, c], [c, a]].map(([p, q]) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]) > 0);
      return sides[0] === sides[1] && sides[1] === sides[2];
    }).length;
    /** By counting the edges to the right of a point. */
    const inside = (points: Points, x: number, y: number) => points.filter(([ax, ay], i) => {
      const [bx, by] = points[(i + 1) % points.length];
      return (ay > y) !== (by > y) && x < ax + ((y - ay) * (bx - ax)) / (by - ay);
    }).length % 2;

    it("covers a room with a corner left out once, from any corner and in both directions", () => {
      const room: Points = [[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]];
      for (const points of [room, [...room].reverse()]) for (let by = 0; by < 6; by++) {
        const shapes = shapesOf(() => drawPolygon(turned(points, by)));
        assert.deepEqual([area(shapes), covering(shapes, 8, 8), covering(shapes, 2.3, 7.1)], [64, 0, 1], `from corner ${by}`);
      }
    });

    it("covers every point of combs and jagged rocks once, and none outside", () => {
      const rng = createRng(1);
      const comb: Points = [[0, 0], [9, 0], [9, 9], [7, 9], [7, 2], [5, 2], [5, 9], [4, 9], [4, 2], [2, 2], [2, 9], [0, 9]];
      const rock = (): Points => Array.from({ length: 11 }, (_, i) => {
        const [angle, r] = [(i / 11) * 2 * Math.PI, 1.5 + 3 * rng.float()];
        return [4.5 + Math.cos(angle) * r, 4.5 + Math.sin(angle) * r];
      });
      for (const points of [...Array.from({ length: 12 }, (_, by) => turned(comb, by)), ...Array.from({ length: 100 }, rock)]) {
        const shapes = shapesOf(() => drawPolygon(points));
        for (let i = 0; i < 60; i++) {
          const [x, y] = [rng.float() * 9, rng.float() * 9];
          assert.equal(covering(shapes, x, y), inside(points, x, y), `(${x}, ${y}) of ${JSON.stringify(points)}`);
        }
      }
    });

    it("comes to an end with points on a line, repeated points and edges that cross", () => {
      const steps: Points = [[0, 0], [5, 0], [10, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10], [0, 5]];
      for (let by = 0; by < 9; by++) assert.equal(area(shapesOf(() => drawPolygon(turned(steps, by)))), 64);
      assert.ok(shapesOf(() => drawPolygon([[0, 0], [10, 10], [10, 0], [0, 10]])).length <= 2);
    });
  });

  const all: Record<string, (options?: ShapeOptions) => void> = {
    drawCircle: (o) => drawCircle(0, 0, 10, o),
    drawEllipse: (o) => drawEllipse(0, 0, 10, 5, o),
    drawRing: (o) => drawRing(0, 0, 5, 10, o),
    drawLine: (o) => drawLine(0, 0, 10, 10, o),
    drawTriangle: (o) => drawTriangle(0, 0, 10, 0, 5, 5, o),
    drawArc: (o) => drawArc(0, 0, 10, 0, 1, o),
    drawSector: (o) => drawSector(0, 0, 10, 0, 1, o),
    drawCapsule: (o) => drawCapsule(0, 0, 10, 0, 5, o),
    drawRectangle: (o) => drawRectangle(0, 0, 10, 10, o),
    drawPolygon: (o) => drawPolygon([[0, 0], [10, 0], [5, 5]], o),
  };
  for (const [name, draw] of Object.entries(all)) {
    it(`${name} is white on layer 0 of the world by default, and takes all three`, () => {
      const shapes = shapesOf(() => draw());
      assert.ok(shapes.length > 0);
      for (const { color, layer, screenSpace } of shapes) {
        assert.deepEqual([color, layer, screenSpace], [{ r: 1, g: 1, b: 1, a: 1 }, 0, false]);
      }
      const color = { r: 1, g: 0.5, b: 0, a: 0.25 };
      for (const shape of shapesOf(() => draw({ color, layer: -7, screenSpace: true }))) {
        assert.deepEqual([shape.color, shape.layer, shape.screenSpace], [color, -7, true]);
      }
    });
  }
});
