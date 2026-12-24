/**
 * A puppet made of bones, meshes and poses. Nothing here draws, so tests compare its poses without a window.
 * The three kinds of data are apart: the skeleton, the meshes over it, and the clips that only name bones.
 */
import {
  blendPoses, compileClip, compileMesh, compileSkeleton, placeBones, placeSocket, samplePose,
} from "../../runtime/rig/index.ts";
import type { Clip, Mesh, PlacedBones, Placement, Pose } from "../../runtime/rig/index.ts";
import { PARTS, SHEET, TOOLS } from "./paint.ts";
import type { Part } from "./paint.ts";

/** The puppet hangs straight down at rest. Its feet are at 0, 0 and it looks to the right. */
export const skeleton = compileSkeleton({
  id: "marionette",
  bones: [
    { id: "hips", x: 0, y: -92 },
    { id: "chest", parent: "hips", x: 0, y: -28 },
    { id: "head", parent: "chest", x: 0, y: -44 },
    { id: "cape", parent: "chest", x: -8, y: -36 },
    { id: "hem", parent: "cape", x: -10, y: 50 },
    { id: "frontArm", parent: "chest", x: 0, y: -30 },
    { id: "frontForearm", parent: "frontArm", x: 0, y: 32 },
    { id: "wrist", parent: "frontForearm", x: 0, y: 34 },
    { id: "backArm", parent: "chest", x: 0, y: -30 },
    { id: "backForearm", parent: "backArm", x: 0, y: 32 },
    { id: "frontThigh", parent: "hips", x: 0, y: 0 },
    { id: "frontShin", parent: "frontThigh", x: 0, y: 44 },
    { id: "backThigh", parent: "hips", x: 0, y: 0 },
    { id: "backShin", parent: "backThigh", x: 0, y: 44 },
  ],
  sockets: [
    // What is held points forward, a quarter turn from the arm
    { id: "hand", bone: "wrist", x: 0, y: 0, rotation: -0.2 },
  ],
});

/**
 * A grid over a part of the sheet. Above `joint` it goes with the first bone, below with the second, and over `soft`
 * units around it the weights change from one to the other.
 */
function grid(id: string, part: Part, bones: readonly [string] | readonly [string, string], joint = 0, soft = 12): Mesh {
  const [columns, rows] = [2, bones.length === 1 ? 1 : 12];
  const points = Array.from({ length: (columns + 1) * (rows + 1) }, (_, i) =>
    [part.w * (i % (columns + 1)) / columns, part.h * Math.floor(i / (columns + 1)) / rows] as const);
  const [first, second = first] = bones;
  return compileMesh({
    id,
    positions: points.map(([x, y]) => [part.x + x, part.y + y]),
    uvs: points.map(([x, y]) => [(part.u + x) / SHEET.width, (part.v + y) / SHEET.height]),
    triangles: Array.from({ length: columns * rows }, (_, i) => {
      const at = i + Math.floor(i / columns);
      const below = at + columns + 1;
      return [[at, at + 1, below], [below, at + 1, below + 1]] as const;
    }).flat(),
    weights: points.map(([, y]) => {
      const share = Math.max(0, Math.min(1, (part.y + y - joint + soft) / (2 * soft)));
      return first === second ? { [first]: 1 } : { [first]: 1 - share, [second]: share };
    }),
  }, { skeleton });
}

/** From back to front. Something in the hand comes before the front arm. */
export const parts: readonly Mesh[] = [
  grid("cape", PARTS.cape, ["cape", "hem"], -106, 30),
  grid("back arm", PARTS.arm, ["backArm", "backForearm"], -118),
  grid("back leg", PARTS.leg, ["backThigh", "backShin"], -48),
  grid("front leg", PARTS.leg, ["frontThigh", "frontShin"], -48),
  grid("body", PARTS.body, ["chest", "hips"], -112, 20),
  grid("head", PARTS.head, ["head"]),
  grid("front arm", PARTS.arm, ["frontArm", "frontForearm"], -118),
];
export const HELD_BEFORE = parts.length - 1;

/** What a hand can hold. Two stiff triangles without bones, whose origin goes to the socket. */
function tool(id: keyof typeof TOOLS): Mesh {
  const { x, y, w, h, pivot } = TOOLS[id];
  const corners = [[0, 0], [w, 0], [0, h], [w, h]] as const;
  return compileMesh({
    id,
    positions: corners.map(([dx, dy]) => [dx - pivot.x, dy - pivot.y]),
    uvs: corners.map(([dx, dy]) => [(x + dx) / SHEET.width, (y + dy) / SHEET.height]),
    triangles: [[0, 1, 2], [2, 1, 3]],
  });
}
export const tools = { sword: tool("sword"), torch: tool("torch") };

