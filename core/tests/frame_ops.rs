//! What crosses the host boundary in a frame: from the game's drawing functions in TypeScript,
//! through runtime/host/native.ts and the ops, into the values that the renderer takes.

#![cfg(feature = "renderer")]

use std::cell::RefCell;
use std::path::{Path, PathBuf};
use std::rc::Rc;

use arcane_core::audio::{AudioBus, AudioCommand};
use arcane_core::renderer::{
    GeoCommand, Material, MeshData, MeshUse, Request, Sampling, SdfFill, ShaderUse, SpaceBox, SpaceLight, SpaceLighting, SpritePlace, TextureSource, LOOK_FLOATS, STEP_FLOATS,
};
use arcane_core::scripting::frame_ops::{Gamepad, Mouse, Touch, Viewport};
use arcane_core::scripting::render_ops::RenderBridgeState;
use arcane_core::scripting::ArcaneRuntime;

fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures").join(name)
}

fn start(bridge: &Rc<RefCell<RenderBridgeState>>) -> ArcaneRuntime {
    start_file(bridge, "one-frame.ts")
}

fn start_file(bridge: &Rc<RefCell<RenderBridgeState>>, name: &str) -> ArcaneRuntime {
    let mut runtime = ArcaneRuntime::new_with_render_bridge(bridge.clone());
    let tokio = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
    tokio.block_on(runtime.execute_file(&fixture(name))).unwrap();
    runtime
}

