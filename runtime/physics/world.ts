import type { PhysicsWorldOptions } from "./types.ts";
import { requirePhysics } from "../host/index.ts";

/**
 * Create a physics world with gravity.
 * Call once before creating bodies. Default gravity is (0, 9.81) -- downward.
 *
 * Physics runs in `arcane dev`, `arcane test`, `describe` and `inspect`. Node has none, and every
 * physics function throws there.
 */
export function createPhysicsWorld(options?: PhysicsWorldOptions): void {
  requirePhysics("createPhysicsWorld").createWorld(options?.gravityX ?? 0, options?.gravityY ?? 9.81);
}

/**
 * Advance the physics simulation by dt seconds.
 * Uses fixed timestep internally (1/60s) with accumulator.
 */
export function stepPhysics(dt: number): void {
  requirePhysics("stepPhysics").step(dt);
}

/**
 * Destroy the physics world, freeing all bodies and constraints.
 */
export function destroyPhysicsWorld(): void {
  requirePhysics("destroyPhysicsWorld").destroyWorld();
}
