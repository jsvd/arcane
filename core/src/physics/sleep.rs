use super::types::{BodyType, Constraint, Contact, RigidBody};

// Velocity threshold must exceed gravity*dt to handle resting contact oscillation.
// Bodies in resting contact briefly reach gravity-level speed each frame (during integration,
// before the collision solver zeroes it). A threshold of 8.0 covers gravity*dt up to ~480.
const SLEEP_VELOCITY_THRESHOLD: f32 = 8.0;
const SLEEP_ANGULAR_THRESHOLD: f32 = 0.5;
const SLEEP_TIME_THRESHOLD: f32 = 0.5;

/// Below this gravity both speed thresholds shrink with it. A body in the air then never stays under
/// them long enough: at the top of a throw it is slower than v for 2v/g = 0.4 s at most.
const FULL_THRESHOLD_GRAVITY: f32 = 40.0;
/// Without gravity only a body that hardly moves at all may sleep.
const MIN_THRESHOLD_SCALE: f32 = 0.001;

/// Island-based sleep: groups of connected dynamic bodies sleep/wake together.
/// This prevents cascading wake in stacks where individual bodies sleep at different
/// times, corrupting the warm start cache and causing endless blinking.
///
/// What touches or hangs from a moving platform stays awake, however slow it is. Asleep, it would stay behind.
pub fn update_sleep(
    bodies: &mut [Option<RigidBody>],
    contacts: &[Contact],
    joints: &[Constraint],
    gravity: (f32, f32),
    dt: f32,
) {
    let len = bodies.len();
    if len == 0 {
        return;
    }

    // Build islands using union-find on contacts and joints.
    // Each dynamic body starts as its own island.
    let mut parent: Vec<usize> = (0..len).collect();

    // Union-find helpers (inline for simplicity)
    fn find(parent: &mut [usize], mut x: usize) -> usize {
        while parent[x] != x {
            parent[x] = parent[parent[x]]; // path compression
            x = parent[x];
        }
        x
    }
    fn union(parent: &mut [usize], a: usize, b: usize) {
        let ra = find(parent, a);
        let rb = find(parent, b);
        if ra != rb {
            parent[rb] = ra;
        }
    }

    // Merge dynamic bodies that share contacts or joints into the same island
    let mut carried = vec![false; len];
    let touching = contacts.iter().map(|contact| [contact.body_a, contact.body_b]);
    for [a, b] in touching.chain(joints.iter().map(Constraint::bodies)) {
        let (a, b) = (a as usize, b as usize);
        let (Some(Some(body_a)), Some(Some(body_b))) = (bodies.get(a), bodies.get(b)) else { continue };
        match (body_a.body_type == BodyType::Dynamic, body_b.body_type == BodyType::Dynamic) {
            (true, true) => union(&mut parent, a, b),
            (true, false) => carried[a] |= moves(body_b),
            (false, true) => carried[b] |= moves(body_a),
            (false, false) => {}
        }
    }

    // Collect islands: map root → list of dynamic body indices
    let mut island_map: std::collections::HashMap<usize, Vec<usize>> =
        std::collections::HashMap::new();
    for i in 0..len {
        let is_dynamic = bodies[i]
            .as_ref()
            .map_or(false, |b| b.body_type == BodyType::Dynamic);
        if !is_dynamic {
            continue;
        }
        let root = find(&mut parent, i);
        island_map.entry(root).or_default().push(i);
    }

    let strength = (gravity.0 * gravity.0 + gravity.1 * gravity.1).sqrt();
    let scale = (strength / FULL_THRESHOLD_GRAVITY).clamp(MIN_THRESHOLD_SCALE, 1.0);
    let threshold_sq = (SLEEP_VELOCITY_THRESHOLD * scale).powi(2);
    let angular_threshold = SLEEP_ANGULAR_THRESHOLD * scale;

    // Process each island
    for (_root, members) in &island_map {
        // Check if ALL bodies in the island are below velocity threshold, and none is carried
        let all_below = members.iter().all(|&i| {
            let b = bodies[i].as_ref().unwrap();
            let speed_sq = b.vx * b.vx + b.vy * b.vy;
            !carried[i] && speed_sq < threshold_sq && b.angular_velocity.abs() < angular_threshold
        });

        if all_below {
            // Increment all timers. Find the minimum timer in the island.
            let mut min_timer = f32::MAX;
            for &i in members {
                let b = bodies[i].as_mut().unwrap();
                b.sleep_timer += dt;
                min_timer = min_timer.min(b.sleep_timer);
            }

            // Only sleep the entire island when ALL members have been still long enough
            if min_timer > SLEEP_TIME_THRESHOLD {
                for &i in members {
                    let b = bodies[i].as_mut().unwrap();
                    b.sleeping = true;
                    b.vx = 0.0;
                    b.vy = 0.0;
                    b.angular_velocity = 0.0;
                }
            }
        } else {
            // Any body above threshold or carried → wake and reset the entire island
            for &i in members {
                let b = bodies[i].as_mut().unwrap();
                b.sleep_timer = 0.0;
                b.sleeping = false;
            }
        }
    }
}

/// A static body with a speed stays where it is, but takes along what lies on it.
fn moves(support: &RigidBody) -> bool {
    support.vx != 0.0 || support.vy != 0.0 || support.angular_velocity != 0.0
}