#[test]
fn a_frame_reaches_the_renderer_whole_and_in_order() {
    let bridge = Rc::new(RefCell::new(RenderBridgeState::new(PathBuf::from("/game"))));
    let mut runtime = start(&bridge);
    runtime.execute_script_string("<frame>", "globalThis.__frameCallback()").unwrap();
    let b = bridge.borrow();
    let frame = &b.frame;

    assert_eq!((frame.camera_x, frame.camera_y, frame.camera_zoom), (10.0, 20.0, 2.0));
    assert_eq!(frame.clear_color, [0.25, 0.5, 0.75, 1.0]);
    assert_eq!(frame.lighting.ambient, [0.5, 0.25, 0.125]);
    let p = &frame.lighting.lights[0];
    assert_eq!([p.x, p.y, p.radius, p.r, p.g, p.b, p.intensity], [1.0, 2.0, 3.0, 0.5, 0.25, 1.0, 4.0]);
    let space_box = |bottom, top| SpaceBox { low: [1.0, 2.0, bottom], high: [3.0, 4.0, top] };
    assert_eq!(frame.lighting.space, Some(SpaceLighting {
        rays: true, view: [64.0, 32.0, 16.0], ambient: [0.5, 0.25, 0.125], boxes: vec![space_box(5.0, 6.0)],
        lights: vec![SpaceLight { at: [1.0, 2.0, 3.0], radius: 100.0, color: [0.5, 0.25, 1.0], intensity: 4.0 }],
    }));
    let mist = frame.passes.iter().find_map(|pass| pass.mist.as_ref()).unwrap();
    assert_eq!((mist.layer, mist.fresh, mist.cells, mist.walls.len()), (9, true, [6, 3], 18));
    assert_eq!((mist.view, mist.ambient, mist.look.len(), mist.look[7]), ([64.0, 32.0, 16.0], [0.5, 0.25, 0.125], LOOK_FLOATS, 0.5));
    let [step] = &mist.steps[..] else { panic!("{} steps", mist.steps.len()) };
    assert_eq!((step.len(), step[8].to_bits(), &step[12..18]), (STEP_FLOATS, 1, &[5.0, 6.0, 0.0, 0.0, 7.0, 1.0][..]));
    let gi = &frame.radiance;
    assert_eq!((gi.enabled, gi.gi_intensity), (true, 1.0));
    assert_eq!((gi.probe_spacing, gi.interval, gi.cascade_count), (Some(16.0), Some(4.0), Some(4)));
    let d = &frame.lighting.directional_lights[0];
    assert_eq!([d.angle, d.r, d.g, d.b, d.intensity], [1.5, 0.5, 1.0, 1.0, 1.0]);
    let s = &frame.lighting.spot_lights[0];
    assert_eq!([s.x, s.y, s.angle, s.spread, s.range], [1.0, 2.0, 3.0, 4.0, 5.0]);
    assert_eq!([s.r, s.g, s.b, s.intensity], [1.0, 0.5, 1.0, 6.0]);
    let e = &gi.emissives[0];
    assert_eq!([e.x, e.y, e.width, e.height, e.r, e.g, e.b, e.intensity], [1.0, 2.0, 3.0, 4.0, 1.0, 1.0, 0.5, 7.0]);
    let o = &gi.occluders[0];
    assert_eq!([o.x, o.y, o.width, o.height], [5.0, 6.0, 7.0, 8.0]);
    let mut values = [[0.0; 4]; 14];
    values[3] = [1.0, 2.0, 3.0, 4.0];
    assert_eq!(frame.shader_uses, [ShaderUse { shader: 1, values }]);
    assert_eq!(frame.effect_params, [(1, 1, [0.5, 0.0, 0.0, 0.0])]);

    // The color is texture 1, the image 2 and the target 3.
    let [target, world, screen] = &frame.passes[..] else { panic!("{:?}", frame.passes) };
    assert_eq!((target.target, target.screen_space), (Some(3), false));
    assert_eq!((target.sprites[0].texture_id, target.sprites[0].w), (1, 32.0));
    assert_eq!((world.target, world.screen_space), (None, false));
    let [sprite, with_material, masked] = &world.sprites[..] else { panic!() };
    assert_eq!([sprite.x, sprite.y, sprite.w, sprite.h], [5.0, 6.0, 7.0, 8.0]);
    assert_eq!((sprite.texture_id, sprite.shader_use, sprite.blend_mode, sprite.flip_y), (2, 1, 1, false));
    assert_eq!((sprite.material_id, with_material.material_id, with_material.flip_x), (0, 1, true));
    assert_eq!((sprite.repeat, with_material.repeat, with_material.uv_w, with_material.uv_h), (false, true, 2.0, 1.0));
    // The place is that of the right sprite, also behind a mask
    assert_eq!([sprite.place, with_material.place, masked.place], [
        None, Some(SpritePlace { shows: space_box(7.0, 8.0), upright: false }),
        Some(SpritePlace { shows: space_box(9.0, 10.0), upright: true }),
    ]);
    let line = GeoCommand::LineSeg {
        x1: 1.0, y1: 2.0, x2: 3.0, y2: 4.0, thickness: 5.0, r: 0.0, g: 1.0, b: 0.0, a: 1.0, layer: 6, mask: 0,
    };
    let [first_shape, masked_line] = &world.shapes[..] else { panic!() };
    assert_eq!(*first_shape, line);
    assert_eq!((masked_line.layer(), masked_line.mask()), (7, 2));
    assert!(matches!(world.sdf[0].fill, SdfFill::Glow { color: [0.0, 0.0, 1.0, 1.0], intensity: 2.0 }));
    assert_eq!((world.sdf[0].x, world.sdf[0].y, world.sdf[0].layer, world.sdf[0].mask), (1.0, 2.0, 9, 2));

    // Masks count from 1. The second lies within the first.
    assert_eq!((sprite.mask, sprite.depth), (0, None));
    assert_eq!((masked.mask, masked.depth, masked.w), (2, Some(1.5), 2.0));
    let [outer, inner] = &world.masks[..] else { panic!("{:?}", world.masks) };
    assert_eq!((outer.within, outer.inverted, inner.within, inner.inverted), (0, false, 1, true));
    assert_eq!((outer.world.sprites[0].w, outer.world.shapes.len(), outer.screen.sprites.len()), (9.0, 0, 0));
    assert_eq!((inner.screen.shapes.len(), inner.world.sprites.len(), inner.world.shapes.len()), (1, 0, 0));
    assert!(target.masks.is_empty() && screen.masks.is_empty());
    assert_eq!((screen.target, screen.screen_space), (None, true));
    assert_eq!((screen.sprites[0].layer, screen.sprites[0].flip_y), (-5, true));

    // Requests, in the order in which the game made them.
    const COLORS: Sampling = Sampling { smooth: false, srgb: true, red: false };
    const VALUES: Sampling = Sampling { smooth: false, srgb: false, red: false };
    let [color, image, target, shader, effect, normal, emissive, material, smooth] = &b.requests[..] else { panic!("{:?}", b.requests) };
    assert!(matches!(color, Request::Texture { id: 1, sampling: COLORS, source: TextureSource::Pixels { rgba, .. }, background: false }
        if *rgba == [255, 0, 0, 128]));
    assert!(matches!(image, Request::Texture { id: 2, sampling: COLORS, source: TextureSource::File(path), background: false }
        if Path::new(path) == Path::new("/game/hero.png")));
    assert!(matches!(target, Request::Target { id: 3, width: 32, height: 16, smooth: true }));
    assert!(matches!(shader, Request::Shader { id: 1, source, .. } if source == "source"));
    assert!(matches!(effect, Request::Effect { id: 1, name } if name == "crt"));
    assert!(matches!(normal, Request::Texture { id: 4, sampling: VALUES, source: TextureSource::File(path), background: false }
        if Path::new(path) == Path::new("/game/hero-normal.png")));
    assert!(matches!(emissive, Request::Texture { id: 5, sampling: COLORS, source: TextureSource::Pixels { rgba, .. }, background: false }
        if *rgba == [1, 2, 3, 4]));
    assert!(matches!(material, Request::Material { id: 1, material: Material { normal: 4, emissive: 5, emissive_intensity: 0.5 } }));
    // The same image again, with other filtering. Its colors are still colors.
    assert!(matches!(smooth, Request::Texture { id: 6, sampling: Sampling { smooth: true, srgb: true, red: false }, source: TextureSource::File(path), background: false }
        if Path::new(path) == Path::new("/game/hero.png")), "{smooth:?}");
    // The sound file is missing, so only the command to play it is left.
    assert!(matches!(&b.audio[..], [AudioCommand::PlaySound { sound_id: 1, bus: AudioBus::Music, pan: -1.0, .. }]));
}

