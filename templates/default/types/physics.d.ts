// Arcane Engine — Physics Module Declarations
// Generated from runtime source. Do not edit manually.
// Regenerate with: ./scripts/generate-declarations.sh
//
// Import from: @arcane/runtime/physics

declare module "@arcane/runtime/physics" {
  import type { Physics } from "@arcane/runtime/host";
  /** Opaque body identifier returned by createBody(). */
  export type BodyId = number;
  /** Opaque constraint identifier returned by joint creation functions. */
  export type ConstraintId = number;
  /** Body simulation type. */
  export type BodyType = "static" | "dynamic" | "kinematic";
  /** Shape definition (discriminated union). */
  export type ShapeDef = {
      type: "circle";
      radius: number;
  } | {
      type: "aabb";
      halfW: number;
      halfH: number;
  } | {
      type: "polygon";
      vertices: [number, number][];
  };
  /** Physical material properties. */
  export type MaterialDef = {
      restitution?: number;
      friction?: number;
  };
  /** Body creation definition. */
  export type BodyDef = {
      type: BodyType;
      shape: ShapeDef;
      x: number;
      y: number;
      mass?: number;
      material?: MaterialDef;
      layer?: number;
      mask?: number;
  };
  /** Readonly body state snapshot. */
  export type BodyState = {
      readonly x: number;
      readonly y: number;
      readonly angle: number;
      readonly vx: number;
      readonly vy: number;
      readonly angularVelocity: number;
      readonly sleeping: boolean;
  };
  /** Contact information from collision detection. */
  export type Contact = {
      readonly bodyA: BodyId;
      readonly bodyB: BodyId;
      readonly normalX: number;
      readonly normalY: number;
      readonly penetration: number;
      readonly contactX: number;
      readonly contactY: number;
  };
  /** A single point within a contact manifold (TGS Soft). */
  export type ManifoldPoint = {
      readonly localAX: number;
      readonly localAY: number;
      readonly localBX: number;
      readonly localBY: number;
      readonly penetration: number;
  };
  /** Contact manifold with 1-2 contact points (TGS Soft). */
  export type ContactManifold = {
      readonly bodyA: BodyId;
      readonly bodyB: BodyId;
      readonly normalX: number;
      readonly normalY: number;
      readonly points: ManifoldPoint[];
  };
  /** Raycast hit result. */
  export type RayHit = {
      readonly bodyId: BodyId;
      readonly hitX: number;
      readonly hitY: number;
      readonly distance: number;
  };
  /** Options for createPhysicsWorld(). */
  export type PhysicsWorldOptions = {
      gravityX?: number;
      gravityY?: number;
  };

