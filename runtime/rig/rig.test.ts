import { assert, describe, it } from "../testing/harness.ts";
import { recordFrame } from "../testing/frames.ts";
import { headless } from "../host/index.ts";
import { drawMesh } from "../rendering/index.ts";
import { createRng } from "../state/index.ts";
import {
  blendPoses, bonesAtRest, compileClip, compileMesh, compileSkeleton, deformMesh, placeBones, placeSocket, samplePose,
} from "./index.ts";
import type { ClipSource, MeshSource, Placement, Pose, SkeletonSource } from "./index.ts";

/** An arm of two bones, 10 units each, that points right. The bones are listed from the hand up on purpose. */
const armBones: SkeletonSource = {
  id: "arm",
  bones: [{ id: "lower", parent: "upper", x: 10, y: 0 }, { id: "upper", x: 0, y: 0 }],
  sockets: [{ id: "hand", bone: "lower", x: 10, y: 0 }],
};
const arm = compileSkeleton(armBones);

/** A strip along the arm: at each of five places one vertex above and one below. The elbow belongs to both bones. */
const COLUMNS = [0, 5, 10, 15, 20];
const sleeveSource: MeshSource = {
  id: "sleeve",
  positions: COLUMNS.flatMap((x) => [[x, -2], [x, 2]] as const),
  uvs: COLUMNS.flatMap((x) => [[x / 20, 0], [x / 20, 1]] as const),
  triangles: [0, 2, 4, 6].flatMap((i) => [[i, i + 2, i + 1], [i + 1, i + 2, i + 3]] as const),
  weights: COLUMNS.flatMap((x) => {
    const weights: Record<string, number> = x < 10 ? { upper: 1 } : x > 10 ? { lower: 1 } : { upper: 0.5, lower: 0.5 };
    return [weights, weights];
  }),
};
const sleeve = compileMesh(sleeveSource, { skeleton: arm });

const QUARTER = Math.PI / 2;
const DIAGONAL = 10 * Math.SQRT1_2;
/** The lower arm swings a quarter turn down in one second. */
const bend = compileClip({ id: "bend", duration: 1, bones: { lower: { rotation: [[0, 0], [1, QUARTER]] } } }, arm);

/** Vertices as pairs, and any numbers, close enough for a pixel. */
const near = (actual: Iterable<number>, expected: Iterable<number>, epsilon = 1e-5) => {
  const [a, b] = [[...actual], [...expected]];
  assert.equal(a.length, b.length);
  a.forEach((value, i) => assert.ok(Math.abs(value - b[i]) <= epsilon, `number ${i} of [${a}] is not ${b[i]}`));
};
const vertexOf = (pose: Pose, vertex: number) => deformMesh(sleeve, placeBones(arm, pose)).subarray(vertex * 2, vertex * 2 + 2);
const hand = (pose: Pose, at: Placement = { x: 0, y: 0 }) => placeSocket(placeBones(arm, pose), "hand", at);

