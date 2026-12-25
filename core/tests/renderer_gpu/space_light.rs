//! Lights with a height, read back from the GPU. Every expected value is worked out here, in f64, for a point in space
//! that the test names. The point is put onto the picture with the formula of `spaceToPixels`, the other way round than
//! the shader goes. Texels are white, so a channel is 255 * light.

use super::*;
use arcane_core::renderer::{SpaceBox, SpaceLight, SpaceLighting, SpritePlace, SpriteStats};

/// As `RUIN_VIEW`: 2 units across for a pixel, and 2 units of height.
const VIEW: [f32; 3] = [64.0, 32.0, 32.0];
const AMBIENT: f64 = 0.1;
type P = [f64; 3];

const TOP: P = [0.0, 0.0, 1.0];
const EAST: P = [1.0, 0.0, 0.0];
const SOUTH: P = [0.0, 1.0, 0.0];

fn space_box(low: [f32; 3], high: [f32; 3]) -> SpaceBox {
    SpaceBox { low, high }
}

fn white_lamp([x, y, z]: P, intensity: f32) -> SpaceLight {
    SpaceLight { at: [x as f32, y as f32, z as f32], radius: 400.0, color: [1.0; 3], intensity }
}

fn lighting(lamps: &[SpaceLight], boxes: &[SpaceBox]) -> SpaceLighting {
    SpaceLighting { rays: true, view: VIEW, ambient: [AMBIENT as f32; 3], lights: lamps.to_vec(), boxes: boxes.to_vec() }
}

fn showing(shows: SpaceBox, upright: bool) -> SpriteCommand {
    SpriteCommand { place: Some(SpritePlace { shows, upright }), ..make_sprite(STONE, 0.0, 0.0, 64.0, 64.0, 0) }
}

fn ground() -> SpaceBox {
    space_box([0.0, 0.0, -16.0], [256.0, 256.0, 0.0])
}

/// The pixel that shows a point. The point has to be at the middle of one.
#[track_caller]
fn pixel_of([x, y, z]: P) -> [u32; 2] {
    let at = [(x - y) / 2.0, (x + y) / 4.0 - 16.0 - z / 2.0];
    assert!(at.iter().all(|v| v.fract() == 0.5 && *v > 0.0 && *v < 64.0), "{at:?} is not the middle of a pixel in the picture");
    at.map(|v| v as u32)
}

fn dot(a: P, b: P) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

/// Light of an open lamp on a surface: full at 64 units for an intensity of 1, with the square of the distance, and
/// ending at the radius. Without a normal the lamp shines on it from every side.
fn from_lamp(at: P, normal: Option<P>, lamp: &SpaceLight) -> f64 {
    let way = [0, 1, 2].map(|i| f64::from(lamp.at[i]) - at[i]);
    let distance = dot(way, way).sqrt();
    let facing = normal.map_or(1.0, |n| dot(n, way) / distance).max(0.0);
    let ending = 1.0 - (distance / f64::from(lamp.radius)).powi(4);
    f64::from(lamp.intensity) * facing * (64.0 / distance).powi(2) * ending * ending
}

impl Stage {
    fn in_space(&mut self, sprites: &[SpriteCommand], lighting: Option<&SpaceLighting>) -> Shot {
        self.sprites.light_space(&self.gpu.device, &self.gpu.queue, lighting);
        self.draw(sprites, &LightingState::default(), None)
    }
}

impl Shot {
    /// `lamps` is the sum of their light. `None` is a shadow.
    #[track_caller]
    fn check_point(&self, name: &str, at: P, lamps: Option<f64>) {
        let [x, y] = pixel_of(at);
        let want = (255.0 * (AMBIENT + lamps.unwrap_or(0.0)).min(1.0)).round() as u8;
        let got = self.target.get_pixel(&self.pixels, x, y);
        assert!(
            got[..3].iter().all(|c| c.abs_diff(want) <= 2),
            "{name}: {at:?} at pixel ({x}, {y}) is {got:?}, want {want}"
        );
        assert!(want < 250 && lamps.is_none_or(|light| light > 0.05), "{name}: {want} does not tell light from shadow");
    }
}

