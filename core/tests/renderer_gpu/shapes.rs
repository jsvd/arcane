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

fn ellipse([x, y]: [f32; 2], [rx, ry]: [f32; 2], [r, g, b, a]: [f32; 4], layer: i32) -> GeoCommand {
    GeoCommand::Ellipse { x, y, rx, ry, r, g, b, a, layer, mask: 0 }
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

/// Alone, their edges are worked out, which is much closer than four samples: thin ones and dots do not flicker.
#[test]
#[ignore] // requires GPU
fn ellipses_alone_cover_what_they_should_at_any_size() {
    for (radii, worst, off) in [
        ([25.0, 25.0], 0.03, 0.01), ([28.0, 4.0], 0.04, 0.01), ([4.0, 28.0], 0.04, 0.01), ([20.0, 0.5], 0.05, 0.02), ([20.0, 0.2], 0.15, 0.05),
        ([3.0, 3.0], 0.03, 0.01), ([0.5, 0.5], 0.06, 0.1), ([0.2, 0.2], 0.1, 0.25),
    ] {
        for [dx, dy] in [[0.0, 0.0], [0.5, 0.25], [0.3, 0.8]] {
            let ([rx, ry], [x, y]) = (radii, [32.0 + dx, 32.0 + dy]);
            let shot = draw(vec![ellipse([x as f32, y as f32], [-rx as f32, ry as f32], WHITE, 0)]);
            let (mut got_all, mut want_all) = (0.0, 0.0);
            for at in all() {
                let want = covered(|[px, py]| ((px - x) / rx).powi(2) + ((py - y) / ry).powi(2) < 1.0, at);
                let got = f64::from(shot.red(at)) / 255.0;
                assert!((got - want).abs() <= worst, "{radii:?} around {x}, {y}: {at:?} is covered by {want:.2} and shows {got:.2}");
                got_all += got;
                want_all += std::f64::consts::PI * rx * ry / (64.0 * 64.0);
            }
            assert!((got_all / want_all - 1.0).abs() < off, "{radii:?} around {x}, {y}: {got_all:.2} pixels, want {want_all:.2}");
        }
    }
    // Without a height there is nothing
    let shot = draw(vec![ellipse([32.0, 32.0], [20.0, 0.0], WHITE, 0), ellipse([32.0, 32.0], [0.0, 0.0], WHITE, 0)]);
    assert!(all().all(|at| shot.red(at) == 0));
}

/// Among other shapes, an ellipse has the same samples as they do, so a ring around it leaves nothing open.
#[test]
#[ignore] // requires GPU
fn an_ellipse_among_other_shapes_has_a_smooth_edge_and_no_seam() {
    let dot = triangle([[1.0, 1.0], [3.0, 1.0], [1.0, 3.0]], WHITE, 0);
    let shot = draw(vec![ellipse([32.0, 32.0], [25.0, 18.0], WHITE, 0), dot]);
    check_coverage("ellipse", &shot, |[x, y]| ((x - 32.0) / 25.0).hypot((y - 32.0) / 18.0) < 1.0 || (x > 1.0 && y > 1.0 && x + y < 4.0));

    // As drawRing() makes it, with 64 sides. Half-transparent, a sample that both have would be lighter
    for (opacity, want) in [(1.0, 255), (0.5, HALF)] {
        for middle in [32.0, 32.3, 31.62] {
            let color = [1.0, 1.0, 1.0, opacity];
            let ring = |i: u32| {
                let at = |i: u32, radius: f64| {
                    let angle = f64::from(i) / 64.0 * std::f64::consts::TAU;
                    [middle + angle.cos() * radius, middle + angle.sin() * radius]
                };
                [triangle([at(i, 28.0), at(i + 1, 28.0), at(i, 20.0)], color, 0), triangle([at(i, 20.0), at(i + 1, 28.0), at(i + 1, 20.0)], color, 0)]
            };
            let disc = ellipse([middle as f32; 2], [20.0, 20.0], color, 0);
            let shot = draw([disc].into_iter().chain((0..64).flat_map(ring)).collect());
            for [x, y] in all().filter(|[x, y]| (f64::from(*x) + 0.5 - middle).hypot(f64::from(*y) + 0.5 - middle) < 26.0) {
                assert!(shot.red([x, y]).abs_diff(want) <= 1, "{} at {x}, {y} around {middle}, want {want}", shot.red([x, y]));
            }
        }
    }
}

/// The edge is one pixel of the surface wide, not one unit: with a zoom, on a dense screen, and in a render target.
#[test]
#[ignore] // requires GPU
fn the_edge_of_an_ellipse_is_a_pixel_of_its_surface() {
    const TARGET: u32 = 700;
    let disc = |screen| pass(screen, vec![], vec![ellipse([15.0, 14.0], [10.0, 12.0], WHITE, 0)], vec![]);
    let check = |name: &str, shot: &Shot, scale: f64| {
        for at in all() {
            let want = covered(|[x, y]| ((x / scale - 15.0) / 10.0).hypot((y / scale - 14.0) / 12.0) < 1.0, at);
            let got = f64::from(shot.red(at)) / 255.0;
            assert!((got - want).abs() < 0.05, "{name}: {at:?} is covered by {want:.2} and shows {got:.2}");
        }
    };
    let mut game = Game::new();
    for (zoom, density) in [(1.0, 1.0), (2.0, 1.0), (0.5, 1.0), (0.7, 3.0)] {
        (game.zoom, game.density) = (zoom, density);
        check(&format!("the world, zoom {zoom}, density {density}"), &game.draw(&[disc(false)]), f64::from(zoom * density));
        check(&format!("the screen, zoom {zoom}, density {density}"), &game.draw(&[disc(true)]), f64::from(density));
    }
    // A target has its own size, whatever the window has
    (game.zoom, game.density) = (1.0, 2.0);
    game.target(TARGET, 64);
    let shown = SpriteCommand { texture_id: TARGET, ..masks::rect([0.0, 0.0, 32.0, 32.0], WHITE, 0, None) };
    // On black, because a target that is clear multiplies light by its opacity again when it is shown
    let black = masks::rect([0.0, 0.0, 64.0, 64.0], [0.0, 0.0, 0.0, 1.0], 0, None);
    let drawn = Pass { target: Some(TARGET), sprites: vec![black], ..disc(true) };
    let shot = game.frame([64, 128], &[drawn, pass(true, vec![shown], vec![], vec![])], None);
    check("a target", &shot, 1.0);
}

/// Alone, the edges of a line are worked out too. At an angle, its ends and sides cross pixels in every way.
#[test]
#[ignore] // requires GPU
fn lines_alone_cover_what_they_should_at_any_thickness() {
    for (thickness, worst, off) in [(14.0, 0.13, 0.01), (3.0, 0.13, 0.01), (1.0, 0.13, 0.01), (0.5, 0.17, 0.01), (0.2, 0.08, 0.01)] {
        for turn in [0.0, 0.1, 0.4, 0.7853981633974483, 1.2, 1.5707963267948966, 2.5] {
            let (sin, cos) = f64::sin_cos(turn);
            let [x, y] = [32.3, 31.6];
            let shot = draw(vec![line([x - cos * 20.0, y - sin * 20.0, x + cos * 20.0, y + sin * 20.0].map(|n| n as f32), thickness, WHITE)]);
            let inside = |[px, py]: Point| {
                let (along, across) = ((px - x) * cos + (py - y) * sin, (py - y) * cos - (px - x) * sin);
                along.abs() < 20.0 && across.abs() < f64::from(thickness) / 2.0
            };
            let mut got_all = 0.0;
            for at in all() {
                let (want, got) = (covered(inside, at), f64::from(shot.red(at)) / 255.0);
                // 16 by 16 points miss a part of a thin line
                let allowed = worst + if thickness < 1.0 { 0.06 } else { 0.0 };
                assert!((got - want).abs() <= allowed, "{thickness} thick, turned by {turn}: {at:?} is covered by {want:.2} and shows {got:.2}");
                got_all += got;
            }
            let want_all = 40.0 * f64::from(thickness);
            assert!((got_all / want_all - 1.0).abs() < off + 0.02 / f64::from(thickness), "{thickness} thick, turned by {turn}: {got_all:.2} pixels, want {want_all:.2}");
        }
    }
    // Without a length or a thickness there is nothing
    let shot = draw(vec![line([32.0, 32.0, 32.0, 32.0], 9.0, WHITE), line([4.0, 9.0, 60.0, 30.0], 0.0, WHITE)]);
    assert!(all().all(|at| shot.red(at) == 0));
}

/// With a zoom and on a dense screen, a line has the thickness of its units, and edges of one pixel.
#[test]
#[ignore] // requires GPU
fn the_edge_of_a_line_is_a_pixel_of_its_surface() {
    let mut game = Game::new();
    for (zoom, density) in [(1.0, 1.0), (2.0, 1.0), (0.5, 1.0), (0.7, 3.0)] {
        (game.zoom, game.density) = (zoom, density);
        let scale = f64::from(zoom * density);
        let shot = game.draw(&[pass(false, vec![], vec![line([4.0, 6.0, 24.0, 21.0], 5.0, WHITE)], vec![])]);
        for at in all() {
            // Along (4, 3) from (4, 6), 25 long
            let inside = |[x, y]: Point| {
                let [x, y] = [x / scale - 4.0, y / scale - 6.0];
                (0.0..25.0).contains(&((x * 4.0 + y * 3.0) / 5.0)) && ((y * 4.0 - x * 3.0) / 5.0).abs() < 2.5
            };
            let (want, got) = (covered(inside, at), f64::from(shot.red(at)) / 255.0);
            assert!((got - want).abs() < 0.13, "zoom {zoom}, density {density}: {at:?} is covered by {want:.2} and shows {got:.2}");
        }
    }
}

/// Foam, shadows, glows, sparks and ropes between sprites: no render pass more than for sprites alone.
#[test]
#[ignore] // requires GPU
fn lines_and_ellipses_that_do_not_touch_need_no_layer() {
    use arcane_core::renderer::{Frame, Renderer};
    let mut renderer = Renderer::without_window(64, 64, 1.0).unwrap();
    let mut passes = |shapes: Vec<GeoCommand>| {
        let mut frame = Frame { passes: vec![pass(true, vec![], shapes, vec![])], ..Default::default() };
        renderer.render_frame(&mut frame).unwrap();
        (renderer.cost.render_passes, renderer.cost.draws)
    };
    let (none, _) = passes(vec![]);
    let disc = |layer| ellipse([32.0, 32.0], [9.0, 9.0], WHITE, layer);
    let rope = |y| line([0.0, y, 60.0, y + 9.0], 3.0, WHITE);
    assert_eq!(passes(vec![disc(0), disc(1), disc(2)]), (none + 1, 1));
    assert_eq!(passes(vec![disc(0), rope(0.0), rope(20.0)]), (none + 1, 1));
    assert_eq!(passes(vec![disc(0), line([0.0, 5.0, 60.0, 5.0], 4.0, WHITE), line([0.0, 9.0, 60.0, 9.0], 4.0, WHITE)]), (none + 2, 2));
    // What cannot be seen is not drawn
    assert_eq!(passes(vec![triangle([[70.0, 0.0], [90.0, 0.0], [70.0, 20.0]], WHITE, 0)]), (none + 1, 0));
}

/// Side by side, and where a line goes on with another one.
#[test]
#[ignore] // requires GPU
fn lines_that_touch_show_no_seam() {
    // Two along (4, 3), 10 thick, with their common side through (32, 32)
    for (opacity, want) in [(1.0, 255), (0.5, HALF)] {
        let beside = |side: f32| line([8.0 - 3.0 * side, 14.0 + 4.0 * side, 56.0 - 3.0 * side, 50.0 + 4.0 * side], 10.0, [1.0, 1.0, 1.0, opacity]);
        let shot = draw(vec![beside(1.0), beside(-1.0)]);
        let mut count = 0;
        for at in all() {
            let [x, y] = at.map(|n| f64::from(n) + 0.5 - 32.0);
            if ((x * 4.0 + y * 3.0) / 5.0).abs() > 28.0 || ((y * 4.0 - x * 3.0) / 5.0).abs() > 8.5 { continue; }
            assert!(shot.red(at).abs_diff(want) <= 1, "{} at {at:?} with opacity {opacity}, want {want}", shot.red(at));
            count += 1;
        }
        assert!(count > 800, "looked at {count} pixels");
    }
    // 12 thick, and it goes on with a bend of 0.02. The bend opens by 0.36 of a pixel. Two soft ends would lose 1.5 more
    let (sin, cos) = f32::sin_cos(0.4);
    let (sin2, cos2) = f32::sin_cos(0.42);
    let middle = [32.3, 31.6];
    let way = |sin: f32, cos: f32, far: f32| [middle[0], middle[1], middle[0] + cos * far, middle[1] + sin * far];
    let shot = draw(vec![line(way(sin, cos, -90.0), 12.0, WHITE), line(way(sin2, cos2, 90.0), 12.0, WHITE)]);
    let lost: f64 = all().filter(|[x, y]| {
        let [x, y] = [*x as f32 + 0.5 - middle[0], *y as f32 + 0.5 - middle[1]];
        (x * cos + y * sin).abs() < 3.0 && (y * cos - x * sin).abs() < 5.0
    }).map(|at| 1.0 - f64::from(shot.red(at)) / 255.0).sum();
    assert!(lost < 0.8, "{lost:.2} pixels are open at the bend");
}

/// The layer is as large as the shapes in it. That changes no pixel: here it is once small, and once as large as the
/// surface because of a shape that nobody sees.
#[test]
#[ignore] // requires GPU
fn a_layer_covers_only_its_shapes_and_shows_the_same() {
    let mut game = Game::new();
    let clear = triangle([[0.0, 0.0], [4000.0, 0.0], [0.0, 4000.0]], [0.0; 4], 0);
    for (zoom, density, screen) in [(1.0, 1.0, true), (1.7, 1.0, false), (0.9, 2.0, false)] {
        (game.zoom, game.density) = (zoom, density);
        let shapes = || vec![
            triangle([[30.3, 21.7], [75.1, 28.2], [41.9, 60.6]], [1.0, 0.5, 0.2, 0.7], 0), ellipse([70.0, 50.0], [9.5, 6.25], WHITE, 0),
            line([25.0, 64.0, 80.0, 70.0], 2.5, [0.2, 0.9, 0.4, 1.0]),
        ];
        let mut shoot = |shapes| {
            game.attachment = Default::default();
            let Shot { pixels, .. } = game.frame([400, 300], &[pass(screen, vec![], shapes, vec![])], None);
            (pixels, game.attachment.layer_size())
        };
        let (small, size) = shoot(shapes());
        let (large, all) = shoot(shapes().into_iter().chain([clear.clone()]).collect());
        assert!(size[0] <= 256 && size[1] <= 256, "the layer is {size:?}");
        assert_eq!(all, [400, 300]);
        assert!(small == large, "zoom {zoom}, density {density}");
    }
}

/// A wipe over the whole screen needs a large layer for a moment, and a game without shapes needs none.
#[test]
#[ignore] // requires GPU
fn a_layer_that_is_not_needed_is_given_back() {
    use arcane_core::renderer::{Frame, Renderer};
    let mut renderer = Renderer::without_window(640, 480, 1.0).unwrap();
    let mut play = |frames: u32, shapes: Vec<GeoCommand>| {
        for _ in 0..frames {
            renderer.render_frame(&mut Frame { passes: vec![pass(true, vec![], shapes.clone(), vec![])], ..Default::default() }).unwrap();
        }
        renderer.layer_size()
    };
    let small = || vec![triangle([[9.0, 9.0], [90.0, 9.0], [9.0, 90.0]], WHITE, 0)];
    assert_eq!(play(1, small()), [128, 128]);
    assert_eq!(play(1, vec![triangle([[0.0, 0.0], [1300.0, 0.0], [0.0, 1000.0]], WHITE, 0)]), [640, 480]);
    assert_eq!(play(1, small()), [640, 480], "not at once, or it would be made again all the time");
    assert_eq!(play(600, small()), [128, 128]);
    assert_eq!(play(600, vec![]), [0, 0]);
    assert_eq!(play(1, small()), [128, 128]);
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
