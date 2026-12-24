import { assert, describe, it } from "../../runtime/testing/harness.ts";
import { decodeSnapshot, encodeSnapshot } from "../../runtime/state/index.ts";
import {
  addBody, addJoint, getBody, createBox, createPhysics, applyImpulse, createKind, addPin, removeBody, removeJoint, setBody, stepPhysics,
} from "./world.ts";
import type { Physics } from "./types.ts";

const DT = 1 / 60;
const ball = createKind({ type: "circle", radius: 5 });
const crate = createKind(createBox(10, 10));
const floor = createKind({ type: "box", halfW: 200, halfH: 10 }, { type: "fixed" });
const heavy = createPhysics({ gravity: { x: 0, y: 400 } });

function run(physics: Physics, ticks: number): Physics {
  for (let i = 0; i < ticks; i++) physics = stepPhysics(physics, DT).physics;
  return physics;
}
function near(actual: number, expected: number, tolerance: number, what = ""): void {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${what} ${actual} is not within ${tolerance} of ${expected}`);
}
const refuses = (run: () => unknown, reason: RegExp) => assert.throws(run, reason);

describe("bodies", () => {
  it("fall as far as gravity says", () => {
    const { y, vy } = getBody(run(addBody(heavy, { id: "a", kind: ball, x: 0, y: 0 }), 60), "a");
    near(vy, 400, 1e-9);
    // 240 steps of 1/240 s, each with the speed after it: 400 / 240² × (1 + 2 + … + 240)
    near(y, 400 / 57600 * 28920, 1e-9);
  });

  it("are moved by hits and new speeds, a heavy one less", () => {
    let physics = addBody(createPhysics(), { id: "a", kind: createKind(ball.shape, { mass: 4 }), x: 0, y: 0 });
    physics = setBody(applyImpulse(physics, "a", 8, 0), "a", { spin: 3 });
    const { x, y, angle } = getBody(run(physics, 60), "a");
    near(x, 2, 1e-9);
    near(angle, 3, 1e-9);
    assert.equal(y, 0);
  });

  it("bounce back up to the share of the height that their speed keeps", () => {
    const rubber = createKind(ball.shape, { bounce: 0.8 });
    let physics = addBody(addBody(heavy, { id: "floor", kind: floor, x: 0, y: 110 }), { id: "a", kind: rubber, x: 0, y: 0 });
    let [top, falls] = [Infinity, true];
    for (let i = 0; i < 120; i++) {
      physics = stepPhysics(physics, DT).physics;
      const { y, vy } = getBody(physics, "a");
      if (vy < 0) falls = false;
      if (!falls) top = Math.min(top, y);
    }
    near(top, 95 - 95 * 0.8 ** 2, 5); // It falls 95 units until it touches
  });

  it("do not pass through a thin wall, however fast they are", () => {
    const wall = createKind({ type: "box", halfW: 1, halfH: 100 }, { type: "fixed" });
    for (const shape of [ball, crate]) {
      const physics = addBody(addBody(createPhysics(), { id: "wall", kind: wall, x: 100, y: 0 }), { id: "a", kind: shape, x: 0, y: 0, vx: 20_000 });
      assert.ok(getBody(run(physics, 10), "a").x < 100);
    }
  });

  it("keep a position when their center is exactly on an edge", () => {
    const block = createKind(createBox(50, 10), { type: "fixed" });
    for (const [x, y] of [[50, 3], [-50, 3], [5, 10], [5, -10]]) {
      const physics = addBody(addBody(createPhysics(), { id: "block", kind: block, x: 0, y: 0 }), { id: "a", kind: ball, x, y });
      const moved = getBody(run(physics, 1), "a");
      assert.ok(Number.isFinite(moved.x) && Number.isFinite(moved.y), `from ${x}, ${y} to ${moved.x}, ${moved.y}`);
    }
  });

  it("pass each other when their layers say so", () => {
    const ghost = createKind(ball.shape, { layer: 2, mask: 2 });
    const physics = addBody(addBody(heavy, { id: "floor", kind: floor, x: 0, y: 50 }), { id: "a", kind: ghost, x: 0, y: 0 });
    assert.ok(getBody(run(physics, 60), "a").y > 150);
  });
});

describe("a pile", () => {
  const pile = [0, 1, 2, 3, 4].reduce((physics, i) => addBody(physics, { id: `c${i}`, kind: crate, x: 0, y: 80 - i * 20 }),
    addBody(heavy, { id: "floor", kind: floor, x: 0, y: 100 }));

  it("stands, falls asleep, and is the same object from then on", () => {
    const calm = run(pile, 120);
    for (let i = 0; i < 5; i++) {
      const { x, y, asleep } = getBody(calm, `c${i}`);
      near(x, 0, 0.1, `c${i}`);
      near(y, 80 - i * 20, 0.5, `c${i}`);
      assert.ok(asleep, `c${i} is awake`);
    }
    const later = run(calm, 1);
    for (const [i, body] of later.bodies.entries()) assert.ok(body === calm.bodies[i], `${body.id} is a new object`);
  });

  it("falls when the lowest one is taken away", () => {
    const { bodies } = run(removeBody(run(pile, 120), "c0"), 60);
    assert.deepEqual(bodies.map(({ id }) => id), ["floor", "c1", "c2", "c3", "c4"]);
    near(bodies[1].y, 80, 0.5);
    near(bodies[4].y, 20, 0.5);
  });

  it("falls when what it stands on is moved away", () => {
    const { bodies } = run(setBody(run(pile, 120), "c0", { x: 1_000 }), 60);
    near(bodies[2].y, 80, 0.5);
    near(bodies[5].y, 20, 0.5);
  });

  it("tells which bodies pushed each other, by name", () => {
    const { contacts } = stepPhysics(run(pile, 10), DT);
    assert.deepEqual(contacts.map(({ a, b }) => `${a} ${b}`).sort(), ["c0 c1", "c1 c2", "c2 c3", "c3 c4", "floor c0"]);
    const { nx, ny, push } = contacts.find(({ a }) => a === "floor")!;
    assert.deepEqual([nx, ny], [0, -1]); // From the floor up
    near(push, 5 * 400 / 60, 1); // The weight of five crates for a tick
  });

  it("tells a hit from a body that rests, in one tick only", () => {
    let physics = addBody(addBody(heavy, { id: "floor", kind: floor, x: 0, y: 100 }), { id: "a", kind: ball, x: 0, y: 0 });
    const pushes: number[] = [];
    for (let i = 0; i < 60; i++) {
      const { physics: next, contacts } = stepPhysics(physics, DT);
      physics = next;
      pushes.push(contacts.length > 0 ? contacts[0].push : 0);
    }
    const hits = pushes.filter((push) => push > 50);
    // After 85 units it has a speed of √(2 × 400 × 85), and it leaves with 0.3 of that
    assert.equal(hits.length, 1);
    near(hits[0], 260.8 * 1.3, 10);
  });
});

describe("a slow lift", () => {
  const lift = createKind({ type: "box", halfW: 200, halfH: 10 }, { type: "moved" });
  const resting = (() => {
    let physics = addBody(heavy, { id: "lift", kind: lift, x: 0, y: 110 });
    for (const [i, y] of [90, 70, 50].entries()) physics = addBody(physics, { id: `c${i}`, kind: crate, x: 100, y });
    physics = addBody(physics, { id: "a", kind: createKind({ type: "circle", radius: 10 }), x: 0, y: 90 });
    for (const [id, above, y] of [["one", "lift", 140], ["two", "one", 170]] as const) {
      physics = addBody(physics, { id, kind: createKind(ball.shape, { mask: 0 }), x: 0, y });
      physics = addJoint(physics, { id, a: above, b: id, hold: { length: 30 } });
    }
    return run(physics, 180);
  })();
  const places = { c0: 90, c1: 70, c2: 50, a: 90, one: 140, two: 170 };

  it("takes along what rests on it and hangs from it, and lets it sleep after a stop", () => {
    for (const speed of [0.5, 5, -5, 30]) {
      const moved = run(setBody(resting, "lift", { vy: speed }), 240);
      const stopped = run(setBody(moved, "lift", { vy: 0 }), 60);
      for (const [id, y] of Object.entries(places)) {
        assert.ok(getBody(resting, id).asleep, `${id} is awake before the start`);
        near(getBody(moved, id).y, y + speed * 4, 0.5, `${id} at ${speed}:`);
        assert.ok(!getBody(moved, id).asleep, `${id} sleeps at ${speed}`);
        assert.ok(getBody(stopped, id).asleep, `${id} is awake after the stop from ${speed}`);
      }
    }
  });

  it("takes boxes along sideways", () => {
    const moved = run(setBody(resting, "lift", { vx: 5 }), 240);
    for (const id of ["c0", "c1", "c2"]) near(getBody(moved, id).x, 120, 0.5, `${id}:`);
  });
});

describe("joints", () => {
  const two = (x: number) => addBody(addBody(heavy, { id: "hook", kind: createKind(ball.shape, { type: "fixed", mask: 0 }), x: 0, y: 0 }), { id: "a", kind: ball, x, y: 0 });

  it("keep a length, and let go when they are removed", () => {
    const rope = addJoint(two(30), { id: "rope", a: "hook", b: "a", hold: { length: 30 } });
    const swung = run(rope, 45);
    const { x, y } = getBody(swung, "a");
    near(Math.sqrt(x * x + y * y), 30, 1);
    assert.ok(y > 10);
    assert.ok(getBody(run(removeJoint(swung, "rope"), 60), "a").y > 100);
  });

  it("turn around a pin", () => {
    let physics = addBody(two(500), { id: "plank", kind: createKind(createBox(40, 4), { mask: 0 }), x: 40, y: 0 });
    physics = run(addPin(physics, "pin", "hook", "plank", [0, 0]), 30);
    const { x, y, angle } = getBody(physics, "plank");
    near(Math.sqrt(x * x + y * y), 40, 1);
    near(Math.atan2(y, x), angle, 0.05); // It points away from the pin
    assert.ok(angle > 0.5);
  });

  it("pull like springs", () => {
    const spring = { frequency: 1, damping: 0 };
    const physics = addJoint(createWeightless(), { id: "s", a: "hook", b: "a", hold: { length: 20 }, spring });
    near(getBody(run(physics, 30), "a").x, 10, 2); // 10 too long, so 10 too short after half a turn of one second
  });
  const createWeightless = () => ({ ...two(30), gravity: { x: 0, y: 0 } });
});

describe("physics as data", () => {
  // Everything at once, so that anything kept outside the state would show
  function mixed(): Physics {
    let physics = addBody(heavy, { id: "floor", kind: floor, x: 0, y: 100 });
    for (let i = 0; i < 12; i++) physics = addBody(physics, { id: `b${i}`, kind: i % 2 ? ball : crate, x: (i % 3) * 21 - 20, y: 80 - i * 14, spin: i / 7 });
    physics = addPin(physics, "pin", "b0", "b1", [-10, 75]);
    return addJoint(physics, { id: "rope", a: "b2", b: "b3", hold: { length: 40 } });
  }

  it("goes on the same from a saved copy, at every tick", () => {
    let [played, copied] = [mixed(), mixed()];
    for (let tick = 0; tick < 120; tick++) {
      played = stepPhysics(played, DT).physics;
      copied = decodeSnapshot(encodeSnapshot(stepPhysics(copied, DT).physics));
      assert.deepEqual(copied, played, `tick ${tick}`);
    }
  });

  it("does not change what it is given", () => {
    const physics = run(mixed(), 30);
    const before = encodeSnapshot(physics);
    stepPhysics(physics, DT);
    removeBody(physics, "b4");
    assert.equal(encodeSnapshot(physics), before);
  });

  it("refuses names that are taken or unknown", () => {
    const physics = mixed();
    refuses(() => addBody(physics, { id: "b0", kind: ball, x: 0, y: 0 }), /already a body "b0"/);
    refuses(() => addJoint(physics, { id: "pin", a: "b0", b: "b1", hold: { length: 1 } }), /already a joint "pin"/);
    refuses(() => addJoint(physics, { id: "new", a: "b0", b: "c", hold: { length: 1 } }), /no body "c"/);
    refuses(() => removeBody(physics, "c"), /no body "c"/);
    refuses(() => removeJoint(physics, "c"), /no joint "c"/);
    refuses(() => createKind({ type: "polygon", points: [[0, 0], [1, 0]] }), /at least 3 points, not 2/);
  });
});
