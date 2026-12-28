import { describe, it, assert } from "../testing/harness.ts";
import { compilePuppet, compileSkeleton, deformMesh, followStance, placeBones, placePuppet, reachPose, REST, stepFoot } from "./index.ts";
import type { Motion, PuppetFile } from "./index.ts";

/** A body with a leg that hangs down 40 and has its knee 6 in front. */
const skeleton = compileSkeleton({
  id: "one-leg",
  bones: [
    { id: "body", x: 0, y: -50 }, { id: "thigh", parent: "body", x: 10, y: 10 }, { id: "shin", parent: "thigh", x: 6, y: 20, rotation: 0.4 },
    { id: "foot", parent: "shin", x: 2, y: 20, rotation: -0.4 },
  ],
});
const near = (a: number, b: number, what = "") => assert.ok(Math.abs(a - b) < 1e-6, `${what} ${a} is not ${b}`);
const footOf = (pose: Parameters<typeof placeBones>[1]) => placeBones(skeleton, pose).bones[3];
const rest = footOf({});

describe("a limb that reaches", () => {
  it("leaves the foot on the ground while the body moves, turns and is squashed", () => {
    for (const body of [{}, { y: 8 }, { x: -7, y: 3, rotation: 0.3 }, { y: 5, scaleX: 1.2, scaleY: 0.8, rotation: -0.2 }]) {
      const foot = footOf(reachPose(skeleton, { body }, { foot: {} }));
      near(foot.x, rest.x, JSON.stringify(body));
      near(foot.y, rest.y, JSON.stringify(body));
      near(foot.rotation, rest.rotation);
    }
  });

  it("changes nothing when everything is at rest", () => {
    const pose = reachPose(skeleton, {}, { foot: {} });
    for (const bone of Object.values(pose)) for (const value of Object.values(bone)) near(value, 0);
  });

  it("goes where it should, turned as it should be, and with the body if it hangs", () => {
    const foot = footOf(reachPose(skeleton, { body: { y: 4 } }, { foot: { x: 9, y: -6, rotation: 0.5 } }));
    for (const [a, b] of [[foot.x, rest.x + 9], [foot.y, rest.y - 6], [foot.rotation, rest.rotation + 0.5]]) near(a, b);
    const body = { x: 30, y: -80 };
    const hanging = footOf(reachPose(skeleton, { body }, { foot: { x: 3, hangs: 1 } }));
    near(hanging.x, rest.x + 33);
    near(hanging.y, rest.y - 80);
  });

  it("bends its knee to the side where it was, and gets longer when it is too short", () => {
    const bent = placeBones(skeleton, reachPose(skeleton, { body: { y: 12 } }, { foot: {} })).bones;
    assert.ok(bent[2].x > bent[1].x + 6, "the knee goes to the front");
    const far = footOf(reachPose(skeleton, { body: { y: -40 } }, { foot: { x: 20 } }));
    near(far.x, rest.x + 20);
    near(far.y, rest.y);
  });

  it("says when there is no such limb", () => {
    assert.throws(() => reachPose(skeleton, {}, { thigh: {} }), /has no limb that ends in "thigh". It needs two bones above it/);
  });
});