/// A floor at 40 to 48 over the ground with an opening of 32 by 32, in four parts.
const OPENING: [SpaceBox; 4] = [
    SpaceBox { low: [0.0, 0.0, 40.0], high: [256.0, 64.0, 48.0] }, SpaceBox { low: [0.0, 96.0, 40.0], high: [256.0, 256.0, 48.0] },
    SpaceBox { low: [0.0, 64.0, 40.0], high: [96.0, 96.0, 48.0] }, SpaceBox { low: [128.0, 64.0, 40.0], high: [256.0, 96.0, 48.0] },
];

/// The balcony of the study in small. The lamp hangs at 112, 64 over the floor, and moves along it.
///
/// Its light goes through the opening from 96 to 128. The lower edge at 40 limits it, so a point on the ground is lit
/// up to 112 / 72 = 1.56 times as far from under the lamp as the edge: from 87.1 to 136.9 with the lamp in the middle.
/// With the lamp at 172, the light on the ground goes from 172 - 1.56 * 76 = 53.8 to 172 - 1.75 * 44 = 95, where the
/// upper edge at 48 limits it.
/// The wall from 100 to 104 is 60 high. Its shadow begins under it and ends at 112 - 12 * 112 / 52 = 86.2.
#[test]
#[ignore] // requires GPU
fn light_stays_above_a_floor_comes_through_an_opening_and_not_through_a_wall() {
    let mut stage = Stage::new();
    let closed = space_box([0.0, 0.0, 40.0], [256.0, 256.0, 48.0]);
    let wall = space_box([100.0, 0.0, 0.0], [104.0, 256.0, 60.0]);
    let (middle, east) = (white_lamp([112.0, 80.0, 112.0], 2.0), white_lamp([172.0, 80.0, 112.0], 2.0));
    // On the ground: under the opening, just in and just out of its light, and out of it on the other side
    let points: [P; 4] = [[111.5, 78.5, 0.0], [89.5, 76.5, 0.0], [85.5, 76.5, 0.0], [139.5, 78.5, 0.0]];
    for (name, boxes, lamp, lit) in [
        ("open", &[][..], middle, [true, true, true, true]),
        ("closed", &[closed][..], middle, [false, false, false, false]),
        ("opening", &OPENING[..], middle, [true, true, false, false]),
        ("opening, lamp moved", &OPENING[..], east, [false, true, true, false]),
        ("wall", &[wall][..], middle, [true, false, true, true]),
        ("closed, own ground", &[closed, ground()][..], middle, [false; 4]),
        ("own ground", &[ground()][..], middle, [true; 4]),
    ] {
        let shot = stage.in_space(&[showing(ground(), false)], Some(&lighting(&[lamp], boxes)));
        for (at, lit) in points.into_iter().zip(lit) {
            shot.check_point(name, at, lit.then(|| from_lamp(at, Some(TOP), &lamp)));
        }
        // Without rays the light turns at half the height of a floor, 44, which decides the same for these points
        if name == "wall" { continue; }
        let floors = SpaceLighting { rays: false, ..lighting(&[lamp], boxes) };
        let shot = stage.in_space(&[showing(ground(), false)], Some(&floors));
        for (at, lit) in points.into_iter().zip(lit) {
            shot.check_point(&format!("{name}, floors"), at, lit.then(|| from_lamp(at, Some(TOP), &lamp)));
        }
    }
}

