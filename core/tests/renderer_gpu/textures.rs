//! How sprites read their textures, read back from the GPU. Expected colors are worked out by hand.

use super::masks::{rect, world, Game};
use super::*;

/// Two by two texels: red and green over blue and white.
const FOUR: u32 = 70;
const FOUR_TEXELS: [[u8; 4]; 4] = [[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255], [255; 4]];

/// The whole target, with `FOUR` repeated every 16 pixels. A texel is 8 pixels wide.
fn tiled() -> SpriteCommand {
    SpriteCommand { texture_id: FOUR, uv_w: 4.0, uv_h: 4.0, repeat: true, ..rect(WHOLE, [1.0; 4], 0, None) }
}

#[track_caller]
fn check_tiles(name: &str, shot: &Shot) {
    for y in 0..64 {
        for x in 0..64 {
            let want = FOUR_TEXELS[(y / 8 % 2 * 2 + x / 8 % 2) as usize];
            assert_eq!(shot.target.get_pixel(&shot.pixels, x, y), want, "{name} at {x}, {y}");
        }
    }
}

#[test]
#[ignore] // requires GPU
fn a_tiled_sprite_repeats_its_texture() {
    let mut game = Game::new();
    game.stage.texture(FOUR, [2, 2], &FOUR_TEXELS, COLOR).unwrap();
    game.stage.material(1, 0, 0, 0.0);
    game.stage.shaders.create(
        &game.stage.gpu.device, 9, "sample",
        "@fragment fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> { return textureSample(t_diffuse, s_diffuse, in.tex_coords); }",
    );
    for (name, sprite) in [
        ("plain", tiled()),
        ("material", SpriteCommand { material_id: 1, ..tiled() }),
        ("custom shader", SpriteCommand { shader_id: 9, ..tiled() }),
        ("cutout", SpriteCommand { depth: Some(1.0), ..tiled() }),
    ] {
        check_tiles(name, &game.draw(&[world(vec![sprite], vec![])]));
    }
}

#[test]
#[ignore] // requires GPU
fn a_tiled_sprite_repeats_a_render_target() {
    let mut game = Game::new();
    // It is read smoothly, so look only at the middle of each half
    let halves = [([0.0, 0.0, 8.0, 16.0], RED), ([8.0, 0.0, 8.0, 16.0], BLUE)];
    game.target(5, 16);
    let paint = halves.map(|(at, color)| rect(at, color, 0, None)).to_vec();
    let show = SpriteCommand { texture_id: 5, uv_w: 4.0, uv_h: 4.0, repeat: true, ..rect(WHOLE, [1.0; 4], 0, None) };
    let shot = game.draw(&[Pass { target: Some(5), ..world(paint, vec![]) }, world(vec![show], vec![])]);
    for tile in 0..4 {
        assert_eq!(shot.target.get_pixel(&shot.pixels, tile * 16 + 4, 40), RED_PX, "tile {tile}");
        assert_eq!(shot.target.get_pixel(&shot.pixels, tile * 16 + 12, 40), BLUE_PX, "tile {tile}");
    }
}

#[test]
#[ignore] // requires GPU
fn only_tiled_sprites_mix_opposite_edges() {
    let mut game = Game::new();
    // Black and white, 32 pixels each. The middle of the first pixel is 1/64 of a texel from the edge
    game.stage.texture(FOUR, [2, 1], &[[0, 0, 0, 255], [255; 4]], Sampling { smooth: true, srgb: true }).unwrap();
    let sprite = |y: f32, repeat| SpriteCommand { texture_id: FOUR, repeat, ..rect([0.0, y, 64.0, 32.0], [1.0; 4], 0, None) };
    let mut sprites = vec![sprite(0.0, true), sprite(32.0, false)];
    sort_sprites(&mut sprites);
    let shot = game.draw(&[world(sprites, vec![])]);
    let red = |x, y| shot.target.get_pixel(&shot.pixels, x, y)[0];
    // 0.5 + 1/64 of the black texel and 0.5 - 1/64 of the white one, and the other way round
    assert!(red(0, 10).abs_diff(124) <= 2 && red(63, 10).abs_diff(131) <= 2, "{} {}", red(0, 10), red(63, 10));
    assert_eq!([red(0, 50), red(63, 50)], [0, 255]);
}

#[test]
#[ignore] // requires GPU
fn a_smooth_color_is_as_bright_as_a_crisp_one() {
    let mut game = Game::new();
    // sRGB 188 is half the light, and the target holds light: ((188 / 255 + 0.055) / 1.055) ^ 2.4 = 0.503
    for (id, smooth, srgb, want) in [(71, false, true, 128), (72, true, true, 128), (73, true, false, 188)] {
        game.stage.texture(id, [1, 1], &[[188, 188, 188, 255]], Sampling { smooth, srgb }).unwrap();
        let sprite = SpriteCommand { texture_id: id, ..rect(WHOLE, [1.0; 4], 0, None) };
        let shot = game.draw(&[world(vec![sprite], vec![])]);
        let got = shot.target.get_pixel(&shot.pixels, 32, 32)[0];
        assert!(got.abs_diff(want) <= 1, "smooth {smooth}, srgb {srgb}: {got}, want {want}");
    }
}
