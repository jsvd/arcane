import type { ContactManifold, ManifoldPoint } from "../physics/types.ts";
import type { Physics } from "./physics.ts";

/** The operations of core/src/scripting/physics_ops.rs, which pass structures as flat lists of numbers. */
type Ops = Record<string, (...args: any[]) => any>;

const BODY_TYPES = { static: 0, dynamic: 1, kinematic: 2 };

export function createNativePhysics(ops: Ops): Physics {
  return {
    createWorld: (gravityX, gravityY) => ops.op_create_physics_world(gravityX, gravityY),
    destroyWorld: () => ops.op_destroy_physics_world(),
    step: (dt) => ops.op_physics_step(dt),

    createBody({ type, shape, x, y, mass, restitution, friction, layer, mask }) {
      const material = [x, y, mass, restitution, friction, layer, mask];
      const bodyType = BODY_TYPES[type];
      switch (shape.type) {
        case "circle": return ops.op_create_body(bodyType, 0, shape.radius, 0, ...material);
        case "aabb": return ops.op_create_body(bodyType, 1, shape.halfW, shape.halfH, ...material);
        case "polygon": return ops.op_create_polygon_body(bodyType, shape.vertices.flat(), ...material);
      }
    },
    removeBody: (id) => ops.op_remove_body(id),
    bodyState(id) {
      const s: number[] = ops.op_get_body_state(id);
      if (s.length === 0) return undefined;
      return { x: s[0], y: s[1], angle: s[2], vx: s[3], vy: s[4], angularVelocity: s[5], sleeping: s[6] === 1 };
    },
    allBodyStates: () => records(ops.op_get_all_body_states(), 8, (s, i) => ({
      id: s[i], x: s[i + 1], y: s[i + 2], vx: s[i + 3], vy: s[i + 4],
      angle: s[i + 5], angularVelocity: s[i + 6], sleeping: s[i + 7] === 1,
    })),
    setPosition: (id, x, y) => ops.op_set_body_position(id, x, y),
    setVelocity: (id, vx, vy) => ops.op_set_body_velocity(id, vx, vy),
    setAngularVelocity: (id, velocity) => ops.op_set_body_angular_velocity(id, velocity),
    setCollisionLayers: (id, layer, mask) => ops.op_set_collision_layers(id, layer, mask),
    applyForce: (id, fx, fy) => ops.op_apply_force(id, fx, fy),
    applyImpulse: (id, ix, iy) => ops.op_apply_impulse(id, ix, iy),

    createDistanceJoint: (a, b, distance, soft) => soft
      ? ops.op_create_soft_distance_joint(a, b, distance, soft.frequencyHz, soft.dampingRatio)
      : ops.op_create_distance_joint(a, b, distance),
    createRevoluteJoint: (a, b, x, y, soft) => soft
      ? ops.op_create_soft_revolute_joint(a, b, x, y, soft.frequencyHz, soft.dampingRatio)
      : ops.op_create_revolute_joint(a, b, x, y),
    removeConstraint: (id) => ops.op_remove_constraint(id),

    queryAABB: (minX, minY, maxX, maxY) => ops.op_query_aabb(minX, minY, maxX, maxY),
    raycast(originX, originY, dirX, dirY, maxDistance) {
      const hit: number[] = ops.op_raycast(originX, originY, dirX, dirY, maxDistance);
      return hit.length === 0 ? null : { bodyId: hit[0], hitX: hit[1], hitY: hit[2], distance: hit[3] };
    },
    contacts: () => records(ops.op_get_contacts(), 7, (c, i) => ({
      bodyA: c[i], bodyB: c[i + 1], normalX: c[i + 2], normalY: c[i + 3],
      penetration: c[i + 4], contactX: c[i + 5], contactY: c[i + 6],
    })),
    manifolds() {
      const flat: number[] = ops.op_get_manifolds();
      const manifolds: ContactManifold[] = [];
      for (let i = 0; i < flat.length;) {
        const [bodyA, bodyB, normalX, normalY, count] = flat.slice(i, i += 5);
        const points = records(flat.slice(i, i += count * 5), 5, (p, at): ManifoldPoint => ({
          localAX: p[at], localAY: p[at + 1], localBX: p[at + 2], localBY: p[at + 3], penetration: p[at + 4],
        }));
        manifolds.push({ bodyA, bodyB, normalX, normalY, points });
      }
      return manifolds;
    },
  };
}

/** Read a flat list as records of `size` numbers. `read` gets the list and where its record starts. */
function records<T>(flat: number[], size: number, read: (flat: number[], start: number) => T): T[] {
  return Array.from({ length: flat.length / size }, (_, i) => read(flat, i * size));
}
