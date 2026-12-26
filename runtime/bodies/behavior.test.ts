/**
 * What bodies do in places where solvers go wrong. The scenes and limits are those of the tests of the physics in Rust, in
 * core/tests/physics_tests.rs. docs/audits/physics-guarantees.md says which. Speeds are in units a second, and y goes down.
 */
import { assert, describe, it } from "../testing/harness.ts";
import { addBody, addJoint, addPin, createBox, createKind, createPhysics, getBody, removeJoint, setBody, stepPhysics } from "./index.ts";
import type { Contact, Kind, Physics, Shape } from "./index.ts";

const DOWN = { gravity: { x: 0, y: 400 } };
const crate = (rest: Partial<Omit<Kind, "shape">> = {}) => createKind(createBox(10, 10), { bounce: 0, ...rest });
const ball = (radius: number, rest: Partial<Omit<Kind, "shape">> = {}) => createKind({ type: "circle", radius }, rest);
const fixed = (shape: Shape, rest: Partial<Omit<Kind, "shape">> = {}) => createKind(shape, { type: "fixed", ...rest });
const floor = (rest: Partial<Omit<Kind, "shape">> = {}) => addBody(createPhysics(DOWN), { id: "floor", kind: fixed({ type: "box", halfW: 500, halfH: 20 }, rest), x: 0, y: 120 });

function run(physics: Physics, ticks: number, look?: (physics: Physics, contacts: readonly Contact[]) => void): Physics {
  for (let i = 0; i < ticks; i++) {
    const next = stepPhysics(physics, 1 / 60);
    physics = next.physics;
    look?.(physics, next.contacts);
  }
  return physics;
}
const momentum = ({ bodies }: Physics) => bodies.reduce((sum, { kind, vx, vy }) => [sum[0] + kind.mass * vx, sum[1] + kind.mass * vy], [0, 0]);
const near = (value: number, wanted: number, by: number) => assert.ok(Math.abs(value - wanted) <= by, `${value} is not within ${by} of ${wanted}`);

describe("bodies that hit each other", () => {
  it("keep their momentum together, whatever their mass and bounce", () => {
    for (const bounce of [0, 0.5, 1]) {
      let physics = addBody(createPhysics(), { id: "a", kind: ball(10, { mass: 3, bounce }), x: 0, y: 0, vx: 120 });
      physics = addBody(physics, { id: "b", kind: ball(8, { bounce }), x: 60, y: 5, vx: -40 });
      const after = run(physics, 60);
      assert.ok(getBody(after, "b").vx > 0, "they met");
      near(momentum(after)[0], 320, 0.5);
      near(momentum(after)[1], 0, 0.5);
    }
  });

  it("swap their speeds if they are alike and bounce fully", () => {
    let physics = addBody(createPhysics(), { id: "a", kind: ball(10, { bounce: 1, friction: 0 }), x: 0, y: 0, vx: 100 });
    physics = run(addBody(physics, { id: "b", kind: ball(10, { bounce: 1, friction: 0 }), x: 50, y: 0 }), 60);
    near(getBody(physics, "a").vx, 0, 2);
    near(getBody(physics, "b").vx, 100, 2);
  });

  it("do not pass through each other, also when both are fast", () => {
    for (const speed of [500, 2000, 8000]) {
      let physics = addBody(createPhysics(), { id: "a", kind: ball(5, { bounce: 0.5 }), x: -200, y: 0, vx: speed });
      physics = run(addBody(physics, { id: "b", kind: ball(5, { bounce: 0.5 }), x: 200, y: 0, vx: -speed }), 60);
      assert.ok(getBody(physics, "a").x < getBody(physics, "b").x, `${speed}`);
    }
  });

  it("are told as a contact with every bounce, also between two ticks", () => {
    let bounces = 0, turned = 0, before = 0;
    const start = addBody(floor(), { id: "ball", kind: ball(10, { bounce: 0.9 }), x: 0, y: 0 });
    run(start, 240, (physics, contacts) => {
      const { vy } = getBody(physics, "ball");
      if (before > 0 && vy < 0) turned++;
      if (contacts.some(({ push }) => push > 50)) bounces++;
      before = vy;
    });
    assert.ok(turned >= 4);
    assert.equal(bounces, turned);
  });
});