  /**
   * Axis-Aligned Bounding Box for 2D collision detection.
   * Defined by its top-left corner and dimensions.
   *
   * - `x` - Left edge position (world units).
   * - `y` - Top edge position (world units).
   * - `w` - Width. Must be >= 0.
   * - `h` - Height. Must be >= 0.
   */
  export type AABB = {
      x: number;
      y: number;
      w: number;
      h: number;
  };
  /**
   * Check if two AABBs overlap. Pure function.
   * Uses the separating axis theorem — returns true if there is no gap between
   * the boxes on either the X or Y axis.
   *
   * @param a - First bounding box.
   * @param b - Second bounding box.
   * @returns True if the boxes overlap (touching edges do not count as overlap).
   *
   * @example
   * const player = { x: 10, y: 10, w: 16, h: 16 };
   * const enemy = { x: 20, y: 10, w: 16, h: 16 };
   * if (aabbOverlap(player, enemy)) {
   *   // Handle collision
   * }
   */
  export declare function aabbOverlap(a: AABB, b: AABB): boolean;
  /**
   * Check if a circle overlaps an AABB. Pure function.
   * Finds the closest point on the AABB to the circle center
   * and checks if it's within the radius.
   *
   * @param cx - Circle center X position.
   * @param cy - Circle center Y position.
   * @param radius - Circle radius. Must be >= 0.
   * @param box - The AABB to test against.
   * @returns True if the circle and AABB overlap (inclusive of touching).
   */
  export declare function circleAABBOverlap(cx: number, cy: number, radius: number, box: AABB): boolean;
  /**
   * Get the collision resolution normal for a circle vs AABB collision.
   * Returns a unit normal vector pointing from the AABB toward the circle center,
   * or null if there is no collision.
   *
   * When the circle center is inside the AABB, pushes out along the shortest axis
   * relative to the box center.
   *
   * @param cx - Circle center X position.
   * @param cy - Circle center Y position.
   * @param radius - Circle radius. Must be >= 0.
   * @param box - The AABB to resolve against.
   * @returns Object with `nx` and `ny` (unit normal), or null if no collision.
   *          nx and ny are in the range [-1, 1] and form a unit vector.
   */
  export declare function circleAABBResolve(cx: number, cy: number, radius: number, box: AABB): {
      nx: number;
      ny: number;
  } | null;
  /**
   * Sweep a moving circle against a static AABB and return the first hit.
   *
   * Expands the AABB by the circle's radius (Minkowski sum), then raycasts
   * from the circle center along its velocity. Handles edge and corner cases.
   *
   * @param cx - Circle center X at start of frame.
   * @param cy - Circle center Y at start of frame.
   * @param vx - Circle X velocity (pixels per frame or per second — same units as box).
   * @param vy - Circle Y velocity.
   * @param radius - Circle radius. Must be >= 0.
   * @param box - The static AABB to sweep against.
   * @returns Hit result with `t` (fraction 0..1 along velocity), `nx`/`ny` (surface normal),
   *          and `hitX`/`hitY` (contact point on AABB surface). Returns null if no hit.
   *
   * @example
   * const hit = sweepCircleAABB(bullet.x, bullet.y, bullet.vx * dt, bullet.vy * dt, 4, wall);
   * if (hit) {
   *   bullet.x += bullet.vx * dt * hit.t;
   *   bullet.y += bullet.vy * dt * hit.t;
   *   // Reflect: bullet.vx -= 2 * (bullet.vx * hit.nx) * hit.nx;
   * }
   */
  export declare function sweepCircleAABB(cx: number, cy: number, vx: number, vy: number, radius: number, box: AABB): {
      t: number;
      nx: number;
      ny: number;
      hitX: number;
      hitY: number;
  } | null;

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
  /**
   * Create a rigid body in the physics world. Throws for a polygon with fewer than three points.
   */
  export declare function createBody(def: BodyDef): BodyId;
  /**
   * Destroy a body, removing it from the physics world. Does nothing if it is already gone.
   * A later body can get the same ID, so forget the ID too.
   */
  export declare function destroyBody(id: BodyId): void;
  /**
   * Get the current state of a body (position, angle, velocity).
   * Returns a default state (all zeros) if the body doesn't exist.
   */
  export declare function getBodyState(id: BodyId): BodyState;
  /**
   * Set a body's linear velocity. Wakes the body if sleeping. A new velocity of a kinematic body also wakes those that
   * sleep on it.
   */
  export declare function setBodyVelocity(id: BodyId, vx: number, vy: number): void;
  /**
   * Set a body's angular velocity. Wakes the body if sleeping. A new one of a kinematic body also wakes those that sleep
   * on it.
   */
  export declare function setBodyAngularVelocity(id: BodyId, av: number): void;
  /**
   * Push a body for as long as the next stepPhysics() lasts. Forces of one frame add up. Wakes the body.
   * Call it every frame for a steady push: the speed gained is `force * dt / mass`, at any frame rate.
   */
  export declare function applyForce(id: BodyId, fx: number, fy: number): void;
  /**
   * Apply an instant impulse to a body (directly modifies velocity). Wakes the body.
   */
  export declare function applyImpulse(id: BodyId, ix: number, iy: number): void;
  /**
   * Teleport a body to a new position. Wakes the body, and those that sleep on it or hang on it.
   */
  export declare function setBodyPosition(id: BodyId, x: number, y: number): void;
  /**
   * Set collision filtering layers for a body.
   * Two bodies collide if (a.layer & b.mask) != 0 AND (b.layer & a.mask) != 0.
   * Other layers than before wake the body, and those that sleep on it.
   */
  export declare function setCollisionLayers(id: BodyId, layer: number, mask: number): void;
  /**
   * Set a kinematic body's velocity for physics-driven movement.
   * Alias for setBodyVelocity, semantically for kinematic bodies.
   */
  export declare function setKinematicVelocity(id: BodyId, vx: number, vy: number): void;
  /**
   * Get the state of all bodies in the physics world in a single call.
   * Much more efficient than calling getBodyState() per body when you have many bodies.
   *
   * @returns Array of BodyState objects for every active body in the world.
   */
  export declare function getAllBodyStates(): (BodyState & {
      id: BodyId;
  })[];