/// The three faces of a box are lit by their own directions and distances, and lights add up.
#[test]
#[ignore] // requires GPU
fn the_faces_of_a_box_are_lit_by_their_own_directions() {
    let mut stage = Stage::new();
    let block = space_box([80.0, 32.0, -32.0], [112.0, 64.0, 0.0]);
    let (top, east, south) = ([95.5, 46.5, 0.0], [112.0, 47.0, -15.5], [97.0, 64.0, -14.5]);
    let lamps = [white_lamp([180.0, 90.0, 60.0], 1.5), white_lamp([90.0, 150.0, 20.0], 1.0)];
    for (name, lamps) in [("first", &lamps[..1]), ("second", &lamps[1..]), ("both", &lamps[..])] {
        let shot = stage.in_space(&[showing(block, false)], Some(&lighting(lamps, &[block])));
        for (face, at, normal) in [("top", top, TOP), ("east", east, EAST), ("south", south, SOUTH)] {
            let light: f64 = lamps.iter().map(|lamp| from_lamp(at, Some(normal), lamp)).sum();
            shot.check_point(&format!("{name} on the {face} side"), at, (light > 0.0).then_some(light));
        }
    }
}

/// Pixels of the window that show one pixel of the image show one place, the middle of it. An image pixel at the edge
/// of a tile reaches over it, and used to be lit there like the side of the tile: dark dots along the edges.
#[test]
#[ignore] // requires GPU
fn a_pixel_of_the_image_is_one_place() {
    let mut stage = Stage::new();
    stage.texture(GLOW, [32, 32], &[[255; 4]; 32 * 32], COLOR).unwrap(); // Two pixels of the window for each
    let block = space_box([80.0, 32.0, -32.0], [112.0, 64.0, 0.0]);
    let lamp = white_lamp([60.0, 40.0, 90.0], 1.5); // It does not reach the side
    let middle = [111.0, 53.0, 0.0]; // Drawn at (29, 25). Half a pixel right of it and below it x is 112.5
    let want = (255.0 * (AMBIENT + from_lamp(middle, Some(TOP), &lamp))).round() as u8;
    assert!(want > 60, "{want}");
    for flip_x in [false, true] {
        let sprite = SpriteCommand { texture_id: GLOW, flip_x, ..showing(block, false) };
        let shot = stage.in_space(&[sprite], Some(&lighting(&[lamp], &[])));
        for (x, y) in [(29, 25), (28, 24), (29, 24), (28, 25)] {
            shot.check(&format!("flip {flip_x}"), x, y, [want, want, want, 255]);
        }
    }
}

/// A figure is a flat picture that stands in its box. It has no back and no shadow on itself.
#[test]
#[ignore] // requires GPU
fn a_figure_is_lit_where_it_stands() {
    let mut stage = Stage::new();
    let body = space_box([90.0, 50.0, 0.0], [118.0, 78.0, 40.0]);
    // On the plane through the middle of the box, (104, 64), at three heights
    let (knee, chest, head) = ([104.5, 63.5, 5.0], [104.5, 63.5, 21.0], [104.5, 63.5, 37.0]);
    let lamp = white_lamp([40.0, 30.0, 80.0], 1.5); // From behind
    let shine = |at| Some(from_lamp(at, None, &lamp));
    let mut shot = |boxes: &[SpaceBox]| stage.in_space(&[showing(body, true)], Some(&lighting(&[lamp], boxes)));
    let alone = shot(&[body]);
    for at in [knee, chest, head] {
        alone.check_point("alone", at, shine(at));
    }
    // A low wall at x from 80 to 84. The line to the chest is over x = 84 at a height of 39.8, that to the knee at 28.8
    let wall = shot(&[body, space_box([80.0, 0.0, 0.0], [84.0, 256.0, 33.0])]);
    wall.check_point("behind a wall", knee, None);
    wall.check_point("behind a wall", chest, shine(chest));
    wall.check_point("behind a wall", head, shine(head));
    let roof = shot(&[body, space_box([0.0, 0.0, 44.0], [256.0, 256.0, 48.0])]);
    roof.check_point("under a roof", head, None);
}

