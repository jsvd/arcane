//! How sprites read their textures, read back from the GPU. Expected colors are worked out by hand.

use super::masks::{rect, world, Game};
use super::*;
use arcane_core::renderer::{Frame, Material, Renderer, Request, TextureSource};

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
        &game.stage.gpu.device, 1, "sample",
        "@fragment fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> { return textureSample(t_diffuse, s_diffuse, in.tex_coords); }",
    );
    use_shaders(&game.stage.gpu, &mut game.stage.shaders, &[&[]]);
    for (name, sprite) in [
        ("plain", tiled()),
        ("material", SpriteCommand { material_id: 1, ..tiled() }),
        ("custom shader", SpriteCommand { shader_use: 1, ..tiled() }),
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

/// A page of a frame sheet: rows 0 to 3 are the colors, the rest their numbers. Color 1 is red and 2 is blue.
#[test]
#[ignore] // requires GPU
fn a_custom_shader_reads_the_colors_of_a_frame_sheet() {
    let mut game = Game::new();
    let mut page = vec![0u8; 256 * 12];
    for (number, color) in [(1, [255, 0, 0, 255]), (2, [0, 0, 255, 255])] {
        for (row, value) in color.into_iter().enumerate() {
            page[row * 256 + number] = value;
        }
    }
    for (i, number) in page[4 * 256..].iter_mut().enumerate() {
        *number = match i % 256 { 0..4 => 1, 4..8 => 2, _ => 0 };
    }
    let Stage { gpu, sprites, textures, shaders } = &mut game.stage;
    let numbers = Sampling { smooth: false, srgb: false, red: true };
    textures.upload(&gpu.device, &gpu.queue, &sprites.texture_bind_group_layout, 5, &page, [256, 12], numbers).unwrap();
    for (id, swizzle) in [(1, "rgba"), (2, "bgra")] {
        shaders.create(&gpu.device, id, "sheet", &format!(
            "@fragment fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {{ return sheet_color(in.tex_coords).{swizzle} * in.tint; }}",
        ));
    }
    use_shaders(gpu, shaders, &[&[], &[]]);
    // 12 by 8 numbers, and the last 4 columns are of color 0, which nothing is seen of
    let sheet = |shader_use| SpriteCommand {
        texture_id: 5, shader_use, uv_y: 4.0 / 12.0, uv_w: 12.0 / 256.0, uv_h: 8.0 / 12.0, ..rect([0.0, 0.0, 48.0, 32.0], [1.0; 4], 0, None)
    };
    for (shader_use, want) in [(1, [RED_PX, BLUE_PX]), (2, [BLUE_PX, RED_PX])] {
        let shot = game.draw(&[world(vec![sheet(shader_use)], vec![])]);
        let at = |x| shot.target.get_pixel(&shot.pixels, x, 16);
        assert_eq!([at(6), at(24)], want, "shader {shader_use}");
        assert_eq!(at(42), at(60), "shader {shader_use}: color 0 is not there");
    }
}

/// The numbers were worked out in Python, with whole numbers of 32 bits. The shader compares, because a pixel holds only 8 bits.
#[test]
#[ignore] // requires GPU
fn random_at_gives_a_cell_the_same_numbers_on_every_graphics_card() {
    let mut game = Game::new();
    let Stage { gpu, shaders, .. } = &mut game.stage;
    shaders.create(&gpu.device, 1, "chance", r#"
        fn same(cell: vec2<f32>, x: u32, y: u32) -> bool { return all(vec2<u32>(random_at(cell) * 16777216.0) == vec2<u32>(x, y)); }
        @fragment fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
            // Any place in a cell is the cell, also below zero
            let inside = same(vec2<f32>(0.9, 0.2), 1631281u, 351732u) && same(vec2<f32>(-2.5, 7.99), 16213488u, 14217246u);
            let good = inside && same(vec2<f32>(1.0, 0.0), 10341361u, 8747801u) && same(vec2<f32>(4000.0, 250.0), 9439373u, 5808741u);
            return select(vec4<f32>(1.0, 0.0, 0.0, 1.0), vec4<f32>(0.0, 0.0, 1.0, 1.0), good);
        }"#);
    use_shaders(gpu, shaders, &[&[]]);
    let shot = game.draw(&[world(vec![SpriteCommand { shader_use: 1, ..rect(WHOLE, [1.0; 4], 0, None) }], vec![])]);
    assert_eq!(shot.target.get_pixel(&shot.pixels, 32, 32), BLUE_PX, "red: other numbers than those worked out");
}

/// Two halves, drawn eight times as large. Without smooth reading there is nothing between red and blue.
#[test]
#[ignore] // requires GPU
fn a_render_target_can_be_crisp() {
    for smooth in [true, false] {
        let mut game = Game::new();
        game.target_with(5, 8, smooth);
        let halves = [([0.0, 0.0, 4.0, 8.0], RED), ([4.0, 0.0, 4.0, 8.0], BLUE)];
        let paint = halves.map(|(at, color)| rect(at, color, 0, None)).to_vec();
        let show = SpriteCommand { texture_id: 5, ..rect(WHOLE, [1.0; 4], 0, None) };
        let shot = game.draw(&[Pass { target: Some(5), ..world(paint, vec![]) }, world(vec![show], vec![])]);
        let row: Vec<_> = (0..64).map(|x| shot.target.get_pixel(&shot.pixels, x, 32)).collect();
        assert_eq!([row[20], row[44]], [RED_PX, BLUE_PX], "smooth {smooth}");
        let mixed = row.iter().filter(|pixel| ![RED_PX, BLUE_PX].contains(pixel)).count();
        assert_eq!(mixed, if smooth { 8 } else { 0 }, "smooth {smooth}: {row:?}");
    }
}

#[test]
#[ignore] // requires GPU
fn only_tiled_sprites_mix_opposite_edges() {
    let mut game = Game::new();
    // Black and white, 32 pixels each. The middle of the first pixel is 1/64 of a texel from the edge
    game.stage.texture(FOUR, [2, 1], &[[0, 0, 0, 255], [255; 4]], Sampling { smooth: true, srgb: true, red: false }).unwrap();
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
        game.stage.texture(id, [1, 1], &[[188, 188, 188, 255]], Sampling { smooth, srgb, red: false }).unwrap();
        let sprite = SpriteCommand { texture_id: id, ..rect(WHOLE, [1.0; 4], 0, None) };
        let shot = game.draw(&[world(vec![sprite], vec![])]);
        let got = shot.target.get_pixel(&shot.pixels, 32, 32)[0];
        assert!(got.abs_diff(want) <= 1, "smooth {smooth}, srgb {srgb}: {got}, want {want}");
    }
}

