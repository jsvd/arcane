//! Mist, read back from the GPU. The pattern of its billows is made up, so most tests take the mean of a part of the
//! picture, and compare it with the same mist where only one thing is different. The mist is lit by white ambient light and
//! the background is black, so a channel tells how much of the background it hides.

use super::*;
use arcane_core::renderer::{Mist, SpaceBox, SpaceLight, SpaceLighting, SpritePlace, LOOK_FLOATS, STEP_FLOATS};

/// As `RUIN_VIEW`: x to the lower right, y to the lower left.
const VIEW: [f32; 3] = [64.0, 32.0, 32.0];
/// The mist lies on 256 by 256 units, whose middle is at pixel (32, 32) of the picture.
const SIDE: f32 = 256.0;
const CORNER: [f32; 2] = [0.0, 0.0];
const CELL: f32 = 256.0 / 96.0;
const PUSH: f32 = 1.0;

/// Where a point 12 units above the floor is in the picture of 64 by 64 pixels.
fn pixel_of([x, y]: [f32; 2]) -> [f32; 2] {
    [(x - y) / 2.0 + 32.0, (x + y) / 4.0 - 32.0 - 6.0]
}

/// One mover: where, how fast.
type Mover = [f32; 4];

struct Air {
    steps: Vec<Vec<f32>>,
    walls: Vec<u8>,
    ticks: usize,
}

impl Air {
    fn still(ticks: usize) -> Self {
        let mut air = Self { steps: vec![], walls: vec![0; 96 * 96], ticks: 0 };
        air.wait(ticks);
        air
    }

    fn step(&mut self, mover: Option<Mover>, gust: Option<[f32; 4]>) {
        self.ticks += 1;
        let restarts = [0, 150].map(|shift| if (self.ticks + shift) % 300 == 0 { 1.0 } else { 0.0 });
        let mut step = vec![CELL, 1.0 / 60.0, self.ticks as f32 / 60.0, 0.0, restarts[0], restarts[1], SIDE, SIDE];
        step.extend([mover.is_some() as u32, gust.is_some() as u32, 0, 0].map(f32::from_bits));
        step.resize(STEP_FLOATS, 0.0);
        if let Some([x, y, vx, vy]) = mover {
            step[12..18].copy_from_slice(&[x, y, vx, vy, 21.0, PUSH]);
        }
        if let Some(gust) = gust {
            step[12 + 32 * 8..12 + 32 * 8 + 4].copy_from_slice(&gust);
        }
        self.steps.push(step);
    }

    fn wait(&mut self, ticks: usize) {
        (0..ticks).for_each(|_| self.step(None, None));
    }

    /// Walk along x at 120 units a second.
    fn walk(&mut self, from: f32, to: f32, y: f32) {
        let mut x = from;
        while x < to {
            x += 2.0;
            self.step(Some([x, y, 120.0, 0.0]), None);
        }
    }

    fn wall(mut self, [x0, y0, x1, y1]: [usize; 4]) -> Self {
        for y in y0..y1 {
            self.walls[y * 96 + x0..y * 96 + x1].fill(255);
        }
        self
    }

    fn mist(&self) -> Mist {
        let part = |shift: usize| 1.0 - (((self.ticks + shift) % 300) as f32 / 150.0 - 1.0).abs();
        // Dots of one pixel, from two pixels before the corner of the picture on
        let look = vec![
            -34.0, 14.0, 1.0, 0.0, 68.0, 68.0, 52.0, 1.0, CORNER[0], CORNER[1], SIDE, SIDE, SIDE, SIDE, part(0), part(150), 1.0, 1.0, 1.0, 0.0,
        ];
        assert_eq!(look.len(), LOOK_FLOATS);
        Mist {
            layer: 0, fresh: true, cells: [96, 96], walls: self.walls.clone(), steps: self.steps.clone(), dots: [68, 68], look,
            view: VIEW, ambient: [0.5; 3],
        }
    }
}