/// Whether a box is on the straight way between two points. Touching it is not enough.
fn stopped(from: P, to: P, boxes: &[SpaceBox]) -> bool {
    boxes.iter().any(|SpaceBox { low, high }| {
        let (mut start, mut end) = (0.0f64, 1.0f64);
        for axis in 0..3 {
            let (low, high, way) = (f64::from(low[axis]), f64::from(high[axis]), to[axis] - from[axis]);
            if way == 0.0 {
                if from[axis] <= low || from[axis] >= high { return false; }
                continue;
            }
            let sides = [(low - from[axis]) / way, (high - from[axis]) / way];
            start = start.max(sides[0].min(sides[1]));
            end = end.min(sides[0].max(sides[1]));
        }
        start < end
    })
}

/// The shader works out for each sprite which boxes can be in the way, and tests no others. Here every box is tested, for
/// levels with boxes and lamps anywhere. In every second one all sides and lamps lie on a grid, so that many share a plane.
#[test]
#[ignore] // requires GPU
fn no_box_in_the_way_is_left_out() {
    let mut stage = Stage::new();
    let seed = std::cell::Cell::new(1u32);
    let random = |low: f64, high: f64| {
        seed.set(seed.get().wrapping_mul(1664525).wrapping_add(1013904223));
        low + (high - low) * f64::from(seed.get() >> 8) / f64::from(1 << 24)
    };
    let (mut lit, mut shaded) = (0, 0);
    for level in 0..240 {
        let on_grid = |v: f64| if level % 2 == 0 { (v / 16.0).round() * 16.0 } else { v };
        let place = |[x, y, z]: P, [w, d, h]: P| {
            let low = [x, y, z].map(|v| on_grid(random(v - 16.0, v + 16.0)));
            let size = [w, d, h].map(|v| on_grid(random(0.0, v)).max(if level % 2 == 0 { 16.0 } else { 2.0 }));
            space_box(low.map(|v| v as f32), [0, 1, 2].map(|i| (low[i] + size[i]) as f32))
        };
        let shows = place([80.0, 60.0, -16.0], [80.0, 80.0, 60.0]);
        // With 200 boxes and 8 lamps, some lamps have to share their list
        let mut boxes = vec![shows];
        for _ in 0..[3, 20, 60, 200][level % 4] {
            let flat = random(0.0, 1.0) < 0.4;
            let at = [random(-150.0, 350.0), random(-150.0, 350.0), random(-40.0, 200.0)];
            boxes.push(if flat { place(at, [200.0, 200.0, 10.0]) } else { place(at, [40.0, 40.0, 90.0]) });
        }
        let lamps: Vec<SpaceLight> = (0..1 + level % 8).map(|_| {
            let at = [random(-100.0, 350.0), random(-100.0, 350.0), random(0.0, 260.0)].map(on_grid);
            white_lamp(at, random(0.3, 1.5) as f32)
        }).collect();
        let shot = stage.in_space(&[showing(shows, false)], Some(&lighting(&lamps, &boxes)));

        let [low, high] = [shows.low, shows.high].map(|corner| corner.map(f64::from));
        for pixel in 0..32 * 32 {
            let [px, py] = [f64::from(pixel % 32) * 2.0 + 0.5, f64::from(pixel / 32) * 2.0 + 0.5];
            // The line of sight at height 0, and every point on it `t` higher
            let ground = [2.0 * (py + 16.0) + px, 2.0 * (py + 16.0) - px, 0.0];
            let seen = [(EAST, high[0] - ground[0]), (SOUTH, high[1] - ground[1]), (TOP, high[2])];
            for (normal, t) in seen {
                let at = ground.map(|v| v + t);
                let clear = |axis: usize| normal[axis] == 1.0 || (at[axis] > low[axis] + 0.5 && at[axis] < high[axis] - 0.5);
                if !(0..3).all(clear) { continue; }
                // The line starts 0.05 before the surface. At the edge of a shadow the point may fall on either side
                let near = [[0.0; 3], [0.1, 0.1, 0.1], [-0.1, 0.1, -0.1], [0.1, -0.1, -0.1], [-0.1, -0.1, 0.1]]
                    .map(|by| [0, 1, 2].map(|i| at[i] + if normal[i] == 1.0 { 0.05 } else { by[i] }));
                let mut light = AMBIENT;
                let mut sure = true;
                for lamp in &lamps {
                    let lamp_at = lamp.at.map(f64::from);
                    let shine = from_lamp(near[0], Some(normal), lamp);
                    if shine == 0.0 { continue; }
                    let stops = near.map(|from| stopped(from, lamp_at, &boxes));
                    sure &= stops.iter().all(|&s| s == stops[0]);
                    if stops[0] { shaded += 1; } else { lit += 1; light += shine; }
                }
                if !sure || light > 0.99 { continue; }
                let (want, got) = ((255.0 * light).round() as u8, shot.target.get_pixel(&shot.pixels, px as u32, py as u32));
                assert!(got[0].abs_diff(want) <= 2, "level {level}: {at:?} at pixel ({px}, {py}) is {got:?}, want {want}");
            }
        }
    }
    assert!(lit > 20_000 && shaded > 20_000, "{lit} ways are free and {shaded} are not");
}

