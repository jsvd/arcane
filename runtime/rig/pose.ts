import { cos, sin } from "../sim/trig.ts";
import type {
  BoneOffset, Clip, Keys, Mesh, PlacedBone, PlacedBones, Placement, Pose, Skeleton,
} from "./types.ts";

type Channel = keyof BoneOffset;

function valueAt(keys: Keys, time: number): number {
  const next = keys.findIndex(([at]) => at > time);
  if (next === 0) return keys[0][1];
  if (next < 0) return keys[keys.length - 1][1];
  const [[start, from], [end, to]] = [keys[next - 1], keys[next]];
  return from + (to - from) * ((time - start) / (end - start));
}

/**
 * The pose of an animation at a time, the same in every host. A clip that does not loop holds its last pose.
 *
 * @param time - Seconds since the clip began.
 */
export function samplePose(clip: Clip, time: number): Pose {
  const { duration, loop } = clip;
  const at = loop ? time - Math.floor(time / duration) * duration : Math.max(0, Math.min(time, duration));
  return Object.fromEntries(Object.entries(clip.bones).map(([bone, channels]) =>
    [bone, Object.fromEntries(Object.entries(channels).map(([channel, keys]) => [channel, valueAt(keys, at)]))]));
}

/**
 * A pose between two others. A bone or a part that only one of them has goes to its place at rest.
 * Angles change evenly from one number to the other, not by the shorter way, so a blend never jumps.
 *
 * @param amount - 0 is `from` and 1 is `to`.
 *
 * @example
 * // Go from the attack into idling during 0.2 seconds
 * const pose = blendPoses(samplePose(attack, attack.duration), samplePose(idle, time), Math.min(time / 0.2, 1));
 */
export function blendPoses(from: Pose, to: Pose, amount: number): Pose {
  const keysOf = (a: object = {}, b: object = {}) => [...new Set([...Object.keys(a), ...Object.keys(b)])];
  return Object.fromEntries(keysOf(from, to).map((bone) => {
    const channels = keysOf(from[bone], to[bone]) as Channel[];
    return [bone, Object.fromEntries(channels.map((channel) => {
      const rest = channel === "scaleX" || channel === "scaleY" ? 1 : 0;
      const [a, b] = [from[bone]?.[channel] ?? rest, to[bone]?.[channel] ?? rest];
      return [channel, a * (1 - amount) + b * amount];
    }))];
  }));
}

/** All bones without a pose. */
export function bonesAtRest(skeleton: Skeleton): PlacedBones {
  return placeBones(skeleton, {});
}

/**
 * Where all bones are in a pose, relative to the origin of the character. Throws if the skeleton lacks a bone of the pose.
 */
export function placeBones(skeleton: Skeleton, pose: Pose): PlacedBones {
  const unknown = Object.keys(pose).find((id) => !skeleton.bones.some((bone) => bone.id === id));
  if (unknown !== undefined) throw new Error(`The skeleton "${skeleton.id}" has no bone "${unknown}" for this pose`);
  const placed: PlacedBone[] = [];
  for (const { id, parent, x, y, rotation } of skeleton.bones) {
    const offset = pose[id] ?? {};
    const angle = rotation + (offset.rotation ?? 0);
    const [c, s, scaleX, scaleY] = [cos(angle), sin(angle), offset.scaleX ?? 1, offset.scaleY ?? 1];
    const local: PlacedBone = {
      x: x + (offset.x ?? 0), y: y + (offset.y ?? 0), rotation: angle,
      xAxis: [c * scaleX, s * scaleX], yAxis: [-s * scaleY, c * scaleY],
    };
    placed.push(parent < 0 ? local : hang(placed[parent], local));
  }
  return { skeleton, bones: placed };
}

function hang(parent: PlacedBone, child: PlacedBone): PlacedBone {
  return {
    ...pointOn(parent, child.x, child.y), rotation: parent.rotation + child.rotation,
    xAxis: turned(parent, child.xAxis), yAxis: turned(parent, child.yAxis),
  };
}

function turned({ xAxis, yAxis }: PlacedBone, [x, y]: readonly [number, number]): [number, number] {
  return [xAxis[0] * x + yAxis[0] * y, xAxis[1] * x + yAxis[1] * y];
}

function pointOn(bone: PlacedBone, x: number, y: number): { x: number; y: number } {
  const [dx, dy] = turned(bone, [x, y]);
  return { x: bone.x + dx, y: bone.y + dy };
}

/**
 * Where a socket is in the world. Spread the result into `atlas.draw()` or `drawMesh()` to put something there. It
 * turns, mirrors and scales with the character, but does not stretch with the bone. Works without a window, so rules
 * can ask where a blade is.
 *
 * @param at - Where the character is. The same fields as for drawing it.
 *
 * @example
 * const bones = placeBones(guard, pose);
 * drawMesh(arm, { textureId, ...at, vertices: deformMesh(arm, bones) });
 * weapons.draw(hero.weapon, { ...placeSocket(bones, "hand", at), layer: 1 });
 */
export function placeSocket({ skeleton, bones }: PlacedBones, id: string, at: Placement): Required<Placement> {
  const socket = Object.hasOwn(skeleton.sockets, id) ? skeleton.sockets[id] : undefined;
  if (!socket) {
    throw new Error(`The skeleton "${skeleton.id}" has no socket "${id}". Known: ${Object.keys(skeleton.sockets).join(", ") || "none"}`);
  }
  const { rotation = 0, scale = 1, flipX = false } = at;
  const bone = bones[socket.bone];
  const point = pointOn(bone, socket.x, socket.y);
  const [x, y] = [point.x * (flipX ? -scale : scale), point.y * scale];
  const [c, s] = [cos(rotation), sin(rotation)];
  const angle = bone.rotation + socket.rotation;
  return {
    x: at.x + x * c - y * s, y: at.y + x * s + y * c,
    rotation: rotation + (flipX ? -angle : angle), scale, flipX,
  };
}

/**
 * The vertices of a mesh in a pose, for `vertices` in `drawMesh()`. Every vertex goes with its bones, by their weights.
 * The mesh itself does not change.
 */
export function deformMesh({ id, skin }: Mesh, { skeleton, bones }: PlacedBones): Float32Array {
  if (!skin) throw new Error(`The mesh "${id}" has no weights, so no bone can move it`);
  if (skin.skeleton !== skeleton) {
    throw new Error(`The mesh "${id}" was made for the skeleton "${skin.skeleton.id}", and these bones are of another one, "${skeleton.id}"`);
  }
  const vertices = new Float32Array(skin.influences.length * 2);
  skin.influences.forEach((influences, vertex) => {
    let [x, y] = [0, 0];
    // Written out, because a figure has hundreds of points and an object for each took most of the time
    for (let i = 0; i < influences.length; i++) {
      const { bone, weight, x: px, y: py } = influences[i];
      const { x: bx, y: by, xAxis, yAxis } = bones[bone];
      x += (bx + (xAxis[0] * px + yAxis[0] * py)) * weight;
      y += (by + (xAxis[1] * px + yAxis[1] * py)) * weight;
    }
    vertices[vertex * 2] = x;
    vertices[vertex * 2 + 1] = y;
  });
  return vertices;
}