describe("friction", () => {
  const slide = (friction: number, angle: number) => {
    // A slope, and a crate that lies on it
    let physics = addBody(createPhysics(DOWN), { id: "slope", kind: fixed(createBox(400, 10), { friction }), x: 0, y: 0, angle });
    const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
    physics = addBody(physics, { id: "crate", kind: crate({ friction }), x: 20.5 * sin, y: -20.5 * cos, angle });
    const after = getBody(run(physics, 120), "crate");
    return Math.hypot(after.x - 20 * sin, after.y + 20 * cos);
  };

  it("holds a crate on a slope that is not too steep, and lets it slide on a steeper one", () => {
    // It holds up to the angle whose tangent is the friction: 0.46 radians for 0.5
    assert.ok(slide(0.5, 0.3) < 2, `${slide(0.5, 0.3)}`);
    assert.ok(slide(0.5, 0.65) > 60, `${slide(0.5, 0.65)}`);
  });

  it("stops what slides on the floor", () => {
    const start = (friction: number) => run(addBody(floor({ friction }), { id: "crate", kind: crate({ friction }), x: 0, y: 90, vx: 100 }), 90);
    assert.ok(getBody(start(0.5), "crate").vx < 1);
    assert.ok(getBody(start(0), "crate").vx > 95);
  });
});

describe("a crowd", () => {
  it("of twelve crates stands on each other without leaning or sinking, and sleeps after five seconds", () => {
    let physics = floor();
    for (let i = 0; i < 12; i++) physics = addBody(physics, { id: `${i}`, kind: crate(), x: 0, y: 90 - i * 20 });
    physics = run(physics, 300);
    for (let i = 0; i < 12; i++) {
      const { x, y, asleep } = getBody(physics, `${i}`);
      near(x, 0, 1);
      near(y, 90 - i * 20, 2);
      assert.ok(asleep, `${i} is awake`);
    }
  });

  it("that starts in one place comes apart, and nobody flies away", () => {
    let physics = createPhysics();
    for (let i = 0; i < 4; i++) physics = addBody(physics, { id: `${i}`, kind: i % 2 ? crate() : ball(10), x: i * 0.5, y: 0 });
    let fastest = 0;
    physics = run(physics, 240, ({ bodies }) => { for (const { vx, vy } of bodies) fastest = Math.max(fastest, Math.hypot(vx, vy)); });
    for (const a of physics.bodies) for (const b of physics.bodies) if (a.id < b.id) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 15, `${a.id} and ${b.id}`);
    assert.ok(fastest < 400, `${fastest}`);
  });

  it("dropped in a heap does not sink into the floor", () => {
    let physics = floor();
    for (let i = 0; i < 24; i++) physics = addBody(physics, { id: `${i}`, kind: i % 3 ? crate() : ball(9), x: (i % 4) * 12 - 18, y: 60 - Math.floor(i / 4) * 22 });
    run(physics, 300, ({ bodies }) => {
      for (const { id, kind, y } of bodies) if (id !== "floor") assert.ok(y < 100 - (kind.shape.type === "circle" ? 9 : 10) + 2, `${id} at ${y}`);
    });
  });
});