describe("following a stance", () => {
  const run = (motion: Motion, goal: Motion["stance"], seconds: number, options = {}) => {
    for (let i = 0; i < seconds * 60; i++) motion = followStance(motion, goal, 1 / 60, options);
    return motion;
  };

  it("does most of the way in its time, without going past it", () => {
    const goal = { head: { rotation: 1 } };
    const after = run(REST, goal, 0.2, { time: 0.2 }).stance.head.rotation!;
    assert.ok(after > 0.85 && after < 1, `${after}`);
    let motion = REST;
    for (let i = 0; i < 120; i++) {
      motion = followStance(motion, goal, 1 / 60);
      assert.ok(motion.stance.head.rotation! <= 1);
    }
    near(motion.stance.head.rotation!, 1);
  });

  it("swings if it may bounce, is there at once without time, and never flies apart", () => {
    let most = 0;
    let motion = REST;
    for (let i = 0; i < 60; i++) most = Math.max(most, (motion = followStance(motion, { tail: { y: 1 } }, 1 / 60, { bones: { tail: { bounce: 0.8 } } })).stance.tail.y!);
    assert.ok(most > 1.2 && most < 2, `${most}`);
    assert.equal(followStance(REST, { foot: { x: 5 } }, 1 / 60, { time: 0 }).stance.foot.x, 5);
    const slow = followStance(REST, { tail: { y: 1 } }, 10, { time: 0.01, bounce: 0.9 }).stance.tail.y!;
    assert.ok(Math.abs(slow - 1) < 0.1, `${slow}`);
  });

  it("goes back to rest, where a scale is 1, and then forgets the part", () => {
    const motion = run(REST, { body: { scaleY: 0.5, y: 4 } }, 1);
    near(motion.stance.body.scaleY!, 0.5);
    const back = followStance(motion, {}, 1 / 60).stance.body;
    assert.ok(back.scaleY! > 0.5 && back.scaleY! < 1 && back.y! < 4);
    assert.deepEqual(run(motion, {}, 2), REST);
  });
});

describe("steps", () => {
  it("do not slide while the foot stands, to both sides", () => {
    for (const faces of [1, -1] as const) {
      const step = { stride: 100, lift: 10, stands: 0.6, faces };
      const ground = (way: number) => way * faces + stepFoot(way, step).x;
      for (let way = 0; way < 60; way += 5) near(ground(way), ground(0));
      assert.ok(Math.abs(ground(100) - ground(0)) > 99);
    }
  });

  it("are one line without jumps, off the ground only between standing", () => {
    const step = { stride: 80, lift: 12, stands: 0.55 };
    let last = stepFoot(0, step);
    for (let way = 0.1; way < 200; way += 0.1) {
      const now = stepFoot(way, step);
      assert.ok(Math.hypot(now.x - last.x, now.y - last.y) < 0.6 && now.y <= 0);
      last = now;
    }
    near(stepFoot(30, { ...step, begin: 0.5 }).x, stepFoot(70, step).x);
  });
});

describe("a puppet", () => {
  const file: PuppetFile = {
    format: "arcane.puppet", version: 1, picture: "p.png", limbs: ["foot"],
    skeleton: { id: "p", bones: [{ id: "body", x: 0, y: -50 }, { id: "thigh", parent: "body", x: 0, y: 10 }, { id: "shin", parent: "thigh", x: 4, y: 20 }, { id: "foot", parent: "shin", x: -4, y: 20 }] },
    layers: [{ id: "leg", bones: ["thigh", "foot"], positions: [0, -40, 5, -40, 0, 0], uvs: [0, 0, 1, 0, 0, 1], triangles: [0, 1, 2], weights: [1, 0, 0.333, 0.666, 0, 1] }],
  };

  it("finds its picture next to it, and takes weights that were rounded", () => {
    const puppet = compilePuppet(file, "assets/p/p.json");
    assert.equal(puppet.picture, "assets/p/p.png");
    const [one, two] = puppet.layers[0].skin!.influences[1];
    near(one.weight + two.weight, 1);
  });

  it("keeps its feet where they are, unless the stance moves them", () => {
    const puppet = compilePuppet(file);
    const footIn = (stance: Parameters<typeof placePuppet>[1]) => [...deformMesh(puppet.layers[0], placePuppet(puppet, stance))].slice(4);
    assert.deepEqual(footIn({ body: { y: 6 } }).map((value) => Math.abs(Math.round(value * 1e3))), [0, 0]);
    assert.deepEqual(footIn({ body: { y: 6 }, foot: { x: 7, y: -2 } }).map((value) => Math.round(value * 1e3) / 1e3), [7, -2]);
  });

  it("names the place of a mistake in its file", () => {
    const wrong = { ...file, layers: [{ ...file.layers[0], bones: ["thigh", "fot"] }] };
    assert.throws(() => compilePuppet(wrong, "assets/p.json"), /assets\/p.json: weights\[1\]: there is no bone "fot"/);
  });
});
