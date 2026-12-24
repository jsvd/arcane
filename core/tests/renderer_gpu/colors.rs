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
