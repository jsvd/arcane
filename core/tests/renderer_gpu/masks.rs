//! Masks and depth, read back from the GPU. Expected colors come from a painter written here, which
//! looks at one pixel at a time and knows nothing of stencils, or are worked out by hand.

use super::*;
use arcane_core::renderer::postprocess::EffectType;
use arcane_core::renderer::{
    Area, Frame, Mask, PostProcessPipeline, RadiancePipeline, Renderer, RenderTargetStore, Request, SdfPipelineStore, TextureSource,
};

const GREEN: [f32; 4] = [0.0, 1.0, 0.0, 1.0];
/// Eight columns of 4 by 4 texels. The odd ones are holes.
const BARS: u32 = 60;

/// Everything that draws, kept from frame to frame like in a game.
pub(super) struct Game {
    pub stage: Stage,
    sdf: SdfPipelineStore,
    radiance: RadiancePipeline,
    effects: PostProcessPipeline,
    targets: RenderTargetStore,
    pub attachment: Attachment,
    pub depth_stencil: bool,
    /// Where the world is seen from.
    x: f32,
    pub zoom: f32,
    /// Pixels of the window for each of its units.
    pub density: f32,
}

impl Game {
    pub fn new() -> Self {
        let mut stage = Stage::new();
        assert!(stage.gpu.depth_stencil, "every WebGPU driver has the format");
        stage.texture(WHITE_TEX, [1, 1], &[[255; 4]], COLOR).unwrap();
        let bars: Vec<[u8; 4]> = (0..32).map(|x| if x / 4 % 2 == 0 { [255; 4] } else { [255, 255, 255, 0] }).collect();
        stage.texture(BARS, [32, 1], &bars, COLOR).unwrap();
        stage.shaders.create(
            &stage.gpu.device, TINT_SHADER, "tint",
            "@fragment fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> { return in.tint; }",
        );
        use_shaders(&stage.gpu, &mut stage.shaders, &[&[], &[]]);
        Self {
            sdf: stage.gpu.create_sdf_pipeline(),
            radiance: stage.gpu.create_radiance_pipeline(),
            effects: stage.gpu.create_postprocess(),
            targets: stage.gpu.create_render_target_store(),
            attachment: Attachment::default(),
            depth_stencil: true,
            x: 0.0,
            zoom: 1.0,
            density: 1.0,
            stage,
        }
    }

    /// Draw a frame in the order of `Renderer::render_frame`: render targets, GI, passes, effects.
    pub fn frame(&mut self, size: [u32; 2], passes: &[Pass], gi: Option<&RadianceState>) -> Shot {
        let mut passes = passes.to_vec();
        let Stage { gpu, sprites, textures, shaders } = &self.stage;
        let lighting = LightingState::default();
        let [width, height] = size.map(|n| n as f32 / self.density);
        let camera = Camera2D { x: self.x, zoom: self.zoom, ..gpu.create_camera(width, height) };
        let window = gpu.create_target(size[0], size[1]);
        let mut scene = Scene {
            device: &gpu.device, queue: &gpu.queue, textures, shaders, sprites,
            geometry: &mut gpu.create_geometry_batch(), sdf: &mut self.sdf, depth_stencil: self.depth_stencil,
        };
        let split = passes.partition_point(|pass| pass.target.is_some());
        let (target_passes, window_passes) = passes.split_at_mut(split);
        scene.render_targets(&mut self.targets, target_passes, &lighting.to_uniform());
        scene.prepare(&camera, size, &lighting.to_uniform());
        let mut encoder = gpu.device.create_command_encoder(&Default::default());
        if let Some(state) = gi {
            assert!(self.radiance.compute(&gpu.device, &gpu.queue, &mut encoder, state, &lighting, &camera));
        }
        let with_effects = self.effects.has_effects();
        let color = if with_effects { self.effects.sprite_target(&gpu.device, size) } else { &window.view };
        scene.render(
            window_passes, &mut encoder, Surface { color, size, attachment: &mut self.attachment },
            wgpu::Color::BLACK, gi.map(|_| &self.radiance),
        );
        if with_effects {
            self.effects.apply(&gpu.queue, size, &mut encoder, &window.view);
        }
        gpu.queue.submit([encoder.finish()]);
        Shot { pixels: window.read_pixels(gpu).unwrap(), target: window }
    }

    pub fn draw(&mut self, passes: &[Pass]) -> Shot {
        self.frame([64, 64], passes, None)
    }

    pub fn target(&mut self, id: u32, size: u32) {
        self.target_with(id, size, true);
    }

    pub fn target_with(&mut self, id: u32, size: u32, smooth: bool) {
        let Stage { gpu, sprites, textures, .. } = &mut self.stage;
        self.targets.create(&gpu.device, id, size, size, gpu.format);
        let view = self.targets.get_view(id).unwrap();
        textures.register_render_target(&gpu.device, &sprites.texture_bind_group_layout, id, view, size, size, smooth);
    }
}