/// A picture whose left upper pixel is at (-32, 16) of the world.
fn shoot(mist: Mist, sprites: Vec<SpriteCommand>, space: Option<&SpaceLighting>) -> Shot {
    let mut stage = Stage::new();
    stage.texture(BLACK, [1, 1], &[[0, 0, 0, 255]], COLOR).unwrap();
    let mut pass = Pass { mist: Some(mist), ..pass(false, sprites, vec![], vec![]) };
    let Stage { gpu, sprites, textures, shaders } = &mut stage;
    sprites.move_mist(&gpu.device, &gpu.queue, textures, &pass, space);
    let camera = Camera2D { x: -32.0, y: 16.0, ..gpu.create_camera(64.0, 64.0) };
    sprites.prepare(&gpu.device, &gpu.queue, &camera, &LightingState::default().to_uniform());
    let target = gpu.create_target(64, 64);
    let mut encoder = gpu.device.create_command_encoder(&Default::default());
    Scene {
        device: &gpu.device, queue: &gpu.queue, textures, shaders, sprites, geometry: &mut gpu.create_geometry_batch(),
        sdf: &mut gpu.create_sdf_pipeline(), depth_stencil: true,
    }
    .render(
        std::slice::from_mut(&mut pass), &mut encoder,
        Surface { color: &target.view, size: [64, 64], attachment: &mut Attachment::default() }, wgpu::Color::BLACK, None,
    );
    gpu.queue.submit([encoder.finish()]);
    Shot { pixels: target.read_pixels(gpu).unwrap(), target }
}

const BLACK: u32 = 900;

impl Shot {
    /// The mean of the red channel in a square of 2 * `half` pixels around a point.
    fn around(&self, [x, y]: [f32; 2], half: u32) -> f64 {
        let [x, y] = [x as u32, y as u32];
        let all: Vec<f64> = (y - half..y + half).flat_map(|y| (x - half..x + half).map(move |x| (x, y)))
            .map(|(x, y)| f64::from(self.target.get_pixel(&self.pixels, x, y)[0])).collect();
        all.iter().sum::<f64>() / all.len() as f64
    }
}

const MIDDLE: [f32; 2] = [32.0, 32.0];

#[test]
#[ignore] // requires GPU
fn it_covers_its_area_and_nothing_else() {
    let full = shoot(Air::still(1).mist(), vec![], None);
    let seen = full.around(MIDDLE, 20);
    assert!((50.0..125.0).contains(&seen), "{seen}, where the light alone would be 127");
    let mut none = Air::still(1).mist();
    none.look[7] = 0.0;
    assert_eq!(shoot(none, vec![], None).around(MIDDLE, 32), 0.0);
    // An area that ends at the middle of the picture, from the upper left to the lower right
    let mut half = Air::still(1).mist();
    half.look[8..12].copy_from_slice(&[0.0, 0.0, SIDE, 128.0]);
    let half = shoot(half, vec![], None);
    let [left, right] = [half.around([8.0, 56.0], 8), half.around([52.0, 12.0], 8)];
    assert!(left == 0.0 && right > 30.0, "{left} and {right}");
}

#[test]
#[ignore] // requires GPU
fn it_opens_for_whoever_walks_and_closes_again() {
    let mut walked = Air::still(1);
    walked.walk(60.0, 180.0, 128.0);
    let same_time = Air::still(walked.ticks);
    // 30 units behind them
    let trail = pixel_of([150.0, 128.0]);
    let [open, full] = [&walked, &same_time].map(|air| shoot(air.mist(), vec![], None).around(trail, 3));
    assert!(open < full * 0.45, "{open} in the trail, {full} without anybody");
    let away = pixel_of([190.0, 190.0]);
    let [near, far] = [&walked, &same_time].map(|air| shoot(air.mist(), vec![], None).around(away, 3));
    assert!((near - far).abs() < 25.0, "{near} and {far} where nobody walked");

    walked.wait(600);
    let closed = shoot(walked.mist(), vec![], None).around(trail, 8);
    let still = shoot(Air::still(walked.ticks).mist(), vec![], None).around(trail, 8);
    assert!(closed > still * 0.8, "{closed} after ten seconds, {still} without anybody");
}

#[test]
#[ignore] // requires GPU
fn a_wall_stops_the_wind_of_a_gust() {
    // It blows for a sixth of a second at (128, 90), and the wall stands on y = 112 to 128, from one side to the other
    let blown = |walls: Option<[usize; 4]>| {
        let mut air = Air::still(1);
        if let Some(cells) = walls {
            air = air.wall(cells);
        }
        (0..10).for_each(|_| air.step(None, Some([128.0, 90.0, 30.0, 24.0])));
        air.wait(20);
        shoot(air.mist(), vec![], None)
    };
    let calm = shoot(Air::still(31).mist(), vec![], None);
    let [open, closed] = [blown(None), blown(Some([0, 42, 96, 48]))];
    let beyond = pixel_of([128.0, 160.0]);
    let change = |shot: &Shot| {
        let all = (0..12).flat_map(|y| (0..12).map(move |x| (beyond[0] as u32 - 6 + x, beyond[1] as u32 - 6 + y)));
        all.map(|(x, y)| {
            let [a, b] = [shot, &calm].map(|shot| f64::from(shot.target.get_pixel(&shot.pixels, x, y)[0]));
            (a - b).abs()
        }).sum::<f64>() / 144.0
    };
    let [open, closed] = [change(&open), change(&closed)];
    assert!(open > 6.0 && closed < open * 0.35, "{open} without a wall, {closed} behind it");
}

