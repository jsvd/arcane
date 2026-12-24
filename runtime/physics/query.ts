import type { BodyId, Contact, ContactManifold, RayHit } from "./types.ts";
import { requirePhysics } from "../host/index.ts";

/**
 * Query all bodies overlapping an axis-aligned bounding box.
 */
export function queryAABB(minX: number, minY: number, maxX: number, maxY: number): BodyId[] {
  return requirePhysics("queryAABB").queryAABB(minX, minY, maxX, maxY);
}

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
export function raycast(originX: number, originY: number, dirX: number, dirY: number, maxDistance?: number): RayHit | null {
  return requirePhysics("raycast").raycast(originX, originY, dirX, dirY, maxDistance ?? 1000);
}

/**
 * Get all contacts from the last physics step.
 */
export function getContacts(): Contact[] {
  return requirePhysics("getContacts").contacts();
}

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
export function getManifolds(): ContactManifold[] {
  return requirePhysics("getManifolds").manifolds();
}
