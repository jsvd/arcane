import { describe, it, assert } from "../testing/harness.ts";
import { _boxPolygonVertices } from "./index.ts";
import type {
  BodyDef, BodyState, Contact, RayHit, ShapeDef, MaterialDef,
  BodyId, ConstraintId, BodyType, PhysicsWorldOptions,
} from "./types.ts";

// Also verify existing AABB exports still work
import { aabbOverlap, circleAABBOverlap, circleAABBResolve } from "./index.ts";
import type { AABB } from "./index.ts";

describe("Physics API", () => {
  // ---- Type definitions ----
  describe("type definitions", () => {
    it("BodyDef with all options is well-typed", () => {
      const def: BodyDef = {
        type: "dynamic",
        shape: { type: "circle", radius: 5 },
        x: 10, y: 20,
        mass: 2.0,
        material: { restitution: 0.8, friction: 0.3 },
        layer: 0x0002,
        mask: 0x00FF,
      };
      assert.equal(def.type, "dynamic");
      assert.equal(def.mass, 2.0);
      assert.equal(def.x, 10);
      assert.equal(def.y, 20);
    });

    it("BodyDef with minimal options is well-typed", () => {
      const def: BodyDef = {
        type: "static",
        shape: { type: "aabb", halfW: 100, halfH: 5 },
        x: 0, y: 300,
      };
      assert.equal(def.type, "static");
      assert.equal(def.shape.type, "aabb");
    });

    it("ShapeDef circle is well-typed", () => {
      const s: ShapeDef = { type: "circle", radius: 10 };
      assert.equal(s.type, "circle");
    });

    it("ShapeDef aabb is well-typed", () => {
      const s: ShapeDef = { type: "aabb", halfW: 8, halfH: 4 };
      assert.equal(s.type, "aabb");
    });

    it("ShapeDef polygon is well-typed", () => {
      const s: ShapeDef = { type: "polygon", vertices: [[0, 0], [1, 0], [0.5, 1]] };
      assert.equal(s.type, "polygon");
      assert.equal(s.vertices.length, 3);
    });

    it("MaterialDef defaults are optional", () => {
      const m: MaterialDef = {};
      assert.equal(m.restitution, undefined);
      assert.equal(m.friction, undefined);
    });

    it("BodyState has all expected fields", () => {
      const state: BodyState = { x: 1, y: 2, angle: 0.5, vx: 3, vy: 4, angularVelocity: 0.1, sleeping: false };
      assert.equal(state.x, 1);
      assert.equal(state.y, 2);
      assert.equal(state.angle, 0.5);
      assert.equal(state.vx, 3);
      assert.equal(state.vy, 4);
      assert.equal(state.angularVelocity, 0.1);
    });

    it("Contact has all expected fields", () => {
      const c: Contact = {
        bodyA: 1, bodyB: 2,
        normalX: 0, normalY: 1,
        penetration: 0.5,
        contactX: 10, contactY: 20,
      };
      assert.equal(c.bodyA, 1);
      assert.equal(c.bodyB, 2);
      assert.equal(c.penetration, 0.5);
    });

    it("RayHit has all expected fields", () => {
      const h: RayHit = { bodyId: 5, hitX: 10, hitY: 20, distance: 15.5 };
      assert.equal(h.bodyId, 5);
      assert.equal(h.distance, 15.5);
    });

    it("PhysicsWorldOptions fields are optional", () => {
      const opts: PhysicsWorldOptions = {};
      assert.equal(opts.gravityX, undefined);
      assert.equal(opts.gravityY, undefined);
    });

    it("BodyType accepts all three values", () => {
      const types: BodyType[] = ["static", "dynamic", "kinematic"];
      assert.equal(types.length, 3);
      assert.equal(types[0], "static");
      assert.equal(types[1], "dynamic");
      assert.equal(types[2], "kinematic");
    });

    it("BodyId is a number", () => {
      const id: BodyId = 42;
      assert.equal(typeof id, "number");
    });

    it("ConstraintId is a number", () => {
      const id: ConstraintId = 7;
      assert.equal(typeof id, "number");
    });
  });

  // ---- _boxPolygonVertices helper ----
  describe("_boxPolygonVertices helper", () => {
    it("returns 4 vertices for a box", () => {
      const verts = _boxPolygonVertices(10, 5);
      assert.equal(verts.length, 4);
    });

    it("returns correct vertices for a square", () => {
      const verts = _boxPolygonVertices(5, 5);
      assert.deepEqual(verts, [[-5, -5], [5, -5], [5, 5], [-5, 5]]);
    });

    it("returns correct vertices for a wide box", () => {
      const verts = _boxPolygonVertices(20, 5);
      assert.deepEqual(verts, [[-20, -5], [20, -5], [20, 5], [-20, 5]]);
    });

    it("returns correct vertices for a tall box", () => {
      const verts = _boxPolygonVertices(5, 20);
      assert.deepEqual(verts, [[-5, -20], [5, -20], [5, 20], [-5, 20]]);
    });

    it("returns CCW ordered vertices", () => {
      const verts = _boxPolygonVertices(10, 10);
      // CCW order: top-left, top-right, bottom-right, bottom-left
      assert.deepEqual(verts[0], [-10, -10]); // top-left
      assert.deepEqual(verts[1], [10, -10]);  // top-right
      assert.deepEqual(verts[2], [10, 10]);   // bottom-right
      assert.deepEqual(verts[3], [-10, 10]);  // bottom-left
    });
  });

  // ---- Existing AABB exports still work ----
  describe("existing AABB exports preserved", () => {
    it("aabbOverlap still works", () => {
      const a: AABB = { x: 0, y: 0, w: 10, h: 10 };
      const b: AABB = { x: 5, y: 5, w: 10, h: 10 };
      assert.equal(aabbOverlap(a, b), true);
    });

    it("circleAABBOverlap still works", () => {
      const box: AABB = { x: 0, y: 0, w: 10, h: 10 };
      assert.equal(circleAABBOverlap(5, 5, 3, box), true);
    });

    it("circleAABBResolve still works", () => {
      const box: AABB = { x: 0, y: 0, w: 10, h: 10 };
      const result = circleAABBResolve(5, 5, 3, box);
      assert.ok(result !== null);
    });
  });
});
