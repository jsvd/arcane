// A color of the API is what a color picker shows (sRGB). A shader works with amounts of light, and turns one into the
// other here, once. This comes before every shader that is given a color.
fn to_linear(color: vec3<f32>) -> vec3<f32> {
    return select(pow((color + 0.055) / 1.055, vec3<f32>(2.4)), color / 12.92, color <= vec3<f32>(0.04045));
}
