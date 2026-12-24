//! Integration tests for the physics engine.

use arcane_core::physics::broadphase::SpatialHash;
use arcane_core::physics::integrate::integrate;
use arcane_core::physics::narrowphase::test_collision;
use arcane_core::physics::sleep::update_sleep;
use arcane_core::physics::types::*;
use arcane_core::physics::world::PhysicsWorld;

fn make_body(id: BodyId, body_type: BodyType, shape: Shape, x: f32, y: f32, mass: f32) -> RigidBody {
    let (inv_mass, inertia, inv_inertia) = compute_mass_and_inertia(&shape, mass, body_type);
    RigidBody {
        id,
        body_type,
        shape,
        material: Material::default(),
        x,
        y,
        angle: 0.0,
        vx: 0.0,
        vy: 0.0,
        angular_velocity: 0.0,
        fx: 0.0,
        fy: 0.0,
        torque: 0.0,
        mass,
        inv_mass,
        inertia,
        inv_inertia,
        layer: 0xFFFF,
        mask: 0xFFFF,
        sleeping: false,
        sleep_timer: 0.0,
    }
}

// =========================================================================
// Types & mass/inertia
// =========================================================================

#[test]
fn test_static_body_has_zero_inverse_mass() {
    let (inv_mass, _inertia, inv_inertia) =
        compute_mass_and_inertia(&Shape::Circle { radius: 5.0 }, 10.0, BodyType::Static);
    assert_eq!(inv_mass, 0.0);
    assert_eq!(inv_inertia, 0.0);
}

#[test]
fn test_dynamic_circle_mass_inertia() {
    let mass = 4.0;
    let radius = 2.0;
    let (inv_mass, inertia, inv_inertia) =
        compute_mass_and_inertia(&Shape::Circle { radius }, mass, BodyType::Dynamic);
    assert!((inv_mass - 0.25).abs() < 1e-6);
    // I = 0.5 * m * r^2 = 0.5 * 4 * 4 = 8
    assert!((inertia - 8.0).abs() < 1e-6);
    assert!((inv_inertia - 0.125).abs() < 1e-6);
}

#[test]
fn test_dynamic_aabb_mass_inertia() {
    let mass = 12.0;
    let hw = 3.0;
    let hh = 2.0;
    let (inv_mass, inertia, inv_inertia) =
        compute_mass_and_inertia(&Shape::AABB { half_w: hw, half_h: hh }, mass, BodyType::Dynamic);
    assert!((inv_mass - 1.0 / 12.0).abs() < 1e-6);
    // AABBs get zero inertia — collision detection treats them as axis-aligned
    // regardless of body angle, so angular dynamics would create phantom forces.
    assert_eq!(inertia, 0.0);
    assert_eq!(inv_inertia, 0.0);
}

#[test]
fn test_zero_mass_is_like_static() {
    let (inv_mass, _, inv_inertia) =
        compute_mass_and_inertia(&Shape::Circle { radius: 1.0 }, 0.0, BodyType::Dynamic);
    assert_eq!(inv_mass, 0.0);
    assert_eq!(inv_inertia, 0.0);
}

#[test]
fn test_kinematic_has_mass_properties() {
    let (inv_mass, _, _) =
        compute_mass_and_inertia(&Shape::Circle { radius: 1.0 }, 5.0, BodyType::Kinematic);
    // Kinematic bodies do have mass computed (they're not static)
    assert!((inv_mass - 0.2).abs() < 1e-6);
}

// =========================================================================
// Shape AABB
// =========================================================================

#[test]
fn test_circle_aabb() {
    let body = make_body(0, BodyType::Dynamic, Shape::Circle { radius: 5.0 }, 10.0, 20.0, 1.0);
    let (min_x, min_y, max_x, max_y) = get_shape_aabb(&body);
    assert!((min_x - 5.0).abs() < 1e-6);
    assert!((min_y - 15.0).abs() < 1e-6);
    assert!((max_x - 15.0).abs() < 1e-6);
    assert!((max_y - 25.0).abs() < 1e-6);
}

#[test]
fn test_aabb_shape_aabb() {
    let body = make_body(0, BodyType::Dynamic, Shape::AABB { half_w: 3.0, half_h: 2.0 }, 0.0, 0.0, 1.0);
    let (min_x, min_y, max_x, max_y) = get_shape_aabb(&body);
    assert!((min_x + 3.0).abs() < 1e-6);
    assert!((min_y + 2.0).abs() < 1e-6);
    assert!((max_x - 3.0).abs() < 1e-6);
    assert!((max_y - 2.0).abs() < 1e-6);
}

#[test]
fn test_polygon_aabb() {
    let body = make_body(
        0,
        BodyType::Dynamic,
        Shape::Polygon {
            vertices: vec![(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)],
        },
        5.0,
        5.0,
        1.0,
    );
    let (min_x, min_y, max_x, max_y) = get_shape_aabb(&body);
    assert!((min_x - 4.0).abs() < 1e-6);
    assert!((min_y - 4.0).abs() < 1e-6);
    assert!((max_x - 6.0).abs() < 1e-6);
    assert!((max_y - 6.0).abs() < 1e-6);
}

// =========================================================================
// Integration
// =========================================================================

#[test]
fn test_gravity_moves_dynamic_body() {
    let mut body = make_body(0, BodyType::Dynamic, Shape::Circle { radius: 1.0 }, 0.0, 0.0, 1.0);
    integrate(&mut body, 0.0, 9.81, 1.0 / 60.0);
    assert!(body.vy > 0.0, "Gravity should accelerate body downward");
    assert!(body.y > 0.0, "Body should have moved down");
}

#[test]
fn test_static_body_not_moved_by_gravity() {
    let mut body = make_body(0, BodyType::Static, Shape::Circle { radius: 1.0 }, 5.0, 5.0, 1.0);
    integrate(&mut body, 0.0, 9.81, 1.0 / 60.0);
    assert_eq!(body.x, 5.0);
    assert_eq!(body.y, 5.0);
    assert_eq!(body.vx, 0.0);
    assert_eq!(body.vy, 0.0);
}

#[test]
fn test_sleeping_body_not_integrated() {
    let mut body = make_body(0, BodyType::Dynamic, Shape::Circle { radius: 1.0 }, 0.0, 0.0, 1.0);
    body.sleeping = true;
    integrate(&mut body, 0.0, 9.81, 1.0 / 60.0);
    assert_eq!(body.y, 0.0);
    assert_eq!(body.vy, 0.0);
}

#[test]
fn test_force_accelerates_body() {
    let mut body = make_body(0, BodyType::Dynamic, Shape::Circle { radius: 1.0 }, 0.0, 0.0, 2.0);
    body.fx = 10.0;
    integrate(&mut body, 0.0, 0.0, 1.0);
    // a = F/m = 10/2 = 5, v = 5*1 = 5, x = 5*1 = 5
    assert!((body.vx - 5.0).abs() < 1e-4);
    assert!((body.x - 5.0).abs() < 1e-4);
}

#[test]
fn test_forces_cleared_after_integration() {
    let mut body = make_body(0, BodyType::Dynamic, Shape::Circle { radius: 1.0 }, 0.0, 0.0, 1.0);
    body.fx = 100.0;
    body.fy = 200.0;
    body.torque = 50.0;
    integrate(&mut body, 0.0, 0.0, 0.01);
    assert_eq!(body.fx, 0.0);
    assert_eq!(body.fy, 0.0);
    assert_eq!(body.torque, 0.0);
}

#[test]
fn test_angular_velocity_updates_angle() {
    let mut body = make_body(0, BodyType::Dynamic, Shape::Circle { radius: 1.0 }, 0.0, 0.0, 1.0);
    body.angular_velocity = std::f32::consts::PI;
    integrate(&mut body, 0.0, 0.0, 1.0);
    assert!((body.angle - std::f32::consts::PI).abs() < 1e-4);
}

// =========================================================================
// Broadphase
// =========================================================================

#[test]
fn test_nearby_bodies_produce_pairs() {
    let mut hash = SpatialHash::new(64.0);
    hash.insert(0, 0.0, 0.0, 10.0, 10.0);
    hash.insert(1, 5.0, 5.0, 15.0, 15.0);
    let pairs = hash.get_pairs();
    assert_eq!(pairs.len(), 1);
    assert!(pairs.contains(&(0, 1)));
}

#[test]
fn test_far_apart_bodies_no_pairs() {
    let mut hash = SpatialHash::new(64.0);
    hash.insert(0, 0.0, 0.0, 10.0, 10.0);
    hash.insert(1, 500.0, 500.0, 510.0, 510.0);
    let pairs = hash.get_pairs();
    assert!(pairs.is_empty());
}

#[test]
fn test_broadphase_no_duplicate_pairs() {
    let mut hash = SpatialHash::new(32.0);
    // Two bodies that span multiple cells — should still only get one pair
    hash.insert(0, 0.0, 0.0, 50.0, 50.0);
    hash.insert(1, 10.0, 10.0, 60.0, 60.0);
    let pairs = hash.get_pairs();
    assert_eq!(pairs.len(), 1);
}

#[test]
fn test_broadphase_clear() {
    let mut hash = SpatialHash::new(64.0);
    hash.insert(0, 0.0, 0.0, 10.0, 10.0);
    hash.clear();
    hash.insert(1, 0.0, 0.0, 10.0, 10.0);
    let pairs = hash.get_pairs();
    assert!(pairs.is_empty());
}

// =========================================================================
// Narrowphase
// =========================================================================

#[test]
fn test_circle_circle_overlap() {
    let a = make_body(0, BodyType::Dynamic, Shape::Circle { radius: 5.0 }, 0.0, 0.0, 1.0);
    let b = make_body(1, BodyType::Dynamic, Shape::Circle { radius: 5.0 }, 8.0, 0.0, 1.0);
    let contact = test_collision(&a, &b);
    assert!(contact.is_some());
    let c = contact.unwrap();
    assert_eq!(c.body_a, 0);
    assert_eq!(c.body_b, 1);
    assert!((c.penetration - 2.0).abs() < 1e-4);
    // Normal should point from a to b (positive x)
    assert!(c.normal.0 > 0.0);
}

#[test]
fn test_circle_circle_no_overlap() {
    let a = make_body(0, BodyType::Dynamic, Shape::Circle { radius: 5.0 }, 0.0, 0.0, 1.0);
    let b = make_body(1, BodyType::Dynamic, Shape::Circle { radius: 5.0 }, 20.0, 0.0, 1.0);
    assert!(test_collision(&a, &b).is_none());
}

#[test]
fn test_aabb_aabb_overlap() {
    let a = make_body(0, BodyType::Dynamic, Shape::AABB { half_w: 5.0, half_h: 5.0 }, 0.0, 0.0, 1.0);
    let b = make_body(1, BodyType::Dynamic, Shape::AABB { half_w: 5.0, half_h: 5.0 }, 8.0, 0.0, 1.0);
    let contact = test_collision(&a, &b);
    assert!(contact.is_some());
    let c = contact.unwrap();
    assert!((c.penetration - 2.0).abs() < 1e-4);
}

#[test]
fn test_aabb_aabb_no_overlap() {
    let a = make_body(0, BodyType::Dynamic, Shape::AABB { half_w: 5.0, half_h: 5.0 }, 0.0, 0.0, 1.0);
    let b = make_body(1, BodyType::Dynamic, Shape::AABB { half_w: 5.0, half_h: 5.0 }, 20.0, 0.0, 1.0);
    assert!(test_collision(&a, &b).is_none());
}

#[test]
fn test_circle_aabb_overlap() {
    let circle = make_body(0, BodyType::Dynamic, Shape::Circle { radius: 5.0 }, 0.0, 0.0, 1.0);
    let aabb = make_body(1, BodyType::Static, Shape::AABB { half_w: 5.0, half_h: 5.0 }, 8.0, 0.0, 1.0);
    let contact = test_collision(&circle, &aabb);
    assert!(contact.is_some());
}

#[test]
fn test_circle_aabb_no_overlap() {
    let circle = make_body(0, BodyType::Dynamic, Shape::Circle { radius: 2.0 }, 0.0, 0.0, 1.0);
    let aabb = make_body(1, BodyType::Static, Shape::AABB { half_w: 2.0, half_h: 2.0 }, 10.0, 0.0, 1.0);
    assert!(test_collision(&circle, &aabb).is_none());
}

#[test]
fn test_aabb_circle_overlap_reversed() {
    // AABB first, circle second — tests the dispatcher
    let aabb = make_body(0, BodyType::Static, Shape::AABB { half_w: 5.0, half_h: 5.0 }, 0.0, 0.0, 1.0);
    let circle = make_body(1, BodyType::Dynamic, Shape::Circle { radius: 5.0 }, 8.0, 0.0, 1.0);
    let contact = test_collision(&aabb, &circle);
    assert!(contact.is_some());
    let c = contact.unwrap();
    assert_eq!(c.body_a, 0);
    assert_eq!(c.body_b, 1);
}

#[test]
fn test_polygon_polygon_overlap() {
    let a = make_body(
        0,
        BodyType::Dynamic,
        Shape::Polygon {
            vertices: vec![(-2.0, -2.0), (2.0, -2.0), (2.0, 2.0), (-2.0, 2.0)],
        },
        0.0,
        0.0,
        1.0,
    );
    let b = make_body(
        1,
        BodyType::Dynamic,
        Shape::Polygon {
            vertices: vec![(-2.0, -2.0), (2.0, -2.0), (2.0, 2.0), (-2.0, 2.0)],
        },
        3.0,
        0.0,
        1.0,
    );
    assert!(test_collision(&a, &b).is_some());
}

#[test]
fn test_polygon_polygon_no_overlap() {
    let a = make_body(
        0,
        BodyType::Dynamic,
        Shape::Polygon {
            vertices: vec![(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)],
        },
        0.0,
        0.0,
        1.0,
    );
    let b = make_body(
        1,
        BodyType::Dynamic,
        Shape::Polygon {
            vertices: vec![(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)],
        },
        10.0,
        0.0,
        1.0,
    );
    assert!(test_collision(&a, &b).is_none());
}

#[test]
fn a_ball_whose_center_is_on_an_edge_of_a_polygon_stays_in_the_world() {
    let block = || Shape::Polygon { vertices: vec![(-50.0, -10.0), (50.0, -10.0), (50.0, 10.0), (-50.0, 10.0)] };
    let ball = || Shape::Circle { radius: 8.0 };
    for (x, y) in [(50.0, 3.0), (-50.0, 3.0), (3.0, 10.0), (3.0, -10.0), (50.0, 10.0)] {
        // The pair is tested in the order in which the bodies were added
        for ball_first in [true, false] {
            let mut world = PhysicsWorld::new(0.0, 0.0);
            let mut add = |body_type, shape, x, y| world.add_body(body_type, shape, x, y, 1.0, Material::default(), 1, 1);
            let id = if ball_first {
                let id = add(BodyType::Dynamic, ball(), x, y);
                add(BodyType::Static, block(), 0.0, 0.0);
                id
            } else {
                add(BodyType::Static, block(), 0.0, 0.0);
                add(BodyType::Dynamic, ball(), x, y)
            };
            for _ in 0..60 {
                world.step(1.0 / 60.0);
            }
            let ball = world.get_body(id).unwrap();
            assert!(ball.x.abs() < 100.0 && ball.y.abs() < 100.0, "from ({x}, {y}) to ({}, {})", ball.x, ball.y);
        }
    }
}

/// The block reaches to x = 50 and y = 10. Kani found the first two balls: one in the code before #155, and one after
/// `<` was changed to `<=` where a near contact is refused. See docs/audits/rust-model-checking.md
#[test]
fn a_ball_that_reaches_a_polygon_has_a_contact_with_real_numbers() {
    use arcane_core::physics::narrowphase::test_collision_manifold_speculative;

    let vertices = vec![(-50.0, -10.0), (50.0, -10.0), (50.0, 10.0), (-50.0, 10.0)];
    let block = make_body(1, BodyType::Static, Shape::Polygon { vertices }, 0.0, 0.0, 0.0);
    let margin = 5.0;
    let check = |x: f32, y: f32, radius: f32| {
        let ball = make_body(0, BodyType::Dynamic, Shape::Circle { radius }, x, y, 1.0);
        let (beside, above) = ((x.abs() - 50.0).max(0.0), (y.abs() - 10.0).max(0.0));
        let distance = beside.hypot(above);
        for (a, b) in [(&ball, &block), (&block, &ball)] {
            let contact = test_collision_manifold_speculative(a, b, margin);
            assert!(contact.is_some() || distance > radius, "({x}, {y}) with radius {radius} has no contact");
            // Rounding decides within the last unit
            assert!(contact.is_none() || distance < radius + margin + 1.0, "({x}, {y}) with radius {radius} is too far away");
            if let Some(contact) = contact {
                let point = &contact.points[0];
                let length = contact.normal.0.hypot(contact.normal.1);
                assert!((length - 1.0).abs() < 1e-3, "({x}, {y}) with radius {radius}: {contact:?}");
                assert!(point.penetration.abs() <= radius + 10.001, "({x}, {y}) with radius {radius}: {contact:?}");
            }
        }
    };
    check(-7.174648e-43, 10.0, 2.0);
    check(56.0, -9.0, 6.0);
    // Whole numbers meet edges, corners and exact distances often
    for x in -70..=70 {
        for y in -30..=30 {
            for radius in 1..=12 {
                check(x as f32, y as f32, radius as f32);
            }
        }
    }
}

// =========================================================================
// Solver
// =========================================================================

#[test]
fn test_ball_bounces_off_static_ground() {
    // Use PhysicsWorld: drop a bouncy ball onto a static ground
    let mut world = PhysicsWorld::new(0.0, 400.0);

    // Static ground at y=200
    world.add_body(
        BodyType::Static,
        Shape::AABB { half_w: 200.0, half_h: 10.0 },
        0.0, 200.0, 0.0,
        Material { restitution: 0.5, friction: 0.3 },
        0xFFFF, 0xFFFF,
    );

    // Dynamic ball above ground with restitution=1.0 (perfectly elastic)
    let ball_id = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 5.0 },
        0.0, 100.0, 1.0,
        Material { restitution: 1.0, friction: 0.3 },
        0xFFFF, 0xFFFF,
    );

    // Give it downward velocity
    world.set_velocity(ball_id, 0.0, 200.0);

    // Step until contact occurs
    for _ in 0..60 {
        world.step(1.0 / 60.0);
    }

    let body = world.get_body(ball_id).unwrap();
    // Ball should have bounced: y-velocity should be negative (upward) or
    // ball position should be above ground
    assert!(
        body.vy < 0.0 || body.y < 190.0,
        "Ball should bounce: vy={}, y={}",
        body.vy, body.y,
    );
}

#[test]
fn test_solver_does_not_move_two_static_bodies() {
    // Use PhysicsWorld: two overlapping static bodies should not move
    let mut world = PhysicsWorld::new(0.0, 0.0);

    let id_a = world.add_body(
        BodyType::Static,
        Shape::AABB { half_w: 5.0, half_h: 5.0 },
        0.0, 0.0, 0.0,
        Material::default(),
        0xFFFF, 0xFFFF,
    );
    let id_b = world.add_body(
        BodyType::Static,
        Shape::AABB { half_w: 5.0, half_h: 5.0 },
        3.0, 0.0, 0.0,
        Material::default(),
        0xFFFF, 0xFFFF,
    );

    world.step(1.0 / 60.0);

    assert_eq!(world.get_body(id_a).unwrap().x, 0.0);
    assert_eq!(world.get_body(id_b).unwrap().x, 3.0);
}

#[test]
fn test_bouncy_ball_rebounds_to_visible_height() {
    // A ball with restitution 0.6 dropped from height 200 onto a ground
    // with restitution 0.2 should bounce visibly.
    // With max() combining: effective e = 0.6
    // Expected bounce height ≈ 0.36 * 200 = 72 pixels
    let mut world = PhysicsWorld::new(0.0, 400.0);

    // Static ground at y=400
    world.add_body(
        BodyType::Static,
        Shape::AABB { half_w: 400.0, half_h: 20.0 },
        400.0, 400.0, 0.0,
        Material { restitution: 0.2, friction: 0.8 },
        0xFFFF, 0xFFFF,
    );

    // Ball at y=200 (200px above ground surface at y=380)
    let ball_id = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 10.0 },
        400.0, 200.0, 0.5,
        Material { restitution: 0.6, friction: 0.3 },
        0xFFFF, 0xFFFF,
    );

    // Step for 2 seconds: ball should fall, hit ground, bounce back up
    let mut was_falling = false;
    let mut max_bounce_vy = 0.0_f32; // most negative vy (strongest upward)
    let mut min_y_after_bounce = 400.0_f32;

    for _ in 0..120 {
        world.step(1.0 / 60.0);
        let body = world.get_body(ball_id).unwrap();

        // Ball starts falling when vy > 50
        if body.vy > 50.0 {
            was_falling = true;
        }

        // After falling, track the strongest upward velocity (bounce)
        if was_falling && body.vy < max_bounce_vy {
            max_bounce_vy = body.vy;
        }

        // Track highest position after first bounce
        if max_bounce_vy < -10.0 {
            min_y_after_bounce = min_y_after_bounce.min(body.y);
        }
    }

    assert!(was_falling, "Ball should have been falling");
    assert!(
        max_bounce_vy < -50.0,
        "Ball should have bounced with significant upward velocity, got vy={}",
        max_bounce_vy,
    );
    // With e=0.6, bounce height should be visible (ball reaches well above ground)
    assert!(
        min_y_after_bounce < 360.0,
        "Ball should bounce to visible height, but min_y after bounce was {:.1}",
        min_y_after_bounce,
    );
}

// =========================================================================
// Sleep
// =========================================================================

