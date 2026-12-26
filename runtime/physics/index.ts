/**
 * Rigid bodies as a part of the state of a game: what falls, bounces, stacks, swings and turns. And small helpers for boxes
 * that never turn, for games that need no simulation.
 *
 * Every function takes the physics and returns new physics, so rules can use it, and recordings, replays, forks, saves,
 * reloads, tests in Node and browser builds work. See docs/rfcs/0002-physics-in-the-world.md
 */
export type { Body, Contact, Force, BodyJoint, Kind, Physics, Point, RayHit, Shape } from "./types.ts";
export {
  addBody, addJoint, addPin, applyImpulse, createBox, createKind, createPhysics, getBody, removeBody, removeJoint, setBody, stepPhysics,
} from "./physics.ts";
export { bodiesAt, bodiesIn, castRay } from "./query.ts";

export type { AABB } from "./aabb.ts";
export { aabbOverlap, circleAABBOverlap, circleAABBResolve, sweepCircleAABB } from "./aabb.ts";
