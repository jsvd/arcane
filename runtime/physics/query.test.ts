import { assert, describe, it } from "../testing/harness.ts";
import { addBody, bodiesAt, bodiesIn, castRay, createBox, createKind, createPhysics, getBody, setBody, stepPhysics } from "./index.ts";
import type { Physics } from "./index.ts";

const wall = createKind({ type: "box", halfW: 10, halfH: 40 }, { type: "fixed", layer: 2 });
const ball = createKind({ type: "circle", radius: 5 });
const crate = createKind(createBox(10, 10));
/** A ball at 0, a wall from 90 to 110, and a crate behind it that stands on a corner. */
const scene = [
  { id: "ball", kind: ball, x: 0, y: 0 },
  { id: "wall", kind: wall, x: 100, y: 0 },
  { id: "crate", kind: crate, x: 200, y: 0, angle: Math.PI / 4 },
].reduce<Physics>(addBody, createPhysics());

function near(actual: number, expected: number, what = ""): void {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${what} ${actual} is not ${expected}`);
}

describe("a ray", () => {
  it("meets the first body, says where, and which way its side faces", () => {
    const hit = castRay(scene, 50, 10, 3, 0)!; // The length of the direction does not matter
    assert.deepEqual([hit.id, hit.x, hit.y, hit.nx, hit.ny, hit.distance], ["wall", 90, 10, -1, 0, 40]);
    const back = castRay(scene, 50, 3, -1, 0)!;
    assert.equal(back.id, "ball");
    near(back.x, 4); // 3-4-5
    near(back.nx, 0.8);
    near(back.ny, 0.6);
    const corner = castRay(scene, 300, 1, -1, 0)!;
    assert.equal(corner.id, "crate");
    near(corner.x, 200 + Math.SQRT2 * 10 - 1);
    near(corner.nx, Math.SQRT1_2);
    near(corner.ny, Math.SQRT1_2);
  });

  it("ends after its length, and goes past bodies that do not count", () => {
    assert.equal(castRay(scene, 50, 0, 1, 0, 39), null);
    assert.equal(castRay(scene, 50, 0, 1, 0, 40)!.id, "wall");
    assert.equal(castRay(scene, 50, 0, 1, 0, 500, { ignore: ["wall"] })!.id, "crate");
    assert.equal(castRay(scene, 50, 0, 1, 0, 500, { mask: 1 })!.id, "crate");
    assert.equal(castRay(scene, 50, 60, 1, 0), null);
    assert.equal(castRay(scene, 50, 0, 0, -1), null);
    // Away from everything that lies behind it
    assert.equal(castRay(scene, 50, 0, -1, 0, 500, { ignore: ["ball"] }), null);
  });

  it("meets the body that it starts in, unless that is left out", () => {
    assert.deepEqual(castRay(scene, 1, 0, 1, 0), { id: "ball", x: 1, y: 0, distance: 0, nx: -1, ny: 0 });
    assert.equal(castRay(scene, 1, 0, 1, 0, 500, { ignore: ["ball"] })!.id, "wall");
  });

  it("needs a direction", () => assert.throws(() => castRay(scene, 0, 0, 0, 0), /needs a direction/));
});

describe("spots and areas", () => {
  it("find what is under a finger", () => {
    assert.deepEqual(bodiesAt(scene, 4, 0), ["ball"]);
    assert.deepEqual(bodiesAt(scene, 4, 4), []);
    assert.deepEqual(bodiesAt(scene, 213, 0), ["crate"]); // Its corner
    assert.deepEqual(bodiesAt(scene, 209, 9), []); // Would be inside if it did not stand on a corner
    assert.deepEqual(bodiesAt(scene, 100, 39, { mask: 1 }), []);
  });

  it("find what reaches into a rectangle", () => {
    assert.deepEqual(bodiesIn(scene, { x: -20, y: -20, w: 120, h: 40 }), ["ball", "wall"]);
    assert.deepEqual(bodiesIn(scene, { x: 5, y: 0, w: 1, h: 1 }), ["ball"]);
    assert.deepEqual(bodiesIn(scene, { x: 6, y: 0, w: 1, h: 1 }), []);
  });
});

describe("forces", () => {
  const run = (physics: Physics, ticks: number, forces = {}) => {
    for (let i = 0; i < ticks; i++) physics = stepPhysics(physics, 1 / 60, forces).physics;
    return physics;
  };
  const one = addBody(createPhysics({ gravity: { x: 0, y: 400 } }), { id: "a", kind: createKind(ball.shape, { mass: 2 }), x: 0, y: 0 });

  it("act for a tick, whatever the mass", () => {
    const { vx, vy, spin } = getBody(run(one, 60, { a: { x: 10, y: -800, turn: 25 } }), "a");
    near(vx, 5);
    near(vy, 0); // Holds its weight of 2 × 400
    near(spin, 1); // 25 / (½ × 2 × 5²), for a second
    near(getBody(run(run(one, 1, { a: { x: 60 } }), 1), "a").vx, 0.5, "No force in the second tick:");
  });

  it("wake a body that sleeps, and a force of nothing does not", () => {
    const floor = createKind({ type: "box", halfW: 50, halfH: 10 }, { type: "fixed" });
    const calm = run(addBody(one, { id: "floor", kind: floor, x: 0, y: 15 }), 120);
    assert.ok(getBody(calm, "a").asleep);
    assert.ok(getBody(run(calm, 1, { a: {} }), "a").asleep);
    assert.ok(getBody(run(calm, 10, { a: { x: 2000 } }), "a").x > 1);
  });

  it("do not move what is fixed, and name a body that is not there", () => {
    assert.equal(getBody(run(scene, 10, { wall: { x: 1e6 } }), "wall").x, 100);
    assert.throws(() => run(scene, 1, { gone: { x: 1 } }), /no body "gone"/);
  });
});

it("a body can get another kind while it lives", () => {
  const physics = setBody(scene, "ball", { kind: createKind({ type: "circle", radius: 60 }) });
  assert.deepEqual(bodiesAt(physics, 50, 0), ["ball"]);
  assert.equal(getBody(physics, "ball").kind.shape.type, "circle");
});