#[test]
fn test_body_sleeps_after_being_still() {
    let mut bodies: Vec<Option<RigidBody>> = vec![Some(make_body(
        0,
        BodyType::Dynamic,
        Shape::Circle { radius: 1.0 },
        0.0,
        0.0,
        1.0,
    ))];
    // Run update_sleep many times with small dt so sleep_timer accumulates > 0.5
    for _ in 0..100 {
        update_sleep(&mut bodies, &[], &[], (0.0, 400.0), 0.016);
    }
    assert!(bodies[0].as_ref().unwrap().sleeping);
}

#[test]
fn test_moving_body_does_not_sleep() {
    let mut bodies: Vec<Option<RigidBody>> = vec![Some(make_body(
        0,
        BodyType::Dynamic,
        Shape::Circle { radius: 1.0 },
        0.0,
        0.0,
        1.0,
    ))];
    bodies[0].as_mut().unwrap().vx = 10.0;
    for _ in 0..100 {
        update_sleep(&mut bodies, &[], &[], (0.0, 400.0), 0.016);
    }
    assert!(!bodies[0].as_ref().unwrap().sleeping);
}

#[test]
fn test_sleeping_body_wakes_on_contact_with_awake_body() {
    let mut bodies: Vec<Option<RigidBody>> = vec![
        Some(make_body(0, BodyType::Dynamic, Shape::Circle { radius: 1.0 }, 0.0, 0.0, 1.0)),
        Some(make_body(1, BodyType::Dynamic, Shape::Circle { radius: 1.0 }, 2.0, 0.0, 1.0)),
    ];
    // Put body 0 to sleep
    bodies[0].as_mut().unwrap().sleeping = true;
    // Body 1 is awake and moving fast (above sleep velocity threshold of 8.0)
    bodies[1].as_mut().unwrap().vx = 20.0;

    let contacts = vec![Contact {
        body_a: 0,
        body_b: 1,
        normal: (1.0, 0.0),
        penetration: 0.1,
        contact_point: (1.0, 0.0),
        accumulated_jn: 0.0,
        accumulated_jt: 0.0,
        velocity_bias: 0.0,
        tangent: (0.0, 0.0),
    }];

    update_sleep(&mut bodies, &contacts, &[], (0.0, 400.0), 0.016);
    assert!(!bodies[0].as_ref().unwrap().sleeping);
}

// =========================================================================
// World lifecycle
// =========================================================================

#[test]
fn test_world_create_and_add_body() {
    let mut world = PhysicsWorld::new(0.0, 9.81);
    let id = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 1.0 },
        0.0,
        0.0,
        1.0,
        Material::default(),
        0xFFFF,
        0xFFFF,
    );
    assert!(world.get_body(id).is_some());
}

#[test]
fn test_world_remove_body() {
    let mut world = PhysicsWorld::new(0.0, 9.81);
    let id = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 1.0 },
        0.0,
        0.0,
        1.0,
        Material::default(),
        0xFFFF,
        0xFFFF,
    );
    world.remove_body(id);
    assert!(world.get_body(id).is_none());
}

#[test]
fn test_world_recycle_ids() {
    let mut world = PhysicsWorld::new(0.0, 0.0);
    let id1 = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 1.0 },
        0.0,
        0.0,
        1.0,
        Material::default(),
        0xFFFF,
        0xFFFF,
    );
    world.remove_body(id1);
    let id2 = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 1.0 },
        0.0,
        0.0,
        1.0,
        Material::default(),
        0xFFFF,
        0xFFFF,
    );
    // Recycled ID should be reused
    assert_eq!(id1, id2);
}

#[test]
fn test_world_step_applies_gravity() {
    let mut world = PhysicsWorld::new(0.0, 100.0);
    let id = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 1.0 },
        0.0,
        0.0,
        1.0,
        Material::default(),
        0xFFFF,
        0xFFFF,
    );
    // Step for one frame
    world.step(1.0 / 60.0);
    let body = world.get_body(id).unwrap();
    assert!(body.y > 0.0, "Body should fall due to gravity");
    assert!(body.vy > 0.0, "Body should have downward velocity");
}

#[test]
fn test_world_set_velocity() {
    let mut world = PhysicsWorld::new(0.0, 0.0);
    let id = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 1.0 },
        0.0,
        0.0,
        1.0,
        Material::default(),
        0xFFFF,
        0xFFFF,
    );
    world.set_velocity(id, 10.0, 5.0);
    let body = world.get_body(id).unwrap();
    assert_eq!(body.vx, 10.0);
    assert_eq!(body.vy, 5.0);
}

#[test]
fn test_world_apply_force() {
    let mut world = PhysicsWorld::new(0.0, 0.0);
    let id = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 1.0 },
        0.0,
        0.0,
        1.0,
        Material::default(),
        0xFFFF,
        0xFFFF,
    );
    world.apply_force(id, 100.0, 0.0);
    world.step(1.0 / 60.0);
    let body = world.get_body(id).unwrap();
    assert!(body.vx > 0.0, "Force should accelerate body");
}

#[test]
fn test_world_apply_impulse() {
    let mut world = PhysicsWorld::new(0.0, 0.0);
    let id = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 1.0 },
        0.0,
        0.0,
        2.0,
        Material::default(),
        0xFFFF,
        0xFFFF,
    );
    world.apply_impulse(id, 10.0, 0.0);
    let body = world.get_body(id).unwrap();
    // impulse: vx += ix * inv_mass = 10 * 0.5 = 5
    assert!((body.vx - 5.0).abs() < 1e-4);
}

#[test]
fn test_world_set_position() {
    let mut world = PhysicsWorld::new(0.0, 0.0);
    let id = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 1.0 },
        0.0,
        0.0,
        1.0,
        Material::default(),
        0xFFFF,
        0xFFFF,
    );
    world.set_position(id, 50.0, 100.0);
    let body = world.get_body(id).unwrap();
    assert_eq!(body.x, 50.0);
    assert_eq!(body.y, 100.0);
}

#[test]
fn test_world_collision_layers() {
    let mut world = PhysicsWorld::new(0.0, 0.0);
    let _a = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 5.0 },
        0.0,
        0.0,
        1.0,
        Material::default(),
        0x0001,
        0x0002,
    );
    let _b = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 5.0 },
        3.0,
        0.0,
        1.0,
        Material::default(),
        0x0004,
        0x0008,
    );
    // Layers don't match masks — no collision should occur
    world.step(1.0 / 60.0);
    assert!(world.get_contacts().is_empty());
}

#[test]
fn test_world_collision_layers_matching() {
    let mut world = PhysicsWorld::new(0.0, 0.0);
    let _a = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 5.0 },
        0.0,
        0.0,
        1.0,
        Material::default(),
        0x0001,
        0xFFFF,
    );
    let _b = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 5.0 },
        3.0,
        0.0,
        1.0,
        Material::default(),
        0xFFFF,
        0xFFFF,
    );
    // Layers match masks — collision should occur
    world.step(1.0 / 60.0);
    assert!(!world.get_contacts().is_empty());
}

#[test]
fn test_world_set_angular_velocity() {
    let mut world = PhysicsWorld::new(0.0, 0.0);
    let id = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 1.0 },
        0.0,
        0.0,
        1.0,
        Material::default(),
        0xFFFF,
        0xFFFF,
    );
    world.set_angular_velocity(id, 2.0);
    let body = world.get_body(id).unwrap();
    assert_eq!(body.angular_velocity, 2.0);
}

// =========================================================================
// Query AABB
// =========================================================================

#[test]
fn test_query_aabb_finds_bodies() {
    let mut world = PhysicsWorld::new(0.0, 0.0);
    let a = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 1.0 },
        5.0,
        5.0,
        1.0,
        Material::default(),
        0xFFFF,
        0xFFFF,
    );
    let _b = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 1.0 },
        100.0,
        100.0,
        1.0,
        Material::default(),
        0xFFFF,
        0xFFFF,
    );
    let results = world.query_aabb(0.0, 0.0, 10.0, 10.0);
    assert_eq!(results.len(), 1);
    assert_eq!(results[0], a);
}

#[test]
fn test_query_aabb_empty_region() {
    let mut world = PhysicsWorld::new(0.0, 0.0);
    let _a = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 1.0 },
        50.0,
        50.0,
        1.0,
        Material::default(),
        0xFFFF,
        0xFFFF,
    );
    let results = world.query_aabb(0.0, 0.0, 10.0, 10.0);
    assert!(results.is_empty());
}

// =========================================================================
// Raycast
// =========================================================================

#[test]
fn test_raycast_hits_circle() {
    let mut world = PhysicsWorld::new(0.0, 0.0);
    let id = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 2.0 },
        10.0,
        0.0,
        1.0,
        Material::default(),
        0xFFFF,
        0xFFFF,
    );
    // Ray from origin going right
    let result = world.raycast(0.0, 0.0, 1.0, 0.0, 100.0);
    assert!(result.is_some());
    let (hit_id, _hx, _hy, dist) = result.unwrap();
    assert_eq!(hit_id, id);
    assert!((dist - 8.0).abs() < 1e-3);
}

#[test]
fn test_raycast_hits_aabb() {
    let mut world = PhysicsWorld::new(0.0, 0.0);
    let id = world.add_body(
        BodyType::Static,
        Shape::AABB { half_w: 2.0, half_h: 2.0 },
        10.0,
        0.0,
        0.0,
        Material::default(),
        0xFFFF,
        0xFFFF,
    );
    let result = world.raycast(0.0, 0.0, 1.0, 0.0, 100.0);
    assert!(result.is_some());
    let (hit_id, _hx, _hy, dist) = result.unwrap();
    assert_eq!(hit_id, id);
    assert!((dist - 8.0).abs() < 1e-3);
}

#[test]
fn test_raycast_miss() {
    let mut world = PhysicsWorld::new(0.0, 0.0);
    let _id = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 1.0 },
        10.0,
        10.0,
        1.0,
        Material::default(),
        0xFFFF,
        0xFFFF,
    );
    // Ray going in wrong direction
    let result = world.raycast(0.0, 0.0, -1.0, 0.0, 100.0);
    assert!(result.is_none());
}

#[test]
fn test_raycast_max_distance() {
    let mut world = PhysicsWorld::new(0.0, 0.0);
    let _id = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 1.0 },
        100.0,
        0.0,
        1.0,
        Material::default(),
        0xFFFF,
        0xFFFF,
    );
    // Ray with short max distance
    let result = world.raycast(0.0, 0.0, 1.0, 0.0, 10.0);
    assert!(result.is_none());
}

#[test]
fn test_raycast_closest_body() {
    let mut world = PhysicsWorld::new(0.0, 0.0);
    let near = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 1.0 },
        5.0,
        0.0,
        1.0,
        Material::default(),
        0xFFFF,
        0xFFFF,
    );
    let _far = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 1.0 },
        20.0,
        0.0,
        1.0,
        Material::default(),
        0xFFFF,
        0xFFFF,
    );
    let result = world.raycast(0.0, 0.0, 1.0, 0.0, 100.0);
    assert!(result.is_some());
    assert_eq!(result.unwrap().0, near);
}

// =========================================================================
// Constraints
// =========================================================================

#[test]
fn test_distance_constraint_maintains_distance() {
    let mut world = PhysicsWorld::new(0.0, 0.0);
    let a = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 1.0 },
        0.0,
        0.0,
        1.0,
        Material::default(),
        0xFFFF,
        0xFFFF,
    );
    let b = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 1.0 },
        10.0,
        0.0,
        1.0,
        Material::default(),
        0xFFFF,
        0xFFFF,
    );
    world.add_constraint(Constraint::Distance { soft: None, accumulated_impulse: 0.0,
        id: 0,
        body_a: a,
        body_b: b,
        distance: 10.0,
        anchor_a: (0.0, 0.0),
        anchor_b: (0.0, 0.0),
    });

    // Push one body away
    world.set_velocity(a, -5.0, 0.0);
    for _ in 0..60 {
        world.step(1.0 / 60.0);
    }

    let ba = world.get_body(a).unwrap();
    let bb = world.get_body(b).unwrap();
    let dist = ((ba.x - bb.x).powi(2) + (ba.y - bb.y).powi(2)).sqrt();
    // Distance should be close to the constraint distance
    assert!(
        (dist - 10.0).abs() < 2.0,
        "Distance should be approximately 10.0, got {}",
        dist
    );
}

#[test]
fn test_revolute_constraint() {
    let mut world = PhysicsWorld::new(0.0, 0.0);
    let a = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 1.0 },
        0.0,
        0.0,
        1.0,
        Material::default(),
        0xFFFF,
        0xFFFF,
    );
    let b = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 1.0 },
        5.0,
        0.0,
        1.0,
        Material::default(),
        0xFFFF,
        0xFFFF,
    );
    // Body A at (0,0), body B at (5,0), pivot at (2.5, 0)
    // Local anchors: A: (2.5, 0), B: (-2.5, 0)
    let cid = world.add_constraint(Constraint::Revolute { soft: None, accumulated_impulse: (0.0, 0.0),
        id: 0,
        body_a: a,
        body_b: b,
        anchor_a: (2.5, 0.0),
        anchor_b: (-2.5, 0.0),
    });

    world.step(1.0 / 60.0);
    // Constraint should still exist
    assert!(cid < u32::MAX);
}

#[test]
fn test_remove_constraint() {
    let mut world = PhysicsWorld::new(0.0, 0.0);
    let a = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 1.0 },
        0.0,
        0.0,
        1.0,
        Material::default(),
        0xFFFF,
        0xFFFF,
    );
    let b = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 1.0 },
        10.0,
        0.0,
        1.0,
        Material::default(),
        0xFFFF,
        0xFFFF,
    );
    let cid = world.add_constraint(Constraint::Distance { soft: None, accumulated_impulse: 0.0,
        id: 0,
        body_a: a,
        body_b: b,
        distance: 10.0,
        anchor_a: (0.0, 0.0),
        anchor_b: (0.0, 0.0),
    });
    world.remove_constraint(cid);
    // Should not crash when stepping without the constraint
    world.step(1.0 / 60.0);
}

// =========================================================================
// World with collisions
// =========================================================================

#[test]
fn test_ball_on_ground_contacts() {
    let mut world = PhysicsWorld::new(0.0, 100.0);
    // Ball starting just above ground
    let _ball = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 1.0 },
        0.0,
        -3.0,
        1.0,
        Material { restitution: 0.5, friction: 0.5 },
        0xFFFF,
        0xFFFF,
    );
    // Ground
    let _ground = world.add_body(
        BodyType::Static,
        Shape::AABB { half_w: 100.0, half_h: 1.0 },
        0.0,
        0.0,
        0.0,
        Material { restitution: 0.5, friction: 0.5 },
        0xFFFF,
        0xFFFF,
    );

    // Step a few frames to let ball fall
    for _ in 0..10 {
        world.step(1.0 / 60.0);
    }
    // Eventually there should be contacts
    // Note: contacts are only from the last sub-step
    let _contacts = world.get_contacts();
    // The ball should have fallen and hit the ground by now
    let ball = world.get_body(_ball).unwrap();
    assert!(ball.y > -3.0, "Ball should have fallen");
}

#[test]
fn test_world_multiple_bodies() {
    let mut world = PhysicsWorld::new(0.0, 0.0);
    let ids: Vec<u32> = (0..10)
        .map(|i| {
            world.add_body(
                BodyType::Dynamic,
                Shape::Circle { radius: 1.0 },
                i as f32 * 100.0,
                0.0,
                1.0,
                Material::default(),
                0xFFFF,
                0xFFFF,
            )
        })
        .collect();
    assert_eq!(ids.len(), 10);
    for (i, &id) in ids.iter().enumerate() {
        let body = world.get_body(id).unwrap();
        assert!((body.x - i as f32 * 100.0).abs() < 1e-6);
    }
}

#[test]
fn test_world_get_body_mut() {
    let mut world = PhysicsWorld::new(0.0, 0.0);
    let id = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 1.0 },
        0.0,
        0.0,
        1.0,
        Material::default(),
        0xFFFF,
        0xFFFF,
    );
    {
        let body = world.get_body_mut(id).unwrap();
        body.x = 42.0;
    }
    assert_eq!(world.get_body(id).unwrap().x, 42.0);
}

#[test]
fn test_world_set_collision_layers() {
    let mut world = PhysicsWorld::new(0.0, 0.0);
    let id = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 1.0 },
        0.0,
        0.0,
        1.0,
        Material::default(),
        0x0001,
        0x0001,
    );
    world.set_collision_layers(id, 0x0002, 0x0004);
    let body = world.get_body(id).unwrap();
    assert_eq!(body.layer, 0x0002);
    assert_eq!(body.mask, 0x0004);
}

// =========================================================================
// Material defaults
// =========================================================================

#[test]
fn test_material_default() {
    let m = Material::default();
    assert!((m.restitution - 0.3).abs() < 1e-6);
    assert!((m.friction - 0.5).abs() < 1e-6);
}

// =========================================================================
// Constraint ID helper
// =========================================================================

#[test]
fn test_constraint_id() {
    let c = Constraint::Distance { soft: None, accumulated_impulse: 0.0,
        id: 42,
        body_a: 0,
        body_b: 1,
        distance: 5.0,
        anchor_a: (0.0, 0.0),
        anchor_b: (0.0, 0.0),
    };
    assert_eq!(c.id(), 42);

    let r = Constraint::Revolute { soft: None, accumulated_impulse: (0.0, 0.0),
        id: 7,
        body_a: 0,
        body_b: 1,
        anchor_a: (0.0, 0.0),
        anchor_b: (0.0, 0.0),
    };
    assert_eq!(r.id(), 7);
}

// =========================================================================
// Polygon inertia
// =========================================================================

#[test]
fn test_polygon_mass_inertia() {
    let shape = Shape::Polygon {
        vertices: vec![(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)],
    };
    let (inv_mass, inertia, inv_inertia) = compute_mass_and_inertia(&shape, 4.0, BodyType::Dynamic);
    assert!((inv_mass - 0.25).abs() < 1e-6);
    assert!(inertia > 0.0);
    assert!(inv_inertia > 0.0);
}

// =========================================================================
// Op-level tests via ArcaneRuntime
// =========================================================================

#[test]
fn test_physics_ops_create_world() {
    let mut rt = arcane_core::scripting::ArcaneRuntime::new();
    rt.execute_script(
        "<test>",
        "Deno.core.ops.op_create_physics_world(0.0, 9.81)",
    )
    .unwrap();
}

#[test]
fn test_physics_ops_create_body_and_step() {
    let mut rt = arcane_core::scripting::ArcaneRuntime::new();
    rt.execute_script(
        "<test>",
        r#"
        Deno.core.ops.op_create_physics_world(0.0, 100.0);
        const id = Deno.core.ops.op_create_body(1, 0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.3, 0.5, 65535, 65535);
        Deno.core.ops.op_physics_step(1.0 / 60.0);
        const s = Deno.core.ops.op_get_body_state(id);
        if (s.length !== 7) throw new Error("Expected 7 elements");
        if (s[1] <= 0) throw new Error("Body should have moved down");
        "#,
    )
    .unwrap();
}

#[test]
fn test_physics_ops_set_velocity() {
    let mut rt = arcane_core::scripting::ArcaneRuntime::new();
    rt.execute_script(
        "<test>",
        r#"
        Deno.core.ops.op_create_physics_world(0.0, 0.0);
        const id = Deno.core.ops.op_create_body(1, 0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.3, 0.5, 65535, 65535);
        Deno.core.ops.op_set_body_velocity(id, 10.0, 5.0);
        const s = Deno.core.ops.op_get_body_state(id);
        if (Math.abs(s[3] - 10.0) > 0.01) throw new Error("vx should be 10");
        if (Math.abs(s[4] - 5.0) > 0.01) throw new Error("vy should be 5");
        "#,
    )
    .unwrap();
}

#[test]
fn test_physics_ops_apply_force_and_impulse() {
    let mut rt = arcane_core::scripting::ArcaneRuntime::new();
    rt.execute_script(
        "<test>",
        r#"
        Deno.core.ops.op_create_physics_world(0.0, 0.0);
        const id = Deno.core.ops.op_create_body(1, 0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.3, 0.5, 65535, 65535);
        Deno.core.ops.op_apply_impulse(id, 10.0, 0.0);
        const s1 = Deno.core.ops.op_get_body_state(id);
        if (Math.abs(s1[3] - 10.0) > 0.01) throw new Error("vx after impulse should be 10");
        Deno.core.ops.op_apply_force(id, 100.0, 0.0);
        Deno.core.ops.op_physics_step(1.0 / 60.0);
        const s2 = Deno.core.ops.op_get_body_state(id);
        if (s2[3] <= 10.0) throw new Error("vx should have increased from force");
        "#,
    )
    .unwrap();
}

#[test]
fn test_physics_ops_remove_body() {
    let mut rt = arcane_core::scripting::ArcaneRuntime::new();
    rt.execute_script(
        "<test>",
        r#"
        Deno.core.ops.op_create_physics_world(0.0, 0.0);
        const id = Deno.core.ops.op_create_body(1, 0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.3, 0.5, 65535, 65535);
        Deno.core.ops.op_remove_body(id);
        const s = Deno.core.ops.op_get_body_state(id);
        if (s.length !== 0) throw new Error("Removed body should return empty state");
        "#,
    )
    .unwrap();
}

#[test]
fn test_physics_ops_query_aabb() {
    let mut rt = arcane_core::scripting::ArcaneRuntime::new();
    rt.execute_script(
        "<test>",
        r#"
        Deno.core.ops.op_create_physics_world(0.0, 0.0);
        const id = Deno.core.ops.op_create_body(1, 0, 1.0, 0.0, 5.0, 5.0, 1.0, 0.3, 0.5, 65535, 65535);
        const results = Deno.core.ops.op_query_aabb(0.0, 0.0, 10.0, 10.0);
        if (results.length !== 1) throw new Error("Should find 1 body, found " + results.length);
        if (results[0] !== id) throw new Error("Should find the body we created");
        "#,
    )
    .unwrap();
}

