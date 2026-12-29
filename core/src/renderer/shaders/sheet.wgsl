// The colors of a frame sheet, for the shader of the engine and for those of games. ShaderStore puts it before every
// custom shader. A page of `arcane frames` has one byte for each pixel: the number of a color. Rows 0 to 2 hold the red,
// green and blue of the 256 colors, times their alpha, and row 3 the alpha.
fn sheet_byte(x: i32, y: i32) -> f32 { return textureLoad(t_diffuse, vec2<i32>(x, y), 0).r; }
fn sheet_pixel(at: vec2<i32>) -> vec4<f32> {
    let number = i32(round(sheet_byte(at.x, at.y) * 255.0));
    return vec4<f32>(
        to_linear(vec3<f32>(sheet_byte(number, 0), sheet_byte(number, 1), sheet_byte(number, 2))), sheet_byte(number, 3),
    );
}
// Numbers cannot be blended, so the colors around a place are.
fn sheet_blended(place: vec2<f32>) -> vec4<f32> {
    let p = place - 0.5;
    let part = fract(p);
    let at = vec2<i32>(floor(p));
    let above = mix(sheet_pixel(at), sheet_pixel(at + vec2<i32>(1, 0)), part.x);
    let below = mix(sheet_pixel(at + vec2<i32>(0, 1)), sheet_pixel(at + vec2<i32>(1, 1)), part.x);
    return mix(above, below, part.y);
}
// The color of the figure at `in.tex_coords`, as light, and its alpha. Without the tint.
fn sheet_color(tex_coords: vec2<f32>) -> vec4<f32> {
    let place = tex_coords * vec2<f32>(textureDimensions(t_diffuse));
    // How many pixels of the page one of the screen covers. Look at that many places, in both directions
    let covers = max(length(dpdx(place)), length(dpdy(place)));
    let count = clamp(i32(ceil(covers - 0.1)), 1, 4);
    let right = dpdx(place) / f32(count);
    let down = dpdy(place) / f32(count);
    let middle = f32(count - 1) * 0.5;
    var color = vec4<f32>(0.0);
    for (var row = 0; row < count; row++) {
        for (var column = 0; column < count; column++) {
            let away = right * (f32(column) - middle) + down * (f32(row) - middle);
            // Two pixels around each strip are those of its neighbours. Further out lies something else
            color += sheet_blended(place + clamp(away, vec2<f32>(-1.4), vec2<f32>(1.4)));
        }
    }
    color /= f32(count * count);
    return vec4<f32>(color.rgb / max(color.a, 0.001), color.a);
}
