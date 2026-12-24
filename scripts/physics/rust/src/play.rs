// Plays a script of edits and ticks on one variant of the physics. Included twice by main.rs.
use crate::cpu;
use super::types::*;
use super::world::PhysicsWorld;
use super::world::snapshot::Real;

/// Bodies and joints of a script are numbered in the order in which they were made.
#[derive(Default)]
pub struct Names {
    bodies: Vec<BodyId>,
    joints: Vec<ConstraintId>,
}

pub fn edit(world: &mut PhysicsWorld, names: &mut Names, line: &str) {
    let mut words = line.split(' ');
    let command = words.next().unwrap();
    let mut real = || words.next().map(|word| word.parse::<Real>().expect(line)).expect(line);
    let mut soft = |frequency_hz: Real, damping_ratio: Real| (frequency_hz > 0.0).then_some(SoftConstraintParams { frequency_hz, damping_ratio });
    match command {
        "body" => {
            let body_type = [BodyType::Static, BodyType::Dynamic, BodyType::Kinematic][real() as usize];
            let material = Material { restitution: real(), friction: real() };
            let (mass, layer, mask) = (real(), real() as u16, real() as u16);
            let motion: Vec<Real> = (0..6).map(|_| real()).collect();
            let shape = match real() as u32 {
                0 => Shape::Circle { radius: real() },
                1 => Shape::AABB { half_w: real(), half_h: real() },
                corners => Shape::Polygon { vertices: (0..corners).map(|_| (real(), real())).collect() },
            };
            let id = world.add_body(body_type, shape, motion[0], motion[1], mass, material, layer, mask);
            let body = world.get_body_mut(id).unwrap();
            (body.angle, body.vx, body.vy, body.angular_velocity) = (motion[2], motion[3], motion[4], motion[5]);
            names.bodies.push(id);
        }
        "remove" => world.remove_body(names.bodies[real() as usize]),
        "hit" => world.apply_impulse(names.bodies[real() as usize], real(), real()),
        "length" | "pin" => {
            let (body_a, body_b) = (names.bodies[real() as usize], names.bodies[real() as usize]);
            let soft = soft(real(), real());
            names.joints.push(world.add_constraint(if command == "length" {
                Constraint::Distance {
                    id: 0, body_a, body_b, distance: real(), anchor_a: (0.0, 0.0), anchor_b: (0.0, 0.0), soft, accumulated_impulse: 0.0,
                }
            } else {
                Constraint::Revolute {
                    id: 0, body_a, body_b, anchor_a: (real(), real()), anchor_b: (real(), real()), soft, accumulated_impulse: (0.0, 0.0),
                }
            }));
        }
        "cut" => world.remove_constraint(names.joints[real() as usize]),
        _ => panic!("{line}"),
    }
}

/// A world without bodies. The line is `gravity x y`.
pub fn empty(line: &str) -> PhysicsWorld {
    let gravity: Vec<Real> = line.split(' ').skip(1).map(|word| word.parse().unwrap()).collect();
    PhysicsWorld::new(gravity[0], gravity[1])
}

pub fn motion(world: &PhysicsWorld, into: &mut Vec<u8>) {
    for b in world.all_bodies() {
        for value in [b.x, b.y, b.angle, b.vx, b.vy, b.angular_velocity, b.sleep_timer, if b.sleeping { 1.0 } else { 0.0 }] {
            into.extend((value as f64).to_le_bytes());
        }
    }
}

/// Means of ten parts of the ticks after the first 200, or of all if there are not as many.
fn parts(times: &[f64]) -> String {
    let times = times.get(200..).filter(|rest| rest.len() >= 10).unwrap_or(times);
    let means = times.chunks(times.len().div_ceil(10)).map(|part| format!("{:.2}", part.iter().sum::<f64>() / part.len() as f64));
    format!("[{}]", means.collect::<Vec<_>>().join(","))
}

pub fn run(path: &str, variant: &str) {
    let script = std::fs::read_to_string(path).unwrap();
    let mut lines = script.lines();
    let gravity = lines.next().unwrap();
    // The second one is thrown away after each tick and made again from its snapshot
    let (mut world, mut copied) = (empty(gravity), empty(gravity));
    let (mut names, mut names_of_copy) = (Names::default(), Names::default());
    let (mut out, mut out_of_copy) = (Vec::new(), Vec::new());
    let (mut steps, mut writes, mut reads, mut sizes) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
    let dt = 1.0 / 60.0;
    for line in lines {
        if line != "tick" {
            edit(&mut world, &mut names, line);
            edit(&mut copied, &mut names_of_copy, line);
            continue;
        }
        let from = cpu();
        world.step(dt);
        steps.push(cpu() - from);
        motion(&world, &mut out);

        copied.step(dt);
        let from = cpu();
        let (bytes, parts) = copied.snapshot();
        writes.push(cpu() - from);
        let from = cpu();
        copied = PhysicsWorld::restore(&bytes);
        reads.push(cpu() - from);
        assert_eq!(copied.snapshot().0, bytes, "a snapshot of a restored world is the same");
        motion(&copied, &mut out_of_copy);
        sizes.push([bytes.len(), parts.bodies, parts.joints, parts.pushes, parts.contacts]);
    }
    assert!(out == out_of_copy, "a world that is restored after each tick moves in the same way");
    std::fs::write(format!("{path}.{variant}"), out).unwrap();
    let size = sizes[sizes.len() - 1];
    println!(
        "{{\"step\":{},\"write\":{},\"read\":{},\"bytes\":{},\"bodies\":{},\"joints\":{},\"pushes\":{},\"contacts\":{}}}",
        parts(&steps), parts(&writes), parts(&reads),
        size[0], size[1], size[2], size[3], size[4],
    );
}