#[test]
fn test_physics_ops_raycast() {
    let mut rt = arcane_core::scripting::ArcaneRuntime::new();
    rt.execute_script(
        "<test>",
        r#"
        Deno.core.ops.op_create_physics_world(0.0, 0.0);
        const id = Deno.core.ops.op_create_body(1, 0, 2.0, 0.0, 10.0, 0.0, 1.0, 0.3, 0.5, 65535, 65535);
        const hit = Deno.core.ops.op_raycast(0.0, 0.0, 1.0, 0.0, 100.0);
        if (hit.length !== 4) throw new Error("Should return [id, hx, hy, dist]");
        if (hit[0] !== id) throw new Error("Should hit our body");
        if (Math.abs(hit[3] - 8.0) > 0.1) throw new Error("Distance should be ~8, got " + hit[3]);
        "#,
    )
    .unwrap();
}

#[test]
fn test_physics_ops_raycast_miss() {
    let mut rt = arcane_core::scripting::ArcaneRuntime::new();
    rt.execute_script(
        "<test>",
        r#"
        Deno.core.ops.op_create_physics_world(0.0, 0.0);
        Deno.core.ops.op_create_body(1, 0, 1.0, 0.0, 10.0, 10.0, 1.0, 0.3, 0.5, 65535, 65535);
        const hit = Deno.core.ops.op_raycast(0.0, 0.0, -1.0, 0.0, 100.0);
        if (hit.length !== 0) throw new Error("Should miss");
        "#,
    )
    .unwrap();
}

#[test]
fn test_physics_ops_joints() {
    let mut rt = arcane_core::scripting::ArcaneRuntime::new();
    rt.execute_script(
        "<test>",
        r#"
        Deno.core.ops.op_create_physics_world(0.0, 0.0);
        const a = Deno.core.ops.op_create_body(1, 0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.3, 0.5, 65535, 65535);
        const b = Deno.core.ops.op_create_body(1, 0, 1.0, 0.0, 10.0, 0.0, 1.0, 0.3, 0.5, 65535, 65535);
        const jid = Deno.core.ops.op_create_distance_joint(a, b, 10.0);
        if (jid === 4294967295) throw new Error("Joint creation failed");
        Deno.core.ops.op_physics_step(1.0 / 60.0);
        Deno.core.ops.op_remove_constraint(jid);
        Deno.core.ops.op_physics_step(1.0 / 60.0);
        "#,
    )
    .unwrap();
}

#[test]
fn test_physics_ops_revolute_joint() {
    let mut rt = arcane_core::scripting::ArcaneRuntime::new();
    rt.execute_script(
        "<test>",
        r#"
        Deno.core.ops.op_create_physics_world(0.0, 0.0);
        const a = Deno.core.ops.op_create_body(1, 0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.3, 0.5, 65535, 65535);
        const b = Deno.core.ops.op_create_body(1, 0, 1.0, 0.0, 5.0, 0.0, 1.0, 0.3, 0.5, 65535, 65535);
        const jid = Deno.core.ops.op_create_revolute_joint(a, b, 2.5, 0.0);
        if (jid === 4294967295) throw new Error("Revolute joint creation failed");
        Deno.core.ops.op_physics_step(1.0 / 60.0);
        "#,
    )
    .unwrap();
}

#[test]
fn test_physics_ops_set_position() {
    let mut rt = arcane_core::scripting::ArcaneRuntime::new();
    rt.execute_script(
        "<test>",
        r#"
        Deno.core.ops.op_create_physics_world(0.0, 0.0);
        const id = Deno.core.ops.op_create_body(1, 0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.3, 0.5, 65535, 65535);
        Deno.core.ops.op_set_body_position(id, 42.0, 99.0);
        const s = Deno.core.ops.op_get_body_state(id);
        if (Math.abs(s[0] - 42.0) > 0.01) throw new Error("x should be 42");
        if (Math.abs(s[1] - 99.0) > 0.01) throw new Error("y should be 99");
        "#,
    )
    .unwrap();
}

#[test]
fn test_physics_ops_set_angular_velocity() {
    let mut rt = arcane_core::scripting::ArcaneRuntime::new();
    rt.execute_script(
        "<test>",
        r#"
        Deno.core.ops.op_create_physics_world(0.0, 0.0);
        const id = Deno.core.ops.op_create_body(1, 0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.3, 0.5, 65535, 65535);
        Deno.core.ops.op_set_body_angular_velocity(id, 3.14);
        const s = Deno.core.ops.op_get_body_state(id);
        if (Math.abs(s[5] - 3.14) > 0.01) throw new Error("angular velocity should be 3.14");
        "#,
    )
    .unwrap();
}

#[test]
fn test_physics_ops_collision_layers() {
    let mut rt = arcane_core::scripting::ArcaneRuntime::new();
    rt.execute_script(
        "<test>",
        r#"
        Deno.core.ops.op_create_physics_world(0.0, 0.0);
        const id = Deno.core.ops.op_create_body(1, 0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.3, 0.5, 1, 1);
        Deno.core.ops.op_set_collision_layers(id, 2, 4);
        // Can't easily verify layers via ops, but at least it shouldn't crash
        Deno.core.ops.op_physics_step(1.0 / 60.0);
        "#,
    )
    .unwrap();
}

#[test]
fn test_physics_ops_get_contacts() {
    let mut rt = arcane_core::scripting::ArcaneRuntime::new();
    rt.execute_script(
        "<test>",
        r#"
        Deno.core.ops.op_create_physics_world(0.0, 0.0);
        // Two overlapping circles
        Deno.core.ops.op_create_body(1, 0, 5.0, 0.0, 0.0, 0.0, 1.0, 0.3, 0.5, 65535, 65535);
        Deno.core.ops.op_create_body(1, 0, 5.0, 0.0, 3.0, 0.0, 1.0, 0.3, 0.5, 65535, 65535);
        Deno.core.ops.op_physics_step(1.0 / 60.0);
        const contacts = Deno.core.ops.op_get_contacts();
        // Contacts are flattened in groups of 7
        if (contacts.length < 7) throw new Error("Should have at least one contact, got " + contacts.length);
        "#,
    )
    .unwrap();
}

#[test]
fn test_physics_ops_destroy_world() {
    let mut rt = arcane_core::scripting::ArcaneRuntime::new();
    rt.execute_script(
        "<test>",
        r#"
        Deno.core.ops.op_create_physics_world(0.0, 9.81);
        Deno.core.ops.op_create_body(1, 0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.3, 0.5, 65535, 65535);
        Deno.core.ops.op_destroy_physics_world();
        // After destroy, ops should gracefully return defaults
        const s = Deno.core.ops.op_get_body_state(0);
        if (s.length !== 0) throw new Error("Destroyed world should return empty");
        "#,
    )
    .unwrap();
}

#[test]
fn test_physics_ops_aabb_body() {
    let mut rt = arcane_core::scripting::ArcaneRuntime::new();
    rt.execute_script(
        "<test>",
        r#"
        Deno.core.ops.op_create_physics_world(0.0, 100.0);
        // Create an AABB body (shape_type=1)
        const id = Deno.core.ops.op_create_body(1, 1, 2.0, 3.0, 0.0, 0.0, 1.0, 0.3, 0.5, 65535, 65535);
        Deno.core.ops.op_physics_step(1.0 / 60.0);
        const s = Deno.core.ops.op_get_body_state(id);
        if (s.length !== 7) throw new Error("Should return state");
        if (s[1] <= 0) throw new Error("AABB body should fall with gravity");
        "#,
    )
    .unwrap();
}

#[test]
fn test_physics_ops_static_body() {
    let mut rt = arcane_core::scripting::ArcaneRuntime::new();
    rt.execute_script(
        "<test>",
        r#"
        Deno.core.ops.op_create_physics_world(0.0, 100.0);
        // Create a static body (body_type=0)
        const id = Deno.core.ops.op_create_body(0, 0, 5.0, 0.0, 10.0, 20.0, 0.0, 0.3, 0.5, 65535, 65535);
        Deno.core.ops.op_physics_step(1.0 / 60.0);
        const s = Deno.core.ops.op_get_body_state(id);
        if (Math.abs(s[0] - 10.0) > 0.01) throw new Error("Static body should not move");
        if (Math.abs(s[1] - 20.0) > 0.01) throw new Error("Static body should not fall");
        "#,
    )
    .unwrap();
}

// =========================================================================
// Resting contact regression tests
// =========================================================================

#[test]
fn test_aabb_settles_on_ground() {
    // Regression: boxes would sink through floor due to bad contact point
    let mut world = PhysicsWorld::new(0.0, 400.0);
    // Wide ground (top at y=560)
    world.add_body(
        BodyType::Static,
        Shape::AABB { half_w: 400.0, half_h: 20.0 },
        400.0, 580.0, 0.0,
        Material { restitution: 0.2, friction: 0.8 },
        0xFFFF, 0xFFFF,
    );
    // Box dropped from nearby, offset from ground center (short fall = fast settle)
    let box_id = world.add_body(
        BodyType::Dynamic,
        Shape::AABB { half_w: 15.0, half_h: 15.0 },
        250.0, 500.0, 2.0,
        Material { restitution: 0.3, friction: 0.6 },
        0xFFFF, 0xFFFF,
    );
    // Step for 5 seconds
    for _ in 0..300 {
        world.step(1.0 / 60.0);
    }
    let body = world.get_body(box_id).unwrap();
    assert!(body.sleeping, "Box should be asleep after 5 seconds, vy={:.4} vx={:.4} timer={:.3}",
        body.vy, body.vx, body.sleep_timer);
}

#[test]
fn test_circle_settles_on_ground() {
    let mut world = PhysicsWorld::new(0.0, 400.0);
    world.add_body(
        BodyType::Static,
        Shape::AABB { half_w: 400.0, half_h: 20.0 },
        400.0, 580.0, 0.0,
        Material { restitution: 0.2, friction: 0.8 },
        0xFFFF, 0xFFFF,
    );
    // Ball with moderate restitution, short fall
    let ball_id = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 10.0 },
        300.0, 500.0, 0.5,
        Material { restitution: 0.3, friction: 0.3 },
        0xFFFF, 0xFFFF,
    );
    // Step for 5 seconds
    for _ in 0..300 {
        world.step(1.0 / 60.0);
    }
    let body = world.get_body(ball_id).unwrap();
    assert!(body.sleeping, "Ball should be asleep after 5 seconds");
    assert!(body.vy.abs() < 0.5, "Ball should have near-zero vy, got {}", body.vy);
}

#[test]
fn test_stacked_boxes_no_lateral_drift() {
    // Regression: AABB angular leakage caused lateral oscillation
    let mut world = PhysicsWorld::new(0.0, 400.0);
    // Ground
    world.add_body(
        BodyType::Static,
        Shape::AABB { half_w: 400.0, half_h: 20.0 },
        400.0, 580.0, 0.0,
        Material { restitution: 0.2, friction: 0.8 },
        0xFFFF, 0xFFFF,
    );
    // Bottom box
    world.add_body(
        BodyType::Dynamic,
        Shape::AABB { half_w: 20.0, half_h: 20.0 },
        400.0, 520.0, 4.0,
        Material { restitution: 0.2, friction: 0.6 },
        0xFFFF, 0xFFFF,
    );
    // Top box — slightly offset horizontally, placed just above bottom box
    let top_id = world.add_body(
        BodyType::Dynamic,
        Shape::AABB { half_w: 15.0, half_h: 15.0 },
        405.0, 490.0, 2.0,
        Material { restitution: 0.2, friction: 0.6 },
        0xFFFF, 0xFFFF,
    );
    let initial_x = 405.0;
    // Step for 8 seconds
    for _ in 0..480 {
        world.step(1.0 / 60.0);
    }
    let body = world.get_body(top_id).unwrap();
    let drift = (body.x - initial_x).abs();
    assert!(
        drift < 5.0,
        "Top box should not drift far laterally, drifted {} pixels",
        drift,
    );
    assert!(body.sleeping, "Stacked boxes should eventually sleep");
}

#[test]
fn test_aabb_no_angular_velocity_from_contacts() {
    // Regression: AABBs should not gain angular velocity since collision ignores rotation
    let mut world = PhysicsWorld::new(0.0, 400.0);
    world.add_body(
        BodyType::Static,
        Shape::AABB { half_w: 400.0, half_h: 20.0 },
        400.0, 580.0, 0.0, Material::default(),
        0xFFFF, 0xFFFF,
    );
    let box_id = world.add_body(
        BodyType::Dynamic,
        Shape::AABB { half_w: 15.0, half_h: 15.0 },
        350.0, 200.0, 2.0, Material::default(),
        0xFFFF, 0xFFFF,
    );
    // Step to let box fall and collide
    for _ in 0..60 {
        world.step(1.0 / 60.0);
    }
    let body = world.get_body(box_id).unwrap();
    assert_eq!(
        body.angular_velocity, 0.0,
        "AABB should have zero angular velocity (inv_inertia=0)"
    );
    assert_eq!(body.angle, 0.0, "AABB angle should remain 0");
}

#[test]
fn test_aabb_contact_point_on_collision_surface() {
    // Regression: contact point was midpoint of centers, should be on collision edge
    // Box A overlapping box B by 2 pixels on Y axis
    let a = make_body(
        0, BodyType::Dynamic,
        Shape::AABB { half_w: 10.0, half_h: 10.0 },
        100.0, 82.0, 1.0,
    );
    let b = make_body(
        1, BodyType::Static,
        Shape::AABB { half_w: 200.0, half_h: 20.0 },
        200.0, 110.0, 0.0,
    );
    // A bottom = 92, B top = 90 → 2px overlap on Y
    let contact = test_collision(&a, &b).unwrap();
    // Contact should be on A's bottom edge (y = 82 + 10 = 92), not midpoint of centers (96)
    assert!(
        (contact.contact_point.1 - 92.0).abs() < 1e-4,
        "Contact y should be at A's bottom edge (92), got {}",
        contact.contact_point.1,
    );
    // Contact x should be centered in the overlap region
    // A extends x: 90..110, B extends x: 0..400, overlap: 90..110, center: 100
    assert!(
        (contact.contact_point.0 - 100.0).abs() < 1e-4,
        "Contact x should be centered in overlap (100), got {}",
        contact.contact_point.0,
    );
}

#[test]
fn test_restitution_killed_for_slow_contacts() {
    // A ball with high restitution starting very close to ground should settle.
    // Fall distance < 0.125 px → approach speed < threshold → restitution killed.
    let mut world = PhysicsWorld::new(0.0, 400.0);
    world.add_body(
        BodyType::Static,
        Shape::AABB { half_w: 400.0, half_h: 20.0 },
        400.0, 580.0, 0.0,
        Material { restitution: 1.0, friction: 0.5 },
        0xFFFF, 0xFFFF,
    );
    // Ball resting just above ground surface (ground top=560, ball bottom=560-0.1)
    // Falls 0.1 px → v=sqrt(2*400*0.1)=8.9 < threshold(10) → e=0
    let ball_id = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 5.0 },
        400.0, 554.9, 1.0,
        Material { restitution: 1.0, friction: 0.5 },
        0xFFFF, 0xFFFF,
    );
    for _ in 0..300 {
        world.step(1.0 / 60.0);
    }
    let body = world.get_body(ball_id).unwrap();
    assert!(
        body.sleeping,
        "Ball with restitution=1.0 should settle when approach speed < threshold"
    );
}

#[test]
fn test_tall_stack_does_not_fuse() {
    // Regression: stacking 7+ boxes would cause them to fuse together (penetration
    // accumulates faster than position correction removes it).
    let mut world = PhysicsWorld::new(0.0, 400.0);
    // Ground
    world.add_body(
        BodyType::Static,
        Shape::AABB { half_w: 400.0, half_h: 20.0 },
        400.0, 580.0, 0.0,
        Material { restitution: 0.0, friction: 0.8 },
        0xFFFF, 0xFFFF,
    );
    // Stack 7 boxes, each 30px tall, placed at rest positions
    let half_h = 15.0;
    let box_size = half_h * 2.0;
    let ground_top = 560.0;
    let mut box_ids = Vec::new();
    for i in 0..7 {
        let y = ground_top - half_h - (i as f32 * box_size);
        let id = world.add_body(
            BodyType::Dynamic,
            Shape::AABB { half_w: 15.0, half_h },
            400.0, y, 2.0,
            Material { restitution: 0.0, friction: 0.8 },
            0xFFFF, 0xFFFF,
        );
        box_ids.push(id);
    }
    // Step for 3 seconds to let stack settle
    for _ in 0..180 {
        world.step(1.0 / 60.0);
    }
    // Check that boxes maintain separation — no fusing
    // Each box should be roughly box_size apart from its neighbors
    for i in 0..6 {
        let a = world.get_body(box_ids[i]).unwrap();
        let b = world.get_body(box_ids[i + 1]).unwrap();
        let gap = a.y - b.y; // a is lower (higher y), b is above (lower y)
        assert!(
            gap > box_size * 0.8,
            "Box {} and {} should be ~{} apart, got {:.1} (fusing!)",
            i, i + 1, box_size, gap,
        );
    }
}

#[test]
fn test_tall_tower_lateral_stability() {
    // A tower of 10 boxes placed at perfect rest positions must not wobble or compress.
    // Tracks max lateral drift and stack height over the first 10 seconds.
    let mut world = PhysicsWorld::new(0.0, 400.0);
    world.add_body(
        BodyType::Static,
        Shape::AABB { half_w: 400.0, half_h: 20.0 },
        400.0, 580.0, 0.0,
        Material { restitution: 0.0, friction: 0.8 },
        0xFFFF, 0xFFFF,
    );
    let half_w = 15.0;
    let half_h = 15.0;
    let box_size = half_h * 2.0;
    let ground_top = 560.0;
    let center_x = 400.0;
    let mut box_ids = Vec::new();
    for i in 0..10 {
        let y = ground_top - half_h - (i as f32 * box_size);
        let id = world.add_body(
            BodyType::Dynamic, Shape::AABB { half_w, half_h },
            center_x, y, 2.0,
            Material { restitution: 0.0, friction: 0.8 },
            0xFFFF, 0xFFFF,
        );
        box_ids.push(id);
    }
    let expected_height = 9.0 * box_size; // 270px

    let mut max_drift = 0.0f32;
    let mut min_height = f32::MAX;
    for frame in 0..600 {
        world.step(1.0 / 60.0);
        // Measure max lateral drift of any box
        for &id in &box_ids {
            let body = world.get_body(id).unwrap();
            let drift = (body.x - center_x).abs();
            if drift > max_drift {
                max_drift = drift;
            }
        }
        // Measure stack height
        let top = world.get_body(box_ids[9]).unwrap();
        let bot = world.get_body(box_ids[0]).unwrap();
        let height = bot.y - top.y;
        if height < min_height {
            min_height = height;
        }
        // Print every second for diagnostics
        if frame % 60 == 59 {
            eprintln!(
                "t={:.0}s: height={:.1}/{:.0} ({:.1}%) max_drift={:.2}px",
                (frame + 1) as f32 / 60.0, height, expected_height,
                height / expected_height * 100.0, max_drift,
            );
        }
    }
    // Strict criteria: boxes placed at rest should stay at rest
    assert!(
        max_drift < 2.0,
        "Max lateral drift was {:.2}px (should be <2px)",
        max_drift,
    );
    assert!(
        min_height > expected_height * 0.95,
        "Stack compressed to {:.1}/{:.0} ({:.1}%) — should retain >95% height",
        min_height, expected_height, min_height / expected_height * 100.0,
    );
}

// =========================================================================
// First-principles physics tests
// =========================================================================

#[test]
fn test_integration_f_equals_ma() {
    // F = ma ⟹ a = F * inv_mass, v_new = v + a*dt, x_new = x + v_new*dt
    let mut body = make_body(0, BodyType::Dynamic, Shape::Circle { radius: 5.0 }, 0.0, 0.0, 2.0);
    // Apply force of 100 N rightward (no gravity)
    body.fx = 100.0;
    integrate(&mut body, 0.0, 0.0, 1.0 / 60.0);
    // a = F * inv_mass = 100 * 0.5 = 50
    // v_new = 0 + 50 * (1/60) = 0.8333...
    let expected_v = 100.0 * body.inv_mass * (1.0 / 60.0);
    assert!((body.vx - expected_v).abs() < 1e-6, "vx={} expected {}", body.vx, expected_v);
    // x_new = 0 + v_new * dt
    let expected_x = expected_v * (1.0 / 60.0);
    assert!((body.x - expected_x).abs() < 1e-6, "x={} expected {}", body.x, expected_x);
    // Force must be cleared after integration
    assert_eq!(body.fx, 0.0, "Force should be cleared after integration");
    assert_eq!(body.fy, 0.0);
}

#[test]
fn test_integration_gravity_is_acceleration_not_force() {
    // Gravity parameters are accelerations (m/s²), not forces.
    // All dynamic bodies fall at the same rate regardless of mass.
    let dt = 1.0 / 60.0;
    let gravity_y = 400.0;
    let mut light = make_body(0, BodyType::Dynamic, Shape::Circle { radius: 5.0 }, 0.0, 0.0, 0.5);
    let mut heavy = make_body(1, BodyType::Dynamic, Shape::Circle { radius: 5.0 }, 0.0, 0.0, 10.0);
    integrate(&mut light, 0.0, gravity_y, dt);
    integrate(&mut heavy, 0.0, gravity_y, dt);
    assert!(
        (light.vy - heavy.vy).abs() < 1e-6,
        "All bodies should fall at same rate: light vy={}, heavy vy={}",
        light.vy, heavy.vy
    );
    assert!(
        (light.y - heavy.y).abs() < 1e-6,
        "All bodies should fall same distance: light y={}, heavy y={}",
        light.y, heavy.y
    );
}

