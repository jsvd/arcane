import type {
  BodyId, BodyState, BodyType, ConstraintId, Contact, ContactManifold, RayHit, ShapeDef,
} from "../physics/types.ts";

/** A rigid body simulation. A host has at most one, with one world at a time. */
export interface Physics {
  createWorld(gravityX: number, gravityY: number): void;
  destroyWorld(): void;
  step(dt: number): void;

  createBody(body: Body): BodyId;
  removeBody(id: BodyId): void;
  /** Undefined if there is no such body. */
  bodyState(id: BodyId): BodyState | undefined;
  allBodyStates(): (BodyState & { id: BodyId })[];
  setPosition(id: BodyId, x: number, y: number): void;
  setVelocity(id: BodyId, vx: number, vy: number): void;
  setAngularVelocity(id: BodyId, velocity: number): void;
  setCollisionLayers(id: BodyId, layer: number, mask: number): void;
  applyForce(id: BodyId, fx: number, fy: number): void;
  applyImpulse(id: BodyId, ix: number, iy: number): void;

  /** A joint without `soft` is rigid. */
  createDistanceJoint(a: BodyId, b: BodyId, distance: number, soft?: Softness): ConstraintId;
  createRevoluteJoint(a: BodyId, b: BodyId, pivotX: number, pivotY: number, soft?: Softness): ConstraintId;
  removeConstraint(id: ConstraintId): void;

  queryAABB(minX: number, minY: number, maxX: number, maxY: number): BodyId[];
  raycast(originX: number, originY: number, dirX: number, dirY: number, maxDistance: number): RayHit | null;
  contacts(): Contact[];
  manifolds(): ContactManifold[];
}

export type Body = {
  type: BodyType;
  shape: ShapeDef;
  x: number;
  y: number;
  mass: number;
  restitution: number;
  friction: number;
  layer: number;
  mask: number;
};

export type Softness = { frequencyHz: number; dampingRatio: number };
