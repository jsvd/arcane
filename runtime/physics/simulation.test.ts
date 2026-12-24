/** Node has no physics, so these tests check different things there and in `arcane test`. */
import { assert, describe, it } from "../testing/harness.ts";
import { host } from "../host/index.ts";
import type { Physics } from "../host/physics.ts";
import {
  createCollisionRegistry, onBodyCollision, onCollision, processCollisions,
} from "../game/collision.ts";
import { createEntity, destroyEntity, syncEntities } from "../game/entity.ts";
import * as P from "./index.ts";
import type { BodyDef } from "./types.ts";

const ball: BodyDef = { type: "dynamic", shape: { type: "circle", radius: 1 }, x: 0, y: 0 };
const soft = { frequencyHz: 5, dampingRatio: 0.7 };

/** One call of every function that needs a simulation. */
const calls: Record<string, () => unknown> = {
  createPhysicsWorld: () => P.createPhysicsWorld(),
  stepPhysics: () => P.stepPhysics(1 / 60),
  destroyPhysicsWorld: () => P.destroyPhysicsWorld(),
  createBody: () => P.createBody(ball),
  destroyBody: () => P.destroyBody(0),
  getBodyState: () => P.getBodyState(0),
  getAllBodyStates: () => P.getAllBodyStates(),
  setBodyVelocity: () => P.setBodyVelocity(0, 1, 1),
  setBodyAngularVelocity: () => P.setBodyAngularVelocity(0, 1),
  setBodyPosition: () => P.setBodyPosition(0, 1, 1),
  setKinematicVelocity: () => P.setKinematicVelocity(0, 1, 1),
  setCollisionLayers: () => P.setCollisionLayers(0, 1, 1),
  applyForce: () => P.applyForce(0, 1, 1),
  applyImpulse: () => P.applyImpulse(0, 1, 1),
  createDistanceJoint: () => P.createDistanceJoint(0, 1, 5),
  createSoftDistanceJoint: () => P.createSoftDistanceJoint(0, 1, 5, soft),
  createRevoluteJoint: () => P.createRevoluteJoint(0, 1, 0, 0),
  createSoftRevoluteJoint: () => P.createSoftRevoluteJoint(0, 1, 0, 0, soft),
  removeConstraint: () => P.removeConstraint(0),
  queryAABB: () => P.queryAABB(0, 0, 1, 1),
  raycast: () => P.raycast(0, 0, 1, 0),
  getContacts: () => P.getContacts(),
  getManifolds: () => P.getManifolds(),
  "createEntity with a body": () => createEntity(0, 0, { body: ball }),
  processCollisions: () => processCollisions(createCollisionRegistry()),
};

/** Run in a new world without gravity, unless some is given. */
function inWorld(run: () => void, gravityY = 0): void {
  P.createPhysicsWorld({ gravityY });
  try {
    run();
  } finally {
    P.destroyPhysicsWorld();
  }
}

const step = (count: number) => { for (let i = 0; i < count; i++) P.stepPhysics(1 / 60); };

