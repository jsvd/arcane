//! The edges of shapes, read back from the GPU. The target keeps light without conversion, so a white shape on black
//! shows how much of a pixel it covers. That is worked out here from the shape itself.

use super::masks::{mask, Game};
use super::*;

const WHITE: [f32; 4] = [1.0; 4];
/// White that is half there, over black.
const HALF: u8 = 128;
type Point = [f64; 2];

fn triangle(corners: [Point; 3], [r, g, b, a]: [f32; 4], layer: i32) -> GeoCommand {
    let [[x1, y1], [x2, y2], [x3, y3]] = corners.map(|corner| corner.map(|n| n as f32));
    GeoCommand::Triangle { x1, y1, x2, y2, x3, y3, r, g, b, a, layer, mask: 0 }
}

fn line([x1, y1, x2, y2]: [f32; 4], thickness: f32, [r, g, b, a]: [f32; 4]) -> GeoCommand {
    GeoCommand::LineSeg { x1, y1, x2, y2, thickness, r, g, b, a, layer: 0, mask: 0 }
}

/// A part of a disc in the middle of the picture, made of 128 triangles as `drawSector` does it.
fn sector(radius: f64, from: f64, to: f64, color: [f32; 4]) -> Vec<GeoCommand> {
    let at = |i: u32| {
        let angle = from + (to - from) * f64::from(i) / 128.0;
        [32.0 + angle.cos() * radius, 32.0 + angle.sin() * radius]
    };
    (0..128).map(|i| triangle([[32.0, 32.0], at(i), at(i + 1)], color, 0)).collect()
}

/// Shapes on the screen, where units are pixels.
fn draw(shapes: Vec<GeoCommand>) -> Shot {
    shoot(vec![pass(true, vec![], shapes, vec![])], &LightingState::default(), None)
}

fn all() -> impl Iterator<Item = [u32; 2]> {
    (0..64).flat_map(|y| (0..64).map(move |x| [x, y]))
}

impl Shot {
    fn red(&self, [x, y]: [u32; 2]) -> u8 {
        self.target.get_pixel(&self.pixels, x, y)[0]
    }
}

/// How much of a pixel lies in an area, by asking for 16 by 16 points of it.
fn covered(inside: impl Fn(Point) -> bool, [x, y]: [u32; 2]) -> f64 {
    let step = |i: u32| (f64::from(i) + 0.5) / 16.0;
    let points = (0..256).filter(|i| inside([f64::from(x) + step(i % 16), f64::from(y) + step(i / 16)]));
    points.count() as f64 / 256.0
}

/// Along a straight edge, four samples are off by a third of a pixel at most, and by 0.07 on average.
#[track_caller]
fn check_coverage(name: &str, shot: &Shot, inside: impl Fn(Point) -> bool) {
    let (mut between, mut sum) = (0, 0.0);
    for at in all() {
        let want = covered(&inside, at);
        let got = f64::from(shot.red(at)) / 255.0;
        assert!((got - want).abs() < 0.34, "{name}: {at:?} is covered by {want:.2} and shows {got:.2}");
        sum += got - want;
        between += u32::from(got > 0.1 && got < 0.9);
    }
    assert!(between > 40, "{name}: only {between} pixels are between the two colors");
    assert!(sum.abs() < 6.0, "{name}: {sum:.1} pixels too large");
}

#[test]
#[ignore] // requires GPU
fn the_edge_of_a_shape_covers_pixels_in_part() {
    let corners = [[3.0, 5.0], [61.0, 14.0], [20.0, 58.0]];
    let side = |a: Point, b: Point, [x, y]: Point| (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) > 0.0;
    check_coverage("triangle", &draw(vec![triangle(corners, WHITE, 0)]), |p| {
        (0..3).all(|i| side(corners[i], corners[(i + 1) % 3], p))
    });
    check_coverage("disc", &draw(sector(25.0, 0.0, 6.2831853, WHITE)), |[x, y]| (x - 32.0).hypot(y - 32.0) < 25.0);
    // Along (4, 1), and thinner than a pixel
    check_coverage("line", &draw(vec![line([2.0, 20.0, 62.0, 35.0], 0.8, WHITE)]), |[x, y]| {
        let ([along, across], length) = ([(x - 2.0) * 4.0 + (y - 20.0), (y - 20.0) * 4.0 - (x - 2.0)], 17f64.sqrt());
        along > 0.0 && along < 255.0 && (across / length).abs() < 0.4
    });
}

