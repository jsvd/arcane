//! Directional and spot lights, read back from the GPU. Expected colors are worked out by hand.

use super::*;
use arcane_core::renderer::{DirectionalLight, SpotLight};
use std::f32::consts::PI;

fn sun(angle: f32, intensity: f32) -> LightingState {
    let light = DirectionalLight { angle, r: 1.0, g: 1.0, b: 1.0, intensity };
    LightingState { directional_lights: vec![light], ..dark() }
}

/// White, 100 long, and fully bright up to 0.375 to each side.
fn spot(x: f32, y: f32, angle: f32) -> LightingState {
    let light = SpotLight { x, y, angle, spread: 0.5, range: 100.0, r: 1.0, g: 1.0, b: 1.0, intensity: 1.0 };
    LightingState { spot_lights: vec![light], ..dark() }
}

fn plain() -> SpriteCommand {
    make_sprite(STONE, 0.0, 0.0, 64.0, 64.0, 0)
}

impl Shot {
    #[track_caller]
    fn check_gray(&self, name: &str, [x, y]: [u32; 2], want: u8) {
        let got = self.target.get_pixel(&self.pixels, x, y);
        assert!(got[..3].iter().all(|c| c.abs_diff(want) <= TOLERANCE), "{name} at {x}, {y} is {got:?}, want {want}");
    }
}

#[test]
#[ignore] // requires GPU
fn a_directional_light_is_the_same_everywhere() {
    let stage = Stage::new();
    let light = LightingState { ambient: [0.2; 3], ..sun(1.0, 0.5) };
    let shot = stage.draw(&[plain()], &light, None);
    for at in [[1, 1], [32, 32], [62, 5]] {
        shot.check_gray("ambient 0.2 and light 0.5", at, 179);
    }
}

#[test]
#[ignore] // requires GPU
fn a_directional_light_shades_normals_from_one_side() {
    let mut stage = Stage::new();
    stage.texture(NORMALS, [1, 1], &[LEANS_RIGHT], VALUES).unwrap();
    stage.material(1, NORMALS, 0, 1.0);
    let wall = with_material(1, WHOLE);
    // The normal is 0.6 to the right and 0.8 to the viewer. The light comes in at 45 degrees
    for (name, angle, want) in [("to the right", 0.0, 26), ("down", PI / 2.0, 102), ("to the left", PI, 179)] {
        stage.draw(&[wall.clone()], &sun(angle, 0.5), None).check_gray(name, [20, 40], want);
    }
    // Turned by half, the wall leans to the left
    let turned = SpriteCommand { rotation: PI, ..wall };
    stage.draw(&[turned], &sun(0.0, 0.5), None).check_gray("on a turned wall", [20, 40], 179);
}

#[test]
#[ignore] // requires GPU
fn a_spot_light_shines_into_its_cone_only() {
    let mut stage = Stage::new();
    stage.material(1, 0, 0, 1.0);
    for (surface, sprite) in [("plain", plain()), ("a material", with_material(1, WHOLE))] {
        let shot = stage.draw(&[sprite.clone()], &spot(0.0, 32.0, 0.0), None);
        // Falloff over 100, and 0.42 from the middle it has faded to three quarters
        for (at, want) in [([32, 32], 192), ([32, 46], 136), ([32, 17], 136), ([32, 63], 0), ([32, 0], 0)] {
            shot.check_gray(surface, at, want);
        }
        let shot = stage.draw(&[sprite], &spot(32.0, 0.0, PI / 2.0), None);
        shot.check_gray("downwards", [32, 32], 192);
        shot.check_gray("downwards", [2, 2], 0);
    }
}

#[test]
#[ignore] // requires GPU
fn a_spot_light_shades_normals_like_a_point_light() {
    let mut stage = Stage::new();
    stage.texture(NORMALS, [1, 1], &[LEANS_RIGHT], VALUES).unwrap();
    stage.material(1, NORMALS, 0, 1.0);
    let shot = stage.draw(&[with_material(1, WHOLE)], &spot(64.0, 32.0, PI), None);
    shot.check_light("lit from the right", [0.6, 0.0, 0.8], [30, 32], &lamp(64.0, 32.0, 100.0, 1.0));
}

/// GI does not carry these lights on, and does not take them away.
#[test]
#[ignore] // requires GPU
fn lights_with_a_direction_look_the_same_with_global_illumination() {
    let stage = Stage::new();
    let gi = RadianceState { enabled: true, ..Default::default() };
    for light in [sun(0.0, 0.5), spot(0.0, 32.0, 0.0)] {
        let [without, with] = [None, Some(&gi)].map(|gi| stage.draw(&[plain()], &light, gi).pixels);
        assert!(without == with);
    }
}

#[test]
#[ignore] // requires GPU
fn custom_shaders_ask_for_the_light_at_a_place() {
    let mut stage = Stage::new();
    let source = "@fragment
        fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> { return vec4<f32>(light_at(in.world_position), 1.0); }";
    stage.shaders.create(&stage.gpu.device, 1, "lit", source);
    use_shaders(&stage.gpu, &mut stage.shaders, &[&[]]);
    let shot = stage.draw(&[SpriteCommand { shader_use: 1, ..plain() }], &spot(0.0, 32.0, 0.0), None);
    shot.check_gray("in the cone", [32, 32], 192);
    shot.check_gray("beside it", [32, 63], 0);
}

#[test]
#[ignore] // requires GPU
fn a_custom_shader_is_blended_as_its_sprite_says() {
    let mut stage = Stage::new();
    let source = "@fragment fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> { return vec4<f32>(0.25, 0.25, 0.25, 0.75); }";
    stage.shaders.create(&stage.gpu.device, 1, "quarter", source);
    use_shaders(&stage.gpu, &mut stage.shaders, &[&[]]);
    let half = LightingState { ambient: [0.5; 3], ..dark() };
    for (blend_mode, name, light) in [(0, "alpha", 0.3125), (1, "additive", 0.6875), (2, "multiply", 0.25), (3, "screen", 0.625)] {
        let shot = stage.draw(&[plain(), SpriteCommand { shader_use: 1, blend_mode, ..plain() }], &half, None);
        shot.check_gray(name, [32, 32], (light * 255.0) as u8);
    }
}

#[test]
#[ignore] // requires GPU
fn sixteen_lights_of_all_kinds_shine() {
    let stage = Stage::new();
    // A row of small lamps, 8 apart, and one light too many
    let mut light = LightingState { spot_lights: spot(0.0, 32.0, 0.0).spot_lights, ..sun(0.0, 0.2) };
    light.lights = (0..15).map(|i| lamp(4.0 + 8.0 * (i % 8) as f32, 4.0 + 50.0 * (i / 8) as f32, 4.0, 1.0).lights.remove(0)).collect();
    let shot = stage.draw(&[plain()], &light, None);
    for i in 0..15u32 {
        let at = [3 + 8 * (i % 8), 3 + 50 * (i / 8)];
        assert!(shot.target.get_pixel(&shot.pixels, at[0], at[1])[0] > 200, "lamp {i} is dark");
    }
    shot.check_gray("the spot light is left out", [32, 32], 51);
}
