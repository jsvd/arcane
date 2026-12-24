import { describe, it, assert } from "../testing/harness.ts";
import { _boxPolygonVertices } from "./body.ts";

describe("_boxPolygonVertices", () => {
  it("returns 4 vertices in CCW order", () => {
    const verts = _boxPolygonVertices(30, 10);
    assert.equal(verts.length, 4);
    assert.deepEqual(verts[0], [-30, -10]);
    assert.deepEqual(verts[1], [30, -10]);
    assert.deepEqual(verts[2], [30, 10]);
    assert.deepEqual(verts[3], [-30, 10]);
  });

  it("handles zero dimensions", () => {
    const verts = _boxPolygonVertices(0, 0);
    assert.equal(verts.length, 4);
    // All vertices should be at origin (use + to normalize -0 to 0)
    assert.ok(+verts[0][0] === 0 && +verts[0][1] === 0);
  });

  it("handles large values", () => {
    const verts = _boxPolygonVertices(10000, 5000);
    assert.equal(verts.length, 4);
    assert.deepEqual(verts[0], [-10000, -5000]);
    assert.deepEqual(verts[2], [10000, 5000]);
  });
});