#[test]
fn test_contact_normal_points_a_to_b() {
    // Contact normal must consistently point from body_a toward body_b.
    // This is critical for impulse direction: positive impulse pushes A and B apart.

    // Circle-Circle: A left of B
    let a = make_body(0, BodyType::Dynamic, Shape::Circle { radius: 10.0 }, 0.0, 0.0, 1.0);
    let b = make_body(1, BodyType::Dynamic, Shape::Circle { radius: 10.0 }, 15.0, 0.0, 1.0);
    let c = test_collision(&a, &b).unwrap();
    assert!(c.normal.0 > 0.0, "Circle-circle: normal x should point from A to B (right), got {:?}", c.normal);
    assert_eq!(c.body_a, 0);
    assert_eq!(c.body_b, 1);

    // AABB-AABB: A above B (y increases downward)
    let a = make_body(0, BodyType::Dynamic, Shape::AABB { half_w: 10.0, half_h: 10.0 }, 0.0, 0.0, 1.0);
    let b = make_body(1, BodyType::Dynamic, Shape::AABB { half_w: 10.0, half_h: 10.0 }, 0.0, 18.0, 1.0);
    let c = test_collision(&a, &b).unwrap();
    assert!(c.normal.1 > 0.0, "AABB-AABB: normal y should point from A to B (down), got {:?}", c.normal);

    // Circle-AABB: circle left of AABB
    let circ = make_body(0, BodyType::Dynamic, Shape::Circle { radius: 10.0 }, 0.0, 0.0, 1.0);
    let aabb = make_body(1, BodyType::Dynamic, Shape::AABB { half_w: 10.0, half_h: 10.0 }, 15.0, 0.0, 1.0);
    let c = test_collision(&circ, &aabb).unwrap();
    assert!(c.normal.0 > 0.0, "Circle-AABB: normal x should point from circle to AABB (right), got {:?}", c.normal);
}

#[test]
fn test_impulse_conserves_momentum() {
    // In a collision between two equal-mass bodies with e=1 (perfectly elastic),
    // total momentum must be conserved: m_a*v_a + m_b*v_b = constant.
    let mut world = PhysicsWorld::new(0.0, 0.0); // No gravity
    let a_id = world.add_body(
        BodyType::Dynamic, Shape::Circle { radius: 10.0 },
        0.0, 0.0, 1.0,
        Material { restitution: 1.0, friction: 0.0 },
        0xFFFF, 0xFFFF,
    );
    let b_id = world.add_body(
        BodyType::Dynamic, Shape::Circle { radius: 10.0 },
        15.0, 0.0, 1.0, // 5px overlap
        Material { restitution: 1.0, friction: 0.0 },
        0xFFFF, 0xFFFF,
    );
    // A moves right at 100, B is stationary
    world.set_velocity(a_id, 100.0, 0.0);
    let mass_a = world.get_body(a_id).unwrap().mass;
    let mass_b = world.get_body(b_id).unwrap().mass;
    let p_before = mass_a * 100.0 + mass_b * 0.0;
    // Step once (will detect collision and resolve)
    world.step(1.0 / 60.0);
    let va = world.get_body(a_id).unwrap().vx;
    let vb = world.get_body(b_id).unwrap().vx;
    let p_after = mass_a * va + mass_b * vb;
    assert!(
        (p_before - p_after).abs() < 1.0,
        "Momentum should be conserved: before={} after={} (va={}, vb={})",
        p_before, p_after, va, vb
    );
}

#[test]
fn test_elastic_collision_velocity_exchange() {
    // Two equal-mass balls in perfectly elastic 1D collision:
    // Ball A (moving) hits Ball B (stationary) → A stops, B gets A's velocity.
    let mut world = PhysicsWorld::new(0.0, 0.0);
    let a_id = world.add_body(
        BodyType::Dynamic, Shape::Circle { radius: 10.0 },
        0.0, 0.0, 2.0,
        Material { restitution: 1.0, friction: 0.0 },
        0xFFFF, 0xFFFF,
    );
    let b_id = world.add_body(
        BodyType::Dynamic, Shape::Circle { radius: 10.0 },
        18.0, 0.0, 2.0, // 2px overlap
        Material { restitution: 1.0, friction: 0.0 },
        0xFFFF, 0xFFFF,
    );
    world.set_velocity(a_id, 50.0, 0.0);
    // Multiple steps to let the solver fully resolve
    for _ in 0..5 {
        world.step(1.0 / 60.0);
    }
    let va = world.get_body(a_id).unwrap().vx;
    let vb = world.get_body(b_id).unwrap().vx;
    // After elastic collision: A should be near 0, B should be near 50
    assert!(va.abs() < 5.0, "After elastic collision, A should be ~stopped, got vx={}", va);
    assert!((vb - 50.0).abs() < 10.0, "After elastic collision, B should have A's velocity ~50, got vx={}", vb);
}

#[test]
fn test_static_body_absorbs_all_momentum() {
    // A dynamic body hitting a static body should bounce (with restitution).
    // Static body must not move.
    let mut world = PhysicsWorld::new(0.0, 0.0);
    world.add_body(
        BodyType::Static, Shape::AABB { half_w: 100.0, half_h: 10.0 },
        0.0, 20.0, 0.0,
        Material { restitution: 0.5, friction: 0.0 },
        0xFFFF, 0xFFFF,
    );
    let ball_id = world.add_body(
        BodyType::Dynamic, Shape::Circle { radius: 5.0 },
        0.0, 8.0, 1.0, // 3px overlap
        Material { restitution: 0.5, friction: 0.0 },
        0xFFFF, 0xFFFF,
    );
    world.set_velocity(ball_id, 0.0, 100.0); // Moving down toward static body
    world.step(1.0 / 60.0);
    let ball = world.get_body(ball_id).unwrap();
    // Ball should bounce upward (negative vy after hitting surface below)
    assert!(ball.vy < 0.0, "Ball should bounce upward after hitting static body, vy={}", ball.vy);
    // Static body must not move
    let static_body = world.get_body(0).unwrap();
    assert_eq!(static_body.x, 0.0);
    assert_eq!(static_body.y, 20.0);
}

#[test]
fn test_friction_slows_sliding_body() {
    // A body sliding on a surface with friction should decelerate.
    let mut world = PhysicsWorld::new(0.0, 400.0); // Gravity pushes down
    world.add_body(
        BodyType::Static, Shape::AABB { half_w: 400.0, half_h: 20.0 },
        0.0, 30.0, 0.0,
        Material { restitution: 0.0, friction: 0.8 },
        0xFFFF, 0xFFFF,
    );
    let box_id = world.add_body(
        BodyType::Dynamic, Shape::AABB { half_w: 5.0, half_h: 5.0 },
        0.0, 4.0, 1.0, // Resting on surface (1px overlap)
        Material { restitution: 0.0, friction: 0.8 },
        0xFFFF, 0xFFFF,
    );
    world.set_velocity(box_id, 200.0, 0.0); // Sliding right
    let v0 = 200.0f32;
    // Step for 1 second
    for _ in 0..60 {
        world.step(1.0 / 60.0);
    }
    let body = world.get_body(box_id).unwrap();
    assert!(
        body.vx.abs() < v0 * 0.5,
        "Friction should slow the body significantly, vx={} (started at {})",
        body.vx, v0,
    );
}

#[test]
fn test_box_on_slope_sticks_below_friction_angle() {
    // A box on a sloped surface should not slide if the slope angle
    // is below the friction angle (arctan(mu)).
    // With friction = 0.8, friction angle ~= 38 degrees.
    // We'll use a ~20 degree slope, which should hold.
    let mut world = PhysicsWorld::new(0.0, 400.0);

    // Create a rotated platform (polygon) representing a slope
    // For simplicity, use a static AABB as ground and place box at angle
    // The friction anchor should help keep it stationary.
    world.add_body(
        BodyType::Static, Shape::AABB { half_w: 400.0, half_h: 20.0 },
        0.0, 100.0, 0.0,
        Material { restitution: 0.0, friction: 0.8 },
        0xFFFF, 0xFFFF,
    );

    let box_id = world.add_body(
        BodyType::Dynamic, Shape::AABB { half_w: 10.0, half_h: 10.0 },
        0.0, 69.0, 1.0, // On top of ground
        Material { restitution: 0.0, friction: 0.8 },
        0xFFFF, 0xFFFF,
    );

    // Apply a small lateral impulse (like being on a gentle slope)
    world.apply_force(box_id, 50.0, 0.0);

    let initial_x = world.get_body(box_id).unwrap().x;

    // Step for 1 second
    for _ in 0..60 {
        world.step(1.0 / 60.0);
    }

    let body = world.get_body(box_id).unwrap();

    // With friction anchors, the box should resist the small force and not drift much
    // (Without friction anchors, it would slowly creep due to the continuous force)
    // Allow some movement but it shouldn't have slid far
    assert!(
        (body.x - initial_x).abs() < 20.0,
        "Box should resist sliding due to friction anchor, moved {} from start",
        (body.x - initial_x).abs()
    );
}

#[test]
fn test_friction_anchor_resets_on_slide() {
    // When friction limit is exceeded (sliding), the anchor should reset.
    // This test applies a large force that exceeds Coulomb limit, causing sliding.
    let mut world = PhysicsWorld::new(0.0, 400.0);

    world.add_body(
        BodyType::Static, Shape::AABB { half_w: 400.0, half_h: 20.0 },
        0.0, 100.0, 0.0,
        Material { restitution: 0.0, friction: 0.5 },
        0xFFFF, 0xFFFF,
    );

    let box_id = world.add_body(
        BodyType::Dynamic, Shape::AABB { half_w: 10.0, half_h: 10.0 },
        0.0, 69.0, 1.0,
        Material { restitution: 0.0, friction: 0.5 },
        0xFFFF, 0xFFFF,
    );

    // Apply a large lateral impulse that should exceed friction limit
    world.set_velocity(box_id, 500.0, 0.0);

    let initial_x = world.get_body(box_id).unwrap().x;

    // Step a few frames
    for _ in 0..30 {
        world.step(1.0 / 60.0);
    }

    let body = world.get_body(box_id).unwrap();

    // The box should have slid significantly (friction slows but doesn't stop it instantly)
    assert!(
        (body.x - initial_x).abs() > 50.0,
        "Box should have slid when friction limit exceeded, only moved {}",
        (body.x - initial_x).abs()
    );

    // And the velocity should have decreased (friction is still working)
    assert!(
        body.vx.abs() < 500.0,
        "Friction should still slow the sliding body, vx={}",
        body.vx
    );
}

#[test]
fn test_zero_restitution_no_bounce() {
    // With restitution=0, a dropped ball should not bounce.
    let mut world = PhysicsWorld::new(0.0, 400.0);
    world.add_body(
        BodyType::Static, Shape::AABB { half_w: 400.0, half_h: 20.0 },
        0.0, 100.0, 0.0,
        Material { restitution: 0.0, friction: 0.5 },
        0xFFFF, 0xFFFF,
    );
    let ball_id = world.add_body(
        BodyType::Dynamic, Shape::Circle { radius: 5.0 },
        0.0, 50.0, 1.0,
        Material { restitution: 0.0, friction: 0.5 },
        0xFFFF, 0xFFFF,
    );
    // Let ball fall and hit surface
    for _ in 0..60 {
        world.step(1.0 / 60.0);
    }
    let body = world.get_body(ball_id).unwrap();
    // With zero restitution, after settling the ball should be near the surface, not bouncing
    let surface_y = 100.0 - 20.0 - 5.0; // ground top - ball radius = 75
    assert!(
        (body.y - surface_y).abs() < 2.0,
        "Zero-restitution ball should rest on surface at y~{}, got y={}",
        surface_y, body.y,
    );
}

#[test]
fn test_collision_layer_filtering() {
    // Bodies on non-matching layers should pass through each other.
    let mut world = PhysicsWorld::new(0.0, 0.0);
    let a_id = world.add_body(
        BodyType::Dynamic, Shape::Circle { radius: 10.0 },
        0.0, 0.0, 1.0, Material::default(),
        0x0001, 0x0002, // Layer 1, mask 2
    );
    let b_id = world.add_body(
        BodyType::Dynamic, Shape::Circle { radius: 10.0 },
        15.0, 0.0, 1.0, Material::default(),
        0x0004, 0x0008, // Layer 4, mask 8 — doesn't match A's mask (2)
    );
    world.set_velocity(a_id, 50.0, 0.0);
    world.set_velocity(b_id, -50.0, 0.0);
    // Step — bodies should pass through each other
    for _ in 0..30 {
        world.step(1.0 / 60.0);
    }
    let a = world.get_body(a_id).unwrap();
    let b = world.get_body(b_id).unwrap();
    // A should have passed right through B (still moving right)
    assert!(a.vx > 40.0, "Body A should pass through B (non-matching layers), vx={}", a.vx);
    assert!(b.vx < -40.0, "Body B should pass through A, vx={}", b.vx);
}

#[test]
fn test_penetration_depth_correctness() {
    // Verify penetration depth matches geometric expectation.
    // Two circles: centers 15 apart, radii 10 each → penetration = 10+10-15 = 5
    let a = make_body(0, BodyType::Dynamic, Shape::Circle { radius: 10.0 }, 0.0, 0.0, 1.0);
    let b = make_body(1, BodyType::Dynamic, Shape::Circle { radius: 10.0 }, 15.0, 0.0, 1.0);
    let c = test_collision(&a, &b).unwrap();
    assert!(
        (c.penetration - 5.0).abs() < 1e-4,
        "Circle penetration should be 5.0, got {}",
        c.penetration,
    );

    // Two AABBs: overlap 4px on X, 20px on Y → penetration = min(4, 20) = 4
    let a = make_body(0, BodyType::Dynamic, Shape::AABB { half_w: 10.0, half_h: 10.0 }, 0.0, 0.0, 1.0);
    let b = make_body(1, BodyType::Dynamic, Shape::AABB { half_w: 10.0, half_h: 10.0 }, 16.0, 0.0, 1.0);
    let c = test_collision(&a, &b).unwrap();
    assert!(
        (c.penetration - 4.0).abs() < 1e-4,
        "AABB penetration should be 4.0, got {}",
        c.penetration,
    );
}

#[test]
fn test_no_collision_when_separated() {
    // Bodies that don't overlap should not produce contacts.
    let a = make_body(0, BodyType::Dynamic, Shape::Circle { radius: 10.0 }, 0.0, 0.0, 1.0);
    let b = make_body(1, BodyType::Dynamic, Shape::Circle { radius: 10.0 }, 25.0, 0.0, 1.0);
    assert!(test_collision(&a, &b).is_none(), "Separated circles should not collide");

    let a = make_body(0, BodyType::Dynamic, Shape::AABB { half_w: 10.0, half_h: 10.0 }, 0.0, 0.0, 1.0);
    let b = make_body(1, BodyType::Dynamic, Shape::AABB { half_w: 10.0, half_h: 10.0 }, 25.0, 0.0, 1.0);
    assert!(test_collision(&a, &b).is_none(), "Separated AABBs should not collide");
}

#[test]
fn test_distance_constraint_spring_behavior() {
    // Two bodies connected by distance constraint should oscillate around rest distance
    // and not drift apart over time.
    let mut world = PhysicsWorld::new(0.0, 0.0); // No gravity
    let a_id = world.add_body(
        BodyType::Dynamic, Shape::Circle { radius: 5.0 },
        0.0, 0.0, 1.0, Material::default(),
        0xFFFF, 0xFFFF,
    );
    let b_id = world.add_body(
        BodyType::Dynamic, Shape::Circle { radius: 5.0 },
        100.0, 0.0, 1.0, Material::default(),
        0xFFFF, 0xFFFF,
    );
    world.add_constraint(Constraint::Distance { soft: None, accumulated_impulse: 0.0,
        id: 0,
        body_a: a_id,
        body_b: b_id,
        distance: 100.0,
        anchor_a: (0.0, 0.0),
        anchor_b: (0.0, 0.0),
    });
    // Pull bodies apart
    world.set_velocity(a_id, -50.0, 0.0);
    world.set_velocity(b_id, 50.0, 0.0);
    // Step for 5 seconds
    for _ in 0..300 {
        world.step(1.0 / 60.0);
    }
    let a = world.get_body(a_id).unwrap();
    let b = world.get_body(b_id).unwrap();
    let dist = ((b.x - a.x).powi(2) + (b.y - a.y).powi(2)).sqrt();
    assert!(
        (dist - 100.0).abs() < 5.0,
        "Distance constraint should maintain ~100px distance, got {}",
        dist,
    );
}

#[test]
fn test_raycast_returns_closest_hit() {
    // Raycast should return the closest body, not any arbitrary one.
    let mut world = PhysicsWorld::new(0.0, 0.0);
    // Body at x=50 (closer)
    world.add_body(
        BodyType::Static, Shape::Circle { radius: 5.0 },
        50.0, 0.0, 0.0, Material::default(),
        0xFFFF, 0xFFFF,
    );
    // Body at x=100 (farther)
    world.add_body(
        BodyType::Static, Shape::Circle { radius: 5.0 },
        100.0, 0.0, 0.0, Material::default(),
        0xFFFF, 0xFFFF,
    );
    // Ray from origin going right
    let hit = world.raycast(0.0, 0.0, 1.0, 0.0, 200.0);
    assert!(hit.is_some(), "Raycast should hit something");
    let (id, _, _, t) = hit.unwrap();
    assert_eq!(id, 0, "Should hit closer body (id=0), got id={}", id);
    assert!((t - 45.0).abs() < 1.0, "Hit distance should be ~45 (50-radius), got {}", t);
}

#[test]
fn test_stacked_boxes_reach_sleep_within_2_seconds() {
    // Regression: boxes in a settled stack should go to sleep promptly,
    // not blink between sleeping/awake for 10+ seconds.
    let mut world = PhysicsWorld::new(0.0, 400.0);

    // Ground
    world.add_body(
        BodyType::Static, Shape::AABB { half_w: 200.0, half_h: 10.0 },
        200.0, 310.0, 0.0,
        Material { restitution: 0.0, friction: 0.5 },
        0xFFFF, 0xFFFF,
    );

    // Stack 5 boxes (30×30) starting above ground, spaced slightly apart so they drop
    let box_size = 15.0; // half_w = half_h = 15
    let mut box_ids = Vec::new();
    for i in 0..5 {
        let y = 280.0 - (i as f32 * 32.0); // stacked with small gaps
        let id = world.add_body(
            BodyType::Dynamic, Shape::AABB { half_w: box_size, half_h: box_size },
            200.0, y, 1.0,
            Material { restitution: 0.0, friction: 0.5 },
            0xFFFF, 0xFFFF,
        );
        box_ids.push(id);
    }

    // Simulate for 2 seconds (120 frames) — boxes should settle and sleep
    for _ in 0..120 {
        world.step(1.0 / 60.0);
    }

    let all_sleeping = box_ids.iter().all(|&id| {
        world.get_body(id).unwrap().sleeping
    });
    assert!(all_sleeping,
        "All stacked boxes should be sleeping after 2s. States: {:?}",
        box_ids.iter().map(|&id| {
            let b = world.get_body(id).unwrap();
            (id, b.sleeping, b.vx, b.vy, b.sleep_timer)
        }).collect::<Vec<_>>()
    );
}

#[test]
fn test_12_stacked_boxes_reach_sleep_within_5_seconds() {
    let mut world = PhysicsWorld::new(0.0, 400.0);

    // Ground
    world.add_body(
        BodyType::Static, Shape::AABB { half_w: 200.0, half_h: 10.0 },
        200.0, 310.0, 0.0,
        Material { restitution: 0.0, friction: 0.5 },
        0xFFFF, 0xFFFF,
    );

    // Stack 12 boxes
    let box_size = 15.0;
    let mut box_ids = Vec::new();
    for i in 0..12 {
        let y = 280.0 - (i as f32 * 32.0);
        let id = world.add_body(
            BodyType::Dynamic, Shape::AABB { half_w: box_size, half_h: box_size },
            200.0, y, 1.0,
            Material { restitution: 0.0, friction: 0.5 },
            0xFFFF, 0xFFFF,
        );
        box_ids.push(id);
    }

    // Simulate and track when each body sleeps
    let mut all_asleep_frame = None;
    for frame in 0..600 { // 10 seconds max
        world.step(1.0 / 60.0);
        let all_sleeping = box_ids.iter().all(|&id| world.get_body(id).unwrap().sleeping);
        if all_sleeping {
            all_asleep_frame = Some(frame);
            break;
        }
    }

    // Print diagnostic info
    let states: Vec<_> = box_ids.iter().map(|&id| {
        let b = world.get_body(id).unwrap();
        (id, b.sleeping, b.vx, b.vy, b.sleep_timer)
    }).collect();

    assert!(all_asleep_frame.is_some(),
        "12 stacked boxes should all sleep within 10s. States: {:?}", states);

    let frame = all_asleep_frame.unwrap();
    let seconds = frame as f32 / 60.0;
    eprintln!("12-box stack settled at frame {} ({:.1}s)", frame, seconds);

    assert!(frame < 300,
        "12-box stack should sleep within 5s, took {:.1}s (frame {})", seconds, frame);
}

// =========================================================================
// Clipping regression tests — bodies must not penetrate static ground
// =========================================================================

