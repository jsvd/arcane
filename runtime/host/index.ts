/**
 * The one host this process runs on, chosen when the engine loads. The only place that looks for the
 * native engine is here. All other engine code goes through {@link host}.
 */
import type { Physics } from "./physics.ts";
import type { Host } from "./types.ts";
import { _refusePhysicsInRule } from "../sim/rule-scope.ts";
import { createHeadlessHost } from "./headless.ts";
import type { HeadlessHost } from "./headless.ts";
import { createNativeHost } from "./native.ts";
import { createNativePhysics } from "./native-physics.ts";

/** What Rust registered. `arcane dev` has all of it, `arcane test` and `describe` the part without a window. */
const ops = (globalThis as any).Deno?.core?.ops;
/** A page makes its host before it loads the game, because it has to wait for the GPU. See runtime/browser. */
const page: Host | undefined = (globalThis as any).__arcaneHost;
const physics = ops?.op_create_physics_world ? createNativePhysics(ops) : undefined;

/** The host for tests, `describe` and `inspect`, or null in a window or a page. */
export const headless: HeadlessHost | null = page || ops?.op_read_frame
  ? null
  : createHeadlessHost({ physics, readText: ops?.op_read_text });

// For `arcane check`, which looks whether they exist
if (headless) (globalThis as any).__arcaneFiles = headless.files;

export const host: Host = page ?? headless ?? createNativeHost(ops, physics!);

/**
 * The physics of this host, for the public function named `call`. Throws where there is none, so that
 * no test passes on a world that stands still, and throws in a rule.
 */
export function requirePhysics(call: string): Physics {
  _refusePhysicsInRule(call);
  if (!host.physics) {
    throw new Error("There is no physics in Node and in a browser. It is part of the native engine: use `arcane test` or `arcane dev`.");
  }
  return host.physics;
}