describe("sleep", () => {
  it("comes to a stack under weak and strong gravity, which does not sink", () => {
    for (const gravity of [5, 9.81, 40, 400, 980]) {
      let physics = addBody(createPhysics({ gravity: { x: 0, y: gravity } }), { id: "floor", kind: fixed({ type: "box", halfW: 200, halfH: 10 }), x: 0, y: 100 });
      for (const y of [80, 60, 40]) physics = addBody(physics, { id: `${y}`, kind: crate(), x: 0, y });
      physics = run(physics, 300);
      for (const wanted of [80, 60, 40]) {
        const { y, asleep } = getBody(physics, `${wanted}`);
        assert.ok(asleep, `with gravity ${gravity}, ${wanted} is awake`);
        near(y, wanted, 1);
      }
    }
  });

  it("never comes to a body in the air, also when it is slow at the top of a throw", () => {
    for (const gravity of [1, 5, 9.81, 10, 16, 40, 400]) {
      for (const thrown of [0, -gravity / 2]) {
        const start = addBody(createPhysics({ gravity: { x: 0, y: gravity } }), { id: "ball", kind: ball(5), x: 0, y: 0, vy: thrown });
        const after = run(start, 180, (physics) => assert.ok(!getBody(physics, "ball").asleep, `gravity ${gravity}, thrown with ${thrown}`));
        near(getBody(after, "ball").vy, thrown + gravity * 3, gravity * 0.02);
      }
    }
  });

  it("never comes to a body that moves, however slowly, if nothing holds it", () => {
    const { x, asleep } = getBody(run(addBody(createPhysics(), { id: "slow", kind: ball(5), x: 0, y: 0, vx: 2 }), 600), "slow");
    assert.equal(asleep, false);
    near(x, 20, 0.1);
  });

  it("ends when a body may no longer rest on what is below it", () => {
    let physics = run(addBody(floor(), { id: "crate", kind: crate(), x: 0, y: 90 }), 120);
    assert.ok(getBody(physics, "crate").asleep);
    physics = run(setBody(physics, "crate", { kind: crate({ mask: 0 }) }), 60);
    assert.ok(getBody(physics, "crate").y > 200);
  });

  it("ends when the joint is cut that a plank with a sleeper hangs from", () => {
    let physics = createPhysics(DOWN);
    for (const side of [-1, 1]) physics = addBody(physics, { id: `hook${side}`, kind: fixed({ type: "circle", radius: 2 }), x: side * 40, y: -60 });
    physics = addBody(physics, { id: "plank", kind: createKind(createBox(50, 4)), x: 0, y: 0 });
    for (const side of [-1, 1]) physics = addJoint(physics, { id: `rope${side}`, a: `hook${side}`, b: "plank", hold: { length: Math.hypot(40, 60) } });
    physics = run(addBody(physics, { id: "cat", kind: crate(), x: 0, y: -14.5 }), 600);
    const { y } = getBody(physics, "cat");
    near(y, -14, 4);
    physics = run(removeJoint(removeJoint(physics, "rope-1"), "rope1"), 60);
    assert.ok(getBody(physics, "cat").y > y + 100 && getBody(physics, "plank").y > 100);
  });
});

describe("what lies on something that moves", () => {
  it("goes along with a belt: a fixed body that has a speed", () => {
    let physics = addBody(createPhysics(DOWN), { id: "belt", kind: fixed({ type: "box", halfW: 200, halfH: 10 }), x: 0, y: 110, vx: 5 });
    physics = run(addBody(physics, { id: "crate", kind: crate(), x: 0, y: 90 }), 240);
    near(getBody(physics, "crate").x, 20, 0.5);
    assert.equal(getBody(physics, "belt").x, 0);
  });

  it("wakes and sinks with a beam that begins to turn, however slowly", () => {
    for (const spin of [0.05, 0.3, 10]) {
      let physics = addBody(createPhysics(DOWN), { id: "beam", kind: createKind(createBox(200, 10), { type: "moved", bounce: 0, friction: 1 }), x: 0, y: 110 });
      physics = run(addBody(physics, { id: "crate", kind: crate(), x: 150, y: 90 }), 180);
      assert.ok(getBody(physics, "crate").asleep);
      physics = run(setBody(physics, "beam", { spin }), 60);
      // The beam below it sinks by 150 tan(0.05) = 7.5, and by more when it turns faster
      assert.ok(getBody(physics, "crate").y > 95, `at ${spin} it is still at ${getBody(physics, "crate").y}`);
    }
  });
});

