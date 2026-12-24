//! What Kani and the random tests both check.

use super::*;
use crate::types::{BodyType, Material};

/// What the engine passes for bodies at rest: `SPECULATIVE_MARGIN` in broadphase.rs
pub const MARGIN: f32 = 5.0;

/// 100 wide and 20 high, around (0, 0)
pub const BLOCK: [(f32, f32); 4] = [(-50.0, -10.0), (50.0, -10.0), (50.0, 10.0), (-50.0, 10.0)];

fn body(id: u32, shape: Shape, x: f32, y: f32) -> RigidBody {
    RigidBody {
        id, shape, x, y,
        body_type: BodyType::Dynamic,
        material: Material { restitution: 0.0, friction: 0.0 },
        angle: 0.0, vx: 0.0, vy: 0.0, angular_velocity: 0.0,
        fx: 0.0, fy: 0.0, torque: 0.0,
        mass: 1.0, inv_mass: 1.0, inertia: 1.0, inv_inertia: 1.0,
        layer: 1, mask: 1, sleeping: false, sleep_timer: 0.0,
    }
}

pub fn ball(x: f32, y: f32, radius: f32) -> RigidBody {
    body(0, Shape::Circle { radius }, x, y)
}

pub fn polygon(corners: Vec<(f32, f32)>) -> RigidBody {
    body(1, Shape::Polygon { vertices: corners }, 0.0, 0.0)
}

/// A contact that the solver can use. `NaN` or infinity moves the body out of the world.
pub fn is_finite(contact: &Option<ContactManifold>) -> bool {
    let pair = |(x, y): (f32, f32)| x.is_finite() && y.is_finite();
    let Some(ContactManifold { normal, tangent, points, .. }) = contact else { return true };
    let point = &points[0];
    pair(*normal) && pair(*tangent) && pair(point.local_a) && pair(point.local_b) && point.penetration.is_finite()
}

/// The two steps of `test_collision_manifold_speculative` for this pair of shapes: a ball that
/// overlaps, and one that is near.
pub fn overlap(ball: &RigidBody, polygon: &RigidBody) -> Option<ContactManifold> {
    circle_vs_polygon_manifold(ball, polygon, false)
}

pub fn near(ball: &RigidBody, polygon: &RigidBody) -> Option<ContactManifold> {
    circle_vs_polygon_speculative(ball, polygon, MARGIN, false)
}

/// Its center is to the right of the block, and not above or below it. So `x - 50` is the distance.
pub fn reaches_the_block(x: f32, y: f32, radius: f32) -> bool {
    x >= 50.0 && y.abs() <= 10.0 && x - 50.0 <= radius
}

/// Between the ends of the edge, up to one part in a million of `limit`, the largest input
pub fn is_on_the_edge(p: (f32, f32), a: (f32, f32), b: (f32, f32), limit: f32) -> bool {
    let (x, y) = closest_point_on_segment(p.0, p.1, a.0, a.1, b.0, b.1);
    let between = |v: f32, a: f32, b: f32| v >= a.min(b) - limit * 1e-6 && v <= a.max(b) + limit * 1e-6;
    between(x, a.0, b.0) && between(y, a.1, b.1)
}
