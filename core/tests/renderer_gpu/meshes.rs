//! Textured triangles, read back from the GPU. A mesh of the shape of a sprite has to look like that sprite.
//! Bent meshes are compared with a painter written here, which looks up one pixel at a time.

use super::masks::{mask, rect, world, Game};
use super::*;
use arcane_core::renderer::{MeshData, MeshUse};

const QUAD: u32 = 1;
const STRIP: u32 = 2;
const PATCHES: u32 = 90;
/// 8 by 4 texels, all different.
const PATCH_SIZE: [u32; 2] = [8, 4];

fn patch(x: u32, y: u32) -> [u8; 4] {
    [(40 + 28 * x) as u8, (30 + 70 * y) as u8, if (x + y) % 2 == 0 { 255 } else { 0 }, 255]
}

/// Two rows of `columns` + 1 vertices, from (0, 0) to `size`.
fn strip(columns: u16, size: [f32; 2]) -> MeshData {
    let at = |i: u16| [f32::from(i / 2) / f32::from(columns), f32::from(i % 2)];
    let count = 2 * (columns + 1);
    MeshData {
        positions: (0..count).map(|i| [at(i)[0] * size[0], at(i)[1] * size[1]]).collect(),
        uvs: (0..count).map(at).collect(),
        indices: (0..columns).flat_map(|c| [0, 2, 1, 1, 2, 3].map(|i| 2 * c + i)).collect(),
    }
}

fn game() -> Game {
    let mut game = Game::new();
    // The vertices and triangles of the quad that sprites have
    let quad = MeshData {
        positions: vec![[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]],
        uvs: vec![[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]],
        indices: vec![0, 1, 2, 0, 2, 3],
    };
    let Stage { gpu, sprites, .. } = &mut game.stage;
    sprites.create_mesh(&gpu.device, QUAD, &quad);
    sprites.create_mesh(&gpu.device, STRIP, &strip(8, [48.0, 24.0]));
    let texels: Vec<_> = (0..32).map(|i| patch(i % 8, i / 8)).collect();
    // As values, because the target is not converted back to sRGB
    game.stage.texture(PATCHES, PATCH_SIZE, &texels, VALUES).unwrap();
    game
}

fn as_mesh(id: u32, first_vertex: Option<u32>, sprite: SpriteCommand) -> SpriteCommand {
    SpriteCommand { mesh: Some(MeshUse { id, first_vertex, first_color: None, triangles: 0 }), ..sprite }
}

fn strip_at(x: f32, y: f32, first_vertex: Option<u32>, depth: Option<f32>) -> SpriteCommand {
    let place = SpriteCommand { origin_x: 0.0, origin_y: 0.0, texture_id: PATCHES, ..rect([x, y, 1.0, 1.0], [1.0; 4], 0, depth) };
    as_mesh(STRIP, first_vertex, place)
}

#[test]
#[ignore] // requires GPU
fn a_mesh_of_a_quad_looks_like_the_sprite() {
    let mut game = game();
    game.stage.texture(NORMALS, [1, 1], &[[189, 174, 230, 255]], VALUES).unwrap();
    game.stage.texture(GLOW, [2, 1], &[[0, 90, 0, 255], [90, 0, 0, 255]], COLOR).unwrap();
    game.stage.material(1, NORMALS, GLOW, 1.0);
    let plain = SpriteCommand { texture_id: PATCHES, rotation: 0.4, ..rect([12.0, 20.0, 40.0, 22.0], [1.0, 0.9, 0.8, 1.0], 0, None) };
    let edits: [(&str, &dyn Fn(&mut SpriteCommand)); 9] = [
        ("plain", &|_| {}),
        ("mirrored", &|c| (c.x, c.w) = (52.0, -40.0)),
        ("material", &|c| c.material_id = 1),
        ("custom shader", &|c| c.shader_use = TINT_SHADER),
        ("additive", &|c| c.blend_mode = 1),
        ("cutout", &|c| c.depth = Some(5.0)),
        ("cutout with a material", &|c| (c.depth, c.material_id) = (Some(5.0), 1)),
        ("translucent with depth", &|c| (c.depth, c.opacity) = (Some(5.0), 0.5)),
        ("in a mask", &|c| c.mask = 1),
    ];
    let ground = rect([0.0, 0.0, 64.0, 40.0], GRAY, -1, None);
    let mut seen = Vec::new();
    for (name, edit) in edits {
        let mut sprite = plain.clone();
        edit(&mut sprite);
        for screen_space in [false, true] {
            // Sprites before and after it, so that switching buffers and pipelines shows
            let scene = |middle: SpriteCommand| {
                let after = SpriteCommand { texture_id: middle.texture_id, ..rect([50.0, 50.0, 10.0, 10.0], [1.0; 4], 0, None) };
                let sprites = vec![ground.clone(), middle, after];
                [Pass { screen_space, ..world(sprites, vec![mask(0, false, &[[0.0, 0.0, 30.0, 64.0]])]) }]
            };
            let want = game.draw(&scene(sprite.clone())).pixels;
            let moved = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
            for first_vertex in [None, Some(1)] {
                let mut scene = scene(as_mesh(QUAD, first_vertex, sprite.clone()));
                scene[0].vertices = [&[[99.0, 99.0]], &moved[..]].concat();
                assert!(game.draw(&scene).pixels == want, "{name}, screen {screen_space}, vertices from {first_vertex:?}");
            }
            // The scene is not empty, and no mesh is missing in it
            assert!(want != game.draw(&scene(as_mesh(99, None, sprite.clone()))).pixels, "{name} shows nothing");
            seen.push(want);
        }
    }
    // Every edit does something, except that masks and depth look alike in places
    assert!(seen.iter().step_by(2).skip(1).filter(|pixels| **pixels != seen[0]).count() >= 7);
}