/// A sprite in pixels. The camera is not zoomed, so world units are pixels too.
pub(super) fn rect(at: [f32; 4], color: [f32; 4], layer: i32, depth: impl Into<Option<f32>>) -> SpriteCommand {
    let [x, y, w, h] = at;
    let [tint_r, tint_g, tint_b, tint_a] = color;
    SpriteCommand { tint_r, tint_g, tint_b, tint_a, depth: depth.into(), ..make_sprite(WHITE_TEX, x, y, w, h, layer) }
}

fn within(mask: u32, sprite: SpriteCommand) -> SpriteCommand {
    SpriteCommand { mask, ..sprite }
}

pub(super) fn world(sprites: Vec<SpriteCommand>, masks: Vec<Mask>) -> Pass {
    Pass { masks, ..pass(false, sprites, vec![], vec![]) }
}

fn screen(sprites: Vec<SpriteCommand>, masks: Vec<Mask>) -> Pass {
    Pass { masks, ..pass(true, sprites, vec![], vec![]) }
}

pub(super) fn mask(around: u32, inverted: bool, areas: &[[f32; 4]]) -> Mask {
    let sprites = areas.iter().map(|area| rect(*area, RED, 0, None)).collect();
    Mask { within: around, inverted, world: Area { sprites, ..Area::default() }, screen: Area::default() }
}

// ── The scene of the issue ─────────────────────────────────────────────────

/// A red character behind a wall with holes, a yellow one in front of it, both behind glass on the
/// left, and a HUD. Opaque things are listed from far to near, or the other way round.
fn room(reversed: bool) -> Vec<Pass> {
    let floor = rect([0.0, 0.0, 64.0, 64.0], GREEN, -1, None);
    let character = rect([16.0, 8.0, 32.0, 32.0], RED, 0, 10.0);
    let wall = SpriteCommand { texture_id: BARS, ..rect([0.0, 0.0, 64.0, 32.0], GRAY, 0, 20.0) };
    let in_front = rect([20.0, 24.0, 8.0, 32.0], [1.0, 1.0, 0.0, 1.0], 0, 25.0);
    let glass = rect([0.0, 16.0, 32.0, 32.0], [0.0, 0.0, 1.0, 0.5], 0, 30.0);
    let mut opaque = vec![floor, character, wall, in_front];
    if reversed {
        opaque.reverse();
    }
    opaque.insert(2, glass);
    vec![world(opaque, vec![]), screen(vec![rect([0.0, 60.0, 64.0, 4.0], GRAY, -100, None)], vec![])]
}

#[test]
#[ignore] // requires GPU
fn a_character_is_seen_through_the_holes_of_a_wall_and_glass_whatever_is_drawn_first() {
    let mut game = Game::new();
    let shot = game.draw(&room(false));
    // Columns of the wall are 8 pixels wide. Those at 8, 24, 40 and 56 are holes.
    for (name, x, y, want) in [
        ("wall over the character", 34, 12, GRAY_PX), ("character in a hole", 44, 12, RED_PX),
        ("floor in a hole", 12, 12, [0, 255, 0, 255]), ("wall beside the character", 52, 12, GRAY_PX),
        ("character below the wall", 40, 36, RED_PX), ("floor", 60, 50, [0, 255, 0, 255]),
        // Half blue over what is there
        ("glass over the wall", 4, 20, [51, 51, 179, 255]), ("glass over a hole", 12, 20, [0, 128, 128, 255]),
        ("glass over the character in a hole", 28, 20, [128, 0, 128, 255]),
        ("glass over the one in front", 22, 28, [128, 128, 128, 255]),
        ("the one in front below the glass", 24, 52, [255, 255, 0, 255]),
        ("HUD", 24, 62, GRAY_PX),
    ] {
        shot.check(name, x, y, want);
    }
    assert!(shot.pixels == game.draw(&room(true)).pixels, "the order of submission shows");
    game.depth_stencil = false;
    assert!(shot.pixels == game.draw(&room(false)).pixels, "sorting looks different from the depth buffer");
}