describe("an arm of two bones", () => {
  it("leaves the mesh as it is at rest", () => {
    assert.deepEqual([...deformMesh(sleeve, bonesAtRest(arm))], [...sleeve.positions]);
    assert.deepEqual(hand({}), { x: 20, y: 0, rotation: 0, scale: 1, flipX: false });
  });

  it("bends at the elbow", () => {
    // A quarter turn down takes a point (x, y) around the elbow at (10, 0) to (10 - y, x - 10).
    const pose = samplePose(bend, 1);
    near(deformMesh(sleeve, placeBones(arm, pose)), [
      0, -2, 0, 2, 5, -2, 5, 2, // the upper arm stays
      11, -1, 9, 1, // halfway between (10, -2) and (12, 0), and between (10, 2) and (8, 0)
      12, 5, 8, 5, 12, 10, 8, 10,
    ]);
    const { x, y, rotation } = hand(pose);
    near([x, y, rotation], [10, 10, QUARTER]);
  });

  it("takes the lower arm along when the shoulder turns", () => {
    // The elbow is at (0, 10), and the lower arm points left.
    const pose: Pose = { upper: { rotation: QUARTER }, lower: { rotation: QUARTER } };
    const { x, y, rotation } = hand(pose);
    near([x, y, rotation], [-10, 10, Math.PI]);
    near(vertexOf(pose, 8), [-10, 12]);
  });

  it("moves evenly between keys, and holds or repeats", () => {
    const at = (time: number, clip = bend) => { const { x, y } = hand(samplePose(clip, time)); return [x, y]; };
    near(at(0.5), [10 + DIAGONAL, DIAGONAL]);
    near(at(-1), [20, 0]);
    near(at(7), [10, 10]);
    const loop = compileClip({ ...bend, loop: true }, arm);
    near(at(3.5, loop), [10 + DIAGONAL, DIAGONAL]);
    near(at(-0.5, loop), [10 + DIAGONAL, DIAGONAL]);
    // Values outside of the first and last key stay the same
    const late = compileClip({ id: "late", duration: 1, bones: { lower: { x: [[0.4, 1], [0.6, 3]] } } }, arm);
    assert.deepEqual([0, 0.4, 0.5, 0.6, 1].map((time) => Math.round(samplePose(late, time).lower.x! * 1e9) / 1e9), [1, 1, 2, 3, 3]);
  });

  it("stretches what hangs on a bone, but not what it holds", () => {
    const pose: Pose = { upper: { scaleX: 2, scaleY: 0.5 } };
    near(vertexOf(pose, 2), [10, -1]);
    const { x, y, scale } = hand(pose);
    near([x, y, scale], [40, 0, 1]);
  });
});

describe("blending", () => {
  const attack = compileClip({
    id: "attack", duration: 0.5, bones: { upper: { rotation: [[0, -1], [0.5, 1]], scaleX: [[0, 1.5]] }, lower: { x: [[0, 4]] } },
  }, arm);
  const idle = compileClip({ id: "idle", duration: 2, loop: true, bones: { upper: { rotation: [[0, 0.2], [2, 0.2]] } } }, arm);
  const [from, to] = [samplePose(attack, 0.5), samplePose(idle, 0)];

  it("goes from the attack to idling, and to rest where idling says nothing", () => {
    assert.deepEqual(blendPoses(from, to, 0), { upper: { rotation: 1, scaleX: 1.5 }, lower: { x: 4 } });
    assert.deepEqual(blendPoses(from, to, 1), { upper: { rotation: 0.2, scaleX: 1 }, lower: { x: 0 } });
    const { upper, lower } = blendPoses(from, to, 0.25);
    near([upper.rotation!, upper.scaleX!, lower.x!], [0.8, 1.375, 3]);
  });

  it("does not jump at any amount", () => {
    // Half a turn and more apart, where the shorter way changes sides
    const [a, b]: Pose[] = [{ upper: { rotation: -3 } }, { upper: { rotation: 3 } }];
    let before = hand(a);
    for (let i = 1; i <= 100; i++) {
      const now = hand(blendPoses(a, b, i / 100));
      const step = Math.hypot(now.x - before.x, now.y - before.y);
      assert.ok(step < 20 * 0.07, `the hand moved ${step} at ${i}%`);
      before = now;
    }
  });
});

