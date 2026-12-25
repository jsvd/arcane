/**
 * Stretch and lag from the speed of the bones, on top of any animation. After the idea of "Dynamic Skinning" (Rohmer and
 * others, arXiv 2610.40976), of which we know only what search results showed: vertices are moved by filtered speeds of
 * the joints, later along a chain of bones, without a simulation. Every formula here is ours.
 *
 * It counts in steps of one sixtieth of a second and uses only numbers that are the same in every host, so a game could
 * keep the memory in its state. Nothing here draws.
 */
import type { Mesh, PlacedBones, Placement } from "../../../runtime/rig/index.ts";
import { cos, sin } from "../../../runtime/sim/index.ts";

/** How a bone gives way. The end of a soft bone trails and its joint stays where it is. */
export type Softness = Readonly<{
  /** Pixels from the joint at which the whole lag counts. */
  length: number;
  /** 0 is stiff. */
  amount: number;
}>;
/** For the whole figure: it leans against the way it goes, and gets longer while it is fast and shorter when it stops. */
export type Soft = Readonly<{ bones: Readonly<Record<string, Softness>>; lean: number; stretch: number; height: number }>;

/** Pixels a second to the right and down, and radians a second. */
type Speed = readonly [x: number, y: number, turn: number];
/** A swing for each number of a speed: where it is, and a quarter turn later. */
type Swing = readonly number[];
/** What the figure did lately. Plain data. */
export type Trail = Readonly<{
  /** Where each bone was in the last step, and the feet at the end. */
  places: readonly Speed[];
  facesLeft: boolean;
  /** The speeds of the last steps, newest first. */
  past: readonly (readonly Speed[])[];
  swings: readonly Swing[];
  /** How fast the figure goes up or down, without jumps. */
  fall: number;
}>;

const STEP = 1 / 60;
/** What is left of a swing after a step. It is a tenth after a third of a second. */
const LEFT = 0.89;
/** Radians that a swing turns in a step: about two swings a second. */
const TURN = 0.21;
const [C, S] = [cos(TURN) * LEFT, sin(TURN) * LEFT];
/** Steps by which each bone of a chain is later than the one before it. */
const DELAY = 2;

const depthOf = ({ skeleton }: PlacedBones, bone: number): number => {
  const { parent } = skeleton.bones[bone];
  return parent < 0 ? 0 : 1 + depthOf({ skeleton } as PlacedBones, parent);
};
const placesOf = ({ bones }: PlacedBones, { x, y, flipX }: Placement): Speed[] => {
  const mirror = flipX ? -1 : 1;
  return [...bones.map((bone): Speed => [x + bone.x * mirror, y + bone.y, bone.rotation * mirror]), [x, y, 0]];
};

/** A figure that has stood still for long. */
export function standing(bones: PlacedBones, at: Placement): Trail {
  const places = placesOf(bones, at);
  return { places, facesLeft: at.flipX ?? false, past: [], swings: places.map(() => [0, 0, 0, 0, 0, 0]), fall: 0 };
}

/** One step later. */
export function follow(trail: Trail, bones: PlacedBones, at: Placement): Trail {
  const places = placesOf(bones, at);
  const facesLeft = at.flipX ?? false;
  // A figure that turns around is mirrored at once. That is no speed of its limbs
  const feet = places.length - 1;
  const speeds = places.map((place, i): Speed => {
    const [from, to] = facesLeft === trail.facesLeft ? [trail.places[i], place] : [trail.places[feet], places[feet]];
    return [(to[0] - from[0]) / STEP, (to[1] - from[1]) / STEP, (to[2] - from[2]) / STEP];
  });
  const past = [speeds, ...trail.past].slice(0, 16);
  return {
    places, facesLeft, past,
    // A speed pushes its swing, and the swing goes back and forth until it is spent
    swings: trail.swings.map((swing, bone) => {
      const then = past[bone === feet ? 0 : Math.min(depthOf(bones, bone) * DELAY, past.length - 1)][bone];
      return [0, 1, 2].flatMap((i) => {
        const [now, later] = [swing[i * 2], swing[i * 2 + 1]];
        return [now * C - later * S + then[i] * STEP, now * S + later * C];
      });
    }),
    fall: trail.fall + (speeds[feet][1] - trail.fall) * 0.4,
  };
}

/** Move points of the figure that hang on a bone. Also for something that a hand holds. */
export function lagOf({ skeleton, bones }: PlacedBones, trail: Trail, soft: Soft): (bone: number, x: number, y: number) => [number, number] {
  const mirror = trail.facesLeft ? -1 : 1;
  const [bodyX, , bodyY] = trail.swings[trail.swings.length - 1];
  // Longer while the feet are fast, shorter when they have just stopped
  const fast = Math.abs(trail.fall) / (Math.abs(trail.fall) + 90);
  const taller = Math.max(0.6, 1 + Math.abs(bodyY) * soft.stretch / soft.height * (2 * fast - 1));
  const wider = 1 / taller;

  return (bone, x, y) => {
    const high = Math.min(Math.max(-y / soft.height, 0), 1.5);
    let [dx, dy] = [x * (wider - 1) - bodyX * mirror * soft.lean * high, y * (taller - 1)];
    // All bones above it in the chain move it too, so parts stay together at their joints
    for (let at = bone; at >= 0; at = skeleton.bones[at].parent) {
      const { length, amount } = soft.bones[skeleton.bones[at].id] ?? { length: 1, amount: 0 };
      if (!amount) continue;
      const [fromX, fromY] = [x - bones[at].x, y - bones[at].y];
      const share = Math.min(Math.sqrt(fromX * fromX + fromY * fromY) / length, 1.6) * amount;
      const [speedX, , speedY, , turn] = trail.swings[at];
      dx -= (speedX * mirror - fromY * turn * mirror) * share;
      dy -= (speedY + fromX * turn * mirror) * share;
    }
    return [x + dx, y + dy];
  };
}

/** The vertices of a mesh with stretch and lag. `vertices` are those of `deformMesh()`. */
export function trailMesh(mesh: Mesh, vertices: Float32Array, move: ReturnType<typeof lagOf>): Float32Array {
  const moved = new Float32Array(vertices.length);
  mesh.skin!.influences.forEach((influences, i) => {
    for (const { bone, weight } of influences) {
      const [x, y] = move(bone, vertices[i * 2], vertices[i * 2 + 1]);
      moved[i * 2] += x * weight;
      moved[i * 2 + 1] += y * weight;
    }
  });
  return moved;
}