describe("what a body is made of", () => {
  it("says how hard it is to turn: worked out by hand for a disc and a square, and a box that never turns", () => {
    const spinAfter = (kind: Kind) => {
      let physics = addBody(createPhysics(), { id: "body", kind, x: 0, y: 0 });
      for (let i = 0; i < 60; i++) physics = stepPhysics(physics, 1 / 60, { body: { turn: 8 } }).physics;
      return getBody(physics, "body").spin;
    };
    // m r² / 2 = 4 · 2² / 2 = 8, so a turn of 8 for one second gives a spin of 1
    near(spinAfter(ball(2, { mass: 4 })), 1, 1e-9);
    // m (w² + h²) / 12 = 4 · (2² + 2²) / 12 = 8 / 3
    near(spinAfter(createKind(createBox(1, 1), { mass: 4 })), 3, 1e-9);
    assert.equal(spinAfter(createKind({ type: "box", halfW: 1, halfH: 1 }, { mass: 4 })), 0);
  });
});

describe("a contact", () => {
  /** The spot where a crate at 0, 0 meets something below it. */
  const spot = (crateKind: Kind, below: Kind, x: number, y: number) => {
    let physics = addBody(createPhysics(DOWN), { id: "crate", kind: crateKind, x: 0, y: 0 });
    physics = addBody(physics, { id: "below", kind: below, x, y });
    const { contacts } = stepPhysics(physics, 1 / 60);
    assert.equal(contacts.length, 1);
    const { a, ny, at } = contacts[0];
    assert.ok((a === "crate" ? ny : -ny) > 0.99, "it points from one to the other");
    return at;
  };

  it("is on the side where the two touch, within the part that they share, and not between their centers", () => {
    const square = createKind({ type: "box", halfW: 10, halfH: 10 }, { bounce: 0 });
    // The ground reaches from -100 to 300, and the crate stands 0.1 deep in it
    const [x, y] = spot(square, fixed({ type: "box", halfW: 200, halfH: 20 }), 100, 29.9);
    assert.ok(Math.abs(x) <= 10.01, `${x}`);
    near(y, 10, 0.2);
    // Half on another one: they share 0 to 10
    const [besides, between] = spot(square, fixed(square.shape), 10, 19.9);
    assert.ok(besides >= -0.01 && besides <= 10.01, `${besides}`);
    near(between, 10, 0.2);
    // The same ground as a polygon
    const [across, down] = spot(square, fixed(createBox(200, 20)), 100, 29.9);
    assert.ok(Math.abs(across) <= 10.01, `${across}`);
    near(down, 10, 0.2);
  });
});

describe("ropes and seesaws", () => {
  it("a rope that is hit by a ball neither stretches much nor throws it away", () => {
    let physics = addBody(createPhysics(DOWN), { id: "0", kind: fixed({ type: "circle", radius: 2 }), x: 0, y: 0 });
    for (let i = 1; i <= 8; i++) {
      physics = addBody(physics, { id: `${i}`, kind: ball(4, { mass: 0.5 }), x: i * 12, y: 0 });
      physics = addJoint(physics, { id: `rope-${i}`, a: `${i - 1}`, b: `${i}`, hold: { length: 12 } });
    }
    physics = addBody(physics, { id: "ball", kind: ball(10, { bounce: 0.3 }), x: 60, y: -80 });
    let longest = 0, fastest = 0;
    run(physics, 240, (now) => {
      for (let i = 1; i <= 8; i++) { const [a, b] = [getBody(now, `${i - 1}`), getBody(now, `${i}`)]; longest = Math.max(longest, Math.hypot(a.x - b.x, a.y - b.y)); }
      fastest = Math.max(fastest, -getBody(now, "ball").vy);
    });
    assert.ok(longest < 15, `${longest}`);
    assert.ok(fastest < 300, `${fastest}`);
  });

  it("a seesaw turns to the side on which something lands", () => {
    let physics = addBody(createPhysics(DOWN), { id: "post", kind: fixed({ type: "circle", radius: 2 }, { mask: 0 }), x: 0, y: 0 });
    physics = addPin(addBody(physics, { id: "plank", kind: createKind(createBox(60, 4)), x: 0, y: 0 }), "pin", "post", "plank", [0, 0]);
    physics = run(addBody(physics, { id: "weight", kind: crate(), x: 45, y: -60 }), 45);
    const { angle, x, y } = getBody(physics, "plank");
    assert.ok(angle > 0.2, `${angle}`);
    near(Math.hypot(x, y), 0, 1);
  });
});