#[test]
#[ignore] // requires GPU
fn nested_masks_limit_every_kind_of_draw() {
    // Mask 1 is the middle. Mask 2 leaves out the centre. Mask 3 is the left half, in 2.
    let masks = || vec![
        mask(0, false, &[[8.0, 8.0, 48.0, 48.0]]), mask(1, true, &[[24.0, 24.0, 16.0, 16.0]]),
        mask(2, false, &[[0.0, 0.0, 32.0, 64.0]]),
    ];
    let whole = [0.0, 0.0, 64.0, 64.0];
    let mut game = Game::new();
    game.stage.texture(GLOW, [1, 1], &[[0; 4]], COLOR).unwrap();
    game.stage.material(1, 0, GLOW, 1.0);
    let blue = |id| within(id, rect(whole, BLUE, 1, None));
    let shape = |id| GeoCommand::LineSeg {
        x1: 0.0, y1: 32.0, x2: 64.0, y2: 32.0, thickness: 64.0, r: 0.0, g: 0.0, b: 1.0, a: 1.0, layer: 1, mask: id,
    };
    let sdf = |id| SdfCommand { x: 32.0, y: 32.0, mask: id, ..sdf(BLUE, 1) };
    let draws: [(&str, &dyn Fn(u32) -> Pass); 6] = [
        ("sprite", &|id| world(vec![blue(id)], vec![])),
        ("material", &|id| world(vec![SpriteCommand { material_id: 1, ..blue(id) }], vec![])),
        ("custom shader", &|id| world(vec![SpriteCommand { shader_use: TINT_SHADER, ..blue(id) }], vec![])),
        ("depth", &|id| world(vec![SpriteCommand { depth: Some(3.0), ..blue(id) }], vec![])),
        ("shape", &|id| pass(false, vec![], vec![shape(id)], vec![])),
        ("SDF", &|id| pass(false, vec![], vec![], vec![sdf(id)])),
    ];
    // Left out, in the ring on the left, in the ring on the right, in the centre
    let points = [(4, 32), (16, 32), (48, 32), (32, 32)];
    for (name, draw) in draws {
        for (id, inside) in [(0, [true; 4]), (1, [false, true, true, true]), (2, [false, true, true, false]),
            (3, [false, true, false, false])] {
            let mut pass = draw(id);
            pass.sprites.push(rect(whole, GREEN, 0, None));
            pass.masks = masks();
            let shot = game.draw(&[pass]);
            for ((x, y), inside) in points.into_iter().zip(inside) {
                shot.check(&format!("{name} in mask {id}"), x, y, if inside { BLUE_PX } else { [0, 255, 0, 255] });
            }
        }
    }
}

/// What counts as covered: alpha of at least half, in either space, from sprites and shapes.
#[test]
#[ignore] // requires GPU
fn an_area_is_what_is_covered_by_half_or_more() {
    let mut game = Game::new();
    let mut area = mask(0, false, &[]);
    area.world.sprites = vec![
        SpriteCommand { texture_id: BARS, ..rect([0.0, 0.0, 64.0, 16.0], RED, 0, 1e9) },
        rect([0.0, 16.0, 16.0, 16.0], [1.0, 1.0, 1.0, 0.45], 0, None),
        rect([16.0, 16.0, 16.0, 16.0], [0.0, 0.0, 0.0, 0.55], 0, None),
        // Covering a pixel twice is the same as once
        rect([16.0, 16.0, 16.0, 16.0], BLUE, 5, None),
    ];
    let triangle = |x: f32, a| GeoCommand::Triangle {
        x1: x, y1: 0.0, x2: x + 16.0, y2: 0.0, x3: x + 16.0, y3: 64.0, r: 0.0, g: 0.0, b: 0.0, a, layer: 0, mask: 0,
    };
    let ellipse = GeoCommand::Ellipse { x: 40.0, y: 48.0, rx: 5.0, ry: 8.0, r: 0.0, g: 0.0, b: 0.0, a: 1.0, layer: 0, mask: 0 };
    area.world.shapes = vec![triangle(32.0, 0.45), ellipse];
    area.screen.shapes = vec![triangle(48.0, 0.55)];
    let blue = within(1, rect([0.0, 0.0, 64.0, 64.0], BLUE, 0, None));
    let points = [
        ("bar", 4, 8, true), ("hole", 12, 8, false), ("faint sprite", 8, 24, false), ("half sprite", 24, 24, true),
        ("faint shape", 46, 24, false), ("half shape on the screen", 62, 24, true), ("nothing", 8, 48, false),
        ("ellipse", 40, 48, true), ("beside the ellipse", 35, 41, false),
    ];
    let limited = |sprites| [world(sprites, vec![area.clone()])];
    let shot = game.draw(&limited(vec![blue.clone()]));
    for (name, x, y, inside) in points {
        shot.check(name, x, y, if inside { BLUE_PX } else { [0, 0, 0, 255] });
    }
    // The camera moves by one bar. That takes the area in the world along, and not the one on the screen.
    game.x = 8.0;
    let shot = game.draw(&limited(vec![SpriteCommand { w: 80.0, ..blue }]));
    for (name, x, y, inside) in points {
        // The one of 0.55 is now over the point of the faint one, and has left its own
        let same = name.ends_with("screen") || ["faint shape", "nothing", "beside the ellipse"].contains(&name);
        let inside = if same { inside } else { !inside };
        shot.check(&format!("{name}, camera moved"), x, y, if inside { BLUE_PX } else { [0, 0, 0, 255] });
    }
}

// ── Many scenes against a painter ──────────────────────────────────────────

struct Dice(u64);