/// Relief leans along the surface that the sprite shows, and turns with the picture. Emission needs no light.
#[test]
#[ignore] // requires GPU
fn materials_work_on_every_surface() {
    let mut stage = Stage::new();
    stage.texture(NORMALS, [1, 1], &[LEANS_RIGHT], VALUES).unwrap();
    stage.texture(53, [1, 1], &[LEANS_UP], VALUES).unwrap();
    stage.texture(GLOW, [1, 1], &[[0, 188, 0, 255]], COLOR).unwrap();
    stage.material(1, NORMALS, 0, 1.0);
    stage.material(2, 53, 0, 1.0);
    stage.material(3, 0, GLOW, 1.0);
    let block = space_box([80.0, 32.0, -32.0], [112.0, 64.0, 0.0]);
    let lamp = white_lamp([150.0, 70.0, 90.0], 2.0);
    // 0.6 along the surface and 0.8 away from it. Right in the picture is east and north on a floor, north on the east side
    // and east on the south side. Up in the picture is west and north on a floor, and up on the sides.
    let slant = 0.6 * 0.5f64.sqrt();
    for (name, material, flip, normals) in [
        ("right", 1, false, [[slant, -slant, 0.8], [0.8, -0.6, 0.0], [0.6, 0.8, 0.0]]),
        ("left", 1, true, [[-slant, slant, 0.8], [0.8, 0.6, 0.0], [-0.6, 0.8, 0.0]]),
        ("up", 2, false, [[-slant, -slant, 0.8], [0.8, 0.0, 0.6], [0.0, 0.8, 0.6]]),
    ] {
        let sprite = SpriteCommand { material_id: material, flip_x: flip, ..showing(block, false) };
        let shot = stage.in_space(&[sprite], Some(&lighting(&[lamp], &[block])));
        for (at, normal) in [[95.5, 46.5, 0.0], [112.0, 47.0, -15.5], [97.0, 64.0, -14.5]].into_iter().zip(normals) {
            let light = from_lamp(at, Some(normal), &lamp);
            shot.check_point(&format!("leans {name}"), at, (light > 0.0).then_some(light));
        }
    }
    let glowing = SpriteCommand { material_id: 3, tint_r: 0.0, ..showing(block, false) };
    let dark = SpaceLighting { ambient: [0.0; 3], ..lighting(&[], &[]) };
    stage.in_space(&[glowing], Some(&dark)).check("glow in the dark", 24, 19, [0, 128, 0, 255]);
}