#[test]
fn a_mesh_is_loaded_once_and_only_its_vertices_come_with_each_frame() {
    let bridge = Rc::new(RefCell::new(RenderBridgeState::new(PathBuf::from("/game"))));
    let mut runtime = start_file(&bridge, "one-mesh.ts");
    for frame in 0..2 {
        bridge.borrow_mut().frame = Default::default();
        runtime.execute_script_string("<frame>", "globalThis.__frameCallback()").unwrap();
        let b = bridge.borrow();
        let [pass] = &b.frame.passes[..] else { panic!("{:?}", b.frame.passes) };
        let [still, first, sprite, second, masked] = &pass.sprites[..] else { panic!("{:?}", pass.sprites) };
        let mesh = |first_vertex| Some(MeshUse { id: 1, first_vertex, first_color: None, triangles: 0 });
        assert_eq!([still.mesh, first.mesh, sprite.mesh, second.mesh], [mesh(None), mesh(Some(0)), None, mesh(Some(3))]);
        // Mirrored by a negative width, around the origin of the mesh
        assert_eq!([still.x, still.y, still.w, still.h, still.rotation], [5.0, 6.0, -2.0, 2.0, 0.5]);
        assert_eq!([still.origin_x, still.origin_y, still.uv_x, still.uv_y, still.uv_w, still.uv_h], [0.0, 0.0, 0.0, 0.0, 1.0, 1.0]);
        assert_eq!((still.layer, still.depth, still.flip_x, still.material_id), (3, Some(1.5), false, 0));
        // Those in the mask come after the two in the pass
        assert_eq!((masked.mesh, masked.mask), (mesh(Some(6)), 1));
        let at = |x| [[x, 1.0], [x, 2.0], [x, 3.0]];
        assert_eq!(pass.vertices, [at(1.0), at(2.0), at(5.0)].concat());
        // The area has a list of its own
        let area = &pass.masks[0].screen;
        assert_eq!([area.sprites[0].mesh, area.sprites[1].mesh], [mesh(Some(0)), mesh(Some(3))]);
        assert_eq!(area.vertices, [at(3.0), at(4.0)].concat());

        let [Request::Texture { .. }, Request::Mesh { id: 1, mesh }] = &b.requests[..] else { panic!("frame {frame}: {:?}", b.requests) };
        assert_eq!(*mesh, MeshData {
            positions: vec![[0.0, 0.0], [10.0, 0.0], [0.0, 20.0]],
            uvs: vec![[0.0, 0.0], [1.0, 0.0], [0.0, 0.5]],
            indices: vec![0, 1, 2],
        });
    }
}