impl Dice {
    fn roll(&mut self, sides: u32) -> u32 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (self.0 >> 33) as u32 % sides
    }

    fn area(&mut self) -> [f32; 4] {
        let mut side = || (self.roll(7) * 8) as f32;
        let (x, y) = (side(), side());
        [x, y, side() + 8.0, side() + 8.0]
    }

    fn shuffle<T>(&mut self, items: &mut [T]) {
        for i in (1..items.len()).rev() {
            items.swap(i, self.roll(i as u32 + 1) as usize);
        }
    }
}

fn covers(sprite: &SpriteCommand, x: f32, y: f32) -> bool {
    let u = (x - sprite.x) / sprite.w;
    (0.0..1.0).contains(&u) && (sprite.y..sprite.y + sprite.h).contains(&y)
        && (sprite.texture_id != BARS || (u * 8.0) as u32 % 2 == 0)
}

fn in_mask(masks: &[Mask], id: u32, x: f32, y: f32) -> bool {
    if id == 0 {
        return true;
    }
    let mask = &masks[id as usize - 1];
    mask.world.sprites.iter().any(|area| covers(area, x, y)) != mask.inverted && in_mask(masks, mask.within, x, y)
}

/// The light of a pass, one pixel at a time: everything that covers it, from far to near.
fn painted(pass: &Pass) -> Vec<[f32; 3]> {
    let mut order: Vec<&SpriteCommand> = pass.sprites.iter().collect();
    order.sort_by(|a, b| (a.layer, a.depth).partial_cmp(&(b.layer, b.depth)).unwrap()); // None is the least
    (0..64 * 64).map(|i| {
        let (x, y) = ((i % 64) as f32 + 0.5, (i / 64) as f32 + 0.5);
        order.iter().filter(|s| covers(s, x, y) && in_mask(&pass.masks, s.mask, x, y)).fold([0.0; 3], |under, s| {
            let light = [s.tint_r, s.tint_g, s.tint_b].map(|c| if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) });
            std::array::from_fn(|c| under[c] * (1.0 - s.tint_a) + light[c] * s.tint_a * 255.0)
        })
    }).collect()
}

#[test]
#[ignore] // requires GPU
fn random_scenes_look_as_if_painted_from_far_to_near() {
    let mut game = Game::new();
    let mut dice = Dice(26);
    let (mut masked, mut hidden) = (0, 0);
    for scene in 0..60 {
        let masks: Vec<Mask> = (0..dice.roll(6)).map(|earlier| {
            let areas: Vec<_> = (0..dice.roll(4)).map(|_| dice.area()).collect();
            mask(dice.roll(earlier + 1), dice.roll(3) == 0, &areas)
        }).collect();
        // Depths are distinct, so that there is one right answer
        let mut depths: Vec<i32> = (-20..20).collect();
        dice.shuffle(&mut depths);
        let mut sprites: Vec<_> = (0..30).map(|i| {
            let color = std::array::from_fn(|c| if c < 3 { color_of(dice.roll(6) as f32 / 5.0) } else { 1.0 });
            let layer = dice.roll(3) as i32;
            let mut sprite = rect(dice.area(), color, layer, depths[i] as f32 * 1.7);
            sprite.texture_id = [WHITE_TEX, STONE, BARS][dice.roll(3) as usize];
            sprite.tint_a = [1.0, 1.0, 0.5][dice.roll(3) as usize];
            sprite.mask = dice.roll(masks.len() as u32 + 1);
            sprite
        }).collect();
        // One without depth on each layer is behind the others
        sprites.extend((0..3).map(|layer| rect(dice.area(), GRAY, layer, None)));
        masked += sprites.iter().filter(|s| s.mask != 0).count();

        let pass = world(sprites, masks);
        let want = painted(&pass);
        let shot = game.draw(&[pass.clone()]);
        for (i, want) in want.iter().enumerate() {
            let got = &shot.pixels[i * 4..i * 4 + 3];
            assert!(
                got.iter().zip(want).all(|(got, want)| (f32::from(*got) - want).abs() <= 3.0),
                "scene {scene} at ({}, {}) is {got:?}, want {want:?}", i % 64, i / 64
            );
        }
        let mut shuffled = pass.clone();
        dice.shuffle(&mut shuffled.sprites);
        assert!(shot.pixels == game.draw(&[shuffled]).pixels, "scene {scene} depends on the order of submission");
        // Without the attachment, sorted sprites give the same bytes. Masks have no effect there.
        let mut open = pass.clone();
        open.sprites.iter_mut().for_each(|sprite| sprite.mask = 0);
        open.masks.clear();
        let with_buffer = game.draw(&[open.clone()]).pixels;
        game.depth_stencil = false;
        assert!(with_buffer == game.draw(&[open]).pixels, "scene {scene} is different without a depth buffer");
        assert!(with_buffer == game.draw(&[pass]).pixels, "scene {scene} without masks");
        game.depth_stencil = true;
        hidden += usize::from(with_buffer != shot.pixels);
    }
    assert!(masked > 500 && hidden > 40, "{masked} masked sprites, {hidden} scenes where masks matter");
}