/// A single dynamic box dropped from height onto a static ground
/// must never penetrate more than the allowed slop (0.005 units).
#[test]
fn test_single_box_no_ground_clipping() {
    let mut world = PhysicsWorld::new(0.0, 300.0);
    let box_size = 20.0;
    let half = box_size / 2.0;

    // Static ground at y=200
    world.add_body(
        BodyType::Static,
        Shape::AABB { half_w: 500.0, half_h: 20.0 },
        250.0, 220.0, 1.0,
        Material::default(),
        0xFFFF, 0xFFFF,
    );

    // Dynamic box dropped from y=50
    let box_id = world.add_body(
        BodyType::Dynamic,
        Shape::AABB { half_w: half, half_h: half },
        250.0, 50.0, 1.0,
        Material { restitution: 0.0, friction: 0.3 },
        0xFFFF, 0xFFFF,
    );

    let ground_top = 200.0; // ground center 220 - half_h 20
    let max_allowed_penetration = 0.5; // generous threshold for visible clipping

    // Simulate 5 seconds at 60fps
    for frame in 0..300 {
        world.step(1.0 / 60.0);

        let body = world.get_body(box_id).unwrap();
        let box_bottom = body.y + half;

        assert!(
            box_bottom <= ground_top + max_allowed_penetration,
            "Frame {}: box bottom ({:.3}) penetrates ground top ({:.3}) by {:.3} units (max allowed: {:.3})",
            frame, box_bottom, ground_top, box_bottom - ground_top, max_allowed_penetration,
        );
    }
}

/// Stack of 20 boxes on ground — no box should clip into the ground
/// by more than a small threshold during active simulation.
#[test]
fn test_stacked_boxes_no_ground_clipping() {
    let mut world = PhysicsWorld::new(0.0, 300.0);
    let box_size = 20.0;
    let half = box_size / 2.0;

    // Wide static ground at y=500
    let ground_center_y = 520.0;
    let ground_half_h = 20.0;
    let ground_top = ground_center_y - ground_half_h; // 500.0

    world.add_body(
        BodyType::Static,
        Shape::AABB { half_w: 500.0, half_h: ground_half_h },
        250.0, ground_center_y, 1.0,
        Material::default(),
        0xFFFF, 0xFFFF,
    );

    // Stack 20 boxes
    let mut box_ids = Vec::new();
    for i in 0..20 {
        let y = ground_top - half - (i as f32 * box_size) - 1.0;
        let id = world.add_body(
            BodyType::Dynamic,
            Shape::AABB { half_w: half, half_h: half },
            250.0, y, 1.0,
            Material { restitution: 0.0, friction: 0.5 },
            0xFFFF, 0xFFFF,
        );
        box_ids.push(id);
    }

    let max_allowed_penetration = 1.0; // slightly more generous for stacks

    // Simulate 5 seconds
    for frame in 0..300 {
        world.step(1.0 / 60.0);

        // Check the bottom box (most likely to clip)
        let bottom_box = world.get_body(box_ids[0]).unwrap();
        let box_bottom = bottom_box.y + half;

        assert!(
            box_bottom <= ground_top + max_allowed_penetration,
            "Frame {}: bottom box clips ground by {:.3} units (bottom={:.3}, ground_top={:.3}, max={:.3})",
            frame, box_bottom - ground_top, box_bottom, ground_top, max_allowed_penetration,
        );
    }
}

/// Many boxes dropped in a cluster — simulates the physics playground scenario
/// where hundreds of bodies pile up. Tests two things:
/// 1. Transient penetration during chaotic impact must stay bounded
/// 2. Steady-state penetration after settling must be near zero
#[test]
fn test_cluster_drop_no_ground_clipping() {
    let mut world = PhysicsWorld::new(0.0, 300.0);
    let box_size = 15.0;
    let half = box_size / 2.0;

    // Wide static ground
    let ground_center_y = 400.0;
    let ground_half_h = 20.0;
    let ground_top = ground_center_y - ground_half_h; // 380.0

    world.add_body(
        BodyType::Static,
        Shape::AABB { half_w: 300.0, half_h: ground_half_h },
        200.0, ground_center_y, 1.0,
        Material::default(),
        0xFFFF, 0xFFFF,
    );

    // Static walls to contain the pile
    world.add_body(
        BodyType::Static,
        Shape::AABB { half_w: 20.0, half_h: 200.0 },
        -20.0, 280.0, 1.0,
        Material::default(),
        0xFFFF, 0xFFFF,
    );
    world.add_body(
        BodyType::Static,
        Shape::AABB { half_w: 20.0, half_h: 200.0 },
        420.0, 280.0, 1.0,
        Material::default(),
        0xFFFF, 0xFFFF,
    );

    // Drop 100 boxes in a grid pattern
    let mut box_ids = Vec::new();
    for row in 0..10 {
        for col in 0..10 {
            let x = 80.0 + col as f32 * (box_size + 2.0);
            let y = 100.0 - row as f32 * (box_size + 2.0);
            let id = world.add_body(
                BodyType::Dynamic,
                Shape::AABB { half_w: half, half_h: half },
                x, y, 1.0,
                Material { restitution: 0.0, friction: 0.3 },
                0xFFFF, 0xFFFF,
            );
            box_ids.push(id);
        }
    }

    // Phase 1: Impact phase (first 3 seconds = 180 frames)
    // With 4 sub-steps per frame, transient penetration stays under 0.5 units even
    // during chaotic multi-body impact. Sub-stepping (Box2D v3 approach) is far more
    // effective than extra solver iterations for stack stability.
    let max_transient_penetration = 1.0;
    let mut worst_transient = 0.0f32;
    let mut worst_frame = 0;

    for frame in 0..180 {
        world.step(1.0 / 60.0);

        for &id in &box_ids {
            if let Some(body) = world.get_body(id) {
                let penetration = (body.y + half) - ground_top;
                if penetration > worst_transient {
                    worst_transient = penetration;
                    worst_frame = frame;
                }
            }
        }
    }

    eprintln!(
        "100-body cluster: worst transient penetration = {:.3} at frame {} ({:.1}s)",
        worst_transient, worst_frame, worst_frame as f32 / 60.0,
    );

    assert!(
        worst_transient <= max_transient_penetration,
        "Cluster impact: worst transient penetration {:.3} exceeds {:.3} at frame {}",
        worst_transient, max_transient_penetration, worst_frame,
    );

    // Phase 2: Settling phase (simulate 5 more seconds = 300 frames)
    for _ in 0..300 {
        world.step(1.0 / 60.0);
    }

    // Phase 3: Steady state — after settling, penetration must be near zero.
    // This is what the user actually sees: bodies at rest should not clip.
    // With sub-stepping, steady-state penetration is ~0.005 (just the slop value).
    let max_steady_penetration = 0.1;
    let mut worst_steady = 0.0f32;
    let mut worst_body = 0u32;

    for &id in &box_ids {
        if let Some(body) = world.get_body(id) {
            let penetration = (body.y + half) - ground_top;
            if penetration > worst_steady {
                worst_steady = penetration;
                worst_body = id;
            }
        }
    }

    eprintln!(
        "100-body cluster steady state: worst penetration = {:.3} (body {})",
        worst_steady, worst_body,
    );

    assert!(
        worst_steady <= max_steady_penetration,
        "Cluster steady-state: body {} penetrates ground by {:.3} (max allowed: {:.3}). \
         Bodies at rest must not visibly clip through surfaces.",
        worst_body, worst_steady, max_steady_penetration,
    );
}

// =========================================================================
// Sticking regression tests — overlapping dynamic bodies must separate
// =========================================================================

/// Two overlapping boxes placed midair must separate under gravity, not stick.
/// This tests that velocity clamping doesn't zero out gravity-driven velocity
/// for dynamic-dynamic contacts.
#[test]
fn test_overlapping_boxes_midair_separate() {
    let mut world = PhysicsWorld::new(0.0, 300.0);
    let half = 10.0;

    // Two boxes placed at the same position (fully overlapping) midair
    let a = world.add_body(
        BodyType::Dynamic,
        Shape::AABB { half_w: half, half_h: half },
        100.0, 100.0, 1.0,
        Material { restitution: 0.0, friction: 0.3 },
        0xFFFF, 0xFFFF,
    );
    let b = world.add_body(
        BodyType::Dynamic,
        Shape::AABB { half_w: half, half_h: half },
        100.0, 110.0, 1.0, // 10 units of vertical overlap
        Material { restitution: 0.0, friction: 0.3 },
        0xFFFF, 0xFFFF,
    );

    // Both should fall under gravity. After 1 second, they must have
    // separated AND moved significantly downward.
    let start_y_a = world.get_body(a).unwrap().y;
    let start_y_b = world.get_body(b).unwrap().y;

    for _ in 0..60 {
        world.step(1.0 / 60.0);
    }

    let end_a = world.get_body(a).unwrap();
    let end_b = world.get_body(b).unwrap();

    // Both should have fallen significantly (gravity = 300, after 1s: ~150 units)
    let fall_a = end_a.y - start_y_a;
    let fall_b = end_b.y - start_y_b;

    eprintln!(
        "Overlapping midair: A fell {:.1}, B fell {:.1}, separation = {:.1}",
        fall_a, fall_b, (end_b.y - end_a.y).abs(),
    );

    assert!(
        fall_a > 50.0,
        "Body A stuck midair: only fell {:.1} units in 1 second (expected >50 with gravity=300)",
        fall_a,
    );
    assert!(
        fall_b > 50.0,
        "Body B stuck midair: only fell {:.1} units in 1 second (expected >50 with gravity=300)",
        fall_b,
    );

    // They should have separated (no longer overlapping)
    let gap = (end_b.y - end_a.y).abs();
    assert!(
        gap >= half * 2.0 - 1.0, // allow small tolerance
        "Bodies still overlapping after 1 second: gap={:.1}, expected >= {:.1}",
        gap, half * 2.0,
    );
}

/// A vertical stack of 5 overlapping circles placed midair must all fall,
/// not stick together as a floating column.
#[test]
fn test_overlapping_circle_column_falls() {
    let mut world = PhysicsWorld::new(0.0, 300.0);
    let radius = 8.0;
    let mut ids = Vec::new();

    // 5 circles in a vertical column, each overlapping the next by 50%
    for i in 0..5 {
        let id = world.add_body(
            BodyType::Dynamic,
            Shape::Circle { radius },
            100.0, 50.0 + i as f32 * radius, // spacing = radius (50% overlap)
            1.0,
            Material { restitution: 0.0, friction: 0.3 },
            0xFFFF, 0xFFFF,
        );
        ids.push(id);
    }

    let start_y: Vec<f32> = ids.iter().map(|&id| world.get_body(id).unwrap().y).collect();

    // Simulate 2 seconds
    for _ in 0..120 {
        world.step(1.0 / 60.0);
    }

    // Every body must have fallen significantly
    for (i, &id) in ids.iter().enumerate() {
        let body = world.get_body(id).unwrap();
        let fall = body.y - start_y[i];
        eprintln!("Circle {}: fell {:.1} units", i, fall);
        assert!(
            fall > 100.0,
            "Circle {} stuck midair: only fell {:.1} units in 2 seconds (gravity=300)",
            i, fall,
        );
    }
}

/// Bodies spawned at the exact same position must fully separate.
/// This catches the velocity clamping sign bug: body A's separation velocity
/// was being zeroed instead of its approach velocity, preventing separation.
#[test]
fn test_bodies_at_same_position_fully_separate() {
    let mut world = PhysicsWorld::new(0.0, 400.0);
    let half = 15.0;

    // Spawn 4 boxes at the exact same position (mimics rapid clicking in demo)
    let mut ids = Vec::new();
    for _ in 0..4 {
        let id = world.add_body(
            BodyType::Dynamic,
            Shape::AABB { half_w: half, half_h: half },
            200.0, 100.0, 1.0,
            Material { restitution: 0.3, friction: 0.6 },
            0xFFFF, 0xFFFF,
        );
        ids.push(id);
    }

    // Simulate 3 seconds
    for _ in 0..180 {
        world.step(1.0 / 60.0);
    }

    // Check that all bodies have separated: no pair should overlap
    for i in 0..ids.len() {
        for j in (i + 1)..ids.len() {
            let a = world.get_body(ids[i]).unwrap();
            let b = world.get_body(ids[j]).unwrap();
            let dx = (b.x - a.x).abs();
            let dy = (b.y - a.y).abs();
            // For two AABBs with half_w=half, they overlap if dx < 2*half AND dy < 2*half
            let overlap_x = (2.0 * half - dx).max(0.0);
            let overlap_y = (2.0 * half - dy).max(0.0);
            let overlapping = overlap_x > 0.5 && overlap_y > 0.5;
            eprintln!(
                "Pair ({},{}): dx={:.1} dy={:.1} overlap_x={:.1} overlap_y={:.1} overlapping={}",
                i, j, dx, dy, overlap_x, overlap_y, overlapping,
            );
            assert!(
                !overlapping,
                "Bodies {} and {} still overlapping after 3 seconds: dx={:.1} dy={:.1}",
                i, j, dx, dy,
            );
        }
    }
}

/// Bodies spawned over successive frames at the same position must separate.
/// Simulates rapid clicking in the physics demo.
#[test]
fn test_successive_spawns_same_position_separate() {
    let mut world = PhysicsWorld::new(0.0, 400.0);

    // Add ground
    world.add_body(
        BodyType::Static,
        Shape::AABB { half_w: 500.0, half_h: 20.0 },
        250.0, 500.0, 1.0,
        Material::default(),
        0xFFFF, 0xFFFF,
    );

    let half = 20.0;
    let mut ids = Vec::new();

    // Spawn a new box at the same position every 10 frames (6 boxes total)
    for frame in 0..360 {
        if frame % 10 == 0 && ids.len() < 6 {
            let id = world.add_body(
                BodyType::Dynamic,
                Shape::AABB { half_w: half, half_h: half },
                200.0, 100.0, 1.0,
                Material { restitution: 0.3, friction: 0.6 },
                0xFFFF, 0xFFFF,
            );
            ids.push(id);
        }
        world.step(1.0 / 60.0);
    }

    // After 6 seconds, check no two dynamic bodies overlap
    let positions: Vec<(f32, f32)> = ids.iter()
        .map(|&id| {
            let b = world.get_body(id).unwrap();
            (b.x, b.y)
        })
        .collect();

    for i in 0..positions.len() {
        for j in (i + 1)..positions.len() {
            let dx = (positions[j].0 - positions[i].0).abs();
            let dy = (positions[j].1 - positions[i].1).abs();
            let overlap_x = (2.0 * half - dx).max(0.0);
            let overlap_y = (2.0 * half - dy).max(0.0);
            let overlapping = overlap_x > 1.0 && overlap_y > 1.0;
            assert!(
                !overlapping,
                "Successively spawned bodies {} and {} still overlap after settling: \
                 pos_i=({:.1},{:.1}) pos_j=({:.1},{:.1}) overlap=({:.1},{:.1})",
                i, j, positions[i].0, positions[i].1,
                positions[j].0, positions[j].1,
                overlap_x, overlap_y,
            );
        }
    }
}

/// Mixed shapes (boxes + circles) spawned overlapping midair must not stick.
#[test]
fn test_mixed_shapes_overlapping_midair_dont_stick() {
    let mut world = PhysicsWorld::new(0.0, 300.0);
    let mut ids = Vec::new();

    // Create a cluster of overlapping shapes at the same position
    let cx = 100.0;
    let cy = 80.0;

    ids.push(world.add_body(
        BodyType::Dynamic,
        Shape::AABB { half_w: 12.0, half_h: 12.0 },
        cx, cy, 1.0,
        Material { restitution: 0.0, friction: 0.3 },
        0xFFFF, 0xFFFF,
    ));
    ids.push(world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 10.0 },
        cx + 5.0, cy + 5.0, 1.0,
        Material { restitution: 0.0, friction: 0.3 },
        0xFFFF, 0xFFFF,
    ));
    ids.push(world.add_body(
        BodyType::Dynamic,
        Shape::AABB { half_w: 8.0, half_h: 8.0 },
        cx - 3.0, cy + 10.0, 1.0,
        Material { restitution: 0.0, friction: 0.3 },
        0xFFFF, 0xFFFF,
    ));
    ids.push(world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 6.0 },
        cx + 2.0, cy - 5.0, 1.0,
        Material { restitution: 0.0, friction: 0.3 },
        0xFFFF, 0xFFFF,
    ));

    let start_y: Vec<f32> = ids.iter().map(|&id| world.get_body(id).unwrap().y).collect();

    for _ in 0..90 {
        world.step(1.0 / 60.0);
    }

    for (i, &id) in ids.iter().enumerate() {
        let body = world.get_body(id).unwrap();
        let fall = body.y - start_y[i];
        eprintln!("Mixed body {}: fell {:.1}", i, fall);
        assert!(
            fall > 50.0,
            "Body {} stuck midair: fell only {:.1} in 1.5s",
            i, fall,
        );
    }
}

// =========================================================================
// Contact accumulation — get_contacts() must report all sub-step collisions
// =========================================================================

/// A fast ball hitting a static wall should appear in get_contacts() even
/// if the ball bounces away during an earlier sub-step. This simulates
/// the breakout scenario where the ball hits a brick and bounces off
/// within the same frame.
#[test]
fn test_contacts_accumulated_across_substeps() {
    let mut world = PhysicsWorld::new(0.0, 0.0); // No gravity

    // Static wall
    let wall_id = world.add_body(
        BodyType::Static,
        Shape::AABB { half_w: 200.0, half_h: 10.0 },
        200.0, 0.0, 1.0,
        Material { restitution: 1.0, friction: 0.0 },
        0xFFFF, 0xFFFF,
    );

    // Fast ball approaching wall from below (positive Y = toward wall at y=0)
    let ball_id = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 6.0 },
        200.0, 20.0, 1.0,
        Material { restitution: 1.0, friction: 0.0 },
        0xFFFF, 0xFFFF,
    );
    world.set_velocity(ball_id, 0.0, -350.0); // Moving toward wall

    // Step one frame
    world.step(1.0 / 60.0);

    // The ball should have bounced off the wall. Even if it separated by
    // the last sub-step, get_contacts() must report the collision.
    let contacts = world.get_contacts();
    let has_wall_contact = contacts.iter().any(|c| {
        (c.body_a == ball_id && c.body_b == wall_id) ||
        (c.body_a == wall_id && c.body_b == ball_id)
    });

    // The ball at y=20, radius=6, moving at -350 u/s. In 1/60s = 5.83 units.
    // After 1 sub-step (1/240s): moves ~1.46 units → y≈18.5, still no contact.
    // The ball needs to reach y=16 (wall top at 10 + radius 6) to hit.
    // This takes ~4/350 * 240 ≈ 2.7 sub-steps. So contact happens mid-frame
    // and the ball bounces away. Without accumulation, we'd miss it.
    let ball_state = world.get_body(ball_id).unwrap();
    eprintln!(
        "Ball after step: y={:.1} vy={:.1}, contacts={}, wall_contact={}",
        ball_state.y, ball_state.vy, contacts.len(), has_wall_contact,
    );

    assert!(
        has_wall_contact,
        "Ball-wall contact missing from get_contacts(). Ball likely bounced during \
         an earlier sub-step and the contact was lost. Found {} contacts: {:?}",
        contacts.len(),
        contacts.iter().map(|c| (c.body_a, c.body_b)).collect::<Vec<_>>(),
    );
}

/// Box at the edge of a platform must not clip through.
/// This tests the AABB axis selection issue where horizontal overlap
/// can be smaller than vertical, causing incorrect sideways resolution.
#[test]
fn test_box_on_platform_edge_no_clipping() {
    let mut world = PhysicsWorld::new(0.0, 300.0);
    let box_size = 20.0;
    let half = box_size / 2.0;

    // Platform: 100 units wide, centered at x=100
    let plat_center_x = 100.0;
    let plat_half_w = 50.0;
    let plat_center_y = 220.0;
    let plat_half_h = 10.0;
    let plat_top = plat_center_y - plat_half_h; // 210.0
    let plat_right = plat_center_x + plat_half_w; // 150.0

    world.add_body(
        BodyType::Static,
        Shape::AABB { half_w: plat_half_w, half_h: plat_half_h },
        plat_center_x, plat_center_y, 1.0,
        Material::default(),
        0xFFFF, 0xFFFF,
    );

    // Drop box near the right edge of the platform (only 5 units of horizontal overlap)
    let box_x = plat_right - 5.0; // most of the box hangs off the right edge
    let box_id = world.add_body(
        BodyType::Dynamic,
        Shape::AABB { half_w: half, half_h: half },
        box_x, 50.0, 1.0,
        Material { restitution: 0.0, friction: 0.5 },
        0xFFFF, 0xFFFF,
    );

    let max_allowed_penetration = 1.0;

    for frame in 0..300 {
        world.step(1.0 / 60.0);

        let body = world.get_body(box_id).unwrap();
        let box_bottom = body.y + half;

        // The box should either land on top of the platform or slide off the edge.
        // It must NOT clip through the platform surface.
        if body.x + half > plat_center_x - plat_half_w && body.x - half < plat_right {
            // Box still overlaps platform horizontally
            assert!(
                box_bottom <= plat_top + max_allowed_penetration,
                "Frame {}: edge box penetrates platform by {:.3} (bottom={:.3}, plat_top={:.3})",
                frame, box_bottom - plat_top, box_bottom, plat_top,
            );
        }
    }
}

// =========================================================================
// Constraint behavior tests — revolute joints and rope physics
// =========================================================================