/// One byte for each pixel: the same values as in the file, and without a shader they are red.
#[test]
#[ignore] // requires GPU
fn a_texture_of_one_channel_keeps_its_values() {
    let mut renderer = Renderer::without_window(64, 64, 1.0).unwrap();
    let numbers = Sampling { smooth: false, srgb: false, red: true };
    // Three wide, so a row of it is no multiple of four bytes. Green and blue are left out
    let rgba = [0, 60, 188, 255, 7, 100].map(|red| [red, 9, 9, 255]).as_flattened().to_vec();
    renderer.handle(Request::Texture {
        id: 1, source: TextureSource::Pixels { width: 3, height: 2, rgba }, sampling: numbers, background: false,
    });
    // One with a palette and one with colors, in the background
    let file = |name: &str| TextureSource::File(format!("{}/../scripts/browser/scenes/{name}", env!("CARGO_MANIFEST_DIR")));
    for (id, name) in [(2, "dancer-sheet/dancer-0.png"), (3, "opaque.webp")] {
        renderer.handle(Request::Texture { id, source: file(name), sampling: numbers, background: true });
        renderer.handle(Request::NeedTexture(id));
    }
    assert_eq!(renderer.take_arrived(), [(1, true), (2, true), (3, true)]);
    renderer.handle(Request::Shader { id: 1, name: "numbers".into(), source: "@fragment fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
        let size = textureDimensions(t_diffuse);
        let value = textureLoad(t_diffuse, vec2<i32>(in.tex_coords * vec2<f32>(size)), 0);
        return vec4<f32>(value.r, value.g, value.b, 1.0);
    }".into() });
    let sprite = |shader_use| SpriteCommand { texture_id: 1, shader_use, ..rect([0.0, 0.0, 48.0, 32.0], [1.0; 4], 0, None) };
    for shader_use in [0, 1] {
        let mut frame = Frame {
            passes: vec![world(vec![sprite(shader_use)], vec![])], shader_uses: vec![ShaderUse { shader: 1, values: Default::default() }],
            ..Default::default()
        };
        let png = renderer.take_picture(&mut frame, Default::default()).unwrap();
        let picture = image::load_from_memory(&png).unwrap().to_rgba8();
        let seen: Vec<_> = [8, 24].iter().flat_map(|y| [8, 24, 40].map(|x| picture.get_pixel(x, *y).0)).collect();
        // The picture is sRGB: 60 / 255 = 0.235 of the light is written as 1.055 * 0.235 ^ (1 / 2.4) - 0.055 = 133 / 255
        assert_eq!(seen, [0, 133, 223, 255, 46, 168].map(|red| [red, 0, 0, 255]), "shader use {shader_use}");
    }
}

#[test]
#[ignore] // requires GPU
fn a_missing_image_is_pink_and_a_missing_normal_map_changes_nothing() {
    let mut renderer = Renderer::without_window(64, 64, 1.0).unwrap();
    let missing = || TextureSource::File("no/such/hero.png".into());
    let white = TextureSource::Pixels { width: 1, height: 1, rgba: vec![255; 4] };
    renderer.handle(Request::Texture { id: 1, source: missing(), sampling: COLOR, background: false });
    renderer.handle(Request::Texture { id: 2, source: white, sampling: COLOR, background: false });
    renderer.handle(Request::Texture { id: 3, source: missing(), sampling: Sampling { smooth: true, srgb: false, red: false }, background: false });
    // Refused by the store, not by the disk
    renderer.handle(Request::Texture { id: 4, source: TextureSource::Pixels { width: 0, height: 0, rgba: vec![] }, sampling: COLOR, background: false });
    renderer.handle(Request::Material { id: 1, material: Material { normal: 3, emissive: 0, emissive_intensity: 0.0 } });
    let sprite = |texture_id, x, material_id| SpriteCommand { texture_id, material_id, ..rect([x, 0.0, 16.0, 64.0], [1.0; 4], 0, None) };
    // A frame of an atlas is pink too, wherever it is in its sheet
    let part = SpriteCommand { uv_x: 0.4, uv_y: 0.3, uv_w: 0.05, uv_h: 0.05, ..sprite(1, 0.0, 0) };
    let mut frame = Frame {
        passes: vec![world(vec![part, sprite(2, 16.0, 1), sprite(4, 32.0, 0)], vec![])], ..Default::default()
    };
    let png = renderer.take_picture(&mut frame, Default::default()).unwrap();
    let picture = image::load_from_memory(&png).unwrap().to_rgba8();
    let row: Vec<_> = [8, 24, 40, 56].map(|x| picture.get_pixel(x, 32).0).to_vec();
    assert_eq!(row[..3], [[255, 0, 255, 255], [255; 4], [255, 0, 255, 255]]);
    assert_ne!(row[3], [255, 0, 255, 255]);
}

#[test]
#[ignore] // requires GPU
fn images_from_the_background_arrive_later_or_when_they_are_needed() {
    let mut renderer = Renderer::without_window(64, 64, 1.0).unwrap();
    let file = |name: &str| TextureSource::File(format!("{}/../scripts/browser/scenes/{name}", env!("CARGO_MANIFEST_DIR")));
    let ask = |id, name| Request::Texture { id, source: file(name), sampling: COLOR, background: true };
    let middle = |renderer: &mut Renderer, texture_id| {
        let sprite = SpriteCommand { texture_id, ..rect(WHOLE, [1.0; 4], 0, None) };
        let mut frame = Frame { passes: vec![world(vec![sprite], vec![])], ..Default::default() };
        let png = renderer.take_picture(&mut frame, Default::default()).unwrap();
        image::load_from_memory(&png).unwrap().to_rgba8().get_pixel(60, 60).0
    };
    let nothing = middle(&mut renderer, 9);

    // Nobody has taken it in, so it is not there, however long the thread has been done
    renderer.handle(ask(1, "opaque.webp"));
    std::thread::sleep(std::time::Duration::from_millis(50));
    assert_eq!(middle(&mut renderer, 1), nothing);
    assert_eq!(renderer.take_arrived(), []);
    let start = std::time::Instant::now();
    let mut arrived = Vec::new();
    while arrived.is_empty() && start.elapsed().as_secs() < 20 {
        renderer.add_arrived();
        arrived = renderer.take_arrived();
    }
    assert_eq!(arrived, [(1, true)]);
    assert_ne!(middle(&mut renderer, 1), nothing);

    // One that the next frame draws, and one that a material reads
    for (id, name) in [(2, "gone.webp"), (3, "opaque.webp"), (4, "picture.png")] {
        renderer.handle(ask(id, name));
    }
    renderer.handle(Request::NeedTexture(4));
    assert_eq!(renderer.take_arrived(), [(4, true)]);
    renderer.handle(Request::Material { id: 1, material: Material { normal: 0, emissive: 3, emissive_intensity: 1.0 } });
    assert_eq!(renderer.take_arrived(), [(3, true)]);
    renderer.handle(Request::NeedTexture(2));
    assert_eq!(renderer.take_arrived(), [(2, false)]);
    assert_eq!(middle(&mut renderer, 2), [255, 0, 255, 255]);

    // New code that does not want the image
    renderer.handle(ask(5, "opaque.webp"));
    renderer.handle(Request::Reload { keep: Default::default() });
    renderer.handle(Request::NeedTexture(5));
    assert_eq!((renderer.take_arrived(), renderer.textures.count()), (vec![], 0));
}

#[test]
#[ignore] // requires GPU
fn a_texture_that_is_given_back_is_gone_from_its_material_too() {
    let mut renderer = Renderer::without_window(64, 64, 1.0).unwrap();
    let solid = |id, rgba: [u8; 4]| Request::Texture {
        id, source: TextureSource::Pixels { width: 1, height: 1, rgba: rgba.to_vec() }, sampling: COLOR, background: false,
    };
    let (black, glow, other_glow) = (1, 2, 3);
    renderer.handle(solid(black, [0, 0, 0, 255]));
    renderer.handle(solid(glow, [255, 0, 0, 255]));
    renderer.handle(solid(other_glow, [0, 255, 0, 255]));
    for (id, emissive) in [(1, glow), (2, other_glow)] {
        renderer.handle(Request::Material { id, material: Material { normal: 0, emissive, emissive_intensity: 1.0 } });
    }
    let halves = |renderer: &mut Renderer| {
        let half = |x, material_id| SpriteCommand { texture_id: black, material_id, ..rect([x, 0.0, 32.0, 64.0], [1.0; 4], 0, None) };
        let mut frame = Frame { passes: vec![world(vec![half(0.0, 1), half(32.0, 2)], vec![])], ..Default::default() };
        let png = renderer.take_picture(&mut frame, Default::default()).unwrap();
        let picture = image::load_from_memory(&png).unwrap().to_rgba8();
        [16, 48].map(|x| picture.get_pixel(x, 32).0)
    };
    assert_eq!(halves(&mut renderer), [[255, 0, 0, 255], [0, 255, 0, 255]]);
    renderer.handle(Request::RemoveTexture(glow));
    assert_eq!(halves(&mut renderer), [[0, 0, 0, 255], [0, 255, 0, 255]]);

    // Many large pictures one after another leave nothing behind
    let before = renderer.textures.count();
    for id in 10..30 {
        let source = TextureSource::Pixels { width: 1024, height: 1024, rgba: vec![255; 1024 * 1024 * 4] };
        renderer.handle(Request::Texture { id, source, sampling: COLOR, background: id % 2 == 0 });
        renderer.handle(Request::RemoveTexture(id));
        renderer.add_arrived();
    }
    assert_eq!(renderer.textures.count(), before);
    renderer.handle(Request::RemoveTexture(black));
    assert_ne!(halves(&mut renderer)[0], [0, 0, 0, 0], "a frame that still draws it goes on");
}
