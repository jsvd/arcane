//! The same claims with random numbers. `CASES=50000000 SEED=2 cargo test --release` looks longer.

use std::fmt::Debug;
use std::time::Instant;

use super::RigidBody;
use super::claims::*;

/// SplitMix64
struct Random(u64);

impl Random {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        let z = (self.0 ^ (self.0 >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        let z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        z ^ (z >> 31)
    }

    /// Spread evenly from -limit to limit, with 24 random bits
    fn even(&mut self, limit: f32) -> f32 {
        ((self.next() >> 40) as f32 / (1 << 23) as f32 - 1.0) * limit
    }

    /// Whole numbers from -limit to limit. They meet edges and corners often
    fn whole(&mut self, limit: f32) -> f32 {
        (self.next() % (2 * limit as u64 + 1)) as f32 - limit
    }

    /// Any bits that make a number from -limit to limit. Tiny numbers are as likely as large ones
    fn any_size(&mut self, limit: f32) -> f32 {
        loop {
            let value = f32::from_bits(self.next() as u32);
            if value.abs() <= limit {
                return value;
            }
        }
    }
}

type Draw = fn(&mut Random, f32) -> f32;

fn setting(name: &str, default: u64) -> u64 {
    std::env::var(name).map_or(default, |text| text.parse().unwrap())
}

fn holds<Case: Debug>(mut next: impl FnMut(&mut Random) -> Case, claim: impl Fn(&Case) -> bool) {
    let mut random = Random(setting("SEED", 1));
    let start = Instant::now();
    for number in 1..=setting("CASES", 200_000) {
        let case = next(&mut random);
        assert!(claim(&case), "case {number} after {:?}: {case:?}", start.elapsed());
    }
    println!("held for {:?}", start.elapsed());
}

fn ball_near_the_block(draw: Draw) -> impl FnMut(&mut Random) -> (f32, f32, f32) {
    move |random| (draw(random, 100.0), draw(random, 100.0), draw(random, 50.0).abs().max(1.0))
}

fn contacts_are_finite(ball: RigidBody, polygon: RigidBody) -> bool {
    is_finite(&overlap(&ball, &polygon)) && is_finite(&near(&ball, &polygon))
}

fn block_contact_is_finite(draw: Draw) {
    holds(ball_near_the_block(draw), |&(x, y, radius)| contacts_are_finite(ball(x, y, radius), polygon(BLOCK.to_vec())));
}

fn block_holds_a_ball_that_reaches_it(draw: Draw) {
    holds(ball_near_the_block(draw), |&(x, y, radius)| {
        let (ball, polygon) = (ball(x, y, radius), polygon(BLOCK.to_vec()));
        !reaches_the_block(x, y, radius) || overlap(&ball, &polygon).is_some() || near(&ball, &polygon).is_some()
    });
}

fn triangle_contact_is_finite(draw: Draw) {
    let next = |random: &mut Random| [(); 4].map(|_| (draw(random, 100.0), draw(random, 100.0)));
    holds(next, |[center, corners @ ..]| contacts_are_finite(ball(center.0, center.1, 10.0), polygon(corners.to_vec())));
}

fn edge_point_is_on_the_edge(draw: Draw) {
    let next = |random: &mut Random| [(); 3].map(|_| (draw(random, 1e3), draw(random, 1e3)));
    holds(next, |&[p, a, b]| is_on_the_edge(p, a, b, 1e3));
}

macro_rules! with_each_draw {
    ($($claim:ident)*) => {
        mod even { $(#[test] fn $claim() { super::$claim(super::Random::even) })* }
        mod whole { $(#[test] fn $claim() { super::$claim(super::Random::whole) })* }
        mod any_size { $(#[test] fn $claim() { super::$claim(super::Random::any_size) })* }
    };
}

with_each_draw! { block_contact_is_finite block_holds_a_ball_that_reaches_it triangle_contact_is_finite edge_point_is_on_the_edge }