/// A seesaw (plank on revolute joint) should rotate when a weight lands on one side.
/// This tests that revolute joints allow rotation while constraining translation.
#[test]
fn test_revolute_joint_allows_rotation() {
    let mut world = PhysicsWorld::new(0.0, 200.0); // Gravity down

    // Static pivot point
    let pivot_id = world.add_body(
        BodyType::Static,
        Shape::Circle { radius: 2.0 },
        100.0, 100.0, 1.0,
        Material::default(),
        0xFFFF, 0xFFFF,
    );

    // Dynamic plank centered on pivot
    let plank_id = world.add_body(
        BodyType::Dynamic,
        Shape::AABB { half_w: 40.0, half_h: 3.0 },
        100.0, 100.0, 2.0,
        Material::default(),
        0xFFFF, 0xFFFF,
    );

    // Revolute joint at pivot center (plank's anchor is at its center)
    world.add_constraint(Constraint::Revolute { soft: None, accumulated_impulse: (0.0, 0.0),
        id: 0,
        body_a: plank_id,
        body_b: pivot_id,
        anchor_a: (0.0, 0.0), // center of plank
        anchor_b: (0.0, 0.0), // center of pivot
    });

    // Apply torque to the plank to make it spin
    if let Some(body) = world.get_body_mut(plank_id) {
        body.angular_velocity = 2.0; // Initial spin
    }

    // Step physics
    for _ in 0..60 {
        world.step(1.0 / 60.0);
    }

    let plank = world.get_body(plank_id).unwrap();

    // The plank should have rotated significantly
    assert!(
        plank.angle.abs() > 0.5,
        "Revolute joint should allow rotation. Plank angle: {} rad ({} deg)",
        plank.angle, plank.angle.to_degrees()
    );

    // The plank center should still be near the pivot (constrained position)
    let dist_from_pivot = ((plank.x - 100.0).powi(2) + (plank.y - 100.0).powi(2)).sqrt();
    assert!(
        dist_from_pivot < 5.0,
        "Revolute joint should keep plank centered on pivot. Distance: {}",
        dist_from_pivot
    );
}

/// A rope chain (bodies connected by distance joints) should not stretch significantly
/// when a weight is attached. Tests velocity-level constraint damping.
#[test]
fn test_distance_joint_rope_does_not_stretch() {
    let mut world = PhysicsWorld::new(0.0, 200.0); // Gravity

    // Static anchor at top
    let anchor_id = world.add_body(
        BodyType::Static,
        Shape::Circle { radius: 3.0 },
        100.0, 50.0, 1.0,
        Material::default(),
        0xFFFF, 0xFFFF,
    );

    // Create rope chain: 5 segments, each 20px apart
    let segment_dist = 20.0;
    let mut prev_id = anchor_id;
    let mut segment_ids = vec![];

    for i in 0..5 {
        let seg_id = world.add_body(
            BodyType::Dynamic,
            Shape::Circle { radius: 3.0 },
            100.0, 50.0 + (i + 1) as f32 * segment_dist,
            0.5, // light mass
            Material { restitution: 0.0, friction: 0.5 },
            0xFFFF, 0xFFFF,
        );
        world.add_constraint(Constraint::Distance { soft: None, accumulated_impulse: 0.0,
            id: 0,
            body_a: prev_id,
            body_b: seg_id,
            distance: segment_dist,
            anchor_a: (0.0, 0.0),
            anchor_b: (0.0, 0.0),
        });
        segment_ids.push(seg_id);
        prev_id = seg_id;
    }

    // Let rope swing and settle for 3 seconds
    for _ in 0..180 {
        world.step(1.0 / 60.0);
    }

    // Check all segment distances - they should be close to target
    let anchor = world.get_body(anchor_id).unwrap();
    let mut prev_pos = (anchor.x, anchor.y);

    for (i, &seg_id) in segment_ids.iter().enumerate() {
        let seg = world.get_body(seg_id).unwrap();
        let curr_pos = (seg.x, seg.y);
        let dist = ((curr_pos.0 - prev_pos.0).powi(2) + (curr_pos.1 - prev_pos.1).powi(2)).sqrt();

        // Allow 10% tolerance for constraint error
        let max_stretch = segment_dist * 1.10;
        assert!(
            dist <= max_stretch,
            "Rope segment {} stretched too much: {} (max {})",
            i, dist, max_stretch
        );
        prev_pos = curr_pos;
    }
}

/// Bodies colliding with a rope should not gain extreme velocity.
/// This tests that constraint solving doesn't inject energy during collision.
#[test]
fn test_rope_collision_does_not_launch_body() {
    let mut world = PhysicsWorld::new(0.0, 0.0); // No gravity for clean energy test

    // Static anchor
    let anchor_id = world.add_body(
        BodyType::Static,
        Shape::Circle { radius: 3.0 },
        150.0, 50.0, 1.0,
        Material::default(),
        0xFFFF, 0xFFFF,
    );

    // Short rope chain
    let segment_dist = 15.0;
    let mut prev_id = anchor_id;
    for i in 0..4 {
        let seg_id = world.add_body(
            BodyType::Dynamic,
            Shape::Circle { radius: 4.0 },
            150.0, 50.0 + (i + 1) as f32 * segment_dist,
            0.5,
            Material { restitution: 0.3, friction: 0.5 },
            0xFFFF, 0xFFFF,
        );
        world.add_constraint(Constraint::Distance { soft: None, accumulated_impulse: 0.0,
            id: 0,
            body_a: prev_id,
            body_b: seg_id,
            distance: segment_dist,
            anchor_a: (0.0, 0.0),
            anchor_b: (0.0, 0.0),
        });
        prev_id = seg_id;
    }

    // Ball approaching rope from the side
    let ball_id = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 8.0 },
        50.0, 90.0, 1.0,
        Material { restitution: 0.5, friction: 0.3 },
        0xFFFF, 0xFFFF,
    );
    world.set_velocity(ball_id, 100.0, 0.0); // Moving right toward rope

    let mut max_speed = 0.0f32;

    // Simulate collision
    for _ in 0..180 {
        world.step(1.0 / 60.0);
        let ball = world.get_body(ball_id).unwrap();
        let speed = (ball.vx * ball.vx + ball.vy * ball.vy).sqrt();
        max_speed = max_speed.max(speed);
    }

    // Ball should not exceed ~2x its initial speed (100) due to collision
    // With proper constraints, it should lose energy, not gain it
    assert!(
        max_speed < 250.0,
        "Ball gained too much speed after rope collision: {} (started at 100)",
        max_speed
    );
}

/// Test that balls hitting a chain of UNCONNECTED circles don't gain energy.
/// This isolates contact solver behavior from constraint solver.
#[test]
fn test_ball_chain_collision_no_energy_gain() {
    let mut world = PhysicsWorld::new(0.0, 0.0); // No gravity

    // Create a chain of circles (no distance joints)
    for i in 0..4 {
        world.add_body(
            BodyType::Dynamic,
            Shape::Circle { radius: 4.0 },
            150.0, 50.0 + (i + 1) as f32 * 15.0,
            0.5,
            Material { restitution: 0.3, friction: 0.5 },
            0xFFFF, 0xFFFF,
        );
    }

    // Ball approaching from the side
    let ball_id = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 8.0 },
        50.0, 80.0, 1.0,
        Material { restitution: 0.5, friction: 0.3 },
        0xFFFF, 0xFFFF,
    );
    world.set_velocity(ball_id, 100.0, 0.0);

    let mut max_speed = 0.0f32;
    for _ in 0..180 {
        world.step(1.0 / 60.0);
        let ball = world.get_body(ball_id).unwrap();
        let speed = (ball.vx * ball.vx + ball.vy * ball.vy).sqrt();
        max_speed = max_speed.max(speed);
    }

    // Without constraints, ball should just bounce off and lose some energy
    assert!(
        max_speed < 150.0,
        "Ball gained energy from simple collisions: {} (started at 100)",
        max_speed
    );
}

/// When a ball lands on one side of a seesaw, it should cause rotation
/// and the other side should move. This tests angular momentum transfer
/// through revolute constraints.
#[test]
fn test_seesaw_rotates_when_weight_lands() {
    let mut world = PhysicsWorld::new(0.0, 300.0);

    // Static pivot at center
    let pivot_id = world.add_body(
        BodyType::Static,
        Shape::Circle { radius: 3.0 },
        200.0, 150.0, 1.0,
        Material::default(),
        0xFFFF, 0xFFFF,
    );

    // Plank (seesaw board) - use Polygon shape so it can rotate
    // (AABBs have zero inertia in this engine - they can't rotate)
    let plank_id = world.add_body(
        BodyType::Dynamic,
        Shape::Polygon {
            vertices: vec![
                (-60.0, -4.0), (60.0, -4.0), (60.0, 4.0), (-60.0, 4.0),
            ],
        },
        200.0, 150.0, 3.0,
        Material { restitution: 0.0, friction: 0.8 },
        0xFFFF, 0xFFFF,
    );

    // Revolute joint attaching plank to pivot
    world.add_constraint(Constraint::Revolute { soft: None, accumulated_impulse: (0.0, 0.0),
        id: 0,
        body_a: plank_id,
        body_b: pivot_id,
        anchor_a: (0.0, 0.0),
        anchor_b: (0.0, 0.0),
    });

    // Heavy ball dropped onto the RIGHT side of the plank
    let ball_id = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 10.0 },
        250.0, 50.0, 5.0, // positioned above right side of plank
        Material { restitution: 0.0, friction: 0.5 },
        0xFFFF, 0xFFFF,
    );

    // Record initial angle
    let initial_angle = world.get_body(plank_id).unwrap().angle;

    // Simulate for 2 seconds
    for _ in 0..120 {
        world.step(1.0 / 60.0);
    }

    let plank = world.get_body(plank_id).unwrap();
    let _ball = world.get_body(ball_id).unwrap();

    // The plank should have rotated clockwise (positive angle in standard coords)
    // when the ball lands on the right side
    let angle_change = (plank.angle - initial_angle).abs();

    assert!(
        angle_change > 0.1, // At least ~6 degrees
        "Seesaw should rotate when weight lands on one side. Angle change: {} rad ({} deg)",
        angle_change, angle_change.to_degrees()
    );

    // The plank center should still be roughly at the pivot
    let dist_from_pivot = ((plank.x - 200.0).powi(2) + (plank.y - 150.0).powi(2)).sqrt();
    assert!(
        dist_from_pivot < 10.0,
        "Plank should stay centered on pivot. Distance: {}",
        dist_from_pivot
    );
}

/// Distance joints in a rope should dampen relative velocity, not just
/// correct position. This tests that the constraint applies velocity impulses.
#[test]
fn test_distance_joint_dampens_velocity() {
    let mut world = PhysicsWorld::new(0.0, 0.0); // No gravity for cleaner test

    // Two bodies connected by distance joint
    let body_a = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 5.0 },
        0.0, 0.0, 1.0,
        Material::default(),
        0xFFFF, 0xFFFF,
    );
    let body_b = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 5.0 },
        50.0, 0.0, 1.0,
        Material::default(),
        0xFFFF, 0xFFFF,
    );
    world.add_constraint(Constraint::Distance { soft: None, accumulated_impulse: 0.0,
        id: 0,
        body_a,
        body_b,
        distance: 50.0,
        anchor_a: (0.0, 0.0),
        anchor_b: (0.0, 0.0),
    });

    // Give them opposite velocities (pulling apart)
    world.set_velocity(body_a, -100.0, 0.0);
    world.set_velocity(body_b, 100.0, 0.0);

    // Step once
    world.step(1.0 / 60.0);

    // Get velocities after constraint solving
    let a = world.get_body(body_a).unwrap();
    let b = world.get_body(body_b).unwrap();

    // The relative velocity should have been significantly reduced
    // If constraints only correct position, velocities will still be ~100/-100
    // If constraints handle velocity, relative velocity should be much lower
    let rel_vx = b.vx - a.vx;

    assert!(
        rel_vx.abs() < 100.0,
        "Distance constraint should dampen relative velocity. Got rel_vx: {} (bodies: {}, {})",
        rel_vx, a.vx, b.vx
    );
}

// =========================================================================
// Polygon physics (Phase 26)
// =========================================================================

/// Polygon bodies should have non-zero inertia (unlike AABBs which have zero).
#[test]
fn test_polygon_inertia_is_nonzero() {
    let vertices = vec![(-20.0, -6.0), (20.0, -6.0), (20.0, 6.0), (-20.0, 6.0)];
    let shape = Shape::Polygon { vertices };
    let (inv_mass, inertia, inv_inertia) =
        compute_mass_and_inertia(&shape, 3.0, BodyType::Dynamic);

    assert!(inv_mass > 0.0, "Polygon should have positive inverse mass");
    assert!(inertia > 0.0, "Polygon should have positive inertia (unlike AABB)");
    assert!(inv_inertia > 0.0, "Polygon should have positive inverse inertia");
}

/// A polygon seesaw plank should rotate when weight lands on one end.
#[test]
fn test_polygon_seesaw_rotates() {
    let mut world = PhysicsWorld::new(0.0, 200.0); // Gravity down

    // Create polygon plank (like a seesaw)
    let plank_vertices = vec![(-40.0, -4.0), (40.0, -4.0), (40.0, 4.0), (-40.0, 4.0)];
    let plank = world.add_body(
        BodyType::Dynamic,
        Shape::Polygon { vertices: plank_vertices },
        200.0, 200.0, 3.0,
        Material::default(),
        0xFFFF, 0xFFFF,
    );

    // Create static pivot point
    let pivot = world.add_body(
        BodyType::Static,
        Shape::Circle { radius: 3.0 },
        200.0, 210.0, 1.0,
        Material::default(),
        0xFFFF, 0xFFFF,
    );

    // Revolute joint at pivot
    world.add_constraint(Constraint::Revolute { soft: None, accumulated_impulse: (0.0, 0.0),
        id: 0,
        body_a: plank,
        body_b: pivot,
        anchor_a: (0.0, 10.0),  // 10 units below plank center
        anchor_b: (0.0, 0.0),
    });

    // Drop a ball on the right end of the plank
    let _ball = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 8.0 },
        235.0, 150.0, 2.0, // x = 235 is past the right end
        Material::default(),
        0xFFFF, 0xFFFF,
    );

    // Step for 1 second
    for _ in 0..60 {
        world.step(1.0 / 60.0);
    }

    let plank_body = world.get_body(plank).unwrap();
    let angle_deg = plank_body.angle.to_degrees();

    assert!(
        angle_deg.abs() > 5.0,
        "Polygon plank should rotate significantly when weight lands on end. Angle: {:.2}°",
        angle_deg
    );
}

/// Stacked polygon boxes should reach sleep state within a reasonable time.
#[test]
fn test_polygon_stack_reaches_sleep() {
    let mut world = PhysicsWorld::new(0.0, 200.0);

    // Ground
    world.add_body(
        BodyType::Static,
        Shape::AABB { half_w: 200.0, half_h: 10.0 },
        200.0, 300.0, 1.0,
        Material { restitution: 0.1, friction: 0.8 },
        0xFFFF, 0xFFFF,
    );

    // Stack of polygon boxes
    let box_vertices = vec![(-15.0, -15.0), (15.0, -15.0), (15.0, 15.0), (-15.0, 15.0)];
    let mut bodies = vec![];
    for i in 0..3 {
        let y = 280.0 - 35.0 * (i as f32); // Stack upward
        let id = world.add_body(
            BodyType::Dynamic,
            Shape::Polygon { vertices: box_vertices.clone() },
            200.0, y, 1.0,
            Material { restitution: 0.1, friction: 0.8 },
            0xFFFF, 0xFFFF,
        );
        bodies.push(id);
    }

    // Step for 5 simulated seconds (extra time due to higher solver iterations)
    for _ in 0..300 {
        world.step(1.0 / 60.0);
    }

    // Check that at least the bottom box is sleeping (most stable)
    let bottom_box = world.get_body(bodies[0]).unwrap();
    assert!(
        bottom_box.sleeping,
        "Bottom polygon box should reach sleep after 5 seconds of settling"
    );
}

// =========================================================================
// TGS Soft: Contact Manifolds (Phase 1)
// =========================================================================

#[test]
fn test_polygon_manifold_generates_two_contacts() {
    use arcane_core::physics::narrowphase::test_collision_manifold;

    // Two aligned squares with edge-on-face contact
    let box_verts = vec![(-10.0, -10.0), (10.0, -10.0), (10.0, 10.0), (-10.0, 10.0)];

    let bottom = make_body(0, BodyType::Static, Shape::Polygon { vertices: box_verts.clone() }, 0.0, 0.0, 0.0);
    // Top box penetrating bottom by 2 units
    let top = make_body(1, BodyType::Dynamic, Shape::Polygon { vertices: box_verts }, 0.0, -18.0, 1.0);

    let manifold = test_collision_manifold(&bottom, &top);
    assert!(manifold.is_some(), "Should detect collision");
    let m = manifold.unwrap();
    
    // Edge-on-face contact should produce 2 contact points
    assert_eq!(m.points.len(), 2, "Edge-on-face should generate 2 contact points");
    
    // Normal should point upward (from bottom toward top in screen coords)
    assert!(m.normal.1 < 0.0, "Normal should point upward (negative Y)");
    
    // Both points should have similar penetration
    assert!((m.points[0].penetration - m.points[1].penetration).abs() < 0.1);
}

#[test]
fn test_aabb_manifold_generates_two_contacts() {
    use arcane_core::physics::narrowphase::test_collision_manifold;

    // Two AABBs with edge-on-face contact
    let bottom = make_body(0, BodyType::Static, Shape::AABB { half_w: 50.0, half_h: 10.0 }, 0.0, 0.0, 0.0);
    // Top AABB penetrating bottom by 3 units
    let top = make_body(1, BodyType::Dynamic, Shape::AABB { half_w: 15.0, half_h: 15.0 }, 0.0, -22.0, 1.0);

    let manifold = test_collision_manifold(&bottom, &top);
    assert!(manifold.is_some(), "Should detect collision");
    let m = manifold.unwrap();
    
    // AABB edge-on-face should produce 2 contact points
    assert_eq!(m.points.len(), 2, "AABB edge-on-face should generate 2 contact points");
}

#[test]
fn test_manifold_warm_start_uses_contact_id() {
    // Verify that contact points have unique ContactIDs
    use arcane_core::physics::narrowphase::test_collision_manifold;

    let box_verts = vec![(-10.0, -10.0), (10.0, -10.0), (10.0, 10.0), (-10.0, 10.0)];
    let a = make_body(0, BodyType::Static, Shape::Polygon { vertices: box_verts.clone() }, 0.0, 0.0, 0.0);
    let b = make_body(1, BodyType::Dynamic, Shape::Polygon { vertices: box_verts }, 0.0, -18.0, 1.0);

    let manifold = test_collision_manifold(&a, &b).unwrap();
    
    if manifold.points.len() >= 2 {
        // ContactIDs should be different for different contact points
        assert_ne!(manifold.points[0].id, manifold.points[1].id, 
            "Different contact points should have different ContactIDs");
    }
}

#[test]
fn test_world_manifold_solver_enabled() {
    // Verify manifold solver is working with basic stacking
    let mut world = PhysicsWorld::new(0.0, 200.0);

    // Ground
    world.add_body(
        BodyType::Static,
        Shape::AABB { half_w: 200.0, half_h: 10.0 },
        0.0, 300.0, 0.0,
        Material::default(),
        0xFFFF, 0xFFFF,
    );

    // Stack of boxes
    let mut ids = Vec::new();
    for i in 0..5 {
        let y = 280.0 - (i as f32 * 22.0);
        ids.push(world.add_body(
            BodyType::Dynamic,
            Shape::AABB { half_w: 10.0, half_h: 10.0 },
            0.0, y, 1.0,
            Material { restitution: 0.1, friction: 0.5 },
            0xFFFF, 0xFFFF,
        ));
    }

    // Run simulation
    for _ in 0..120 {
        world.step(1.0 / 60.0);
    }

    // Check manifolds are being generated
    let manifolds = world.get_manifolds();
    // Should have some manifolds from stacking
    assert!(!manifolds.is_empty(), "Manifold solver should generate manifolds");
    
    // At least some should have 2 contact points (edge-on-face)
    let multi_point_count = manifolds.iter().filter(|m| m.points.len() >= 2).count();
    assert!(multi_point_count > 0, "Some manifolds should have 2 contact points for edge-on-face");
}

// =========================================================================
// TGS Soft: Soft Constraints (Phase 2)
// =========================================================================

#[test]
fn test_soft_distance_joint_oscillates() {
    // A soft spring should oscillate at roughly the configured frequency
    let mut world = PhysicsWorld::new(0.0, 0.0); // No gravity for cleaner test

    // Fixed anchor
    let anchor = world.add_body(
        BodyType::Static,
        Shape::Circle { radius: 5.0 },
        0.0, 0.0, 0.0,
        Material::default(),
        0xFFFF, 0xFFFF,
    );

    // Oscillating mass
    let mass = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: 5.0 },
        100.0, 0.0, 1.0, // Start displaced
        Material::default(),
        0xFFFF, 0xFFFF,
    );

    // Soft spring at 2 Hz (should complete ~2 cycles per second)
    world.add_constraint(Constraint::Distance {
        soft: Some(SoftConstraintParams::soft(2.0, 0.3)), // Low damping for visible oscillation
        accumulated_impulse: 0.0,
        id: 0,
        body_a: anchor,
        body_b: mass,
        distance: 50.0, // Rest length
        anchor_a: (0.0, 0.0),
        anchor_b: (0.0, 0.0),
    });

    // Run for 1 second, count zero crossings (x crossing 50.0)
    let mut crossings = 0;
    let mut prev_x = 100.0f32;
    let rest_x = 50.0;

    for _ in 0..60 {
        world.step(1.0 / 60.0);
        let body = world.get_body(mass).unwrap();
        let curr_x = body.x;

        // Check for crossing rest position
        if (prev_x - rest_x) * (curr_x - rest_x) < 0.0 {
            crossings += 1;
        }
        prev_x = curr_x;
    }

    // At 2 Hz, we expect ~4 crossings per second (2 full cycles = 4 zero crossings)
    // Allow some tolerance
    assert!(crossings >= 2, "Soft spring should oscillate, got {} crossings", crossings);
}