#[test]
fn the_game_reads_the_input_of_its_frame() {
    let bridge = Rc::new(RefCell::new(RenderBridgeState::new(PathBuf::from("/game"))));
    let mut runtime = start(&bridge);
    {
        let input = &mut bridge.borrow_mut().input;
        input.dt = 0.25;
        input.viewport = Viewport { width: 1000.0, height: 700.0, scale: 2.0 };
        input.keys_down = vec!["Shift".into(), "a".into()];
        input.keys_pressed = vec!["a".into()];
        input.typed_text = "é".into();
        input.mouse = Mouse { x: 1.5, y: 2.5, down: vec![0, 2], pressed: vec![2] };
        input.gamepad = Gamepad {
            count: 1,
            name: "Pad".into(),
            down: vec!["A".into()],
            pressed: vec![],
            axes: [("LeftStickX".to_string(), -0.5)].into(),
        };
        input.touches = vec![Touch { id: 1, x: 3.0, y: 4.0 }];
        input.touch_device = true;
        input.sounds_ended = vec![7.0];
    }
    runtime.execute_script_string("<frame>", "globalThis.__frameCallback()").unwrap();
    // The keys and shapes of FrameInput in runtime/host/types.ts
    assert_eq!(
        runtime.eval_to_string("seen").unwrap(),
        concat!(
            r#"[{"dt":0.25,"viewport":{"width":1000,"height":700,"scale":2},"keysDown":["Shift","a"],"#,
            r#""keysPressed":["a"],"typedText":"é","mouse":{"x":1.5,"y":2.5,"down":[0,2],"pressed":[2]},"#,
            r#""gamepad":{"count":1,"name":"Pad","down":["A"],"pressed":[],"axes":{"LeftStickX":-0.5}},"#,
            r#""touches":[{"id":1,"x":3,"y":4}],"touchDevice":true,"leaving":false,"fullscreen":false,"soundsEnded":[7]},true]"#,
        )
    );
}

#[test]
fn a_sound_from_numbers_can_be_decoded_and_is_apart_from_files() {
    let bridge = Rc::new(RefCell::new(RenderBridgeState::new(PathBuf::from("/game"))));
    let mut runtime = start_file(&bridge, "made-sound.ts");
    runtime.execute_script_string("<frame>", "globalThis.__frameCallback()").unwrap();
    let b = bridge.borrow();
    // The file does not exist, so nothing is loaded for the second sound
    let [AudioCommand::LoadSound { id: 1, data }, AudioCommand::PlaySound { sound_id: 1, .. }, AudioCommand::PlaySound { sound_id: 2, .. }] = &b.audio[..]
        else { panic!("{} commands", b.audio.len()) };
    use rodio::Source;
    let sound = rodio::Decoder::new(std::io::Cursor::new(data.clone())).unwrap();
    assert_eq!((sound.channels(), sound.sample_rate()), (2, 8000));
    // Left and right take turns. 32767 is 1
    assert_eq!(sound.collect::<Vec<i16>>(), [0, 32767, 16384, 0, -32767, 0]);
}