/// Of equal depths the later one is in front, with and without the attachment.
#[test]
#[ignore] // requires GPU
fn the_later_of_equal_depths_is_in_front() {
    let mut game = Game::new();
    let all = [0.0, 0.0, 64.0, 64.0];
    let red = rect(all, RED, 0, 1.0);
    let blue = SpriteCommand { texture_id: STONE, ..rect(all, BLUE, 0, 1.0) };
    let faint = rect(all, [1.0, 1.0, 1.0, 0.5], 0, 1.0);
    for depth_stencil in [true, false] {
        game.depth_stencil = depth_stencil;
        for (sprites, want) in [
            ([&red, &blue, &faint], [128, 128, 255, 255]), ([&blue, &red, &faint], [255, 128, 128, 255]),
            ([&faint, &blue, &red], RED_PX), ([&red, &faint, &blue], BLUE_PX),
        ] {
            let shot = game.draw(&[world(sprites.map(Clone::clone).to_vec(), vec![])]);
            shot.check(&format!("depth buffer {depth_stencil}"), 32, 32, want);
        }
    }
}

/// Soft pixels are blended, over cutouts and other soft textures alike. That takes no word from the game.
#[test]
#[ignore] // requires GPU
fn a_texture_with_soft_edges_is_blended_in_the_order_of_depth() {
    const SOFT: u32 = 61;
    const HARD: u32 = 62;
    let mut game = Game::new();
    let white = |alpha: [u8; 4]| alpha.map(|a| [255, 255, 255, a]);
    game.stage.texture(SOFT, [4, 1], &white([255, 153, 51, 0]), COLOR).unwrap();
    game.stage.texture(HARD, [4, 1], &white([255, 0, 255, 0]), COLOR).unwrap();
    game.target(70, 64);
    let row = |texture_id, y: f32, color, depth: f32| SpriteCommand { texture_id, ..rect([0.0, y, 64.0, 16.0], color, 0, depth) };
    let half = |y: f32, color, depth: f32| rect([0.0, y, 64.0, 8.0], color, 0, depth);
    let pass = world(vec![
        row(SOFT, 0.0, RED, 5.0), half(0.0, BLUE, 1.0), half(8.0, GREEN, 9.0),
        // The nearer one is drawn first
        row(SOFT, 16.0, RED, 5.0), row(SOFT, 16.0, GREEN, 3.0),
        row(HARD, 32.0, RED, 5.0), half(32.0, BLUE, 1.0),
        // A render target can hold anything. This one is red with half of its light let through
        row(70, 48.0, [1.0; 4], 5.0), half(48.0, BLUE, 1.0),
    ], vec![]);
    let half_red = Pass { target: Some(70), ..world(vec![rect([0.0, 0.0, 64.0, 64.0], [1.0, 0.0, 0.0, 0.6], 0, None)], vec![]) };
    let shot = game.draw(&[half_red, pass]);
    for (name, y, want) in [
        // An alpha of 0.6 and of 0.2, from 0 to 255
        ("over a cutout", 4, [RED_PX, [153, 0, 102, 255], [51, 0, 204, 255], BLUE_PX]),
        ("behind a cutout", 12, [[0, 255, 0, 255]; 4]),
        // 0.6 of red over 0.6 of green over black, and the same with 0.2
        ("over another", 20, [RED_PX, [153, 61, 0, 255], [51, 41, 0, 255], [0, 0, 0, 255]]),
        ("holes", 36, [RED_PX, BLUE_PX, RED_PX, BLUE_PX]),
    ] {
        for (x, want) in [8, 24, 40, 56].into_iter().zip(want) {
            shot.check(&format!("{name} at {x}"), x, y, want);
        }
    }
    let [red, _, blue, _] = shot.target.get_pixel(&shot.pixels, 32, 52);
    assert!(red > 60 && blue > 60, "a render target hides what is behind it: {red} {blue}");
}

// ── Nothing leaks ──────────────────────────────────────────────────────────

/// Passes where every pixel says which mask and depth it saw: a hole in the world, one in the HUD, and
/// something in each that is far away.
fn busy(size: f32, shift: f32) -> Vec<Pass> {
    let whole = [0.0, 0.0, size, size];
    let hole = |x: f32, y: f32| [size * x, size * y, size * 0.25, size * 0.25];
    vec![
        world(
            vec![
                rect(whole, GRAY, 0, 1e6), within(1, rect(whole, GREEN, 1, -1e6)),
                within(2, rect(whole, BLUE, 1, 5.0)), rect(hole(0.6, 0.6), RED, 2, None),
            ],
            vec![mask(0, false, &[hole(shift, 0.0)]), mask(0, false, &[hole(shift, 0.5)])],
        ),
        screen(
            vec![within(1, rect(whole, [1.0; 4], -5, -1e9)), rect(hole(0.0, 0.8), [1.0, 1.0, 0.0, 1.0], -5, None)],
            vec![mask(0, false, &[hole(0.4, 0.25)])],
        ),
    ]
}