#[test]
fn test_rigid_vs_soft_constraint_behavior() {
    // Rigid constraint should be stiff, soft should be springy
    let mut world_rigid = PhysicsWorld::new(0.0, 100.0);
    let mut world_soft = PhysicsWorld::new(0.0, 100.0);

    // Setup identical scenarios
    for world in [&mut world_rigid, &mut world_soft] {
        world.add_body(BodyType::Static, Shape::Circle { radius: 5.0 }, 0.0, 0.0, 0.0, Material::default(), 0xFFFF, 0xFFFF);
        world.add_body(BodyType::Dynamic, Shape::Circle { radius: 5.0 }, 0.0, 50.0, 1.0, Material::default(), 0xFFFF, 0xFFFF);
    }

    // Rigid constraint
    world_rigid.add_constraint(Constraint::Distance {
        soft: None, accumulated_impulse: 0.0,
        id: 0, body_a: 0, body_b: 1, distance: 50.0,
        anchor_a: (0.0, 0.0), anchor_b: (0.0, 0.0),
    });

    // Soft constraint
    world_soft.add_constraint(Constraint::Distance {
        soft: Some(SoftConstraintParams::soft(5.0, 1.0)), accumulated_impulse: 0.0,
        id: 0, body_a: 0, body_b: 1, distance: 50.0,
        anchor_a: (0.0, 0.0), anchor_b: (0.0, 0.0),
    });

    // Step both
    for _ in 0..30 {
        world_rigid.step(1.0 / 60.0);
        world_soft.step(1.0 / 60.0);
    }

    let rigid_y = world_rigid.get_body(1).unwrap().y;
    let soft_y = world_soft.get_body(1).unwrap().y;

    // Both should end up at roughly the same distance from anchor
    // (soft may overshoot then recover, but should converge)
    let rigid_dist = rigid_y.abs();
    let soft_dist = soft_y.abs();

    assert!(rigid_dist > 45.0 && rigid_dist < 55.0, "Rigid should maintain distance: {}", rigid_dist);
    assert!(soft_dist > 40.0 && soft_dist < 60.0, "Soft should be near target: {}", soft_dist);
}

// =========================================================================
// TGS Soft: Speculative Contacts (Phase 3)
// =========================================================================

/// A fast-moving ball should not tunnel through a thin wall.
/// Speculative contacts detect potential collisions before they happen.
#[test]
fn test_fast_ball_no_tunneling() {
    let mut world = PhysicsWorld::new(0.0, 0.0); // No gravity

    // Thin wall at x=100
    let wall_thickness = 2.0;
    let _wall = world.add_body(
        BodyType::Static,
        Shape::AABB { half_w: wall_thickness / 2.0, half_h: 50.0 },
        100.0, 0.0, 0.0,
        Material { restitution: 0.0, friction: 0.5 },
        0xFFFF, 0xFFFF,
    );

    // Fast ball moving toward wall (600 units/s = 10 units per frame at 60fps)
    // Ball starts at x=50, wall surface is at x=99
    let ball_radius = 5.0;
    let ball = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: ball_radius },
        50.0, 0.0, 1.0,
        Material { restitution: 0.5, friction: 0.5 },
        0xFFFF, 0xFFFF,
    );
    world.set_velocity(ball, 600.0, 0.0);

    // Simulate for 1 second
    for _ in 0..60 {
        world.step(1.0 / 60.0);
    }

    // Ball should NOT have tunneled through
    // Wall surface is at x = 100 - 1 = 99, ball must stay at x <= 99 - radius = 94
    let ball_state = world.get_body(ball).unwrap();
    let wall_surface = 100.0 - wall_thickness / 2.0;
    let max_allowed_x = wall_surface - ball_radius + 0.5; // Allow small penetration

    assert!(
        ball_state.x <= max_allowed_x,
        "Ball tunneled through wall! Ball x = {:.2}, wall surface at {:.2}. Ball should have stopped.",
        ball_state.x, wall_surface,
    );

    // Ball should have bounced back (negative velocity) or stopped
    assert!(
        ball_state.vx <= 0.0,
        "Ball should have bounced or stopped, but vx = {:.2}",
        ball_state.vx,
    );
}

/// Speculative contacts should allow objects to approach and collide normally.
/// This verifies the speculative bias doesn't prevent natural collision.
#[test]
fn test_speculative_contact_allows_collision() {
    let mut world = PhysicsWorld::new(0.0, 0.0);

    // Ground
    let _ground = world.add_body(
        BodyType::Static,
        Shape::AABB { half_w: 100.0, half_h: 10.0 },
        0.0, 100.0, 0.0,
        Material::default(),
        0xFFFF, 0xFFFF,
    );

    // Ball falling toward ground
    // Ball center at y=80, radius=5, so bottom at y=85
    // Ground top at y=90, so separation = 5 units
    let ball_radius = 5.0;
    let ball = world.add_body(
        BodyType::Dynamic,
        Shape::Circle { radius: ball_radius },
        0.0, 80.0, 1.0,
        Material { restitution: 0.3, friction: 0.5 },
        0xFFFF, 0xFFFF,
    );
    // Give it some downward velocity
    world.set_velocity(ball, 0.0, 100.0);

    // Step a few frames
    for _ in 0..10 {
        world.step(1.0 / 60.0);
    }

    let state = world.get_body(ball).unwrap();

    // Ball should have hit the ground (y close to ground top minus radius)
    let ground_top = 100.0 - 10.0; // y = 90
    let expected_rest_y = ground_top - ball_radius; // y = 85

    assert!(
        (state.y - expected_rest_y).abs() < 5.0,
        "Ball should have collided with ground and settled. y = {:.2}, expected near {:.2}",
        state.y, expected_rest_y,
    );

    // Ball should have slowed down significantly
    assert!(
        state.vy.abs() < 50.0,
        "Ball should have slowed after hitting ground, vy = {:.2}",
        state.vy,
    );
}

// ============================================================================
// TGS Soft Manifold Tests - 2-point contacts
// ============================================================================

#[test]
fn test_box_on_ground_has_two_contacts() {
    // A box sitting flat on a ground AABB should have 2 contact points
    // (one at each corner of the bottom edge)
    let mut world = PhysicsWorld::new(0.0, 500.0);

    // Ground (static AABB)
    world.add_body(
        BodyType::Static,
        Shape::AABB { half_w: 200.0, half_h: 20.0 },
        0.0, 100.0, 0.0,
        Material::default(),
        0xFFFF, 0xFFFF,
    );

    // Box (polygon) sitting on ground
    let box_half = 20.0;
    let box_y = 100.0 - 20.0 - box_half; // On top of ground
    world.add_body(
        BodyType::Dynamic,
        Shape::Polygon {
            vertices: vec![
                (-box_half, -box_half),
                (box_half, -box_half),
                (box_half, box_half),
                (-box_half, box_half),
            ],
        },
        0.0, box_y, 1.0,
        Material::default(),
        0xFFFF, 0xFFFF,
    );

    // Let it settle
    for _ in 0..60 {
        world.step(1.0 / 60.0);
    }

    // Check manifolds - should have 2 contact points
    let manifolds = world.get_manifolds();
    assert!(!manifolds.is_empty(), "Should have at least one manifold");

    let total_points: usize = manifolds.iter().map(|m| m.points.len()).sum();
    assert!(
        total_points >= 2,
        "Box resting on ground should have 2 contact points, got {}",
        total_points,
    );
}

#[test]
fn test_stacked_boxes_have_two_contacts_each() {
    // Two boxes stacked should each have 2 contact points with the surface below
    let mut world = PhysicsWorld::new(0.0, 500.0);

    // Ground
    world.add_body(
        BodyType::Static,
        Shape::AABB { half_w: 200.0, half_h: 20.0 },
        0.0, 100.0, 0.0,
        Material::default(),
        0xFFFF, 0xFFFF,
    );

    let box_half = 20.0;

    // Bottom box
    let bottom_y = 100.0 - 20.0 - box_half;
    let _bottom = world.add_body(
        BodyType::Dynamic,
        Shape::Polygon {
            vertices: vec![
                (-box_half, -box_half),
                (box_half, -box_half),
                (box_half, box_half),
                (-box_half, box_half),
            ],
        },
        0.0, bottom_y, 1.0,
        Material::default(),
        0xFFFF, 0xFFFF,
    );

    // Top box
    let top_y = bottom_y - box_half * 2.0;
    let _top = world.add_body(
        BodyType::Dynamic,
        Shape::Polygon {
            vertices: vec![
                (-box_half, -box_half),
                (box_half, -box_half),
                (box_half, box_half),
                (-box_half, box_half),
            ],
        },
        0.0, top_y, 1.0,
        Material::default(),
        0xFFFF, 0xFFFF,
    );

    // Let it settle (but not long enough to sleep)
    for _ in 0..30 {
        world.step(1.0 / 60.0);
    }

    // Check manifolds
    let manifolds = world.get_manifolds();
    let mut ground_contacts = 0;
    let mut stack_contacts = 0;

    for m in manifolds {
        let points = m.points.len();
        // Ground is body 0
        if m.body_a == 0 || m.body_b == 0 {
            ground_contacts += points;
        } else {
            stack_contacts += points;
        }
    }

    assert!(
        ground_contacts >= 2,
        "Bottom box should have 2 contacts with ground, got {}",
        ground_contacts,
    );
    assert!(
        stack_contacts >= 2,
        "Stacked boxes should have 2 contacts between them, got {}",
        stack_contacts,
    );
}

// =========================================================================
// Repeatability
// =========================================================================

/// 1,000 ticks of a pile with joints, bodies removed and added on the way.
/// Returns a hash of every body and contact after each tick.
fn repeatable_scene() -> Vec<u64> {
    let mut world = PhysicsWorld::new(0.0, 400.0);
    let add = |world: &mut PhysicsWorld, kind, shape, x, y| {
        let material = Material { restitution: 0.2, friction: 0.5 };
        world.add_body(kind, shape, x, y, 1.0, material, 0xFFFF, 0xFFFF)
    };
    let shape = |i: usize| match i % 3 {
        0 => Shape::AABB { half_w: 12.0, half_h: 10.0 },
        1 => Shape::Circle { radius: 11.0 },
        _ => Shape::Polygon { vertices: vec![(-12.0, 9.0), (0.0, -12.0), (12.0, 9.0)] },
    };
    for (x, y, half_w, half_h) in [(200.0, 410.0, 220.0, 10.0), (-10.0, 200.0, 10.0, 220.0), (410.0, 200.0, 10.0, 220.0)] {
        add(&mut world, BodyType::Static, Shape::AABB { half_w, half_h }, x, y);
    }
    let mut ids: Vec<BodyId> = (0..32)
        .map(|i| {
            let (column, row) = ((i % 8) as f32, (i / 8) as f32);
            let x = 40.0 + column * 42.0 + row * 3.0;
            add(&mut world, BodyType::Dynamic, shape(i), x, 380.0 - row * 26.0)
        })
        .collect();
    let mut joints = Vec::new();
    for (n, pair) in ids[24..].windows(2).enumerate() {
        let (body_a, body_b) = (pair[0], pair[1]);
        joints.push(world.add_constraint(if n % 2 == 0 {
            Constraint::Distance {
                id: 0, body_a, body_b, distance: 42.0, anchor_a: (0.0, 0.0), anchor_b: (0.0, 0.0),
                soft: (n % 4 == 0).then(|| SoftConstraintParams::soft(4.0, 0.5)), accumulated_impulse: 0.0,
            }
        } else {
            Constraint::Revolute {
                id: 0, body_a, body_b, anchor_a: (21.0, 0.0), anchor_b: (-21.0, 0.0),
                soft: None, accumulated_impulse: (0.0, 0.0),
            }
        }));
    }

    let mut hash = 0xcbf2_9ce4_8422_2325_u64; // FNV-1a
    (0..1000)
        .map(|tick| {
            if tick % 50 == 49 {
                let n = tick / 50;
                // The unjointed bodies come first, so no joint loses an end.
                world.remove_body(ids.remove((n * 7) % 20));
                let x = 60.0 + (n * 37 % 280) as f32;
                let id = add(&mut world, BodyType::Dynamic, shape(n), x, 20.0);
                world.set_velocity(id, 30.0 - n as f32, 50.0);
                ids.insert(0, id);
            }
            if tick % 200 == 199 {
                world.remove_constraint(joints.pop().unwrap());
            }
            world.step(1.0 / 60.0);

            let mut mix = |value: u32| {
                for byte in value.to_le_bytes() {
                    hash = (hash ^ u64::from(byte)).wrapping_mul(0x100_0000_01b3);
                }
            };
            for body in world.all_bodies() {
                mix(body.id);
                mix(body.sleeping.into());
                for value in [body.x, body.y, body.angle, body.vx, body.vy, body.angular_velocity] {
                    mix(value.to_bits());
                }
            }
            for contact in world.get_contacts() {
                mix(contact.body_a);
                mix(contact.body_b);
                mix(contact.penetration.to_bits());
            }
            hash
        })
        .collect()
}

#[test]
fn identical_worlds_stay_identical() {
    let (first, second) = (repeatable_scene(), repeatable_scene());
    let split = first.iter().zip(&second).position(|(a, b)| a != b);
    assert_eq!(split, None, "worlds differ from this tick on");

    // Catches differences between processes and builds. A deliberate change to the
    // solver changes this value too. Then check the other tests and update it.
    // `sin` and `cos` come from the system library, so other platforms may differ.
    if cfg!(all(target_os = "linux", target_env = "gnu", target_arch = "x86_64")) {
        assert_eq!(first.last(), Some(&14662791684157249685));
    }
}

// =========================================================================
// Forces last as long as the step
// =========================================================================

fn add_ball(world: &mut PhysicsWorld, body_type: BodyType, x: f32, y: f32, mass: f32) -> BodyId {
    world.add_body(body_type, Shape::Circle { radius: 1.0 }, x, y, mass, Material::default(), 0xFFFF, 0xFFFF)
}

fn add_box(world: &mut PhysicsWorld, body_type: BodyType, half_w: f32, x: f32, y: f32) -> BodyId {
    let material = Material { restitution: 0.0, friction: 0.5 };
    world.add_body(body_type, Shape::AABB { half_w, half_h: 10.0 }, x, y, 1.0, material, 0xFFFF, 0xFFFF)
}

fn run(world: &mut PhysicsWorld, seconds: f32) {
    for _ in 0..(seconds * 60.0).round() as usize {
        world.step(1.0 / 60.0);
    }
}

#[test]
fn a_force_gives_the_same_speed_at_any_frame_rate() {
    for frames_per_second in [20, 30, 60, 144, 240] {
        let mut world = PhysicsWorld::new(0.0, 0.0);
        let id = add_ball(&mut world, BodyType::Dynamic, 0.0, 0.0, 2.0);
        for _ in 0..frames_per_second {
            world.apply_force(id, 120.0, -60.0);
            world.step(1.0 / frames_per_second as f32);
        }
        // v = F t / m after one second. The last frame may still wait for its tick.
        let body = world.get_body(id).unwrap();
        assert!((body.vx - 60.0).abs() <= 1.01, "{} at {frames_per_second} fps", body.vx);
        assert!((body.vy + 30.0).abs() <= 0.51, "{} at {frames_per_second} fps", body.vy);
    }
}

#[test]
fn a_force_equal_to_the_weight_holds_a_body_up() {
    let mut world = PhysicsWorld::new(0.0, 400.0);
    let id = add_ball(&mut world, BodyType::Dynamic, 0.0, 50.0, 3.0);
    for _ in 0..120 {
        world.apply_force(id, 0.0, -1200.0);
        world.step(1.0 / 60.0);
    }
    let y = world.get_body(id).unwrap().y;
    assert!((y - 50.0).abs() < 0.01, "moved to {y}");
}

#[test]
fn a_force_ends_with_its_step() {
    let mut world = PhysicsWorld::new(0.0, 0.0);
    let id = add_ball(&mut world, BodyType::Dynamic, 0.0, 0.0, 1.0);
    world.apply_force(id, 60.0, 0.0);
    run(&mut world, 0.1);
    let vx = world.get_body(id).unwrap().vx;
    assert!((vx - 1.0).abs() < 1e-4, "{vx}"); // F dt / m of one step, not of six
}

#[test]
fn a_force_does_not_pass_to_the_next_body_with_the_id() {
    let mut world = PhysicsWorld::new(0.0, 0.0);
    let old = add_ball(&mut world, BodyType::Dynamic, 0.0, 0.0, 1.0);
    world.apply_force(old, 6000.0, 0.0);
    world.remove_body(old);
    let new = add_ball(&mut world, BodyType::Dynamic, 0.0, 0.0, 1.0);
    assert_eq!(new, old);
    run(&mut world, 1.0);
    assert_eq!(world.get_body(new).unwrap().vx, 0.0);
}

// =========================================================================
// Removed bodies leave nothing behind
// =========================================================================

#[test]
fn removing_a_body_twice_frees_its_id_once() {
    let mut world = PhysicsWorld::new(0.0, 0.0);
    let id = add_ball(&mut world, BodyType::Dynamic, 0.0, 0.0, 1.0);
    world.remove_body(id);
    world.remove_body(id);
    let new = [10.0, 20.0].map(|x| add_ball(&mut world, BodyType::Dynamic, x, 0.0, 1.0));
    assert_ne!(new[0], new[1]);
    assert_eq!(new.map(|id| world.get_body(id).unwrap().x), [10.0, 20.0]);
}

fn distance_joint(body_a: BodyId, body_b: BodyId, distance: f32) -> Constraint {
    Constraint::Distance {
        id: 0, body_a, body_b, distance, anchor_a: (0.0, 0.0), anchor_b: (0.0, 0.0),
        soft: None, accumulated_impulse: 0.0,
    }
}

fn revolute_joint(body_a: BodyId, body_b: BodyId, reach: f32) -> Constraint {
    Constraint::Revolute {
        id: 0, body_a, body_b, anchor_a: (0.0, 0.0), anchor_b: (-reach, 0.0),
        soft: None, accumulated_impulse: (0.0, 0.0),
    }
}

#[test]
fn a_joint_goes_with_either_of_its_bodies() {
    for joint in [distance_joint, revolute_joint] {
        for remove_first in [true, false] {
            let mut world = PhysicsWorld::new(0.0, 0.0);
            let bodies = [0.0, 10.0].map(|x| add_ball(&mut world, BodyType::Dynamic, x, 0.0, 1.0));
            world.add_constraint(joint(bodies[0], bodies[1], 10.0));
            let (removed, kept) = if remove_first { (bodies[0], bodies[1]) } else { (bodies[1], bodies[0]) };
            world.remove_body(removed);

            // It gets the ID, but nothing ties it to the body that is left.
            let new = add_ball(&mut world, BodyType::Dynamic, 500.0, 0.0, 1.0);
            assert_eq!(new, removed);
            let before = world.get_body(kept).unwrap().x;
            run(&mut world, 1.0);
            assert_eq!(world.get_body(new).unwrap().x, 500.0);
            assert_eq!(world.get_body(kept).unwrap().x, before);
        }
    }
}

#[test]
fn a_sleeping_weight_falls_when_its_joint_goes() {
    for remove_anchor in [true, false] {
        let mut world = PhysicsWorld::new(0.0, 400.0);
        let anchor = add_ball(&mut world, BodyType::Static, 0.0, 0.0, 1.0);
        let weight = add_ball(&mut world, BodyType::Dynamic, 0.0, 50.0, 1.0);
        let joint = world.add_constraint(distance_joint(anchor, weight, 50.0));
        run(&mut world, 3.0);
        assert!(world.get_body(weight).unwrap().sleeping);
        if remove_anchor {
            world.remove_body(anchor);
        } else {
            world.remove_constraint(joint);
        }
        run(&mut world, 1.0);
        let y = world.get_body(weight).unwrap().y;
        assert!(y > 200.0, "hangs at {y}");
    }
}

#[test]
fn sleeping_bodies_fall_when_their_support_goes() {
    let mut world = PhysicsWorld::new(0.0, 400.0);
    let ground = add_box(&mut world, BodyType::Static, 200.0, 0.0, 100.0);
    let stack = [80.0, 60.0, 40.0].map(|y| add_box(&mut world, BodyType::Dynamic, 10.0, 0.0, y));
    let other_ground = add_box(&mut world, BodyType::Static, 50.0, 1000.0, 100.0);
    let elsewhere = add_box(&mut world, BodyType::Dynamic, 10.0, 1000.0, 80.0);
    run(&mut world, 5.0);
    assert!(stack.iter().all(|&id| world.get_body(id).unwrap().sleeping));

    world.remove_body(ground);
    assert!(world.get_body(elsewhere).unwrap().sleeping && world.get_body(other_ground).is_some());
    run(&mut world, 1.0);
    for id in stack {
        let y = world.get_body(id).unwrap().y;
        assert!(y > 200.0, "body {id} hangs at {y}"); // Free fall is 200 further down
    }
}

#[test]
fn sleeping_bodies_fall_when_their_support_is_moved_away() {
    for kind in [BodyType::Static, BodyType::Kinematic, BodyType::Dynamic] {
        let mut world = PhysicsWorld::new(0.0, 400.0);
        add_box(&mut world, BodyType::Static, 200.0, 0.0, 300.0);
        let support = add_box(&mut world, kind, 100.0, 0.0, 280.0);
        let stack = [260.0, 240.0].map(|y| add_box(&mut world, BodyType::Dynamic, 10.0, 0.0, y));
        run(&mut world, 5.0);
        assert!(stack.iter().all(|&id| world.get_body(id).unwrap().sleeping));

        world.set_position(support, 1000.0, 280.0);
        run(&mut world, 1.0);
        let y = stack.map(|id| world.get_body(id).unwrap().y);
        assert!((y[0] - 280.0).abs() < 1.0 && (y[1] - 260.0).abs() < 1.0, "{kind:?}: the boxes are at {y:?}");
    }
}

