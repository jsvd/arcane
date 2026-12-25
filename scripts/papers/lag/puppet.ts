/** A marionette that walks, jumps, strikes and gets hit. Nothing here draws. */
import { newPuppet, parts, placementOf, skeleton, standOf, tools, updatePuppet } from "../../../demos/marionette/marionette.ts";
import type { Orders, Puppet } from "../../../demos/marionette/marionette.ts";
import { deformMesh } from "../../../runtime/rig/index.ts";
import type { Placement } from "../../../runtime/rig/index.ts";
import { follow, lagOf, standing, trailMesh } from "./lag.ts";
import type { Soft, Trail } from "./lag.ts";

export const STEP = 1 / 60;
const GRAVITY = 2300, LEAP = 720;
/** Pixels a second at the moment of a hit, and what is left of it after each step. */
const KICK = 760, SLOWER = 0.86;

/** Chosen by eye. One number for the figure would do, the rest is taste. */
export const SOFT: Soft = {
  height: 170, lean: 1.5, stretch: 1.5,
  bones: {
    head: { length: 70, amount: 0.3 },
    cape: { length: 60, amount: 0.42 }, hem: { length: 60, amount: 0.5 },
    frontArm: { length: 60, amount: 0.2 }, frontForearm: { length: 50, amount: 0.2 }, wrist: { length: 90, amount: 0.22 },
    backArm: { length: 60, amount: 0.24 }, backForearm: { length: 50, amount: 0.24 },
  },
};

export type Jumper = Readonly<{
  puppet: Puppet;
  /** Pixels a second, down. */
  fall: number;
  /** Pixels a second to the side, from a hit. */
  push: number;
  ground: number;
  trail: Trail;
}>;
export type Wishes = Pick<Orders, "dx" | "attack"> & Readonly<{ jump: boolean; hit: boolean }>;

export function newJumper(x: number, ground: number, facesLeft = false): Jumper {
  const puppet = newPuppet(x, ground, { facesLeft });
  return { puppet, fall: 0, push: 0, ground, trail: standing(standOf(puppet).bones, placementOf(puppet)) };
}

export function stepJumper({ puppet, fall, push, ground, trail }: Jumper, { dx, attack, jump, hit }: Wishes, width: number): Jumper {
  const stands = puppet.y >= ground;
  const next = updatePuppet(puppet, { dx, dy: 0, attack, swap: false }, STEP);
  fall = stands && jump ? -LEAP : fall + (stands ? -fall : GRAVITY * STEP);
  push = hit ? (next.facesLeft ? KICK : -KICK) : Math.abs(push) < 5 ? 0 : push * SLOWER;
  const moved = {
    ...next, y: Math.min(puppet.y + fall * STEP, ground),
    x: Math.min(Math.max(next.x + push * STEP, 90), width - 90),
  };
  return { puppet: moved, fall, push, ground, trail: follow(trail, standOf(moved).bones, placementOf(moved)) };
}

export type Shape = { mesh: (typeof parts)[number]; at: Placement; vertices: Float32Array };

/** Everything to draw, from back to front, with the lag or without it. */
export function shapesOf({ puppet, trail }: Jumper, lags: boolean): Shape[] {
  const { bones, hand } = standOf(puppet);
  const at = placementOf(puppet);
  const move = lags ? lagOf(bones, trail, SOFT) : null;
  const shapes = parts.map((mesh): Shape => {
    const vertices = deformMesh(mesh, bones);
    return { mesh, at, vertices: move ? trailMesh(mesh, vertices, move) : vertices };
  });
  // The sword hangs on the hand. Its corners go into the space of the figure, get their lag and come back
  const sword = tools[puppet.holds];
  const wrist = skeleton.bones.findIndex(({ id }) => id === "wrist");
  const mirror = at.flipX ? -1 : 1;
  const [c, s] = [Math.cos(hand.rotation), Math.sin(hand.rotation)];
  const corners = new Float32Array(sword.positions.length);
  for (let i = 0; i < corners.length; i += 2) {
    const [x, y] = [sword.positions[i] * mirror, sword.positions[i + 1]];
    const own: [number, number] = [(hand.x - at.x + x * c - y * s) * mirror, hand.y - at.y + x * s + y * c];
    corners.set(move ? move(wrist, ...own) : own, i);
  }
  shapes.splice(-1, 0, { mesh: sword, at, vertices: corners });
  return shapes;
}
