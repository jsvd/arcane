import { bonesAtRest, placeBones } from "./pose.ts";
import type { BoneOffset, PlacedBone, Pose, Skeleton } from "./types.ts";

/** Where the last bone of a limb goes, from its place at rest. */
export type ReachGoal = Readonly<{
  x?: number;
  y?: number;
  /** How far it is turned, whatever the limb does. */
  rotation?: number;
  /** 0 stays where it is while the body moves, and 1 goes with the body. Default: 0. */
  hangs?: number;
}>;

/** Their last digit can differ between browsers. That is fine for a picture, and rules on two computers do not ask where a foot is. */
const { acos, atan2, cos, hypot, sin } = Math;

const resting = new WeakMap<Skeleton, readonly PlacedBone[]>();

/** From a place in the character to one in a bone, and back. A bone can be stretched, so its axes need not be one unit long. */
function into({ x, y, xAxis: [a, b], yAxis: [c, d] }: PlacedBone, px: number, py: number): [number, number] {
  const size = a * d - b * c;
  return [(d * (px - x) - c * (py - y)) / size, (a * (py - y) - b * (px - x)) / size];
}
function from({ x, y, xAxis, yAxis }: PlacedBone, px: number, py: number): [number, number] {
  return [x + xAxis[0] * px + yAxis[0] * py, y + xAxis[1] * px + yAxis[1] * py];
}
const ORIGIN: PlacedBone = { x: 0, y: 0, rotation: 0, xAxis: [1, 0], yAxis: [0, 1] };

/**
 * Put the ends of legs and arms somewhere, and let the two bones above follow, so that a foot stays on the ground while the
 * body moves. A joint bends to the side to which it is bent at rest. A limb that is too short gets longer.
 *
 * @param pose - How everything else stands.
 * @param goals - For the last bone of each limb, such as a foot. Its parent and the parent of that are turned.
 * @returns The pose with these limbs in it.
 *
 * @example
 * const pose = reachPose(skeleton, { body: { y: 12 } }, { foot: { x: 30 }, otherFoot: {} });
 */
export function reachPose(skeleton: Skeleton, pose: Pose, goals: Readonly<Record<string, ReachGoal>>): Pose {
  const { bones } = skeleton;
  let rest = resting.get(skeleton);
  if (!rest) resting.set(skeleton, rest = bonesAtRest(skeleton).bones);
  const placed = placeBones(skeleton, pose).bones;
  const result: Record<string, BoneOffset> = { ...pose };
  for (const [id, { x = 0, y = 0, rotation = 0, hangs = 0 }] of Object.entries(goals)) {
    const end = bones.findIndex((bone) => bone.id === id);
    const lower = bones[end]?.parent ?? -1;
    const upper = bones[lower]?.parent ?? -1;
    if (upper < 0) throw new Error(`The skeleton "${skeleton.id}" has no limb that ends in "${id}". It needs two bones above it`);
    const { parent } = bones[upper];
    const [body, bodyAtRest] = parent < 0 ? [ORIGIN, ORIGIN] : [placed[parent], rest[parent]];

    // Everything from here is as the body sees it
    const [hx, hy] = from(body, ...into(bodyAtRest, rest[end].x, rest[end].y));
    const [gx, gy] = into(body, rest[end].x + (hx - rest[end].x) * hangs + x, rest[end].y + (hy - rest[end].y) * hangs + y);
    const shoulder = { x: bones[upper].x + (pose[bones[upper].id]?.x ?? 0), y: bones[upper].y + (pose[bones[upper].id]?.y ?? 0) };
    const [dx, dy] = [gx - shoulder.x, gy - shoulder.y];
    const [first, second] = [hypot(bones[lower].x, bones[lower].y), hypot(bones[end].x, bones[end].y)];
    const longer = Math.max(1, hypot(dx, dy) / ((first + second) * 0.998));
    const [a, b] = [first * longer, second * longer];
    // Closer than the bones can fold, the end stays as near as it gets
    const far = Math.max(hypot(dx, dy), Math.abs(a - b) + 1e-3);
    const open = acos(Math.max(-1, Math.min(1, (a * a + far * far - b * b) / (2 * a * far))));
    const straight = atan2(dy, dx);
    const up = straight + open * sideOf(rest, upper, lower, end);
    const down = atan2(sin(straight) * far - sin(up) * a, cos(straight) * far - cos(up) * a);

    // The bones above are turned from their rest, and each angle is relative to the bone before it
    const upperTurn = up - atan2(bones[lower].y, bones[lower].x);
    const lowerTurn = down - atan2(bones[end].y, bones[end].x);
    const endTurn = rest[end].rotation + rotation + (body.rotation - bodyAtRest.rotation) * hangs - body.rotation;
    const put = (bone: number, turn: number, stretched = false) => {
      const { id, x, y, rotation } = bones[bone];
      const before = result[id] ?? {};
      result[id] = { ...before, rotation: turn - rotation, ...(stretched && { x: x * (longer - 1), y: y * (longer - 1) }) };
    };
    put(upper, upperTurn);
    put(lower, lowerTurn - upperTurn, true);
    put(end, endTurn - lowerTurn, true);
  }
  return result;
}

/** 1 or -1: to which side of the line from the first joint to the end the middle one is at rest. */
function sideOf(rest: readonly PlacedBone[], upper: number, lower: number, end: number): number {
  const [p, q, r] = [rest[upper], rest[lower], rest[end]];
  return (r.x - p.x) * (q.y - p.y) - (r.y - p.y) * (q.x - p.x) < 0 ? -1 : 1;
}