// Angles are clockwise, so a negative one swings an arm or a leg forward.
export const clips = {
  idle: compileClip({
    id: "idle", duration: 2.4, loop: true,
    bones: {
      chest: { rotation: [[0, 0], [1.2, 0.03], [2.4, 0]], y: [[0, 0], [1.2, 1.5], [2.4, 0]] },
      head: { rotation: [[0, 0], [1.2, -0.05], [2.4, 0]] },
      frontArm: { rotation: [[0, -0.25], [1.2, -0.32], [2.4, -0.25]] },
      frontForearm: { rotation: [[0, -0.9], [1.2, -0.8], [2.4, -0.9]] },
      backArm: { rotation: [[0, 0.25], [1.2, 0.2], [2.4, 0.25]] },
      backForearm: { rotation: [[0, -0.4]] },
      frontThigh: { rotation: [[0, -0.12]] },
      backThigh: { rotation: [[0, 0.14]] },
      cape: { rotation: [[0, 0], [1.2, 0.05], [2.4, 0]] },
      hem: { rotation: [[0, 0.05], [1, -0.06], [2.4, 0.05]] },
    },
  }, skeleton),
  walk: compileClip({
    id: "walk", duration: 0.8, loop: true,
    bones: {
      hips: { y: [[0, 3], [0.2, -2], [0.4, 3], [0.6, -2], [0.8, 3]] },
      chest: { rotation: [[0, 0.1]] },
      frontArm: { rotation: [[0, 0.45], [0.4, -0.6], [0.8, 0.45]] },
      frontForearm: { rotation: [[0, -0.7], [0.4, -1], [0.8, -0.7]] },
      backArm: { rotation: [[0, -0.6], [0.4, 0.5], [0.8, -0.6]] },
      backForearm: { rotation: [[0, -0.8], [0.4, -0.3], [0.8, -0.8]] },
      frontThigh: { rotation: [[0, -0.55], [0.4, 0.45], [0.8, -0.55]] },
      frontShin: { rotation: [[0, 0.1], [0.4, 0.3], [0.6, 0.95], [0.8, 0.1]] },
      backThigh: { rotation: [[0, 0.45], [0.4, -0.55], [0.8, 0.45]] },
      backShin: { rotation: [[0, 0.3], [0.2, 0.95], [0.4, 0.1], [0.8, 0.3]] },
      cape: { rotation: [[0, 0.35], [0.4, 0.45], [0.8, 0.35]] },
      hem: { rotation: [[0, 0.3], [0.2, 0.05], [0.4, 0.3], [0.6, 0.05], [0.8, 0.3]] },
    },
  }, skeleton),
  attack: compileClip({
    id: "attack", duration: 0.45,
    bones: {
      hips: { x: [[0, 0], [0.15, -4], [0.27, 10]], y: [[0, 0], [0.27, 6]] },
      chest: { rotation: [[0, 0], [0.15, -0.2], [0.27, 0.28]] },
      head: { rotation: [[0, 0], [0.15, 0.1], [0.27, -0.2]] },
      frontArm: { rotation: [[0, -0.3], [0.15, -3], [0.27, -1.1], [0.45, -0.8]] },
      frontForearm: { rotation: [[0, -0.9], [0.15, -0.8], [0.27, -0.1]] },
      wrist: { rotation: [[0, 0], [0.15, -0.3], [0.27, 1.3], [0.45, 1]] },
      backArm: { rotation: [[0, 0.2], [0.27, 0.9]] },
      backForearm: { rotation: [[0, -0.4]] },
      frontThigh: { rotation: [[0, -0.1], [0.27, -0.75]] },
      frontShin: { rotation: [[0, 0], [0.27, 0.65]] },
      backThigh: { rotation: [[0, 0.1], [0.27, 0.55]] },
      cape: { rotation: [[0, 0], [0.15, -0.1], [0.27, 0.6], [0.45, 0.4]] },
      hem: { rotation: [[0, 0], [0.27, 0.5], [0.45, 0]] },
    },
  }, skeleton),
} satisfies Record<string, Clip>;

export type Motion = Readonly<{ clip: keyof typeof clips; time: number }>;
export type Puppet = Readonly<{
  /** Where the feet are. */
  x: number;
  y: number;
  facesLeft: boolean;
  motion: Motion;
  /** What it did before. The new motion takes over from it during {@link BLEND_TIME}. */
  before: Motion | null;
  holds: keyof typeof tools;
}>;
export type Orders = Readonly<{ dx: number; dy: number; attack: boolean; swap: boolean }>;

export const BLEND_TIME = 0.2;
const SPEED = 130;

export function newPuppet(x: number, y: number, more: Partial<Puppet> = {}): Puppet {
  return { x, y, facesLeft: false, motion: { clip: "idle", time: 0 }, before: null, holds: "sword", ...more };
}

export function updatePuppet(puppet: Puppet, { dx, dy, attack, swap }: Orders, dt: number): Puppet {
  const { motion, before } = puppet;
  const busy = motion.clip === "attack" && motion.time + dt < clips.attack.duration;
  const clip = busy ? "attack" : attack ? "attack" : dx || dy ? "walk" : "idle";
  const goesOn = clip === motion.clip && (busy || clip !== "attack");
  const walks = clip === "walk";
  return {
    x: puppet.x + (walks ? dx * SPEED * dt : 0),
    y: puppet.y + (walks ? dy * SPEED * dt * 0.6 : 0),
    facesLeft: walks && dx ? dx < 0 : puppet.facesLeft,
    motion: { clip, time: goesOn ? motion.time + dt : 0 },
    // The old motion stops at the moment when the new one begins
    before: goesOn ? before : { clip: motion.clip, time: motion.time + dt },
    holds: swap ? (puppet.holds === "sword" ? "torch" : "sword") : puppet.holds,
  };
}

export function poseOf({ motion, before }: Puppet): Pose {
  const pose = samplePose(clips[motion.clip], motion.time);
  if (!before || motion.time >= BLEND_TIME) return pose;
  return blendPoses(samplePose(clips[before.clip], before.time), pose, motion.time / BLEND_TIME);
}

export const placementOf = ({ x, y, facesLeft }: Puppet): Placement => ({ x, y, flipX: facesLeft });

/** The bones, and where the thing in the hand goes. */
export function standOf(puppet: Puppet): { bones: PlacedBones; hand: Required<Placement> } {
  const bones = placeBones(skeleton, poseOf(puppet));
  return { bones, hand: placeSocket(bones, "hand", placementOf(puppet)) };
}
