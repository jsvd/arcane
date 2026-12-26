// A tick from plain numbers to plain numbers, and nothing is kept between ticks. Added to a copy of world.rs by build.rs.
// scripts/physics/wasm.ts writes the input and says what each number is.
use super::*;

pub fn step(input: &[f64], output: &mut Vec<f64>) {
    let mut at = 0;
    let mut read = || {
        at += 1;
        input[at - 1] as snapshot::Real
    };
    let mut world = PhysicsWorld::new(read(), read());
    let count = read() as u32;
    world.next_id = count;
    world.bodies.reserve(count as usize);
    for id in 0..count {
        let body_type = [BodyType::Static, BodyType::Dynamic, BodyType::Kinematic][read() as usize];
        let shape = match read() as u32 {
            0 => Shape::Circle { radius: read() },
            1 => Shape::AABB { half_w: read(), half_h: read() },
            corners => Shape::Polygon { vertices: (0..corners).map(|_| (read(), read())).collect() },
        };
        let material = Material { restitution: read(), friction: read() };
        let (mass, layer, mask) = (read(), read() as u16, read() as u16);
        let (inv_mass, inertia, inv_inertia) = compute_mass_and_inertia(&shape, mass, body_type);
        world.bodies.push(Some(RigidBody {
            id, body_type, shape, material, mass, inv_mass, inertia, inv_inertia, layer, mask,
            x: read(), y: read(), angle: read(), vx: read(), vy: read(), angular_velocity: read(),
            sleep_timer: read(), sleeping: read() != 0.0, fx: 0.0, fy: 0.0, torque: 0.0,
        }));
    }
    world.next_constraint_id = read() as u32;
    for id in 0..world.next_constraint_id {
        let is_pin = read() != 0.0;
        let (body_a, body_b) = (read() as u32, read() as u32);
        let (frequency_hz, damping_ratio) = (read(), read());
        let soft = (frequency_hz > 0.0).then_some(SoftConstraintParams { frequency_hz, damping_ratio });
        world.constraints.push(if is_pin {
            Constraint::Revolute { id, body_a, body_b, anchor_a: (read(), read()), anchor_b: (read(), read()), soft, accumulated_impulse: (0.0, 0.0) }
        } else {
            Constraint::Distance { id, body_a, body_b, distance: read(), anchor_a: (0.0, 0.0), anchor_b: (0.0, 0.0), soft, accumulated_impulse: 0.0 }
        });
    }
    for _ in 0..read() as u32 {
        let (a, b, corner) = (read() as u32, read() as u32, read() as u32);
        let [clip_index, inc_edge, ref_edge, flags] = corner.to_le_bytes();
        world.manifold_warm_cache.insert((a, b, ContactID { ref_edge, inc_edge, clip_index, flags }), (read(), read()));
    }

    world.step(world.fixed_dt);

    output.clear();
    for b in world.bodies.iter().flatten() {
        let sleeping = if b.sleeping { 1.0 } else { 0.0 };
        output.extend([b.x, b.y, b.angle, b.vx, b.vy, b.angular_velocity, b.sleep_timer, sleeping].map(|value| value as f64));
    }
    // The order in the map differs from world to world, and a state has to be the same each time
    let mut pushes: Vec<_> = world.manifold_warm_cache.iter().filter(|(_, push)| push.0 != 0.0).collect();
    pushes.sort_unstable_by_key(|((a, b, id), _)| (*a, *b, id.ref_edge, id.inc_edge, id.clip_index));
    for ((a, b, id), (push, rub)) in pushes {
        let corner = u32::from_le_bytes([id.clip_index, id.inc_edge, id.ref_edge, id.flags]);
        output.extend([*a as f64, *b as f64, corner as f64, *push as f64, *rub as f64]);
    }
}