#[test]
#[ignore] // requires GPU
fn shapes_that_touch_and_the_triangles_of_one_show_no_seam() {
    let turn = 0.3;
    for opacity in [1.0, 0.5] {
        let color = [1.0, 1.0, 1.0, opacity];
        let want = if opacity == 1.0 { 255 } else { HALF };
        let mut discs = sector(28.0, turn, turn + std::f64::consts::PI, color);
        // The other half begins where the first one ends, with the same corners
        discs.extend(sector(28.0, turn + std::f64::consts::PI, turn + 2.0 * std::f64::consts::PI, color));
        let line = vec![line([4.0, 10.0, 60.0, 50.0], 14.0, color)];
        // The middle of the line is 40 (x - 4) = 56 (y - 10)
        let off_line = |x: f64, y: f64| (40.0 * (x - 4.0) - 56.0 * (y - 10.0)).abs() / 40f64.hypot(56.0);
        type Inside<'a> = &'a dyn Fn(f64, f64) -> bool;
        let cases: [(&str, Vec<GeoCommand>, Inside); 2] = [
            ("two halves of a disc", discs, &|x, y| (x - 32.0).hypot(y - 32.0) < 26.5),
            ("a line", line, &|x, y| off_line(x, y) < 5.5 && (x - 32.0).hypot(y - 30.0) < 26.0),
        ];
        for (name, shapes, inside) in cases {
            let shot = draw(shapes);
            let mut count = 0;
            for at in all().filter(|[x, y]| inside(f64::from(*x) + 0.5, f64::from(*y) + 0.5)) {
                assert!(shot.red(at).abs_diff(want) <= 1, "{name} with opacity {opacity} is {} at {at:?}, want {want}", shot.red(at));
                count += 1;
            }
            assert!(count > 400, "{name}: looked at {count} pixels");
        }
    }
}

#[test]
#[ignore] // requires GPU
fn a_rectangle_on_whole_pixels_is_sharp() {
    let corners = [[10.0, 20.0], [50.0, 20.0], [50.0, 45.0], [10.0, 45.0]];
    let [a, b, c, d] = corners;
    let shot = draw(vec![triangle([a, b, c], WHITE, 0), triangle([a, c, d], WHITE, 0)]);
    for [x, y] in all() {
        let want = if (10..50).contains(&x) && (20..45).contains(&y) { 255 } else { 0 };
        assert_eq!(shot.red([x, y]), want, "at {x}, {y}");
    }
}

/// Shapes between sprites, one half-transparent, on a background with a color, with a mask and without.
#[test]
#[ignore] // requires GPU
fn soft_edges_lie_over_what_is_below_them_and_under_what_is_above() {
    let half_blue = |layer, mask| match triangle([[0.0, 0.0], [64.0, 0.0], [0.0, 64.0]], [0.0, 0.0, 1.0, 0.5], layer) {
        GeoCommand::Triangle { x1, y1, x2, y2, x3, y3, r, g, b, a, layer, .. } =>
            GeoCommand::Triangle { x1, y1, x2, y2, x3, y3, r, g, b, a, layer, mask },
        other => other,
    };
    let sprites = vec![
        masks::rect([0.0, 0.0, 64.0, 64.0], RED, 0, None), masks::rect([0.0, 40.0, 64.0, 24.0], [0.0, 1.0, 0.0, 1.0], 2, None),
    ];
    let mut game = Game::new();
    for masked in [false, true] {
        // The second one is only over the green sprite, which hides the first
        let shapes = vec![half_blue(1, u32::from(masked)), half_blue(3, u32::from(masked))];
        let area = mask(0, false, &[[0.0, 0.0, 16.0, 64.0]]);
        let masks = if masked { vec![area] } else { vec![] };
        let shot = game.draw(&[Pass { masks, ..pass(false, sprites.clone(), shapes, vec![]) }]);
        let name = |part: &str| format!("{part}, masked: {masked}");
        // Two times half of blue over red, and once over green
        shot.check(&name("two layers"), 8, 8, [64, 0, 191, 255]);
        shot.check(&name("over the upper sprite"), 8, 48, [0, 128, 128, 255]);
        shot.check(&name("beside the mask"), 24, 8, if masked { RED_PX } else { [64, 0, 191, 255] });
        shot.check(&name("beside the shapes"), 60, 30, RED_PX);
        // The edge goes through the middle of this pixel: half of half of blue
        shot.check(&name("edge over the upper sprite"), 12, 51, [0, 191, 64, 255]);
    }
}

