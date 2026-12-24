import { describe, it, assert } from "../testing/harness.ts";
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

  it("drawArc follows the angles with lines, 2 thick by default", () => {
    const shapes = shapesOf(() => drawArc(100, 200, 30, 0, Math.PI));
    assert.deepEqual(bounds(shapes), [70, 200, 130, 230]); // Angles run clockwise, because y points down
    assert.ok(shapes.every((s) => s.type === "line" && s.thickness === 2));
    const length = shapes.reduce((sum, { points: [[ax, ay], [bx, by]] }) => sum + Math.hypot(bx - ax, by - ay), 0);
    closeTo(length, Math.PI * 30);
    assert.equal(shapesOf(() => drawArc(0, 0, 20, 0, 1, { thickness: 5 }))[0].thickness, 5);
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