/// The texel at a point of a mesh, from the last triangle that covers it. `None` near an edge of a triangle or
/// texel, where rounding decides.
fn paint(mesh: &MeshData, positions: &[[f32; 2]], x: f32, y: f32) -> Option<[u8; 4]> {
    let mut color = Some([0, 0, 0, 255]);
    for corners in mesh.indices.chunks(3) {
        let [a, b, c] = [0, 1, 2].map(|i| positions[corners[i] as usize]);
        let area = |p: [f32; 2], q: [f32; 2], r: [f32; 2]| (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
        let whole = area(a, b, c);
        let shares = [area(b, c, [x, y]), area(c, a, [x, y]), area(a, b, [x, y])].map(|part| part / whole);
        if shares.iter().any(|share| *share < -0.02) {
            continue;
        }
        color = None;
        if shares.iter().all(|share| *share > 0.02) {
            let texel = [0, 1].map(|axis| {
                let uv: f32 = (0..3).map(|i| shares[i] * mesh.uvs[corners[i] as usize][axis]).sum();
                uv * PATCH_SIZE[axis] as f32
            });
            if texel.iter().all(|t| (t - t.round()).abs() > 0.05) {
                color = Some(patch(texel[0] as u32, texel[1] as u32));
            }
        }
    }
    color
}

#[test]
#[ignore] // requires GPU
fn a_bent_strip_carries_its_texture_along() {
    let mut game = game();
    let mesh = strip(8, [48.0, 24.0]);
    for (name, bend) in [("straight", 0.0f32), ("half", 0.8), ("far", 1.5)] {
        // Around a point above it, so that the upper side is pressed together and the lower one stretched
        let vertices: Vec<[f32; 2]> = mesh.positions.iter().map(|[x, y]| {
            if bend == 0.0 {
                return [x + 8.0, y + 20.0];
            }
            let radius = 48.0 / bend + y - 12.0;
            let angle = (x - 24.0) * bend / 48.0;
            [32.0 + radius * angle.sin(), 32.0 - 48.0 / bend + radius * angle.cos()]
        }).collect();
        let pass = Pass { vertices: vertices.clone(), ..world(vec![strip_at(0.0, 0.0, Some(0), None)], vec![]) };
        let shot = game.draw(&[pass]);
        let mut checked = 0;
        for (x, y) in (0..64).flat_map(|y| (0..64).map(move |x| (x, y))) {
            if let Some(want) = paint(&mesh, &vertices, x as f32 + 0.5, y as f32 + 0.5) {
                shot.check(name, x, y, want);
                checked += u32::from(want != [0, 0, 0, 255]);
            }
        }
        assert!(checked > 500, "{name}: only {checked} pixels of the mesh");
        save(name, &shot);
    }
}

/// An arm between two posts: one drawn mesh in front of a wall and behind a bar, in any order.
#[test]
#[ignore] // requires GPU
fn depth_puts_a_mesh_between_sprites() {
    let mut game = game();
    let wall = rect([0.0, 0.0, 32.0, 64.0], RED, 0, 10.0);
    let bar = rect([20.0, 0.0, 8.0, 64.0], BLUE, 0, 30.0);
    let vertices: Vec<[f32; 2]> = strip(8, [48.0, 24.0]).positions.iter().map(|[x, y]| [*x, y + x / 4.0]).collect();
    let near = strip_at(8.0, 28.0, Some(0), Some(20.0));
    let far = strip_at(8.0, 8.0, None, Some(5.0));
    let mut sprites = vec![wall, bar, near, far];
    let mut first = None;
    for turn in 0..4 {
        sprites.rotate_left(turn);
        for depth_stencil in [true, false] {
            game.depth_stencil = depth_stencil;
            let shot = game.draw(&[Pass { vertices: vertices.clone(), ..world(sprites.clone(), vec![]) }]);
            for (name, x, y, want) in [
                ("wall", 4, 60, RED_PX), ("bar over the mesh", 24, 44, BLUE_PX), ("bar over the wall", 24, 4, BLUE_PX),
                // 6.5 units along, so in texel 1. The edge there is 1.6 lower, so 14.9 of 24 down: row 2.
                ("mesh over the wall", 14, 44, patch(1, 2)),
                ("far mesh behind the wall", 14, 12, RED_PX), ("far mesh beside it", 40, 12, patch(5, 0)),
            ] {
                shot.check(&format!("{name}, order {turn}, depth buffer {depth_stencil}"), x, y, want);
            }
            let first = first.get_or_insert(shot.pixels.clone());
            assert!(*first == shot.pixels, "order {turn}, depth buffer {depth_stencil} looks different");
            save("depth", &shot);
        }
    }
}

/// Every part of a mesh turns its own way, and its relief with it.
#[test]
#[ignore] // requires GPU
fn relief_turns_with_the_triangles() {
    let mut game = game();
    game.stage.texture(NORMALS, [1, 1], &[[189, 174, 230, 255]], VALUES).unwrap();
    game.stage.material(1, NORMALS, 0, 1.0);
    let lamp = lamp(50.0, 20.0, 100.0, 0.6);
    // The left half as it is. The right half is a quarter turn clockwise of the same picture.
    let mesh = MeshData {
        positions: vec![
            [0.0, 0.0], [32.0, 0.0], [0.0, 64.0], [32.0, 64.0],
            [64.0, 0.0], [64.0, 64.0], [32.0, 0.0], [32.0, 64.0],
        ],
        uvs: [[0.0, 0.0], [1.0, 0.0], [0.0, 1.0], [1.0, 1.0]].repeat(2),
        indices: vec![0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7],
    };
    let Stage { gpu, sprites, .. } = &mut game.stage;
    sprites.create_mesh(&gpu.device, 7, &mesh);
    let draw = |flip: bool, depth| {
        let at = if flip { [64.0, 0.0, -1.0, 1.0] } else { [0.0, 0.0, 1.0, 1.0] };
        let sprite = SpriteCommand { texture_id: STONE, material_id: 1, ..rect(at, [1.0; 4], 0, depth) };
        game.stage.draw(&[as_mesh(7, None, sprite)], &lamp, None)
    };
    for depth in [None, Some(3.0)] {
        // As in relief_turns_with_the_sprite: right, down, towards the viewer
        let shot = draw(false, depth);
        shot.check_light("left half", [0.48, -0.36, 0.8], [10, 40], &lamp);
        shot.check_light("right half", [0.36, 0.48, 0.8], [54, 40], &lamp);
        let shot = draw(true, depth);
        shot.check_light("left half, mirrored to the right", [-0.48, -0.36, 0.8], [54, 40], &lamp);
        shot.check_light("right half, mirrored to the left", [-0.36, 0.48, 0.8], [10, 40], &lamp);
    }
}

/// The area of a mask has vertices of its own, apart from those of the pass.
#[test]
#[ignore] // requires GPU
fn a_bent_mesh_can_be_the_area_of_a_mask() {
    let mut game = game();
    let moved = |dx: f32| -> Vec<[f32; 2]> { strip(8, [48.0, 24.0]).positions.iter().map(|[x, y]| [x + dx, y + x]).collect() };
    let mut area = mask(0, false, &[]);
    area.world.sprites = vec![strip_at(0.0, 0.0, Some(0), None)];
    area.world.vertices = moved(8.0);
    let inside = SpriteCommand { mask: 1, ..rect([0.0, 0.0, 64.0, 64.0], RED, 0, None) };
    let shot = game.draw(&[Pass { vertices: moved(-99.0), ..world(vec![inside], vec![area]) }]);
    // At 20 across, the strip goes from 12 to 36 down
    for (name, x, y, want) in [
        ("above", 20, 8, [0, 0, 0, 255]), ("in the strip", 20, 24, RED_PX), ("below", 20, 40, [0, 0, 0, 255]),
        ("in the strip further right", 40, 44, RED_PX), ("left of it", 4, 10, [0, 0, 0, 255]),
    ] {
        shot.check(name, x, y, want);
    }
}

#[test]
#[ignore] // requires GPU
fn a_mesh_without_all_its_vertices_is_left_out() {
    let mut game = game();
    let vertices = strip(8, [48.0, 24.0]).positions;
    let shot = game.draw(&[Pass {
        vertices,
        ..world(vec![strip_at(0.0, 0.0, Some(1), None), strip_at(0.0, 0.0, Some(u32::MAX), None), rect([40.0, 40.0, 8.0, 8.0], RED, 0, None)], vec![])
    }]);
    shot.check("no mesh", 10, 10, [0, 0, 0, 255]);
    shot.check("the next sprite", 44, 44, RED_PX);
}

/// The corners of a square are red, green, blue and see-through white. Between them, the colors blend.
#[test]
#[ignore] // requires GPU
fn vertices_have_colors_that_blend() {
    let mut game = game();
    game.stage.texture(NORMALS, [1, 1], &[FLAT], VALUES).unwrap();
    game.stage.material(1, NORMALS, 0, 1.0);
    let corners = [[0.8, 0.0, 0.0, 1.0], [0.0, 0.8, 0.0, 1.0], [0.0, 0.0, 0.8, 1.0], [1.0, 1.0, 1.0, 0.0f32]];
    // As pairs, the way they come from TypeScript, behind a vertex of another mesh
    let vertices: Vec<[f32; 2]> = std::iter::once([9.0, 9.0]).chain(corners.iter().flat_map(|c| [[c[0], c[1]], [c[2], c[3]]])).collect();
    let square = SpriteCommand {
        mesh: Some(MeshUse { id: QUAD, first_vertex: None, first_color: Some(1), triangles: 0 }),
        ..rect(WHOLE, [1.0; 4], 0, None)
    };
    let mut draw = |sprite: SpriteCommand| game.draw(&[Pass { vertices: vertices.clone(), ..world(vec![sprite], vec![]) }]);
    // Shares of the four corners: twice on the diagonal, which both triangles have, then near the second and the fourth
    let places: [(u32, u32, [f32; 4]); 4] = [
        (8, 8, [0.8672, 0.0, 0.1328, 0.0]), (32, 32, [0.4922, 0.0, 0.5078, 0.0]),
        (56, 4, [0.1172, 0.8125, 0.0703, 0.0]), (4, 56, [0.1172, 0.0, 0.0703, 0.8125]),
    ];
    // 0.8 on a screen is this much light, by the sRGB standard
    let light = |color: f32| if color == 0.8 { 0.6038 } else { color };
    for (name, sprite, red) in [
        ("plain", square.clone(), 1.0),
        ("half of the red light", SpriteCommand { tint_r: color_of(0.5), ..square.clone() }, 0.5),
        // It is see-through at a corner, so it has to be blended and is no cutout
        ("with a depth", SpriteCommand { depth: Some(5.0), ..square.clone() }, 1.0),
        ("with a material", SpriteCommand { material_id: 1, ..square.clone() }, 1.0),
    ] {
        let shot = draw(sprite);
        for (x, y, shares) in places {
            let mix = |channel: usize| -> f32 { (0..4).map(|i| shares[i] * light(corners[i][channel])).sum() };
            let [r, g, b] = [mix(0) * red, mix(1), mix(2)].map(|light| (light * mix(3) * 255.0).round() as u8);
            shot.check(name, x, y, [r, g, b, 255]);
        }
    }
    // A shader of the game gets them as the tint
    let shot = draw(SpriteCommand { shader_use: TINT_SHADER, ..square.clone() });
    let pixel = |x, y| shot.target.get_pixel(&shot.pixels, x, y);
    assert_ne!(pixel(4, 2), pixel(60, 8));
}

/// Only the first triangles are drawn, and only their vertices have to be there.
#[test]
#[ignore] // requires GPU
fn a_part_of_a_mesh_needs_only_its_own_vertices() {
    let mut game = game();
    let part = |triangles, first_vertex| {
        let red = SpriteCommand { texture_id: WHITE_TEX, tint_g: 0.0, tint_b: 0.0, ..strip_at(0.0, 0.0, None, None) };
        SpriteCommand { mesh: Some(MeshUse { id: STRIP, first_vertex, first_color: None, triangles }), ..red }
    };
    // Two of eight columns have six vertices and end 12 to the right
    let vertices = strip(8, [48.0, 24.0]).positions[..6].to_vec();
    let mut look = |sprite: SpriteCommand| game.draw(&[Pass { vertices: vertices.clone(), ..world(vec![sprite], vec![]) }]);
    let shot = look(part(4, Some(0)));
    shot.check("in the part", 10, 10, RED_PX);
    shot.check("after it", 14, 10, [0, 0, 0, 255]);
    look(part(4, None)).check("at rest", 14, 10, [0, 0, 0, 255]);
    for (name, triangles) in [("one column too many", 6), ("more than the mesh has", 17), ("far more", u32::MAX)] {
        look(part(triangles, Some(0))).check(name, 10, 10, [0, 0, 0, 255]);
    }
}

/// What 100 characters of 200 vertices take, at rest and moving, and 1,000 sprites next to them.
/// Bytes and counts hold everywhere. Times only print, with --nocapture. A software driver says nothing about real hardware.
#[test]
#[ignore] // requires GPU
fn a_moving_mesh_uploads_only_its_positions() {
    use std::time::Instant;
    let mut stage = Stage::new();
    let mesh = strip(99, [60.0, 20.0]);
    let count = mesh.positions.len() as u32;
    let bytes = (mesh.positions.len() * 16 + mesh.indices.len() * 2) as u64;
    assert_eq!((count, bytes), (200, 200 * 16 + 594 * 2));
    stage.sprites.create_mesh(&stage.gpu.device, STRIP, &mesh);
    let gpu = &stage.gpu;
    stage.sprites.prepare(&gpu.device, &gpu.queue, &gpu.create_camera(640.0, 480.0), &LightingState::default().to_uniform());
    let target = gpu.create_target(640, 480);
    let vertices: Vec<[f32; 2]> = (0..100).flat_map(|_| mesh.positions.clone()).collect();
    let place = |i: u32| rect([(i % 10) as f32 * 62.0, (i / 10) as f32 * 40.0, 1.0, 1.0], [1.0; 4], 0, None);
    let meshes = |moving: bool| -> Vec<SpriteCommand> {
        (0..100).map(|i| {
            as_mesh(STRIP, moving.then_some(i * count), SpriteCommand { texture_id: STONE, origin_x: 0.0, origin_y: 0.0, ..place(i) })
        }).collect()
    };
    let sprites: Vec<_> = (0..1000).map(|i| SpriteCommand { texture_id: STONE, w: 16.0, h: 16.0, ..place(i % 100) }).collect();
    let stats = |draws, vertex_bytes| SpriteStats { draws, pipelines: 1, bind_groups: 2 + draws, vertex_bytes };
    for (name, commands, want) in [
        ("1,000 sprites", sprites, stats(1, 0)),
        ("100 meshes at rest", meshes(false), stats(1, 0)),
        // 8 bytes for each vertex. Triangles and UVs stay where they are.
        ("100 moving meshes", meshes(true), stats(100, 100 * 200 * 8)),
    ] {
        let (mut record, mut total) = (Vec::new(), Vec::new());
        for _ in 0..120 {
            let mut commands = commands.clone();
            let start = Instant::now();
            sort_sprites(&mut commands);
            let mut encoder = gpu.device.create_command_encoder(&Default::default());
            let stats = stage.sprites.render(
                &gpu.device, &gpu.queue, &stage.textures, &stage.shaders, &commands, &vertices, false, &target.view,
                &mut encoder, Some(wgpu::Color::BLACK), None,
            );
            let commands = encoder.finish();
            record.push(start.elapsed());
            gpu.queue.submit([commands]);
            gpu.device.poll(wgpu::Maintain::Wait);
            total.push(start.elapsed());
            assert_eq!(stats, want, "{name}");
        }
        record.sort();
        total.sort();
        println!("{name}: {want:?}, median {:.2?} to record, {:.2?} until the GPU is done", record[60], total[60]);
    }
}

/// Write a picture into the folder that ARCANE_PICTURES names, for a person to look at.
fn save(name: &str, shot: &Shot) {
    let Some(folder) = std::env::var_os("ARCANE_PICTURES") else { return };
    let picture = image::RgbaImage::from_raw(64, 64, shot.pixels.clone()).unwrap();
    let large = image::imageops::resize(&picture, 512, 512, image::imageops::FilterType::Nearest);
    large.save(std::path::Path::new(&folder).join(format!("mesh-{name}.png"))).unwrap();
}