/// Holes, depth and blending are those of any sprite. Sprites without a place, and the screen, keep their own light.
#[test]
#[ignore] // requires GPU
fn only_sprites_with_a_place_get_these_lights() {
    let mut stage = Stage::new();
    stage.texture(GLOW, [2, 1], &[[255; 4], [255, 255, 255, 0]], COLOR).unwrap();
    let dark = lighting(&[], &[]); // 0.1 of ambient light is 26
    let half = |depth, x: f32| {
        let mut c = SpriteCommand { depth, w: 32.0, x, ..showing(ground(), false) };
        [c.tint_g, c.tint_b] = [0.0; 2];
        c
    };
    let behind = SpriteCommand { place: None, depth: Some(1.0), ..showing(ground(), false) };
    let holes = SpriteCommand { texture_id: GLOW, ..half(Some(2.0), 0.0) };
    let shot = stage.in_space(&[holes, behind.clone()], Some(&dark));
    shot.check("in space, in front", 8, 32, [26, 0, 0, 255]);
    shot.check("through its hole", 24, 32, [255; 4]);
    shot.check("without a place", 48, 32, [255; 4]);
    let faint = SpriteCommand { opacity: 0.5, ..half(None, 0.0) };
    stage.in_space(&[SpriteCommand { depth: None, ..behind }, faint], Some(&dark)).check("blended", 16, 32, [140, 128, 128, 255]);
    let on_screen = stage.draw_in(true, &[half(None, 0.0)], &LightingState::default(), None);
    on_screen.check("on the screen", 16, 32, [255, 0, 0, 255]);
}

/// What drawing took, and every byte of the picture.
fn cost(stage: &Stage, sprites: &[SpriteCommand]) -> (SpriteStats, Vec<u8>) {
    let gpu = &stage.gpu;
    let mut lighting = lamp(20.0, 30.0, 60.0, 0.9);
    lighting.ambient = [0.1, 0.2, 0.3];
    stage.sprites.prepare(&gpu.device, &gpu.queue, &gpu.create_camera(64.0, 64.0), &lighting.to_uniform());
    let target = gpu.create_target(64, 64);
    let mut encoder = gpu.device.create_command_encoder(&Default::default());
    let mut sorted = sprites.to_vec();
    sort_sprites(&mut sorted);
    let stats = stage.sprites.render(
        &gpu.device, &gpu.queue, &stage.textures, &stage.shaders, &sorted, &[], false, &target.view, &mut encoder,
        Some(wgpu::Color::BLACK), None,
    );
    gpu.queue.submit([encoder.finish()]);
    (stats, target.read_pixels(gpu).unwrap())
}

/// Without the lights, a place changes no pixel and no count, before the first frame with them and after it.
#[test]
#[ignore] // requires GPU
fn without_lights_in_space_a_place_costs_and_changes_nothing() {
    let mut stage = Stage::new();
    stage.texture(NORMALS, [1, 1], &[LEANS_RIGHT], VALUES).unwrap();
    stage.material(1, NORMALS, 0, 1.0);
    let sprites = |placed: bool| -> Vec<SpriteCommand> {
        (0..64u32).map(|i| {
            let mut c = make_sprite(STONE, (i % 8) as f32 * 8.0, (i / 8) as f32 * 8.0, 11.3, 9.7, (i % 3) as i32);
            (c.rotation, c.opacity, c.material_id, c.blend_mode) = (i as f32 * 0.7, 0.8, i % 2, (i % 4) as u8);
            c.place = placed.then_some(SpritePlace { shows: ground(), upright: i % 5 == 0 });
            c
        }).collect()
    };
    let (before, plain) = cost(&stage, &sprites(false));
    assert!(plain.iter().filter(|&&c| c > 20).count() > 4000, "the scene is nearly empty");
    assert!((cost(&stage, &sprites(true)) == (before, plain.clone())), "before the first");
    stage.sprites.light_space(&stage.gpu.device, &stage.gpu.queue, Some(&lighting(&[], &[])));
    let lit = cost(&stage, &sprites(true)).1;
    assert!(lit != plain, "the lights do nothing");
    assert!((cost(&stage, &sprites(false)) == (before, plain.clone())), "sprites without a place, beside such lights");
    stage.sprites.light_space(&stage.gpu.device, &stage.gpu.queue, None);
    assert!((cost(&stage, &sprites(true)) == (before, plain)), "after the last");
    // New code of the game drops the materials
    stage.sprites.clear_materials();
    stage.material(1, NORMALS, 0, 1.0);
    stage.sprites.light_space(&stage.gpu.device, &stage.gpu.queue, Some(&lighting(&[], &[])));
    assert!(cost(&stage, &sprites(true)).1 == lit, "after a reload");
}

