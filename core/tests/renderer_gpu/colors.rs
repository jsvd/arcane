//! Every kind of draw takes what a color picker shows. The target holds light, which is worked out by hand:
//! ((c / 255 + 0.055) / 1.055) ^ 2.4 is 0.791 for 230, 0.102 for 90 and 0.021 for 40.

use super::masks::rect;
use super::*;

const COLOR_PICKED: [f32; 4] = [230.0 / 255.0, 90.0 / 255.0, 40.0 / 255.0, 1.0];
const ITS_LIGHT: [u8; 4] = [202, 26, 5, 255];

#[test]
#[ignore] // requires GPU
fn every_kind_of_draw_shows_the_same_color() {
    let whole = [0.0, 0.0, 64.0, 64.0];
    let sprite = |shader_id| SpriteCommand { shader_id, ..quad(false, whole, COLOR_PICKED, 0) };
    let line = GeoCommand::LineSeg {
        x1: CAMERA[0], y1: CAMERA[1] + 4.0, x2: CAMERA[0] + 32.0, y2: CAMERA[1] + 4.0, thickness: 6.0,
        r: COLOR_PICKED[0], g: COLOR_PICKED[1], b: COLOR_PICKED[2], a: 1.0, layer: 0, mask: 0,
    };
    let fill = |fill| pass(false, vec![], vec![], vec![SdfCommand { fill, ..sdf(COLOR_PICKED, 0) }]);
    let [r, g, b, _] = COLOR_PICKED;
    let zero = [0.0; 3];
    for (name, pass) in [
        ("sprite", pass(false, vec![sprite(0)], vec![], vec![])),
        ("text", pass(false, vec![sprite(MSDF_SHADER)], vec![], vec![])),
        ("in.tint of a custom shader", pass(false, vec![sprite(TINT_SHADER)], vec![], vec![])),
        ("triangle", pass(false, vec![], vec![geo(false, whole, COLOR_PICKED, 0)], vec![])),
        ("line", pass(false, vec![], vec![line], vec![])),
        ("solid", fill(SdfFill::Solid { color: COLOR_PICKED })),
        ("outline", fill(SdfFill::Outline { color: COLOR_PICKED, thickness: 1000.0 })),
        ("fill with an outline", fill(SdfFill::SolidWithOutline { fill: COLOR_PICKED, outline: BLUE, thickness: 1.0 })),
        ("outline of a fill", fill(SdfFill::SolidWithOutline { fill: BLUE, outline: COLOR_PICKED, thickness: 1000.0 })),
        ("gradient", fill(SdfFill::Gradient { from: COLOR_PICKED, to: COLOR_PICKED, angle: 1.0, scale: 1.0 })),
        ("glow", fill(SdfFill::Glow { color: COLOR_PICKED, intensity: 1.0 })),
        ("cosine palette", fill(SdfFill::CosinePalette { a: [r, g, b], b: zero, c: zero, d: zero })),
    ] {
        shoot(vec![pass], &LightingState::default(), None).check(name, 40, 8, ITS_LIGHT);
    }

    let mut stage = Stage::new();
    stage.material(1, 0, 0, 0.0);
    let with_material = SpriteCommand { texture_id: STONE, material_id: 1, ..rect(WHOLE, COLOR_PICKED, 0, None) };
    stage.draw(&[with_material], &LightingState::default(), None).check("material", 40, 8, ITS_LIGHT);
}

/// Halfway between two colors is the color with half the numbers. Half of 230 is 115, which is 0.171 of the light.
#[test]
#[ignore] // requires GPU
fn a_gradient_goes_through_colors_and_not_through_light() {
    let black = [0.0, 0.0, 0.0, 1.0];
    let fill = SdfFill::Gradient { from: black, to: COLOR_PICKED, angle: 0.0, scale: 0.0 };
    let shot = shoot(vec![pass(false, vec![], vec![], vec![SdfCommand { fill, ..sdf(black, 0) }])], &LightingState::default(), None);
    shot.check("halfway", 40, 8, [44, 7, 2, 255]);
}

/// Letters, their outline and their shadow in one color, on that color, are that color everywhere.
#[test]
#[ignore] // requires GPU
fn text_has_no_seam_between_letter_and_outline() {
    const EDGE: u32 = 63;
    let mut stage = Stage::new();
    // The distance to the edge of a letter grows by one pixel for each pixel to the right, and is 0 in the middle
    let distances: Vec<[u8; 4]> = (0..64).map(|x| [x * 4, x * 4, x * 4, 255]).collect();
    stage.texture(EDGE, [64, 1], &distances, Sampling { smooth: true, srgb: false }).unwrap();
    let [r, g, b, a] = COLOR_PICKED;
    let look = |stage: &mut Stage, outline: f32, shadow: f32, tint| {
        let gpu = &stage.gpu;
        stage.shaders.create(&gpu.device, MSDF_SHADER, "msdf", arcane_core::renderer::msdf::MSDF_FRAGMENT_SOURCE);
        stage.shaders.set_param(MSDF_SHADER, 0, 4.0, 8.0, 64.0, 0.0);
        stage.shaders.set_param(MSDF_SHADER, 1, outline, r, g, b);
        stage.shaders.set_param(MSDF_SHADER, 2, a, 0.0, 0.0, 0.0);
        stage.shaders.set_param(MSDF_SHADER, 3, 0.0, 0.0, 4.0, 0.0);
        stage.shaders.set_param(MSDF_SHADER, 4, r, g, b, shadow);
        stage.shaders.flush(&gpu.queue, 0.0, 0.0, [64.0, 64.0], [0.0, 0.0]);
        SpriteCommand { texture_id: EDGE, shader_id: MSDF_SHADER, ..rect(WHOLE, tint, 0, None) }
    };
    let behind = SpriteCommand { texture_id: STONE, ..rect(WHOLE, COLOR_PICKED, 0, None) };
    for (outline, shadow) in [(0.0, 0.0), (8.0, 0.0), (8.0, 1.0), (8.0, 0.5)] {
        let letter = look(&mut stage, outline, shadow, COLOR_PICKED);
        let shot = stage.draw(&[behind.clone(), letter], &LightingState::default(), None);
        for x in 0..64 {
            shot.check(&format!("outline {outline}, shadow {shadow}, at {x}"), x, 32, ITS_LIGHT);
        }
    }
    // A letter that fades does not show its outline through itself. The target is black
    let faded = look(&mut stage, 8.0, 0.0, [r, g, b, 0.5]);
    let shot = stage.draw(&[faded], &LightingState::default(), None);
    shot.check("in a faded letter", 60, 32, [101, 13, 3, 255]);
    shot.check("in its outline", 28, 32, ITS_LIGHT);
    shot.check("beside both", 10, 32, [0, 0, 0, 255]);
}
