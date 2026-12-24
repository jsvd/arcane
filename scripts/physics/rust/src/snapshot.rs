// Everything that the next step depends on, as bytes. Added to a copy of world.rs by build.rs.
// Left out: the broadphase, contacts and manifolds, which each sub-step makes new.
use super::*;

pub struct Parts {
    pub bodies: usize,
    pub joints: usize,
    pub pushes: usize,
    pub contacts: usize,
}

pub type Real = f32;

#[derive(Default)]
struct Writer(Vec<u8>);
impl Writer {
    fn int(&mut self, value: u32) {
        self.0.extend(value.to_le_bytes());
    }
    fn reals(&mut self, values: &[Real]) {
        for value in values {
            self.0.extend(value.to_le_bytes());
        }
    }
    fn pair(&mut self, value: (Real, Real)) {
        self.reals(&[value.0, value.1]);
    }
}

struct Reader<'a>(&'a [u8]);
impl Reader<'_> {
    fn int(&mut self) -> u32 {
        let (head, rest) = self.0.split_first_chunk().unwrap();
        self.0 = rest;
        u32::from_le_bytes(*head)
    }
    fn real(&mut self) -> Real {
        let (head, rest) = self.0.split_first_chunk().unwrap();
        self.0 = rest;
        Real::from_le_bytes(*head)
    }
    fn pair(&mut self) -> (Real, Real) {
        (self.real(), self.real())
    }
    fn list<T>(&mut self, mut read: impl FnMut(&mut Self) -> T) -> Vec<T> {
        (0..self.int()).map(|_| read(self)).collect()
    }
}

impl PhysicsWorld {
    pub fn snapshot(&self) -> (Vec<u8>, Parts) {
        let mut w = Writer::default();
        w.pair(self.gravity);
        w.reals(&[self.fixed_dt, self.accumulator]);
        w.int(self.next_id);
        w.int(self.next_constraint_id);
        w.int(self.free_ids.len() as u32);
        self.free_ids.iter().for_each(|id| w.int(*id));
        w.int(self.applied_forces.len() as u32);
        for (id, x, y) in &self.applied_forces {
            w.int(*id);
            w.pair((*x, *y));
        }
        let start = w.0.len();
        w.int(self.bodies.iter().flatten().count() as u32);
        for b in self.bodies.iter().flatten() {
            w.int(b.id);
            let kind = match b.body_type { BodyType::Static => 0, BodyType::Dynamic => 1, BodyType::Kinematic => 2 };
            let (shape, numbers) = match &b.shape {
                Shape::Circle { radius } => (0, vec![*radius]),
                Shape::AABB { half_w, half_h } => (1, vec![*half_w, *half_h]),
                Shape::Polygon { vertices } => (2, vertices.iter().flat_map(|v| [v.0, v.1]).collect()),
            };
            w.int(kind | shape << 2 | (b.sleeping as u32) << 4 | (numbers.len() as u32) << 8);
            w.int(b.layer as u32 | (b.mask as u32) << 16);
            w.reals(&numbers);
            // The inverse mass and inertia follow from the others
            w.reals(&[b.material.restitution, b.material.friction, b.mass, b.x, b.y, b.angle, b.vx, b.vy, b.angular_velocity,
                b.fx, b.fy, b.torque, b.sleep_timer]);
        }
        let bodies = w.0.len() - start;
        w.int(self.constraints.len() as u32);
        for joint in &self.constraints {
            let (kind, a, b, soft) = match joint {
                Constraint::Distance { body_a, body_b, soft, .. } => (0, body_a, body_b, soft),
                Constraint::Revolute { body_a, body_b, soft, .. } => (1, body_a, body_b, soft),
            };
            w.int(kind | (soft.is_some() as u32) << 1);
            [joint.id(), *a, *b].into_iter().for_each(|id| w.int(id));
            if let Some(soft) = soft {
                w.reals(&[soft.frequency_hz, soft.damping_ratio]);
            }
            match joint {
                Constraint::Distance { distance, anchor_a, anchor_b, accumulated_impulse, .. } => {
                    w.reals(&[*distance, anchor_a.0, anchor_a.1, anchor_b.0, anchor_b.1, *accumulated_impulse]);
                }
                Constraint::Revolute { anchor_a, anchor_b, accumulated_impulse, .. } => {
                    w.reals(&[anchor_a.0, anchor_a.1, anchor_b.0, anchor_b.1, accumulated_impulse.0, accumulated_impulse.1]);
                }
            }
        }
        let joints = w.0.len() - start - bodies;
        // The order in the map differs from world to world, so equal worlds need another one
        let mut pushes: Vec<_> = self.manifold_warm_cache.iter().collect();
        pushes.sort_by_key(|((a, b, id), _)| (*a, *b, id.ref_edge, id.inc_edge, id.clip_index));
        w.int(pushes.len() as u32);
        for ((a, b, id), push) in pushes {
            w.int(*a);
            w.int(*b);
            w.int(u32::from_le_bytes([id.ref_edge, id.inc_edge, id.clip_index, id.flags]));
            w.pair(*push);
        }
        let pushes = w.0.len() - start - bodies - joints;
        w.int(self.frame_contacts.len() as u32);
        for c in &self.frame_contacts {
            w.int(c.body_a);
            w.int(c.body_b);
            w.reals(&[c.normal.0, c.normal.1, c.penetration, c.contact_point.0, c.contact_point.1]);
        }
        let contacts = w.0.len() - start - bodies - joints - pushes;
        (w.0, Parts { bodies, joints, pushes, contacts })
    }

