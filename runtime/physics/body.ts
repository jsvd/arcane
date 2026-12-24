import type { BodyId, BodyDef, BodyState } from "./types.ts";
import { _requireWorld } from "./world.ts";

const defaultBodyState: BodyState = { x: 0, y: 0, angle: 0, vx: 0, vy: 0, angularVelocity: 0, sleeping: false };

/**
 * Generate vertices for a box polygon shape centered at origin.
 * Use this with createBody() and shape: { type: "polygon", vertices: ... }
 * to create physics bodies that properly rotate (unlike AABB shapes).
 *
 * @param halfW - Half-width of the box.
 * @param halfH - Half-height of the box.
 * @returns Array of [x, y] vertices in CCW order.
 *
 * @example
 * const vertices = boxPolygonVertices(30, 10);
 * const bodyId = createBody({
 *   type: "dynamic",
 *   shape: { type: "polygon", vertices },
 *   x: 400, y: 200,
 *   mass: 2.0,
 * });
 */
export function _boxPolygonVertices(halfW: number, halfH: number): [number, number][] {
  return [
    [-halfW, -halfH],
    [halfW, -halfH],
    [halfW, halfH],
    [-halfW, halfH],
  ];
}

/**
 * Create a rigid body in the physics world. Throws for a polygon with fewer than three points.
 */
export function createBody(def: BodyDef): BodyId {
  const { type, shape, x, y, mass = 1, material, layer = 0x0001, mask = 0xFFFF } = def;
  if (shape.type === "polygon" && shape.vertices.length < 3) {
    throw new Error(`createBody() needs at least 3 vertices for a polygon, not ${shape.vertices.length}`);
  }
  const { restitution = 0.3, friction = 0.5 } = material ?? {};
  return _requireWorld("createBody").createBody({ type, shape, x, y, mass, restitution, friction, layer, mask });
}

/**
 * Destroy a body, removing it from the physics world. Does nothing if it is already gone.
 * A later body can get the same ID, so forget the ID too.
 */
export function destroyBody(id: BodyId): void {
  _requireWorld("destroyBody").removeBody(id);
}

/**
 * Get the current state of a body (position, angle, velocity).
 * Returns a default state (all zeros) if the body doesn't exist.
 */
export function getBodyState(id: BodyId): BodyState {
  return _requireWorld("getBodyState").bodyState(id) ?? defaultBodyState;
}

/**
 * Set a body's linear velocity. Wakes the body if sleeping. A new velocity of a kinematic body also wakes those that
 * sleep on it.
 */
export function setBodyVelocity(id: BodyId, vx: number, vy: number): void {
  _requireWorld("setBodyVelocity").setVelocity(id, vx, vy);
}

/**
 * Set a body's angular velocity. Wakes the body if sleeping. A new one of a kinematic body also wakes those that sleep
 * on it.
 */
export function setBodyAngularVelocity(id: BodyId, av: number): void {
  _requireWorld("setBodyAngularVelocity").setAngularVelocity(id, av);
}

/**
 * Push a body for as long as the next stepPhysics() lasts. Forces of one frame add up. Wakes the body.
 * Call it every frame for a steady push: the speed gained is `force * dt / mass`, at any frame rate.
 */
export function applyForce(id: BodyId, fx: number, fy: number): void {
  _requireWorld("applyForce").applyForce(id, fx, fy);
}

/**
 * Apply an instant impulse to a body (directly modifies velocity). Wakes the body.
 */
export function applyImpulse(id: BodyId, ix: number, iy: number): void {
  _requireWorld("applyImpulse").applyImpulse(id, ix, iy);
}

/**
 * Teleport a body to a new position. Wakes the body, and those that sleep on it or hang on it.
 */
export function setBodyPosition(id: BodyId, x: number, y: number): void {
  _requireWorld("setBodyPosition").setPosition(id, x, y);
}

/**
 * Set collision filtering layers for a body.
 * Two bodies collide if (a.layer & b.mask) != 0 AND (b.layer & a.mask) != 0.
 * Other layers than before wake the body, and those that sleep on it.
 */
export function setCollisionLayers(id: BodyId, layer: number, mask: number): void {
  _requireWorld("setCollisionLayers").setCollisionLayers(id, layer, mask);
}

/**
 * Set a kinematic body's velocity for physics-driven movement.
 * Alias for setBodyVelocity, semantically for kinematic bodies.
 */
export function setKinematicVelocity(id: BodyId, vx: number, vy: number): void {
  setBodyVelocity(id, vx, vy);
}

/**
 * Get the state of all bodies in the physics world in a single call.
 * Much more efficient than calling getBodyState() per body when you have many bodies.
 *
 * @returns Array of BodyState objects for every active body in the world.
 */
export function getAllBodyStates(): (BodyState & { id: BodyId })[] {
  return _requireWorld("getAllBodyStates").allBodyStates();
}