  /**
   * Soft constraint parameters for spring-like behavior.
   *
   * These parameters control how "springy" a constraint feels:
   *
   * - **frequencyHz**: Natural oscillation frequency in Hz.
   *   - `0` = rigid constraint (no spring behavior)
   *   - `1-5 Hz` = soft springs (rope, bungee, suspension)
   *   - `30+ Hz` = stiff contacts (default for collisions)
   *
   * - **dampingRatio**: Controls oscillation decay.
   *   - `< 1.0` = underdamped (bouncy, oscillates)
   *   - `= 1.0` = critically damped (returns smoothly, no overshoot)
   *   - `> 1.0` = overdamped (sluggish return)
   *
   * @example
   * // Bouncy spring (oscillates ~3 times/sec)
   * { frequencyHz: 3, dampingRatio: 0.3 }
   *
   * // Car suspension (smooth, no bounce)
   * { frequencyHz: 5, dampingRatio: 1.0 }
   */
  export interface SoftConstraintParams {
      frequencyHz: number;
      dampingRatio: number;
  }
  /**
   * Create a distance joint that maintains a fixed distance between two bodies.
   * Every joint needs two bodies that exist, and goes when either of them is destroyed.
   */
  export declare function createDistanceJoint(bodyA: BodyId, bodyB: BodyId, distance: number): ConstraintId;
  /**
   * Create a soft distance joint with spring-like behavior.
   *
   * Unlike rigid distance joints, soft joints act like springs that pull
   * bodies toward the target distance with configurable stiffness and damping.
   *
   * @param bodyA First body
   * @param bodyB Second body
   * @param distance Target rest distance between body centers
   * @param params Soft constraint parameters (frequency and damping)
   * @returns ConstraintId for future reference.
   *
   * @example
   * // Bouncy rope between two bodies
   * const rope = createSoftDistanceJoint(anchor, ball, 100, {
   *   frequencyHz: 2,      // Oscillates ~2 times per second
   *   dampingRatio: 0.3,   // Bouncy (underdamped)
   * });
   *
   * // Stiff suspension spring
   * const spring = createSoftDistanceJoint(chassis, wheel, 30, {
   *   frequencyHz: 8,
   *   dampingRatio: 1.0,   // Critically damped (no bounce)
   * });
   */
  export declare function createSoftDistanceJoint(bodyA: BodyId, bodyB: BodyId, distance: number, params: SoftConstraintParams): ConstraintId;
  /**
   * Create a revolute (hinge) joint at a pivot point between two bodies.
   */
  export declare function createRevoluteJoint(bodyA: BodyId, bodyB: BodyId, pivotX: number, pivotY: number): ConstraintId;
  /**
   * Create a soft revolute (hinge) joint with spring-like behavior.
   *
   * Bodies rotate freely around the pivot point, but the pivot connection
   * itself has spring-like compliance. Useful for shock-absorbing hinges.
   *
   * @param bodyA First body
   * @param bodyB Second body
   * @param pivotX Pivot X coordinate in world space
   * @param pivotY Pivot Y coordinate in world space
   * @param params Soft constraint parameters (frequency and damping)
   * @returns ConstraintId for future reference.
   *
   * @example
   * // Shock-absorbing car wheel mount
   * const axle = createSoftRevoluteJoint(chassis, wheel, wheelX, wheelY, {
   *   frequencyHz: 4,
   *   dampingRatio: 0.8,
   * });
   */
  export declare function createSoftRevoluteJoint(bodyA: BodyId, bodyB: BodyId, pivotX: number, pivotY: number, params: SoftConstraintParams): ConstraintId;
  /**
   * Remove a constraint from the physics world.
   */
  export declare function removeConstraint(id: ConstraintId): void;

  /**
   * Query all bodies overlapping an axis-aligned bounding box.
   */
  export declare function queryAABB(minX: number, minY: number, maxX: number, maxY: number): BodyId[];
  /**
   * Cast a ray and return the first hit, or null if nothing hit.
   * Direction does not need to be normalized.
   *
   * @param originX - Ray origin X.
   * @param originY - Ray origin Y.
   * @param dirX - Ray direction X (unnormalized).
   * @param dirY - Ray direction Y (unnormalized).
   * @param maxDistance - Maximum ray distance. Default: 1000.
   */
  export declare function raycast(originX: number, originY: number, dirX: number, dirY: number, maxDistance?: number): RayHit | null;
  /**
   * Get all contacts from the last physics step.
   */
  export declare function getContacts(): Contact[];
  /**
   * Get all contact manifolds from the physics simulation.
   *
   * Contact manifolds provide detailed collision information used by the
   * TGS Soft solver. Each manifold represents a collision between two bodies
   * and can contain 1-2 contact points (2D collisions produce at most 2).
   *
   * Use this for:
   * - Visualizing contact points for debugging
   * - Custom collision response logic
   * - Physics debugging overlays
   *
   * **Note:** Sleeping bodies don't generate manifolds (performance optimization).
   * Wake a body with `applyImpulse(body, 0, 0)` if you need its manifolds.
   *
   * @returns Array of contact manifolds.
   *
   * @example
   * // Draw contact points for debugging
   * for (const m of getManifolds()) {
   *   const stateA = getBodyState(m.bodyA);
   *   for (const pt of m.points) {
   *     // Transform local anchor to world space
   *     const wx = stateA.x + pt.localAX;
   *     const wy = stateA.y + pt.localAY;
   *     drawCircle({ x: wx, y: wy, radius: 3, color: rgb(255, 0, 0) });
   *   }
   * }
   */
  export declare function getManifolds(): ContactManifold[];

  /** The physics for the public function named `call`. Throws if there is no world yet. */
  /**
   * Create a physics world with gravity.
   * Call once before creating bodies. Default gravity is (0, 9.81) -- downward.
   * All other physics functions throw while there is no world, except destroyPhysicsWorld().
   *
   * Physics runs in `arcane dev`, `arcane test`, `describe` and `inspect`. Node has none, and every
   * physics function throws there.
   */
  export declare function createPhysicsWorld(options?: PhysicsWorldOptions): void;
  /**
   * Advance the physics simulation by dt seconds.
   * Uses fixed timestep internally (1/60s) with accumulator.
   */
  export declare function stepPhysics(dt: number): void;
  /**
   * Destroy the physics world, freeing all bodies and constraints. Does nothing if there is none.
   */
  export declare function destroyPhysicsWorld(): void;

}