describe("a placed character", () => {
  it("mirrors, scales and turns the socket", () => {
    const pose = samplePose(bend, 1); // The hand is at (10, 10) and points down
    const at = { x: 100, y: 50 };
    const place = (more: Partial<Placement>) => { const { x, y, rotation, scale, flipX } = hand(pose, { ...at, ...more }); return [x, y, rotation, scale, Number(flipX)]; };
    near(place({}), [110, 60, QUARTER, 1, 0]);
    near(place({ flipX: true }), [90, 60, -QUARTER, 1, 1]);
    near(place({ scale: 2, flipX: true }), [80, 70, -QUARTER, 2, 1]);
    // Mirrored to (-10, 10) first, and then turned a quarter: (-10, -10)
    near(place({ flipX: true, rotation: QUARTER }), [90, 40, 0, 1, 1]);
  });

  it("holds a sword where the drawn hand is, in any pose", () => {
    // A blade that is part of the lower arm, 7 units past the hand and 3 to the side, tells where the sword should be.
    const blade = compileMesh({
      id: "blade", positions: [[20, 0], [27, 0], [20, 3]], uvs: [[0, 0], [1, 0], [0, 1]], triangles: [[0, 1, 2]],
      weights: [{ lower: 1 }, { lower: 1 }, { lower: 1 }],
    }, { skeleton: arm });
    const sword = compileMesh({ id: "sword", positions: [[0, 0], [7, 0], [0, 3]], uvs: [[0, 0], [1, 0], [0, 1]], triangles: [[0, 1, 2]] });
    const rng = createRng(27);
    const random = (from: number, to: number) => from + (to - from) * rng.float();
    for (let i = 0; i < 200; i++) {
      const bones = placeBones(arm, {
        upper: { rotation: random(-4, 4), x: random(-5, 5) }, lower: { rotation: random(-4, 4), y: random(-5, 5) },
      });
      const at = { x: random(-99, 99), y: random(-99, 99), rotation: random(-4, 4), scale: random(0.5, 3), flipX: i % 2 === 1 };
      const { meshes } = recordFrame(() => {
        drawMesh(blade, { textureId: 1, ...at, vertices: deformMesh(blade, bones) });
        drawMesh(sword, { textureId: 1, ...placeSocket(bones, "hand", at) });
      });
      near(meshes[0].vertices.flat(), meshes[1].vertices.flat(), 1e-3);
    }
  });

  it("names the sockets it has", () => {
    assert.throws(() => placeSocket(bonesAtRest(arm), "foot", { x: 0, y: 0 }), /"arm" has no socket "foot". Known: hand/);
  });
});