/// Draw calls and bindings for 1,000 sprites, and how long they take with more and more boxes.
/// Timings only print, with --nocapture. A software driver says nothing about real hardware.
#[test]
#[ignore] // requires GPU
fn a_thousand_sprites_in_space_stay_in_one_batch() {
    use std::time::Instant;
    let mut stage = Stage::new();
    let sprites: Vec<SpriteCommand> = (0..1000u32).map(|i| {
        let (x, y) = ((i % 40) as f32 * 16.0, (i / 40) as f32 * 19.0);
        SpriteCommand { x, y, w: 16.0, h: 16.0, ..showing(space_box([-1000.0, -1000.0, -16.0], [3000.0, 3000.0, 0.0]), false) }
    }).collect();
    // Boxes that shade a part of the sprites that is out of the picture, so every line is tested against all of them
    let near = space_box([1500.0, 1500.0, 99.0], [1501.0, 1501.0, 100.0]);
    // Only the corners of the sprites test these
    let far = space_box([5000.0; 3], [5001.0; 3]);
    let scene = |rays: bool, boxes: usize, at: SpaceBox| SpaceLighting {
        rays, boxes: vec![at; boxes],
        ..lighting(&[1, 2, 3, 4].map(|i| SpaceLight { radius: 3000.0, ..white_lamp([200.0 * f64::from(i), 300.0, 200.0], 1.0) }), &[])
    };
    for (name, space) in [
        ("off", None), ("rays, no box", Some(scene(true, 0, near))), ("rays, 16 boxes", Some(scene(true, 16, near))),
        ("floors, 16 boxes", Some(scene(false, 16, near))), ("rays, 64 boxes", Some(scene(true, 64, near))),
        ("rays, 64 boxes, all skipped", Some(scene(true, 64, far))), ("rays, 256 boxes, all skipped", Some(scene(true, 256, far))),
    ] {
        let Stage { gpu, sprites: pipeline, textures, shaders } = &mut stage;
        pipeline.light_space(&gpu.device, &gpu.queue, space.as_ref());
        pipeline.prepare(&gpu.device, &gpu.queue, &gpu.create_camera(640.0, 480.0), &lamp(320.0, 240.0, 400.0, 0.5).to_uniform());
        let target = gpu.create_target(640, 480);
        let (mut record, mut total) = (Vec::new(), Vec::new());
        for _ in 0..5 {
            let start = Instant::now();
            let mut encoder = gpu.device.create_command_encoder(&Default::default());
            let stats = pipeline.render(
                &gpu.device, &gpu.queue, textures, shaders, &sprites, &[], false, &target.view, &mut encoder,
                Some(wgpu::Color::BLACK), None,
            );
            gpu.queue.submit([encoder.finish()]);
            record.push(start.elapsed().as_secs_f64() * 1000.0);
            gpu.device.poll(wgpu::Maintain::Wait);
            total.push(start.elapsed().as_secs_f64() * 1000.0);
            // As with a material, there is one binding more for the lights and one for the empty material
            let bind_groups = if space.is_some() { 5 } else { 3 };
            assert_eq!(stats, SpriteStats { draws: 1, pipelines: 1, bind_groups, vertex_bytes: 0 }, "{name}");
        }
        record.sort_by(f64::total_cmp);
        total.sort_by(f64::total_cmp);
        println!("{name}: recorded in {:.2} ms, drawn in {:.1} ms", record[2], total[2]);
    }
}