    pub fn restore(bytes: &[u8]) -> Self {
        let mut r = Reader(bytes);
        let gravity = r.pair();
        let mut world = Self::new(gravity.0, gravity.1);
        world.fixed_dt = r.real();
        world.accumulator = r.real();
        world.next_id = r.int();
        world.next_constraint_id = r.int();
        world.free_ids = r.list(Reader::int);
        world.applied_forces = r.list(|r| (r.int(), r.real(), r.real()));
        world.bodies.resize_with(world.next_id as usize, || None);
        for _ in 0..r.int() {
            let (id, flags, layers) = (r.int(), r.int(), r.int());
            let numbers: Vec<Real> = (0..flags >> 8).map(|_| r.real()).collect();
            let shape = match flags >> 2 & 3 {
                0 => Shape::Circle { radius: numbers[0] },
                1 => Shape::AABB { half_w: numbers[0], half_h: numbers[1] },
                _ => Shape::Polygon { vertices: numbers.chunks(2).map(|v| (v[0], v[1])).collect() },
            };
            let body_type = [BodyType::Static, BodyType::Dynamic, BodyType::Kinematic][(flags & 3) as usize];
            let material = Material { restitution: r.real(), friction: r.real() };
            let mass = r.real();
            let (inv_mass, inertia, inv_inertia) = compute_mass_and_inertia(&shape, mass, body_type);
            world.bodies[id as usize] = Some(RigidBody {
                id, body_type, shape, material, mass, inv_mass, inertia, inv_inertia,
                layer: layers as u16, mask: (layers >> 16) as u16, sleeping: flags >> 4 & 1 == 1,
                x: r.real(), y: r.real(), angle: r.real(), vx: r.real(), vy: r.real(), angular_velocity: r.real(),
                fx: r.real(), fy: r.real(), torque: r.real(), sleep_timer: r.real(),
            });
        }
        world.constraints = r.list(|r| {
            let (flags, id, body_a, body_b) = (r.int(), r.int(), r.int(), r.int());
            let soft = (flags >> 1 == 1).then(|| SoftConstraintParams { frequency_hz: r.real(), damping_ratio: r.real() });
            if flags & 1 == 0 {
                Constraint::Distance { id, body_a, body_b, distance: r.real(), anchor_a: r.pair(), anchor_b: r.pair(), soft, accumulated_impulse: r.real() }
            } else {
                Constraint::Revolute { id, body_a, body_b, anchor_a: r.pair(), anchor_b: r.pair(), soft, accumulated_impulse: r.pair() }
            }
        });
        world.manifold_warm_cache = r.list(|r| {
            let (a, b) = (r.int(), r.int());
            let [ref_edge, inc_edge, clip_index, flags] = r.int().to_le_bytes();
            ((a, b, ContactID { ref_edge, inc_edge, clip_index, flags }), r.pair())
        }).into_iter().collect();
        world.frame_contacts = r.list(|r| Contact {
            body_a: r.int(), body_b: r.int(), normal: r.pair(), penetration: r.real(), contact_point: r.pair(),
            accumulated_jn: 0.0, accumulated_jt: 0.0, velocity_bias: 0.0, tangent: (0.0, 0.0),
        });
        world
    }
}