#[test]
#[ignore] // requires GPU
fn nothing_is_left_for_the_next_pass_or_frame() {
    let mut game = Game::new();
    let shot = game.draw(&busy(64.0, 0.0));
    for (name, x, y, want) in [
        ("first mask", 8, 8, [0, 255, 0, 255]), ("second mask", 8, 40, BLUE_PX), ("no mask", 44, 44, RED_PX),
        ("behind them", 30, 8, GRAY_PX), ("mask of the HUD", 32, 24, [255; 4]), ("HUD", 8, 60, [255, 255, 0, 255]),
    ] {
        shot.check(name, x, y, want);
    }
    // Another frame with other masks looks like the first one of a new game.
    let next = busy(64.0, 0.7);
    assert!(game.draw(&next).pixels == Game::new().draw(&next).pixels, "the last frame shows");
    // A mask whose area is empty, and an attachment that is not used for a frame
    let plain = world(vec![rect([0.0, 0.0, 64.0, 64.0], BLUE, 0, None)], vec![]);
    let empty = world(vec![within(1, rect([0.0, 0.0, 64.0, 64.0], RED, 0, 5.0))], vec![mask(0, false, &[])]);
    game.draw(std::slice::from_ref(&plain)).check("plain", 32, 32, BLUE_PX);
    game.draw(&[plain, empty]).check("empty mask", 32, 32, BLUE_PX);
}

#[test]
#[ignore] // requires GPU
fn nothing_leaks_between_targets_and_their_attachments_go_with_them() {
    let mut game = Game::new();
    let into = |id, passes: Vec<Pass>| passes.into_iter().map(move |pass| Pass { target: Some(id), ..pass });
    let show = |id, x, size: f32| SpriteCommand { texture_id: id, ..rect([x, 0.0, size, size], [1.0; 4], 0, None) };
    game.target(70, 32);
    game.target(71, 16);
    let mut passes: Vec<Pass> = into(70, busy(32.0, 0.0)).chain(into(71, busy(16.0, 0.0))).collect();
    passes.push(world(vec![show(70, 0.0, 32.0), show(71, 32.0, 16.0)], vec![]));
    let shot = game.draw(&passes);
    for (scale, x, id) in [(2, 0, 70), (4, 32, 71)] {
        for (px, py, want) in [(8, 8, [0, 255, 0, 255]), (8, 40, BLUE_PX), (44, 44, RED_PX), (30, 8, GRAY_PX),
            (32, 24, [255; 4])] {
            shot.check(&format!("target {id}"), x + px / scale, py / scale, want);
        }
        assert_eq!(game.targets.targets[&id].attachment.size(), Some([64 / scale; 2]));
    }
    assert_eq!(game.attachment.size(), None, "the window used neither masks nor depth");

    // A target that is made again under the same ID starts without one.
    game.targets.destroy(70);
    assert!(!game.targets.targets.contains_key(&70));
    game.target(70, 48);
    assert_eq!(game.targets.targets[&70].attachment.size(), None);
    let mut passes: Vec<Pass> = into(70, busy(48.0, 0.0)).collect();
    passes.push(world(vec![show(70, 0.0, 48.0)], vec![]));
    game.draw(&passes).check("remade target", 6, 6, [0, 255, 0, 255]);
}

/// A window that changes size, with GI over the world and an effect over everything.
#[test]
#[ignore] // requires GPU
fn masks_survive_a_resize_with_gi_and_post_processing() {
    let mut game = Game::new();
    // Rays cover 4 px at zoom 1, so red grows by a factor of 1.4
    let gi = red_gi();
    for effects in [false, true] {
        if effects {
            // Without strength, so that the picture stays
            game.effects.add(&game.stage.gpu.device, 1, EffectType::Vignette);
            game.effects.set_param(1, 0, 0.0, 0.8, 0.0, 0.0);
        }
        for size in [[64, 64], [128, 96], [32, 48], [64, 64]] {
            let shot = game.frame(size, &busy(64.0, 0.0), Some(&gi));
            assert_eq!(game.attachment.size(), Some(size));
            let name = |part| format!("{part}, effects {effects}, {size:?}");
            shot.check(&name("first mask"), 8, 8, [0, 255, 0, 255]);
            shot.check(&name("second mask"), 8, 40, BLUE_PX);
            shot.check(&name("lit world"), 24, 8, [143, 102, 102, 255]);
            if size[0] >= 64 {
                shot.check(&name("mask of the HUD"), 32, 24, [255; 4]);
            }
        }
    }
}

// ── Opting in changes nothing else ─────────────────────────────────────────

