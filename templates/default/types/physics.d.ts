// Arcane Engine — Physics Module Declarations
// Generated from runtime source. Do not edit manually.
// Regenerate with: ./scripts/generate-declarations.sh
//
// Import from: @arcane/runtime/physics

declare module "@arcane/runtime/physics" {
  export type Point = readonly [x: number, y: number];
  /** A box never turns. Use `createBox()` for one that does. */
  export type Shape = Readonly<{
      type: "circle";
      radius: number;
  }> | Readonly<{
      type: "box";
      halfW: number;
      halfH: number;
  }> | Readonly<{
      type: "polygon";
      points: readonly Point[];
  }>;
  /** What a body is made of. It is shared between ticks, because it does not change when the body moves. */
  export type Kind = Readonly<{
      /** `fixed` never moves, `moved` only by its velocity, and `free` by everything. */
      type: "fixed" | "moved" | "free";
      shape: Shape;
      mass: number;
      bounce: number;
      friction: number;
      /** Two bodies collide if each one's `layer` has a bit in common with the other one's `mask`. */
      layer: number;
      mask: number;
  }>;
  export type Body = Readonly<{
      id: string;
      kind: Kind;
      x: number;
      y: number;
      angle: number;
      vx: number;
      vy: number;
      spin: number;
      /** Seconds for which it has hardly moved. */
      still: number;
      asleep: boolean;
  }>;
  /** `length` keeps two centers apart. A pin keeps one spot of each body together, given from its center before it turns. */
  export type BodyJoint = Readonly<{
      id: string;
      a: string;
      b: string;
      hold: Readonly<{
          length: number;
      }> | Readonly<{
          pinA: Point;
          pinB: Point;
      }>;
      /** Without this it is rigid. */
      spring?: Readonly<{
          frequency: number;
          damping: number;
      }>;
  }>;
  /** Two bodies that pushed each other, from a to b, and a spot where they met. */
  export type Contact = Readonly<{
      a: string;
      b: string;
      nx: number;
      ny: number;
      at: Point;
      /** How hard, over the whole tick, as mass times change of speed. Small for a body that rests. */
      push: number;
  }>;
  /** Pulls or turns a body during a whole tick, whatever its mass. A push downwards is a `y` above 0. */
  export type Force = Readonly<{
      x?: number;
      y?: number;
      turn?: number;
  }>;
  /** Where a line met a body, and the direction that its side faces there. */
  export type RayHit = Readonly<{
      id: string;
      x: number;
      y: number;
      nx: number;
      ny: number;
      distance: number;
  }>;
  export type Physics = Readonly<{
      gravity: Readonly<{
          x: number;
          y: number;
      }>;
      /** Their order decides who is solved first, so it is part of the state. */
      bodies: readonly Body[];
      joints: readonly BodyJoint[];
      /**
       * How hard each pair pushed at the end of the last tick: `[a, b, corner, push, rub, …]`. `a` and `b` are places in `bodies`.
       * The next tick begins with it, which keeps piles still.
       */
      pushes: readonly number[];
  }>;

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

  export declare function createPhysics({ gravity }?: {
      gravity?: Physics["gravity"];
  }): Physics;
  /** A box that can turn. */
  export declare const createBox: (halfW: number, halfH: number) => Shape;
  /** What bodies are made of. Make it once, outside the rules, and share it between bodies and ticks. */
  export declare function createKind(shape: Shape, rest?: Partial<Omit<Kind, "shape">>): Kind;
  type NewBody = Pick<Body, "id" | "kind" | "x" | "y"> & Partial<Pick<Body, "angle" | "vx" | "vy" | "spin">>;
  export declare function addBody(physics: Physics, body: NewBody): Physics;
  export declare function getBody(physics: Physics, id: string): Body;
  /** Also removes its joints, and wakes what rested on it. */
  export declare function removeBody(physics: Physics, id: string): Physics;
  /** Move a body, or give it another speed or kind. This wakes it, and another place or kind also wakes what rested on it. */
  export declare function setBody(physics: Physics, id: string, change: Partial<Pick<Body, "kind" | "x" | "y" | "angle" | "vx" | "vy" | "spin">>): Physics;
  /** Hit a body. A light one gets faster than a heavy one. */
  export declare function applyImpulse(physics: Physics, id: string, x: number, y: number): Physics;
  export declare function addJoint(physics: Physics, joint: BodyJoint): Physics;
  /** Wakes what it held. */
  export declare function removeJoint(physics: Physics, id: string): Physics;
  /** A joint around a spot of the world. The bodies must not have turned yet. */
  export declare function addPin(physics: Physics, id: string, a: string, b: string, [x, y]: Point): Physics;
  /**
   * The bodies one tick later, and every pair that pushed each other. `forces` act during this tick, by the id of a body,
   * and wake it: an engine, wind, a magnet. Give them again in each tick for as long as they last.
   *
   * @example
   * const { physics, contacts } = stepPhysics(s.physics, 1 / 60, s.burns ? { rocket: { y: -900 } } : {});
   */
  export declare function stepPhysics(physics: Physics, dt: number, forces?: Readonly<Record<string, Force>>): Readonly<{
      physics: Physics;
      contacts: readonly Contact[];
  }>;
  export {};

  type Choice = Readonly<{
      /** Only bodies with a `layer` that has a bit in common with this. All of them by default. */
      mask?: number;
      /** Bodies that do not count, such as the one that asks. */
      ignore?: readonly string[];
  }>;
  /**
   * The first body that a straight line meets, or null. A body that the line starts in is met at once, with a distance of 0.
   *
   * @example
   * // Does the hero stand on something?
   * const ground = castRay(s.physics, hero.x, hero.y, 0, 1, 20, { ignore: ["hero"] });
   */
  export declare function castRay(physics: Physics, x: number, y: number, dirX: number, dirY: number, length?: number, choice?: Choice): RayHit | null;
  /** The bodies under a spot, such as a finger, in their order. */
  export declare function bodiesAt(physics: Physics, x: number, y: number, choice?: Choice): string[];
  /** The bodies whose outer edges reach into a rectangle, in their order. For a turned one, its corner may still be outside. */
  export declare function bodiesIn(physics: Physics, { x, y, w, h }: Readonly<{
      x: number;
      y: number;
      w: number;
      h: number;
  }>, choice?: Choice): string[];
  export {};

}
