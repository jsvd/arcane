import { assert, describe, it } from "../../runtime/testing/harness.ts";
import { playFrame, recordFrame } from "../../runtime/testing/frames.ts";
import { drawMesh } from "../../runtime/rendering/index.ts";
import { deformMesh, samplePose } from "../../runtime/rig/index.ts";
import { BLEND_TIME, clips, newPuppet, parts, placementOf, poseOf, standOf, tools, updatePuppet } from "./marionette.ts";
import type { Orders, Puppet } from "./marionette.ts";

const still: Orders = { dx: 0, dy: 0, attack: false, swap: false };
const TICK = 1 / 60;

/** Every vertex that a puppet shows, in the world. */
function drawn(puppet: Puppet) {
  const { bones, hand } = standOf(puppet);
  return recordFrame(() => {
    for (const part of parts) drawMesh(part, { textureId: 1, ...placementOf(puppet), vertices: deformMesh(part, bones) });
    drawMesh(tools[puppet.holds], { textureId: 1, ...hand });
  }).meshes;
}
const pointsOf = (puppet: Puppet) => drawn(puppet).flatMap(({ vertices }) => vertices);
const farthest = (a: [number, number][], b: [number, number][]) =>
  Math.max(...a.map(([x, y], i) => Math.hypot(x - b[i][0], y - b[i][1])));

describe("marionette", () => {
  it("is its own mirror image when it turns around, with what it holds", () => {
    for (const clip of ["idle", "walk", "attack"] as const) {
      const puppet = newPuppet(100, 50, { motion: { clip, time: 0.2 } });
      const mirrored = pointsOf(puppet).map(([x, y]): [number, number] => [200 - x, y]);
      assert.ok(farthest(mirrored, pointsOf({ ...puppet, facesLeft: true })) < 1e-3, clip);
    }
  });

  it("swaps what it holds and nothing else", () => {
    const before = newPuppet(0, 0, { motion: { clip: "walk", time: 0.3 } });
    const after = updatePuppet(before, { ...still, dx: 1, swap: true }, 0);
    assert.equal(after.holds, "torch");
    const [a, b] = [drawn(before), drawn(after)];
    assert.deepEqual(a.slice(0, -1).map(({ vertices }) => vertices), b.slice(0, -1).map(({ vertices }) => vertices));
    const [sword, torch] = [a.at(-1)!, b.at(-1)!];
    assert.notEqual(sword.meshId, torch.meshId);
    assert.deepEqual([sword.x, sword.y, sword.rotation], [torch.x, torch.y, torch.rotation]);
  });

  it("goes from the attack into idling without a jump", () => {
    let puppet = updatePuppet(newPuppet(0, 0), { ...still, attack: true }, TICK);
    while (puppet.motion.clip === "attack") puppet = updatePuppet(puppet, still, TICK);
    assert.deepEqual([puppet.motion, puppet.before?.clip], [{ clip: "idle", time: 0 }, "attack"]);
    // At first the last pose of the attack, halfway the middle of both, and then only idling
    const end = samplePose(clips.attack, clips.attack.duration);
    assert.deepEqual(poseOf(puppet).frontArm, end.frontArm);
    const halfway = poseOf({ ...puppet, motion: { clip: "idle", time: BLEND_TIME / 2 } }).frontArm.rotation!;
    const idle = samplePose(clips.idle, BLEND_TIME / 2).frontArm.rotation!;
    assert.ok(Math.abs(halfway - (-0.8 + idle) / 2) < 1e-9, `${halfway}`);
    let before = pointsOf(puppet);
    for (let time = 0; time < 2 * BLEND_TIME; time += TICK) {
      puppet = updatePuppet(puppet, still, TICK);
      const now = pointsOf(puppet);
      assert.ok(farthest(before, now) < 15, `a point moved ${farthest(before, now)} at ${time}`);
      before = now;
    }
    assert.deepEqual(poseOf(puppet), samplePose(clips.idle, puppet.motion.time));
  });

  it("finishes an attack before it walks", () => {
    let puppet = updatePuppet(newPuppet(0, 0), { ...still, attack: true }, TICK);
    puppet = updatePuppet(puppet, { ...still, dx: 1 }, 0.4);
    assert.deepEqual([puppet.motion.clip, puppet.x], ["attack", 0]);
    puppet = updatePuppet(puppet, { ...still, dx: -1 }, 0.1);
    assert.deepEqual([puppet.motion.clip, puppet.x, puppet.facesLeft], ["walk", -13, true]);
  });

  it("draws puppets, posts and a frame animation in the order of their feet", async () => {
    await import("./marionette-visual.ts");
    const [first, second] = [playFrame(), playFrame({ keysDown: ["ArrowUp"] })];
    // The rival comes first. Each has its parts and one thing in its hand
    const [rival, hero] = [first.meshes.slice(0, 8), first.meshes.slice(8)];
    assert.equal(hero.length, 8);
    const posts = first.sprites.filter(({ h }) => h === 170);
    const flame = first.sprites.find(({ h }) => h === 40)!;
    assert.deepEqual([posts.length, flame.uv.w], [2, 0.25]);
    const range = (list: { depth?: number }[]) => [Math.min(...list.map((d) => d.depth!)), Math.max(...list.map((d) => d.depth!))];
    assert.ok(range([...rival, flame])[1] < range(posts)[0] && range(posts)[1] < range(hero)[0], "the feet are not in order");
    // The same meshes again, with new vertices
    assert.deepEqual(second.meshes.map(({ meshId }) => meshId), first.meshes.map(({ meshId }) => meshId));
    assert.notDeepEqual(second.meshes[8].vertices, first.meshes[8].vertices);
  });
});
