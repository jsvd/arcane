// Chance for custom shaders: two numbers from 0 up to 1 that belong to a cell. ShaderStore puts it before every custom
// shader. It reckons in whole numbers, because sin() of a large number is another on each graphics card. PCG2D, from
// "Hash Functions for GPU Rendering" by Mark Jarzynski and Marc Olano, JCGT 9 (3), 2020.
fn random_at(cell: vec2<f32>) -> vec2<f32> {
    var v = vec2<u32>(vec2<i32>(floor(cell))) * 1664525u + 1013904223u;
    v.x += v.y * 1664525u;
    v.y += v.x * 1664525u;
    v ^= v >> vec2<u32>(16u);
    v.x += v.y * 1664525u;
    v.y += v.x * 1664525u;
    v ^= v >> vec2<u32>(16u);
    // 24 bits are what an f32 holds exactly, and so it never becomes 1
    return vec2<f32>(v >> vec2<u32>(8u)) / 16777216.0;
}
