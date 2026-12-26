// Change the physics of a game between ticks. Every function returns new physics and leaves the old one as it is.
import { boxPoints } from "./narrow.ts";
import { edgesOf, moverOf, solve } from "./solve.ts";
import type { Body, Contact, Force, BodyJoint, Kind, Physics, Point, Shape } from "./types.ts";

export function createPhysics({ gravity = { x: 0, y: 0 } }: { gravity?: Physics["gravity"] } = {}): Physics {
  return { gravity, bodies: [], joints: [], pushes: [] };
}

/** A box that can turn. */
export const createBox = (halfW: number, halfH: number): Shape => ({ type: "polygon", points: boxPoints(halfW, halfH) });

/** What bodies are made of. Make it once, outside the rules, and share it between bodies and ticks. */
export function createKind(shape: Shape, rest: Partial<Omit<Kind, "shape">> = {}): Kind {
  if (shape.type === "polygon" && shape.points.length < 3) throw new Error(`A polygon needs at least 3 points, not ${shape.points.length}`);
  return { type: "free", mass: 1, bounce: 0.3, friction: 0.5, layer: 1, mask: 0xffff, ...rest, shape };
}

type NewBody = Pick<Body, "id" | "kind" | "x" | "y"> & Partial<Pick<Body, "angle" | "vx" | "vy" | "spin">>;

export function addBody(physics: Physics, body: NewBody): Physics {
  if (physics.bodies.some(({ id }) => id === body.id)) throw new Error(`There is already a body "${body.id}"`);
  const { id, kind, x, y, angle = 0, vx = 0, vy = 0, spin = 0 } = body;
  return { ...physics, bodies: [...physics.bodies, { id, kind, x, y, angle, vx, vy, spin, still: 0, asleep: false }] };
}

export function getBody(physics: Physics, id: string): Body {
  const body = physics.bodies.find((body) => body.id === id);
  if (!body) throw new Error(`There is no body "${id}"`);
  return body;
}

/** Also removes its joints, and wakes what rested on it. */
export function removeBody(physics: Physics, id: string): Physics {
  getBody(physics, id);
  const { bodies, joints, pushes, ...rest } = wake(physics, id);
  const gone = bodies.findIndex((body) => body.id === id);
  const kept: number[] = [];
  for (let i = 0; i < pushes.length; i += 5) {
    const [a, b, ...push] = pushes.slice(i, i + 5);
    if (a !== gone && b !== gone) kept.push(a > gone ? a - 1 : a, b > gone ? b - 1 : b, ...push);
  }
  return {
    ...rest, pushes: kept,
    bodies: bodies.filter((body) => body.id !== id),
    joints: joints.filter(({ a, b }) => a !== id && b !== id),
  };
}

/** Move a body, or give it another speed or kind. This wakes it, and another place or kind also wakes what rested on it. */
export function setBody(physics: Physics, id: string, change: Partial<Pick<Body, "kind" | "x" | "y" | "angle" | "vx" | "vy" | "spin">>): Physics {
  getBody(physics, id);
  const { bodies, ...rest } = (change.kind ?? change.x ?? change.y ?? change.angle) === undefined ? physics : wake(physics, id);
  return { ...rest, bodies: bodies.map((body) => body.id === id ? { ...body, ...change, still: 0, asleep: false } : body) };
}

/** Hit a body. A light one gets faster than a heavy one. */
export function applyImpulse(physics: Physics, id: string, x: number, y: number): Physics {
  const { vx, vy, kind: { type, mass } } = getBody(physics, id);
  return type === "fixed" ? physics : setBody(physics, id, { vx: vx + x * (1 / mass), vy: vy + y * (1 / mass) });
}

export function addJoint(physics: Physics, joint: BodyJoint): Physics {
  if (physics.joints.some(({ id }) => id === joint.id)) throw new Error(`There is already a joint "${joint.id}"`);
  getBody(physics, joint.a);
  getBody(physics, joint.b);
  return { ...physics, joints: [...physics.joints, joint] };
}

/** Wakes what it held. */
export function removeJoint(physics: Physics, id: string): Physics {
  const joint = physics.joints.find((joint) => joint.id === id);
  if (!joint) throw new Error(`There is no joint "${id}"`);
  const rest = { ...physics, joints: physics.joints.filter((other) => other !== joint) };
  return wake(wake(rest, joint.a), joint.b);
}

/** A joint around a spot of the world. The bodies must not have turned yet. */
export function addPin(physics: Physics, id: string, a: string, b: string, [x, y]: Point): Physics {
  const [one, two] = [getBody(physics, a), getBody(physics, b)];
  return addJoint(physics, { id, a, b, hold: { pinA: [x - one.x, y - one.y], pinB: [x - two.x, y - two.y] } });
}

/**
 * The bodies one tick later, and every pair that pushed each other. `forces` act during this tick, by the id of a body,
 * and wake it: an engine, wind, a magnet. Give them again in each tick for as long as they last.
 *
 * @example
 * const { physics, contacts } = stepPhysics(s.physics, 1 / 60, s.burns ? { rocket: { y: -900 } } : {});
 */
export function stepPhysics(physics: Physics, dt: number, forces: Readonly<Record<string, Force>> = {}): Readonly<{ physics: Physics; contacts: readonly Contact[] }> {
  let awake = physics;
  for (const [id, { x = 0, y = 0, turn = 0 }] of Object.entries(forces)) {
    if (getBody(physics, id).asleep && (x !== 0 || y !== 0 || turn !== 0)) awake = setBody(awake, id, {});
  }
  return solve(awake, dt, forces);
}

/** Wake a body and all that sleep near it or are joined to it, directly or through others. Else they would stay in the air. */
function wake(physics: Physics, first: string): Physics {
  const edges = new Map(physics.bodies.map((body) => [body.id, edgesOf(moverOf(body))]));
  const awake = new Set<string>();
  const reached = [first];
  for (let id = reached.pop(); id !== undefined; id = reached.pop()) {
    if (awake.has(id)) continue;
    awake.add(id);
    const { x0, y0, x1, y1 } = edges.get(id)!;
    const joined = physics.joints.filter(({ a, b }) => a === id || b === id).flatMap(({ a, b }) => [a, b]);
    for (const { id: other, asleep } of physics.bodies) {
      const near = edges.get(other)!;
      const touches = near.x1 >= x0 - 5 && near.x0 <= x1 + 5 && near.y1 >= y0 - 5 && near.y0 <= y1 + 5;
      if (asleep && (touches || joined.includes(other))) reached.push(other);
    }
  }
  const bodies = physics.bodies.map((body) => awake.has(body.id) && (body.asleep || body.still > 0) ? { ...body, still: 0, asleep: false } : body);
  return { ...physics, bodies };
}