/// A black square over the whole picture that shows a box. Mist over it is as bright as without it.
fn curtain(place: Option<([f32; 3], [f32; 3], bool)>, layer: i32) -> SpriteCommand {
    let place = place.map(|(low, high, upright)| SpritePlace { shows: SpaceBox { low, high }, upright });
    SpriteCommand { place, ..make_sprite(BLACK, -32.0, 16.0, 64.0, 64.0, layer) }
}

#[test]
#[ignore] // requires GPU
fn sprites_in_space_hide_what_is_behind_them() {
    let air = Air::still(1).mist();
    let mean = |sprites| shoot(air.clone(), sprites, None).around(MIDDLE, 16);
    let full = mean(vec![]);
    let near = |a: f64, b: f64| (a - b).abs() < 0.02 * full;
    let ground = ([0.0, 0.0, -16.0], [256.0, 256.0, 0.0], false);
    let wall = ([0.0, 256.0, 0.0], [512.0, 512.0, 200.0], false);
    assert!(near(mean(vec![curtain(Some(ground), 0)]), full), "the ground is under it");
    assert!(near(mean(vec![curtain(None, 0)]), full), "a sprite without a place is unknown");
    assert_eq!(mean(vec![curtain(Some(wall), 0)]), 0.0, "a wall in front of it");
    assert_eq!(mean(vec![curtain(None, 1)]), 0.0, "a higher layer is over it");
    // The nearest counts, in either order
    for sprites in [[ground, wall], [wall, ground]] {
        assert_eq!(mean(sprites.map(|place| curtain(Some(place), 0)).to_vec()), 0.0);
    }
    // What is more transparent than not hides nothing
    let ghost = SpriteCommand { opacity: 0.4, ..curtain(Some(wall), 0) };
    assert!(near(mean(vec![ghost]), full));
    // And with a depth, which draws the pass in another way
    let deep = |place, depth| SpriteCommand { depth: Some(depth), ..curtain(Some(place), 0) };
    assert_eq!(mean(vec![deep(wall, 2.0), deep(ground, 1.0)]), 0.0);
    assert!(near(mean(vec![deep(ground, 1.0)]), full));
}

#[test]
#[ignore] // requires GPU
fn a_figure_in_the_mist_stays_visible() {
    let air = Air::still(1).mist();
    let mean = |sprites| shoot(air.clone(), sprites, None).around(MIDDLE, 16);
    // Its middle is behind the floor that the picture shows, so all of the mist is before it
    let figure = |upright| curtain(Some(([-20.0, -20.0, -400.0], [0.0, 0.0, 0.0], upright)), 0);
    let [before_figure, full] = [mean(vec![figure(true)]), mean(vec![])];
    assert!((before_figure - full / 2.0).abs() < 1.5, "{before_figure} of {full}");
}

#[test]
#[ignore] // requires GPU
fn it_takes_the_light_of_the_lamps_and_their_shadows() {
    let air = Air::still(1).mist();
    let lamp = SpaceLight { at: [128.0, 128.0, 300.0], radius: 900.0, color: [1.0, 0.0, 0.0], intensity: 12.0 };
    let roof = SpaceBox { low: [-400.0, -400.0, 100.0], high: [600.0, 600.0, 110.0] };
    let lighting = |boxes: Vec<SpaceBox>| SpaceLighting { rays: true, view: [1.0, 1.0, 1.0], ambient: [0.0; 3], lights: vec![lamp], boxes };
    let red = |lighting: &SpaceLighting| shoot(air.clone(), vec![], Some(lighting)).around(MIDDLE, 16);
    let [lit, shaded] = [red(&lighting(vec![])), red(&lighting(vec![roof]))];
    assert!(lit > 40.0 && shaded == 0.0, "{lit} in the light, {shaded} under a roof");
    // In a mist with this view, the view of the lights is not asked
    let green = shoot(air.clone(), vec![], Some(&lighting(vec![])));
    assert_eq!(green.target.get_pixel(&green.pixels, 32, 32)[1], 0);
}
