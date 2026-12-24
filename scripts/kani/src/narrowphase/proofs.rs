//! Kani tries every number of the stated range at once, with the rounding of 32-bit floats. It also
//! reports each operation that can give `NaN`, without being asked.
//!
//! The corners replace `get_world_vertices`, so they are corners in the world, whatever the position
//! and angle of the polygon. Kani 0.69 needs this: it loses the content of a `Vec` inside `Shape`.

use super::claims::*;
use super::*;

/// Any number from -limit to limit. The comparison also leaves out `NaN`.
fn within(limit: f32) -> f32 {
    let value: f32 = kani::any();
    kani::assume(value.abs() <= limit);
    value
}

fn point(limit: f32) -> (f32, f32) {
    (within(limit), within(limit))
}

fn any_ball(limit: f32) -> RigidBody {
    let radius = within(limit);
    kani::assume(radius > 0.0);
    ball(within(limit), within(limit), radius)
}

/// Whole numbers from -128 to 127, for claims that do not end for every number
fn whole() -> f32 {
    kani::any::<i8>() as f32
}

/// Up to here the squares of distances fit. At 1e20 Kani finds infinity divided by infinity
const LARGE: f32 = 1e18;

// Fewer than three corners. All numbers have any bits, `NaN` and infinity included.

fn any_bits() -> (f32, f32) {
    (kani::any(), kani::any())
}

fn no_corners(_: &RigidBody) -> Vec<(f32, f32)> {
    vec![]
}

fn one_corner(_: &RigidBody) -> Vec<(f32, f32)> {
    vec![any_bits()]
}

fn two_corners(_: &RigidBody) -> Vec<(f32, f32)> {
    vec![any_bits(), any_bits()]
}

fn has_no_contact() {
    let (ball, polygon) = (ball(kani::any(), kani::any(), kani::any()), polygon(vec![]));
    let swapped = kani::any();
    assert!(circle_vs_polygon_manifold(&ball, &polygon, swapped).is_none());
    assert!(circle_vs_polygon_speculative(&ball, &polygon, kani::any(), swapped).is_none());
}

#[kani::proof]
#[kani::stub(get_world_vertices, no_corners)]
fn no_corners_no_contact() {
    has_no_contact();
}

#[kani::proof]
#[kani::stub(get_world_vertices, one_corner)]
fn one_corner_no_contact() {
    has_no_contact();
}

#[kani::proof]
#[kani::stub(get_world_vertices, two_corners)]
fn two_corners_no_contact() {
    has_no_contact();
}

// The closest point of an edge

#[kani::proof]
fn edge_point_is_finite() {
    let (p, a, b) = (point(LARGE), point(LARGE), point(LARGE));
    let (x, y) = closest_point_on_segment(p.0, p.1, a.0, a.1, b.0, b.1);
    assert!(x.abs() <= 3.0 * LARGE && y.abs() <= 3.0 * LARGE);
}

#[kani::proof]
fn edge_point_is_on_the_edge() {
    assert!(is_on_the_edge((whole(), whole()), (whole(), whole()), (whole(), whole()), 128.0));
}

// Three corners: every triangle, also without area

fn three_corners(_: &RigidBody) -> Vec<(f32, f32)> {
    vec![point(LARGE), point(LARGE), point(LARGE)]
}

#[kani::proof]
#[kani::unwind(4)]
#[kani::stub(get_world_vertices, three_corners)]
fn triangle_overlap_is_finite() {
    let contact = overlap(&any_ball(LARGE), &polygon(vec![]));
    kani::cover!(contact.as_ref().is_some_and(|m| m.points[0].penetration > 1.0), "a contact");
    assert!(is_finite(&contact));
}

#[kani::proof]
#[kani::unwind(4)]
#[kani::stub(get_world_vertices, three_corners)]
fn triangle_near_is_finite() {
    let contact = circle_vs_polygon_speculative(&any_ball(LARGE), &polygon(vec![]), within(LARGE), false);
    kani::cover!(contact.is_some(), "a contact");
    assert!(is_finite(&contact));
}

// Eight corners, at any angle. What works with the corners is replaced by any answer that it can give

fn eight_corners(_: &RigidBody) -> Vec<(f32, f32)> {
    vec![(0.0, 0.0); 8]
}

/// `edge_point_is_finite` shows that this is enough
fn some_point(_: f32, _: f32, _: f32, _: f32, _: f32, _: f32) -> (f32, f32) {
    point(3.0 * LARGE)
}

fn some_answer(_: f32, _: f32, _: &[(f32, f32)]) -> bool {
    kani::any()
}

#[kani::proof]
#[kani::unwind(10)]
#[kani::stub(get_world_vertices, eight_corners)]
#[kani::stub(closest_point_on_segment, some_point)]
#[kani::stub(point_in_polygon, some_answer)]
fn octagon_contact_is_finite() {
    let (ball, mut polygon) = (any_ball(LARGE), polygon(vec![]));
    (polygon.x, polygon.y) = point(LARGE);
    polygon.angle = within(1e6);
    let swapped = kani::any();
    let contacts = [
        circle_vs_polygon_manifold(&ball, &polygon, swapped),
        circle_vs_polygon_speculative(&ball, &polygon, within(LARGE), swapped),
    ];
    kani::cover!(contacts[0].is_some() && polygon.angle > 1.0, "an overlap with a turned polygon");
    kani::cover!(contacts[1].is_some() && polygon.angle > 1.0, "a near contact with a turned polygon");
    assert!(is_finite(&contacts[0]) && is_finite(&contacts[1]));
}

// A ball at the right side of the block

fn block_corners(_: &RigidBody) -> Vec<(f32, f32)> {
    vec![BLOCK[0], BLOCK[1], BLOCK[2], BLOCK[3]]
}

#[kani::proof]
#[kani::unwind(5)]
#[kani::stub(get_world_vertices, block_corners)]
fn block_holds_a_ball_that_reaches_it() {
    let (x, y, radius) = (whole(), whole(), whole());
    kani::assume(radius > 0.0 && reaches_the_block(x, y, radius));
    kani::cover!(x > 50.0 && x - 50.0 == radius, "the ball only touches");
    let (ball, polygon) = (ball(x, y, radius), polygon(vec![]));
    assert!(overlap(&ball, &polygon).is_some() || near(&ball, &polygon).is_some());
}