/// A window that changes its size, and a layer that forgets what the last frame drew.
#[test]
#[ignore] // requires GPU
fn a_layer_follows_the_size_of_its_surface() {
    let mut game = Game::new();
    for [width, height] in [[64, 64], [128, 96], [32, 48], [64, 64]] {
        // Below the line between two corners of the window
        let corners = [[0.0, 0.0], [f64::from(width), f64::from(height)], [0.0, f64::from(height)]];
        let shot = game.frame([width, height], &[pass(true, vec![], vec![triangle(corners, WHITE, 0)], vec![])], None);
        let name = |part: &str| format!("{part} of {width} by {height}");
        shot.check(&name("bottom left"), 1, height - 2, [255; 4]);
        shot.check(&name("bottom right"), width - 6, height - 2, [255; 4]);
        shot.check(&name("top right"), width - 2, 1, [0, 0, 0, 255]);
        let shot = game.frame([width, height], &[pass(true, vec![], vec![triangle([[0.0; 2]; 3], WHITE, 0)], vec![])], None);
        shot.check(&name("nothing"), 1, height - 2, [0, 0, 0, 255]);
    }
}

// ── Cost ───────────────────────────────────────────────────────────────────

/// 300 discs of 64 triangles and 300 lines, at 800 by 600, alone and with sprites between them.
/// Numbers only print, with --nocapture. A software driver says nothing about real hardware.
#[test]
#[ignore] // requires GPU
fn the_cost_of_shapes() {
    use arcane_core::renderer::{Frame, Renderer, Request, TextureSource};
    let mut renderer = Renderer::without_window(800, 600, 1.0).unwrap();
    let white = TextureSource::Pixels { width: 1, height: 1, rgba: vec![255; 4] };
    renderer.handle(Request::Texture { id: WHITE_TEX, source: white, sampling: COLOR, background: false });
    let shapes = |layers: u32| -> Vec<GeoCommand> {
        (0..300u32).flat_map(|i| {
            let ([x, y], layer) = ([f64::from(i * 37 % 760) + 20.0, f64::from(i * 53 % 560) + 20.0], (i % layers) as i32 * 2);
            let at = move |i: u32| [x + (f64::from(i) * 0.09817).cos() * 16.0, y + (f64::from(i) * 0.09817).sin() * 16.0];
            let color = [0.9, 0.5, 0.2, 0.8];
            let line = GeoCommand::LineSeg {
                x1: x as f32, y1: y as f32, x2: 400.0, y2: 300.0, thickness: 2.0, r: 1.0, g: 1.0, b: 1.0, a: 0.5, layer, mask: 0,
            };
            (0..64).map(move |i| triangle([[x, y], at(i), at(i + 1)], color, layer)).chain([line])
        }).collect()
    };
    let sprites = |layers: u32| -> Vec<SpriteCommand> {
        (0..1000u32).map(|i| {
            let at = [(i * 37 % 784) as f32, (i * 53 % 584) as f32, 16.0, 16.0];
            masks::rect(at, [0.2, 0.4, 0.9, 1.0], (i % layers) as i32 * 2 + 1, None)
        }).collect()
    };
    for (name, sprites, shapes) in [
        ("sprites alone", sprites(1), vec![]), ("shapes alone", vec![], shapes(1)), ("sprites over shapes", sprites(1), shapes(1)),
        ("10 times shapes and sprites in turn", sprites(10), shapes(10)),
    ] {
        let mut frame = Frame { passes: vec![pass(true, sprites, shapes, vec![])], ..Default::default() };
        let mut times: Vec<_> = (0..20).map(|_| {
            let start = std::time::Instant::now();
            renderer.render_frame(&mut frame).unwrap();
            renderer.gpu.device.poll(wgpu::Maintain::Wait);
            start.elapsed()
        }).collect();
        times.sort();
        println!("{name}: {:?}, median {:.2?}", renderer.cost, times[10]);
    }
}