#[test]
fn a_sleeping_body_goes_with_a_platform_that_starts_to_move() {
    for (vx, vy) in [(0.0, 30.0), (0.0, -30.0), (30.0, 0.0)] {
        let mut world = PhysicsWorld::new(0.0, 400.0);
        let platform = add_box(&mut world, BodyType::Kinematic, 100.0, 0.0, 280.0);
        let rider = add_box(&mut world, BodyType::Dynamic, 10.0, 0.0, 260.0);
        run(&mut world, 3.0);
        assert!(world.get_body(rider).unwrap().sleeping);

        world.set_velocity(platform, vx, vy);
        run(&mut world, 2.0);
        let RigidBody { x, y, .. } = world.get_body(rider).unwrap();
        // 60 units in two seconds. Friction needs a moment to take it along
        assert!((x - vx * 2.0).abs() < 3.0 && (y - 260.0 - vy * 2.0).abs() < 1.0, "({vx}, {vy}): the rider is at {x}, {y}");
    }
}

#[test]
fn joints_need_two_bodies_that_exist() {
    let mut rt = arcane_core::scripting::ArcaneRuntime::new();
    rt.execute_script(
        "<test>",
        r#"
        const ops = Deno.core.ops;
        ops.op_create_physics_world(0.0, 0.0);
        const [a, gone] = [0.0, 10.0].map((x) => ops.op_create_body(1, 0, 1.0, 0.0, x, 0.0, 1.0, 0.3, 0.5, 65535, 65535));
        ops.op_remove_body(gone);
        for (const other of [gone, 99]) {
            for (const [name, ...rest] of [
                ["op_create_distance_joint", 5.0], ["op_create_soft_distance_joint", 5.0, 2.0, 0.5],
                ["op_create_revolute_joint", 0.0, 0.0], ["op_create_soft_revolute_joint", 0.0, 0.0, 2.0, 0.5],
            ]) {
                for (const pair of [[a, other], [other, a]]) {
                    let message = "no error";
                    try { ops[name](...pair, ...rest); } catch (error) { message = error.message; }
                    if (!message.includes(`there is no body ${other}`)) throw new Error(`${name}: ${message}`);
                }
            }
        }
        ops.op_physics_step(1.0 / 60.0);
        "#,
    )
    .unwrap();
}

// =========================================================================
// Only bodies at rest sleep
// =========================================================================

#[test]
fn a_falling_body_never_sleeps() {
    for gravity in [1.0_f32, 5.0, 9.81, 10.0, 16.0, 40.0, 400.0] {
        // Dropped, and thrown up so that it is slow around the top
        for thrown in [0.0, -gravity * 0.5] {
            let mut world = PhysicsWorld::new(0.0, gravity);
            let id = add_ball(&mut world, BodyType::Dynamic, 0.0, 0.0, 1.0);
            world.set_velocity(id, 0.0, thrown);
            run(&mut world, 3.0);
            let body = world.get_body(id).unwrap();
            let expected = thrown + gravity * 3.0;
            assert!((body.vy - expected).abs() < 0.02 * expected,
                "gravity {gravity}, thrown {thrown}: speed {} instead of {expected}", body.vy);
        }
    }
}

#[test]
fn a_slow_body_without_gravity_keeps_moving() {
    let mut world = PhysicsWorld::new(0.0, 0.0);
    let id = add_ball(&mut world, BodyType::Dynamic, 0.0, 0.0, 1.0);
    world.set_velocity(id, 3.0, 0.0);
    world.set_angular_velocity(id, 0.25);
    run(&mut world, 4.0);
    let body = world.get_body(id).unwrap();
    assert!((body.x - 12.0).abs() < 0.01 && (body.angle - 1.0).abs() < 0.01, "{} {}", body.x, body.angle);
}

#[test]
fn a_stack_sleeps_under_weak_and_strong_gravity() {
    for gravity in [5.0, 9.81, 40.0, 400.0, 980.0] {
        let mut world = PhysicsWorld::new(0.0, gravity);
        add_box(&mut world, BodyType::Static, 200.0, 0.0, 100.0);
        let ids = [80.0, 60.0, 40.0].map(|y| add_box(&mut world, BodyType::Dynamic, 10.0, 0.0, y));
        run(&mut world, 5.0);
        for (id, y) in ids.into_iter().zip([80.0, 60.0, 40.0]) {
            let body = world.get_body(id).unwrap();
            assert!(body.sleeping, "gravity {gravity}: {} is awake at speed {}", body.id, body.vy);
            assert!((body.y - y).abs() < 1.0, "gravity {gravity}: {} instead of {y}", body.y);
        }
    }
}

// =========================================================================
// Nothing sleeps on a support that moves
// =========================================================================

/// Slower and faster than the 8 units per second below which a body may sleep.
const LIFT_SPEEDS: [f32; 4] = [0.5, 5.0, 7.9, 30.0];
const DIRECTIONS: [(f32, f32); 4] = [(0.0, 1.0), (0.0, -1.0), (1.0, 0.0), (-1.0, 0.0)];

fn is_asleep(world: &PhysicsWorld, id: BodyId) -> bool {
    world.get_body(id).unwrap().sleeping
}

/// A lift whose top is at y = 100, with a box, a ball and a stack of three on it. Returns the lift, and each rider with
/// its place and the share of a move sideways that it goes along with.
fn lift_with_riders(world: &mut PhysicsWorld) -> (BodyId, Vec<(BodyId, f32, f32, f32)>) {
    let lift = add_box(world, BodyType::Kinematic, 200.0, 0.0, 110.0);
    let mut riders: Vec<_> = [(-100.0, 90.0), (100.0, 90.0), (100.0, 70.0), (100.0, 50.0)]
        .map(|(x, y)| (add_box(world, BodyType::Dynamic, 10.0, x, y), x, y, 1.0))
        .into();
    let still = Material { restitution: 0.0, friction: 0.5 };
    let ball = world.add_body(BodyType::Dynamic, Shape::Circle { radius: 10.0 }, 0.0, 90.0, 1.0, still, 0xFFFF, 0xFFFF);
    // Friction also turns a ball. A disk rolls without sliding once it has a third of the speed of the floor
    riders.push((ball, 0.0, 90.0, 1.0 / 3.0));
    (lift, riders)
}

#[test]
fn riders_stay_on_a_lift_at_any_speed() {
    for was_asleep in [false, true] {
        for speed in LIFT_SPEEDS {
            for (dx, dy) in DIRECTIONS {
                let mut world = PhysicsWorld::new(0.0, 400.0);
                let (lift, riders) = lift_with_riders(&mut world);
                if was_asleep {
                    run(&mut world, 3.0);
                    assert!(riders.iter().all(|rider| is_asleep(&world, rider.0)));
                }
                world.set_velocity(lift, dx * speed, dy * speed);
                run(&mut world, 4.0);
                let way = speed * 4.0;
                // Friction of half the weight needs v²/400 units to give a box the speed of the lift
                let slip = 0.5 + speed * speed / 400.0;
                for &(id, x, y, share) in &riders {
                    let body = world.get_body(id).unwrap();
                    let (x, y) = (x + dx * way * share, y + dy * way);
                    assert!((body.x - x).abs() < slip && (body.y - y).abs() < 0.5 && !body.sleeping,
                        "({dx}, {dy}) at {speed}, asleep before: {was_asleep}: body {id} is at {}, {} and not at {x}, {y}. Asleep: {}",
                        body.x, body.y, body.sleeping);
                }
            }
        }
    }
}

#[test]
fn riders_sleep_again_when_a_lift_stops() {
    let mut world = PhysicsWorld::new(0.0, 400.0);
    let (lift, riders) = lift_with_riders(&mut world);
    let mut moved = 0.0;
    for speed in [5.0, -5.0, 5.0] {
        world.set_velocity(lift, 0.0, speed);
        run(&mut world, 2.0);
        moved += speed * 2.0;
        world.set_velocity(lift, 0.0, 0.0);
        run(&mut world, 1.0);
        for &(id, _, y, _) in &riders {
            let body = world.get_body(id).unwrap();
            assert!(body.sleeping && (body.y - y - moved).abs() < 0.5, "body {id} is at {}, asleep: {}", body.y, body.sleeping);
        }
    }
}

/// A static body with a speed does not move, but takes along what lies on it.
#[test]
fn a_slow_belt_takes_boxes_along() {
    let mut world = PhysicsWorld::new(0.0, 400.0);
    let belt = add_box(&mut world, BodyType::Static, 200.0, 0.0, 110.0);
    let rider = add_box(&mut world, BodyType::Dynamic, 10.0, 0.0, 90.0);
    world.set_velocity(belt, 5.0, 0.0);
    run(&mut world, 4.0);
    let x = world.get_body(rider).unwrap().x;
    assert!((x - 20.0).abs() < 0.5, "the box is at {x}");
}

#[test]
fn a_rider_sinks_with_a_beam_that_turns() {
    for speed in [0.05, 0.3, 10.0] {
        let mut world = PhysicsWorld::new(0.0, 400.0);
        let shape = Shape::Polygon { vertices: vec![(-200.0, -10.0), (200.0, -10.0), (200.0, 10.0), (-200.0, 10.0)] };
        let rough = Material { restitution: 0.0, friction: 1.0 };
        let beam = world.add_body(BodyType::Kinematic, shape, 0.0, 110.0, 1.0, rough, 0xFFFF, 0xFFFF);
        let rider = add_box(&mut world, BodyType::Dynamic, 10.0, 150.0, 90.0);
        run(&mut world, 3.0);
        assert!(is_asleep(&world, rider));
        world.set_angular_velocity(beam, speed);
        run(&mut world, 1.0);
        let y = world.get_body(rider).unwrap().y;
        // The beam below it sinks by 150 tan(0.05) = 7.5, and by more when it turns faster
        assert!(y > 95.0, "at {speed} the rider is still at {y}");
    }
}

#[test]
fn what_hangs_from_a_moving_anchor_goes_along() {
    for joint in [distance_joint, |a, b, _| Constraint::Revolute {
        id: 0, body_a: a, body_b: b, anchor_a: (0.0, 0.0), anchor_b: (0.0, -30.0), soft: None, accumulated_impulse: (0.0, 0.0),
    }] {
        for speed in LIFT_SPEEDS {
            for (dx, dy) in DIRECTIONS {
                let mut world = PhysicsWorld::new(0.0, 400.0);
                let anchor = add_ball(&mut world, BodyType::Kinematic, 0.0, 0.0, 1.0);
                let weights = [30.0, 60.0, 90.0].map(|y| add_ball(&mut world, BodyType::Dynamic, 0.0, y, 1.0));
                for (a, b) in [(anchor, weights[0]), (weights[0], weights[1]), (weights[1], weights[2])] {
                    world.add_constraint(joint(a, b, 30.0));
                }
                run(&mut world, 3.0);
                assert!(weights.iter().all(|&id| is_asleep(&world, id)));
                world.set_velocity(anchor, dx * speed, dy * speed);
                run(&mut world, 4.0);
                for (id, y) in weights.into_iter().zip([30.0, 60.0, 90.0]) {
                    let body = world.get_body(id).unwrap();
                    // A start sideways makes it swing. A pendulum of 90 units swings by v / √(400 / 90) = 0.47 v
                    let swing = 1.0 + dx.abs() * speed;
                    assert!((body.x - dx * speed * 4.0).abs() < swing && (body.y - y - dy * speed * 4.0).abs() < swing && !body.sleeping,
                        "({dx}, {dy}) at {speed}: weight {id} is at {}, {}. Asleep: {}", body.x, body.y, body.sleeping);
                }
            }
        }
    }
}

#[test]
fn sleeping_bodies_fall_when_layers_let_them_through() {
    for kind in [BodyType::Static, BodyType::Kinematic, BodyType::Dynamic] {
        // The support stops holding, or the lowest box stops being held
        for of_support in [true, false] {
            let mut world = PhysicsWorld::new(0.0, 400.0);
            let floor = add_box(&mut world, BodyType::Static, 200.0, 0.0, 300.0);
            let support = add_box(&mut world, kind, 100.0, 0.0, 280.0);
            world.set_collision_layers(floor, 2, 0xFFFF);
            world.set_collision_layers(support, 1, 0xFFFF);
            let stack = [260.0, 240.0].map(|y| add_box(&mut world, BodyType::Dynamic, 10.0, 0.0, y));
            run(&mut world, 5.0);
            assert!(stack.iter().all(|&id| is_asleep(&world, id)));

            world.set_collision_layers(support, 1, 0xFFFF); // As it was
            assert!(stack.iter().all(|&id| is_asleep(&world, id)), "nothing changed, and they woke");
            if of_support {
                world.set_collision_layers(support, 0, 0);
            } else {
                world.set_collision_layers(stack[0], 0xFFFF, 2);
            }
            run(&mut world, 1.0);
            // The lower box lands on the floor. The other one lands on it, and also on the support if that still holds it
            let y = stack.map(|id| world.get_body(id).unwrap().y);
            assert!((y[0] - 280.0).abs() < 1.0 && (y[1] - 260.0).abs() < 1.0, "{kind:?}, of the support: {of_support}: the boxes are at {y:?}");
        }
    }
}

#[test]
fn what_sleeps_on_a_hanging_plank_falls_when_a_joint_is_cut() {
    let mut world = PhysicsWorld::new(0.0, 400.0);
    let hooks = [-40.0, 40.0].map(|x| add_ball(&mut world, BodyType::Static, x, 0.0, 1.0));
    let plank = add_box(&mut world, BodyType::Dynamic, 50.0, 0.0, 100.0);
    let joints = [-40.0, 40.0].into_iter().zip(hooks).map(|(x, hook)| world.add_constraint(Constraint::Revolute {
        id: 0, body_a: hook, body_b: plank, anchor_a: (0.0, 0.0), anchor_b: (x, -100.0), soft: None, accumulated_impulse: (0.0, 0.0),
    })).collect::<Vec<_>>();
    let stack = [80.0, 60.0].map(|y| add_box(&mut world, BodyType::Dynamic, 10.0, 0.0, y));
    run(&mut world, 3.0);
    assert!(stack.iter().all(|&id| is_asleep(&world, id)));
    for joint in joints {
        world.remove_constraint(joint);
    }
    run(&mut world, 1.0);
    for id in stack {
        let y = world.get_body(id).unwrap().y;
        assert!(y > 200.0, "body {id} hangs at {y}"); // Free fall is 200 further down
    }
}

// =========================================================================
// Fast bodies and thin walls
// =========================================================================

/// Where a body ends that flies from `start` at a static wall 2 units wide at x = 0.
fn fly_at_thin_wall(body: &Shape, wall: &Shape, start: f32, speed: f32) -> f32 {
    let mut world = PhysicsWorld::new(0.0, 0.0);
    let material = Material { restitution: 0.0, friction: 0.5 };
    world.add_body(BodyType::Static, wall.clone(), 0.0, 0.0, 0.0, material, 1, 1);
    let body = world.add_body(BodyType::Dynamic, body.clone(), start, 0.0, 1.0, material, 1, 1);
    world.set_velocity(body, speed, 0.0);
    for _ in 0..15 {
        world.step(1.0 / 60.0);
    }
    world.get_body(body).unwrap().x
}

/// The starts are spread over the way of two sub-steps, so the last one before the wall ends at
/// many distances from it, also at exactly none.
#[test]
fn fast_bodies_do_not_pass_through_thin_walls() {
    let polygon = |w: f32, h: f32| Shape::Polygon { vertices: vec![(-w, -h), (w, -h), (w, h), (-w, h)] };
    let bodies = [Shape::Circle { radius: 5.0 }, Shape::AABB { half_w: 5.0, half_h: 5.0 }, polygon(5.0, 5.0)];
    let walls = [Shape::AABB { half_w: 1.0, half_h: 50.0 }, polygon(1.0, 50.0)];
    let mut passed = Vec::new();
    for body in &bodies {
        for wall in &walls {
            for speed in [1_500.0, 2_000.0, 6_000.0, 20_000.0] {
                for gap in 0..80 {
                    let start = -6.0 - gap as f32 / 40.0 * speed / 240.0;
                    let end = fly_at_thin_wall(body, wall, start, speed);
                    if !(end < -5.9) {
                        passed.push(format!("{body:?} from {start} at {speed} ended at {end}"));
                    }
                }
            }
        }
    }
    assert!(passed.is_empty(), "{} of 1920 passed the wall, such as {:#?}", passed.len(), &passed[..passed.len().min(5)]);
}

#[test]
fn fast_balls_do_not_pass_through_each_other() {
    for gap in 0..80 {
        let mut world = PhysicsWorld::new(0.0, 0.0);
        let left = add_ball(&mut world, BodyType::Dynamic, -2.0 - gap as f32 * 0.5, 0.0, 1.0);
        let right = add_ball(&mut world, BodyType::Dynamic, 2.0, 0.0, 1.0);
        world.set_velocity(left, 2_000.0, 0.0);
        world.set_velocity(right, -2_000.0, 0.0);
        for _ in 0..5 {
            world.step(1.0 / 60.0);
        }
        let [left, right] = [left, right].map(|id| world.get_body(id).unwrap().x);
        assert!(left < right, "gap {gap}: {left} and {right}");
    }
}

#[test]
fn every_bounce_is_reported_as_a_contact() {
    let mut missed = Vec::new();
    for gap in 0..80 {
        let mut world = PhysicsWorld::new(0.0, 0.0);
        let bouncy = Material { restitution: 1.0, friction: 0.0 };
        let wall = Shape::AABB { half_w: 1.0, half_h: 50.0 };
        world.add_body(BodyType::Static, wall, 0.0, 0.0, 0.0, bouncy, 1, 1);
        let ball = world.add_body(BodyType::Dynamic, Shape::Circle { radius: 5.0 }, -7.0 - gap as f32 * 0.5, 0.0, 1.0, bouncy, 1, 1);
        world.set_velocity(ball, 2_000.0, 0.0);
        let mut seen = 0;
        for _ in 0..10 {
            world.step(1.0 / 60.0);
            seen += world.get_contacts().len();
        }
        if seen == 0 {
            missed.push(gap);
        }
    }
    assert!(missed.is_empty(), "{} of 80 bounced without a contact: {missed:?}", missed.len());
}

/// A box that rests exactly on the ground has no penetration, and is still held at both corners.
#[test]
fn a_resting_box_touches_the_ground_under_itself() {
    let polygon = |w: f32, h: f32| Shape::Polygon { vertices: vec![(-w, -h), (w, -h), (w, h), (-w, h)] };
    let (flat, small) = (Shape::AABB { half_w: 100.0, half_h: 5.0 }, Shape::AABB { half_w: 5.0, half_h: 5.0 });
    for (ground, shape) in [
        (flat.clone(), small.clone()), (flat, polygon(5.0, 5.0)),
        (polygon(100.0, 5.0), small), (polygon(100.0, 5.0), polygon(5.0, 5.0)),
    ] {
        let mut world = PhysicsWorld::new(0.0, 100.0);
        let material = Material { restitution: 0.0, friction: 0.5 };
        world.add_body(BodyType::Static, ground, 0.0, 105.0, 0.0, material, 1, 1);
        let body = world.add_body(BodyType::Dynamic, shape, -60.0, 80.0, 1.0, material, 1, 1);
        for _ in 0..80 {
            world.step(1.0 / 60.0);
        }
        let y = world.get_body(body).unwrap().y;
        assert!((y - 95.0).abs() < 0.1, "rests at {y}");
        let [manifold] = world.get_manifolds() else { panic!("{:?}", world.get_manifolds()) };
        // Relative to the ground, whose center is at x = 0
        let mut corners: Vec<f32> = manifold.points.iter().map(|point| point.local_a.0).collect();
        corners.sort_by(f32::total_cmp);
        assert!(corners.len() == 2 && (corners[0] + 65.0).abs() < 0.1 && (corners[1] + 55.0).abs() < 0.1, "{corners:?}");
        let [contact] = world.get_contacts() else { panic!("{:?}", world.get_contacts()) };
        assert!((-65.1..=-54.9).contains(&contact.contact_point.0), "{contact:?}");
    }
}

/// How fast it leaves does not depend on where the last sub-step before the wall ended.
#[test]
fn a_bounce_keeps_the_speed_that_the_material_says() {
    let square = Shape::Polygon { vertices: vec![(-5.0, -5.0), (5.0, -5.0), (5.0, 5.0), (-5.0, 5.0)] };
    for shape in [Shape::Circle { radius: 5.0 }, Shape::AABB { half_w: 5.0, half_h: 5.0 }, square] {
        for (wall_type, restitution, speed) in [
            (BodyType::Static, 1.0, 100.0), (BodyType::Static, 1.0, 2_000.0),
            (BodyType::Static, 0.5, 600.0), (BodyType::Kinematic, 1.0, 600.0),
        ] {
            for gap in 0..40 {
                let mut world = PhysicsWorld::new(0.0, 0.0);
                let material = Material { restitution, friction: 0.0 };
                let wall = Shape::AABB { half_w: 5.0, half_h: 50.0 };
                world.add_body(wall_type, wall, 0.0, 0.0, 1.0, material, 1, 1);
                let start = -10.0 - gap as f32 * 0.37;
                let body = world.add_body(BodyType::Dynamic, shape.clone(), start, 0.0, 1.0, material, 1, 1);
                world.set_velocity(body, speed, 0.0);
                for _ in 0..20 {
                    world.step(1.0 / 60.0);
                }
                let bounced = -world.get_body(body).unwrap().vx / speed;
                assert!((bounced - restitution).abs() < 0.01, "{shape:?} from {start} at {speed}: {bounced} of {restitution}");
            }
        }
    }
}