/// Sprites of every kind on top of each other: blend modes, shaders, materials, rotation, flips.
fn crowd(screen_space: bool) -> Pass {
    let sprites = (0..80u32).map(|i| {
        let at = [(i * 7 % 61) as f32 - 3.3, (i * 13 % 59) as f32 - 2.7, 9.7 + (i % 5) as f32, 11.3];
        let color = [0.2 + (i % 4) as f32 * 0.2, 0.9 - (i % 3) as f32 * 0.3, (i % 7) as f32 / 7.0, 0.35 + (i % 3) as f32 * 0.3];
        SpriteCommand {
            texture_id: [WHITE_TEX, BARS][(i % 2) as usize], rotation: i as f32 * 0.37, blend_mode: (i % 4) as u8,
            flip_x: i % 2 == 0, shader_use: if i % 5 == 0 { TINT_SHADER } else { 0 }, material_id: i % 3 % 2,
            ..rect(at, color, (i % 6) as i32, None)
        }
    });
    let shapes = (0..12u32).map(|i| {
        let x = i as f32 * 4.3;
        GeoCommand::Triangle {
            x1: x, y1: 50.0 - x, x2: x + 17.0, y2: 50.0, x3: x, y3: 63.0, r: 0.9, g: 0.1 * i as f32, b: 0.4, a: 0.6,
            layer: (i % 6) as i32, mask: 0,
        }
    });
    let circle = SdfCommand { x: 40.0, y: 20.0, sdf_expr: "length(p) - 9.0".into(), ..sdf([0.1, 0.8, 0.3, 0.5], 3) };
    pass(screen_space, sprites.collect(), shapes.collect(), if screen_space { vec![] } else { vec![circle] })
}

#[test]
#[ignore] // requires GPU
fn a_mask_or_a_depth_elsewhere_changes_no_pixel() {
    let mut game = Game::new();
    game.stage.texture(NORMALS, [1, 1], &[LEANS_RIGHT], VALUES).unwrap();
    game.stage.texture(GLOW, [1, 1], &[[0, 90, 0, 255]], COLOR).unwrap();
    game.stage.material(1, NORMALS, GLOW, 1.0);
    let outside = [-50.0, 0.0, 10.0, 10.0];
    for screen_space in [false, true] {
        for gi in [None, Some(red_gi())] {
            let plain = crowd(screen_space);
            let want = game.frame([64, 64], &[plain.clone()], gi.as_ref()).pixels;
            assert!(want.chunks(4).collect::<std::collections::HashSet<_>>().len() > 500, "the scene is too simple");
            let mut masked = plain.clone();
            masked.masks = vec![mask(0, false, &[[0.0, 0.0, 30.0, 30.0]])];
            masked.sprites.push(within(1, rect(outside, RED, 2, None)));
            let mut deep = plain;
            deep.sprites.push(rect(outside, RED, 2, 1.0));
            for (name, pass) in [("mask", masked), ("depth", deep)] {
                let got = game.frame([64, 64], &[pass], gi.as_ref()).pixels;
                assert!(want == got, "a {name}, screen space {screen_space}, GI {}", gi.is_some());
            }
        }
    }
}

/// A cutout is lit and glows like the same sprite without a depth.
#[test]
#[ignore] // requires GPU
fn cutouts_keep_light_and_material() {
    let mut game = Game::new();
    game.stage.texture(NORMALS, [1, 1], &[LEANS_RIGHT], VALUES).unwrap();
    game.stage.texture(GLOW, [2, 1], &[[0, 90, 0, 255], [80, 0, 0, 255]], COLOR).unwrap();
    game.stage.material(1, NORMALS, GLOW, 1.0);
    let lamp = lamp(50.0, 20.0, 80.0, 0.7);
    for material_id in [0, 1] {
        let plain = SpriteCommand { texture_id: BARS, material_id, ..rect(WHOLE, GRAY, 0, None) };
        let cutout = SpriteCommand { depth: Some(-7.5), ..plain.clone() };
        for gi in [None, Some(red_gi())] {
            let want = game.stage.draw(&[plain.clone()], &lamp, gi.as_ref()).pixels;
            let got = game.stage.draw(&[cutout.clone()], &lamp, gi.as_ref()).pixels;
            assert!(want.chunks(4).collect::<std::collections::HashSet<_>>().len() > 50);
            assert!(want == got, "material {material_id}, GI {}", gi.is_some());
        }
    }
}

// ── A device without the format ────────────────────────────────────────────

