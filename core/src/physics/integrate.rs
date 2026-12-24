use super::types::{BodyType, RigidBody};

/// Semi-implicit Euler integration of a body that touches nothing: first its velocity, then its position.
pub fn integrate(body: &mut RigidBody, gravity_x: f32, gravity_y: f32, dt: f32) {
    integrate_velocity(body, gravity_x, gravity_y, dt);
    integrate_position(body, dt);
}

/// Apply gravity and the accumulated forces, and clear them.
pub fn integrate_velocity(body: &mut RigidBody, gravity_x: f32, gravity_y: f32, dt: f32) {
    if body.body_type == BodyType::Static || body.sleeping {
        body.fx = 0.0;
        body.fy = 0.0;
        body.torque = 0.0;
        return;
    }

    // Apply gravity to dynamic bodies (not kinematic)
    if body.body_type == BodyType::Dynamic {
        body.fx += gravity_x * body.mass;
        body.fy += gravity_y * body.mass;
    }

    // Update velocity from forces
    body.vx += body.fx * body.inv_mass * dt;
    body.vy += body.fy * body.inv_mass * dt;
    body.angular_velocity += body.torque * body.inv_inertia * dt;

    // Clear accumulated forces
    body.fx = 0.0;
    body.fy = 0.0;
    body.torque = 0.0;
}

pub fn integrate_position(body: &mut RigidBody, dt: f32) {
    if body.body_type == BodyType::Static || body.sleeping {
        return;
    }
    body.x += body.vx * dt;
    body.y += body.vy * dt;
    body.angle += body.angular_velocity * dt;
}