function near(actual: number, expected: number, tolerance: number): void {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`);
}

/** Everything but creating and destroying a world needs one. */
function checkThatCallsNeedAWorld(): void {
  P.destroyPhysicsWorld();
  for (const [name, call] of Object.entries(calls)) {
    if (name === "createPhysicsWorld" || name === "destroyPhysicsWorld") continue;
    assert.throws(call, /\w+\(\) needs a physics world\. Call createPhysicsWorld\(\) first/, name);
  }
}

it("createBody refuses a polygon without an area", () => {
  if (host.physics) P.createPhysicsWorld();
  for (const vertices of [[], [[0, 0], [10, 0]]] as [number, number][][]) {
    const make = () => P.createBody({ ...ball, shape: { type: "polygon", vertices } });
    assert.throws(make, new RegExp(`needs at least 3 vertices for a polygon, not ${vertices.length}`));
  }
  if (host.physics) P.destroyPhysicsWorld();
});

if (!host.physics) {
  describe("physics in Node", () => {
    for (const [name, call] of Object.entries(calls)) {
      it(`${name} says that there is none`, () => assert.throws(call, /There is no physics in Node/));
    }

    it("needs a world in a host that has physics", () => {
      Object.assign(host, { physics: { destroyWorld() {} } as Partial<Physics> });
      try {
        checkThatCallsNeedAWorld();
      } finally {
        Object.assign(host, { physics: undefined });
      }
    });
  });
} else {
  describe("physics in the engine", () => {
    it("lets a body fall under gravity", () => inWorld(() => {
      const id = P.createBody(ball);
      step(60);
      const { x, y, vy } = P.getBodyState(id);
      assert.equal(x, 0);
      near(vy, 400, 0.1);
      near(y, 200, 1); // g t² / 2, plus the error of finite steps
    }, 400));

    it("gives every body its own ID and state", () => inWorld(() => {
      const shapes: BodyDef["shape"][] = [
        { type: "circle", radius: 2 }, { type: "aabb", halfW: 3, halfH: 4 },
        { type: "polygon", vertices: [[-5, -5], [5, -5], [5, 5], [-5, 5]] },
      ];
      const ids = shapes.map((shape, i) => P.createBody({ type: "kinematic", shape, x: i * 100, y: 7 }));
      assert.equal(new Set(ids).size, 3);
      assert.deepEqual(P.getAllBodyStates().map(({ id, x, y }) => [id, x, y]).sort((a, b) => a[1] - b[1]),
        [[ids[0], 0, 7], [ids[1], 100, 7], [ids[2], 200, 7]]);
      P.destroyBody(ids[1]);
      assert.deepEqual(P.getAllBodyStates().map(({ id }) => id).sort((a, b) => a - b), [ids[0], ids[2]]);
    }));

    it("moves bodies by velocity, impulse, force and position", () => inWorld(() => {
      const make = () => P.createBody({ ...ball, mass: 2, layer: 1, mask: 0 }); // They pass through each other
      const [pushed, hit, pulled, placed] = [make(), make(), make(), make()];
      P.setBodyVelocity(pushed, 3, -4);
      P.setBodyAngularVelocity(pushed, 1.5);
      P.applyImpulse(hit, 10, 0);
      P.applyForce(pulled, 0, 120);
      P.setBodyPosition(placed, 50, 60);
      step(1);
      const s = P.getBodyState(pushed);
      near(s.vx, 3, 1e-4);
      near(s.vy, -4, 1e-4);
      near(s.x, 3 / 60, 1e-4);
      near(s.angularVelocity, 1.5, 1e-4);
      near(P.getBodyState(hit).vx, 5, 1e-4); // impulse / mass
      near(P.getBodyState(pulled).vy, 1, 1e-4); // force * dt / mass
      assert.equal(P.getBodyState(pulled).vx, 0);
      assert.deepEqual([P.getBodyState(placed).x, P.getBodyState(placed).y], [50, 60]);
    }));

    it("finds bodies by area and by ray", () => inWorld(() => {
      const id = P.createBody({ ...ball, type: "static", x: 10, y: 0, shape: { type: "circle", radius: 2 } });
      assert.deepEqual(P.queryAABB(5, -5, 15, 5), [id]);
      assert.deepEqual(P.queryAABB(50, 50, 60, 60), []);
      const hit = P.raycast(0, 0, 1, 0)!;
      assert.equal(hit.bodyId, id);
      near(hit.distance, 8, 1e-3);
      near(hit.hitX, 8, 1e-3);
      assert.equal(P.raycast(0, 0, 1, 0, 5), null);
      assert.equal(P.raycast(0, 0, 0, 1), null);
    }));

    it("rests a box on the ground, and reports the contact to callbacks and entities", () => inWorld(() => {
      const ground = P.createBody({ type: "static", shape: { type: "aabb", halfW: 100, halfH: 5 }, x: 0, y: 105 });
      const box = createEntity(0, 80, { body: { ...ball, shape: { type: "aabb", halfW: 5, halfH: 5 } } });
      const registry = createCollisionRegistry();
      let byBody = 0, byPair = 0;
      onBodyCollision(registry, box.bodyId!, () => byBody++);
      onCollision(registry, ground, box.bodyId!, () => byPair++);
      processCollisions(registry);
      assert.equal(byBody, 0);

      step(200);
      processCollisions(registry);
      assert.ok(byBody > 0 && byPair === byBody, `${byBody} and ${byPair} callbacks`);
      const [contact] = P.getContacts();
      assert.deepEqual([contact.bodyA, contact.bodyB].sort((a, b) => a - b), [ground, box.bodyId!].sort((a, b) => a - b));
      near(Math.abs(contact.normalY), 1, 1e-3);
      assert.equal(P.getManifolds()[0].points.length, 2); // Both lower corners

      syncEntities([box]);
      near(box.y, 95, 0.5);
      const id = box.bodyId!;
      destroyEntity(box);
      assert.ok(P.getAllBodyStates().every((body) => body.id !== id));
    }, 100));

    it("lets layers decide what collides", () => inWorld(() => {
      P.createBody({ type: "static", shape: { type: "aabb", halfW: 100, halfH: 5 }, x: 0, y: 20, layer: 2 });
      const ghost = P.createBody(ball);
      P.setCollisionLayers(ghost, 1, 1); // Ignores layer 2
      step(120);
      assert.ok(P.getBodyState(ghost).y > 100);
    }, 100));

    it("holds bodies together with joints until they are removed", () => inWorld(() => {
      const joints: ((a: number, b: number, y: number) => number)[] = [
        (a, b) => P.createDistanceJoint(a, b, 10),
        (a, b) => P.createSoftDistanceJoint(a, b, 10, soft),
        (a, b, y) => P.createRevoluteJoint(a, b, 0, y),
        (a, b, y) => P.createSoftRevoluteJoint(a, b, 0, y, soft),
      ];
      for (const [i, join] of joints.entries()) {
        const y = i * 1000;
        const anchor = P.createBody({ ...ball, type: "static", y });
        const weight = P.createBody({ ...ball, x: 10, y, mask: 0 });
        const joint = join(anchor, weight, y);
        P.setBodyVelocity(weight, 0, 20);
        const distance = () => Math.hypot(P.getBodyState(weight).x, P.getBodyState(weight).y - y);
        step(60);
        near(distance(), 10, 1);
        P.removeConstraint(joint);
        step(120);
        assert.ok(distance() > 20, `joint ${i} still holds at ${distance()}`);
      }
    }));

    it("needs a world", checkThatCallsNeedAWorld);
  });
}