/// Counted by hand. Shapes that follow each other are drawn into a layer together, until a sprite or another mask
/// comes between. The layer is one render pass and one draw call, and to put it over the surface is another of each.
#[test]
#[ignore] // requires GPU
fn a_renderer_says_what_a_frame_took() {
    let mut renderer = Renderer::without_window(64, 64, 1.0).unwrap();
    let white = TextureSource::Pixels { width: 1, height: 1, rgba: vec![255; 4] };
    renderer.handle(Request::Texture { id: WHITE_TEX, source: white, sampling: COLOR, background: false });
    let mut cost = |passes: Vec<Pass>, enabled| {
        let mut frame = Frame { passes, radiance: RadianceState { enabled, ..Default::default() }, ..Default::default() };
        renderer.take_picture(&mut frame, Default::default()).unwrap();
        (renderer.cost.render_passes, renderer.cost.draws)
    };
    let shape = |layer, mask| GeoCommand::Triangle {
        x1: 0.0, y1: 8.0, x2: 64.0, y2: 8.0, x3: 0.0, y3: 16.0, r: 1.0, g: 1.0, b: 1.0, a: 1.0, layer, mask,
    };
    let area = |within| Mask {
        within, inverted: false, world: Area { shapes: vec![shape(0, 0)], ..Default::default() }, screen: Area::default(),
    };
    let plain = |layers: &[i32]| pass(false, vec![], layers.iter().map(|layer| shape(*layer, 0)).collect(), vec![]);
    let sprite = rect([0.0, 0.0, 8.0, 8.0], RED, 1, None);
    assert_eq!(cost(vec![], false), (1, 0), "the background");
    assert_eq!(cost(vec![plain(&[0, 1, 2]), pass(true, vec![], vec![shape(0, 0)], vec![])], false), (4, 4), "the world and the HUD");
    assert_eq!(cost(vec![Pass { sprites: vec![sprite], ..plain(&[0, 2]) }], false), (5, 5), "a sprite between two shapes");
    // Mask 1, 2, 1 and 3, which lies in 1. Each time, the areas of the mask are drawn before the layer goes over
    let masked = [(0, 1), (1, 2), (2, 1), (3, 3)].map(|(layer, mask)| shape(layer, mask)).to_vec();
    let masks = vec![area(0), area(0), area(1)];
    assert_eq!(cost(vec![Pass { masks, ..pass(false, vec![], masked, vec![]) }], false), (2 * 4, 2 * 4 + 3 + 2), "masks");
    assert_eq!(cost(vec![plain(&[0])], true), (3, 3), "GI is put over the world");
}

#[test]
#[ignore] // requires GPU
fn without_a_stencil_buffer_masked_draws_are_shown_whole() {
    let mut game = Game::new();
    game.depth_stencil = false;
    let shot = game.draw(&busy(64.0, 0.0));
    // The HUD has a white sprite over everything, which its mask would limit.
    shot.check("masked HUD", 50, 50, [255; 4]);
    let shot = game.draw(&busy(64.0, 0.0)[..1]);
    shot.check("the later mask is on top", 8, 8, BLUE_PX);
    shot.check("no mask", 44, 44, RED_PX);
    assert_eq!(game.attachment.size(), None);
}

// ── Cost ───────────────────────────────────────────────────────────────────

/// Memory and time for 1,000 sprites of 16 by 16 with eight textures, at 640 by 480.
/// Numbers only print, with --nocapture. A software driver says nothing about real hardware.
#[test]
#[ignore] // requires GPU
fn the_cost_of_masks_and_depth() {
    use std::time::Instant;
    let size = [640, 480];
    let mut game = Game::new();
    for id in 80..88 {
        game.stage.texture(id, [16, 16], &[[255; 4]; 256], COLOR).unwrap();
    }
    let sprites = |depth: bool, mask: &dyn Fn(u32) -> u32| -> Vec<SpriteCommand> {
        (0..1000u32).map(|i| {
            let at = [(i * 37 % 624) as f32, (i * 53 % 464) as f32, 16.0, 16.0];
            SpriteCommand { texture_id: 80 + i % 8, mask: mask(i), ..rect(at, [1.0; 4], 0, depth.then_some(at[1])) }
        }).collect()
    };
    let by_texture = |mut sprites: Vec<SpriteCommand>| {
        sprites.sort_by_key(|sprite| sprite.texture_id);
        sprites
    };
    let areas = |count: u32| (0..count).map(|i| mask(0, false, &[[80.0 * i as f32, 0.0, 80.0, 480.0]])).collect();
    for (name, depth_stencil, sprites, masks) in [
        ("layers only", true, by_texture(sprites(false, &|_| 0)), vec![]),
        ("layers only, eight textures in turn", true, sprites(false, &|_| 0), vec![]),
        ("depth", true, sprites(true, &|_| 0), vec![]),
        ("depth without the attachment", false, sprites(true, &|_| 0), vec![]),
        ("one mask", true, by_texture(sprites(false, &|_| 1)), areas(1)),
        ("eight masks", true, sprites(false, &|i| 1 + i % 8), areas(8)),
    ] {
        game.depth_stencil = depth_stencil;
        game.attachment = Attachment::default();
        let pass = world(sprites, masks);
        let mut times: Vec<_> = (0..60).map(|_| {
            let start = Instant::now();
            game.frame(size, std::slice::from_ref(&pass), None);
            start.elapsed()
        }).collect();
        times.sort();
        let attachment = game.attachment.size().map_or(0, |[w, h]| w * h * 4);
        println!("{name}: median {:.2?} with readback, attachment {} KB", times[30], attachment / 1024);
    }
}