describe("sources with mistakes", () => {
  const refused = (compile: () => unknown): string[] => {
    try {
      compile();
    } catch (error) {
      return (error as Error).message.split("\n  ");
    }
    return [];
  };

  it("says which bones are missing, repeated or in a circle", () => {
    assert.deepEqual(refused(() => compileSkeleton({
      id: "bad",
      bones: [
        { id: "root", x: 0, y: 0 }, { id: "a", parent: "c", x: 0, y: 0 }, { id: "b", parent: "a", x: 0, y: NaN },
        { id: "c", parent: "b", x: 0, y: 0 }, { id: "tail", parent: "a", x: 0, y: 0 }, { id: "self", parent: "self", x: 0, y: 0 },
        { id: "leg", parent: "hip", x: 0, y: 0 }, { id: "root", x: 0, y: 0 },
      ],
      sockets: [{ id: "hand", bone: "arm", x: 0, y: 0 }],
    }, "guard.json")), [
      'The skeleton "bad" has 6 problems:',
      'guard.json: bones[1].parent: the bones hang on each other in a circle: a -> c -> b -> a',
      "guard.json: bones[2].y: has to be a number, not NaN",
      "guard.json: bones[5].parent: the bones hang on each other in a circle: self -> self",
      'guard.json: bones[6].parent: there is no bone "hip". Known: root, a, b, c, tail, self, leg',
      'guard.json: bones[7]: the id "root" is taken by bones[0]',
      'guard.json: sockets[0].bone: there is no bone "arm". Known: root, a, b, c, tail, self, leg',
    ]);
    assert.deepEqual(refused(() => compileSkeleton({ id: "none", bones: [] })), [
      'The skeleton "none" has 1 problem:', "bones: there has to be at least one bone",
    ]);
  });

  it("says which triangles and weights are wrong", () => {
    const good = { upper: 1 };
    assert.deepEqual(refused(() => compileMesh({
      id: "bad",
      positions: [[0, 0], [1, 0], [0, 1], [1, 1], [2, 2]],
      uvs: [[0, 0], [1, 0], [0, 1], [1, Infinity]],
      triangles: [[0, 1, 2], [1, 2, 5], [0, -1, 2], [0, 1.5, 2], [2, 2, 1]],
      weights: [good, { uper: 1 }, { upper: 0.5, lower: 0.4 }, { upper: 1.5, lower: -0.5 }, { upper: 0.3333, lower: 0.6666 }],
    }, { skeleton: arm, file: "sleeve.json" })), [
      'The mesh "bad" has 9 problems:',
      "sleeve.json: uvs[3]: has to be two numbers, not [1,null]",
      "sleeve.json: uvs: there are 4 for 5 positions",
      "sleeve.json: triangles[1]: there is no position 5. The last one is 4",
      "sleeve.json: triangles[2]: there is no position -1. The last one is 4",
      "sleeve.json: triangles[3]: there is no position 1.5. The last one is 4",
      "sleeve.json: triangles[4]: has the same position twice: 2, 2, 1",
      'sleeve.json: weights[1]: there is no bone "uper". Known: upper, lower',
      "sleeve.json: weights[2]: the weights add up to 0.9, not 1",
      'sleeve.json: weights[3]: the weight of "lower" has to be 0 or more, not -0.5',
    ]);
    const { weights, ...stiff } = sleeveSource;
    assert.match(refused(() => compileMesh({ ...stiff, weights }))[1], /weights: need a skeleton/);
    assert.match(refused(() => compileMesh({ ...stiff, weights: weights!.slice(1) }, { skeleton: arm }))[1], /there are 9 for 10 positions/);
    assert.match(refused(() => compileMesh({ ...stiff, triangles: [] }))[1], /at least one/);
    const many = Array.from({ length: 65_537 }, () => [0, 0] as const);
    assert.match(refused(() => compileMesh({ ...stiff, positions: many, uvs: many }))[1], /there are 65537, and a mesh can have 65536/);
  });

  it("rounds weights off that almost add up", () => {
    const thirds = compileMesh({ ...sleeveSource, weights: sleeveSource.positions.map(() => ({ upper: 0.3333, lower: 0.6666 })) }, { skeleton: arm });
    near(deformMesh(thirds, bonesAtRest(arm)), sleeve.positions);
  });

  it("says which keys of a clip are wrong", () => {
    const source = {
      id: "bad", duration: 1,
      bones: {
        lower: { rotation: [[0, 0], [0.5, 1], [0.5, 2], [2, 0]], scaleX: [[0, 0]], angle: [[0, 0]], x: [] },
        wing: { y: [[0, "1"]] },
      },
    } as unknown as ClipSource;
    assert.deepEqual(refused(() => compileClip(source, arm, "wave.json")), [
      'The clip "bad" has 7 problems:',
      "wave.json: bones.lower.rotation[2]: the time 0.5 does not come after 0.5",
      "wave.json: bones.lower.rotation[3]: the time 2 is not between 0 and 1",
      "wave.json: bones.lower.scaleX[0]: a scale has to be more than 0, not 0",
      "wave.json: bones.lower.angle: is not one of x, y, rotation, scaleX, scaleY",
      "wave.json: bones.lower.x: there has to be at least one key",
      'wave.json: bones.wing: there is no bone "wing". Known: upper, lower',
      'wave.json: bones.wing.y[0]: has to be a time and a value, not [0,"1"]',
    ]);
    assert.match(refused(() => compileClip({ ...bend, duration: 0 }, arm))[1], /more than 0 seconds, not 0/);
  });

  it("does not mix up characters", () => {
    const other = compileSkeleton({ ...armBones, id: "leg" });
    assert.throws(() => deformMesh(sleeve, bonesAtRest(other)), /made for the skeleton "arm".*"leg"/);
    assert.throws(() => placeBones(arm, { tail: {} }), /"arm" has no bone "tail"/);
    const { weights: _, ...stiff } = sleeveSource;
    assert.throws(() => deformMesh(compileMesh(stiff), bonesAtRest(arm)), /"sleeve" has no weights/);
    // Poses are only names and numbers, so another character with the same names can take them
    assert.equal(placeBones(other, samplePose(bend, 1)).bones[1].rotation, QUARTER);
  });
});

describe("meshes in a frame", () => {
  it("bring only new positions when they move", () => {
    const mesh = compileMesh(sleeveSource, { skeleton: arm });
    const frames = [0, 0.5, 1].map((time) => recordFrame(() => {
      drawMesh(mesh, { textureId: 1, x: 0, y: 0, vertices: deformMesh(mesh, placeBones(arm, samplePose(bend, time))) });
    }).meshes[0]);
    const id = frames[0].meshId;
    assert.deepEqual(frames.map(({ meshId }) => meshId), [id, id, id]);
    assert.equal(headless!.mesh(id + 1), undefined);
    assert.deepEqual(frames[2].triangles, sleeveSource.triangles.map((triangle) => [...triangle]));
    assert.notDeepEqual(frames[0].vertices, frames[2].vertices);
    assert.equal(headless!.mesh(id)!.positions, mesh.positions);
    assert.deepEqual([...mesh.positions], sleeveSource.positions.flat());
  });
});
