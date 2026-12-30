// Geometry pipeline shader: triangles, lines and ellipses in one color, without textures.
//
// An ellipse is a rectangle whose corners know its radii. Where shapes are only ellipses, vs_round and fs_round work out
// how much of a pixel each covers. Among others, an ellipse is drawn with four samples per pixel as they are, so that a
// ring around it leaves no seam.
//
// Bind groups:
// @group(0) — Camera uniform (vertex), as in sprite.wgsl group 0. For vs_layer and fs_layer, the layer

struct CameraUniform {
    view_proj: mat4x4<f32>,
    /// Size of the surface in pixels.
    surface: vec2<f32>,
};

@group(0) @binding(0)
var<uniform> camera: CameraUniform;

const PI: f32 = 3.14159265;

struct VertexInput {
    /// A corner of a triangle, or the middle of an ellipse.
    @location(0) position: vec2<f32>,
    @location(1) color: vec4<f32>,
    /// From the middle of an ellipse to this corner of its rectangle. 0 for a triangle.
    @location(2) reach: vec2<f32>,
};

struct VertexOutput {
    @builtin(position) clip_position: vec4<f32>,
    @location(0) color: vec4<f32>,
    /// Where it is in an ellipse, whose edge is 1 from the middle. 0 everywhere in a triangle.
    @location(1) at: vec2<f32>,
    /// Half the angle of one of its sides, see fs_main.
    @location(2) @interpolate(flat) half_side: f32,
};

@vertex
fn vs_main(vertex: VertexInput) -> VertexOutput {
    var out: VertexOutput;
    out.clip_position = camera.view_proj * vec4<f32>(vertex.position + vertex.reach, 0.0, 1.0);
    out.color = vec4<f32>(to_linear(vertex.color.rgb), vertex.color.a);
    out.at = sign(vertex.reach);
    // As many sides as circleSegments() in ui/shapes.ts gives a ring
    let radius = max(abs(vertex.reach.x), abs(vertex.reach.y));
    out.half_side = PI / clamp(ceil(2.0 * PI * sqrt(radius)), 64.0, 1024.0);
    return out;
}

struct Sampled {
    @location(0) color: vec4<f32>,
    @builtin(sample_mask) samples: u32,
};

// Four samples per pixel, at the places that WebGPU gives them on every device. Rings are made of straight sides. An
// ellipse has the same ones here, so that a sample at the edge between them belongs to one of the two and never to both.
@fragment
fn fs_main(in: VertexOutput) -> Sampled {
    let right = dpdx(in.at);
    let down = dpdy(in.at);
    let x = in.at.x + right.x * vec4<f32>(-0.125, 0.375, -0.375, 0.125) + down.x * vec4<f32>(-0.375, -0.125, 0.125, 0.375);
    let y = in.at.y + right.y * vec4<f32>(-0.125, 0.375, -0.375, 0.125) + down.y * vec4<f32>(-0.375, -0.125, 0.125, 0.375);
    let near = cos(in.half_side);
    // The middle of the side that a sample looks at
    let middle = (floor(atan2(y, x) / (2.0 * in.half_side)) + 0.5) * 2.0 * in.half_side;
    let inside = (x * x + y * y < vec4<f32>(near * near)) | (x * cos(middle) + y * sin(middle) < vec4<f32>(near));
    return Sampled(in.color, dot(vec4<u32>(inside), vec4<u32>(1u, 2u, 4u, 8u)));
}

// The area of a mask. Nothing is shown, so only whether the pixel counts matters.
@fragment
fn fs_area(in: VertexOutput) -> @location(0) vec4<f32> {
    if in.color.a < 0.5 || dot(in.at, in.at) > 1.0 {
        discard;
    }
    return in.color;
}

struct RoundVertex {
    @builtin(position) clip_position: vec4<f32>,
    @location(0) @interpolate(flat) color: vec4<f32>,
    @location(1) @interpolate(flat) radii: vec2<f32>,
    /// Pixels from the middle.
    @location(2) at: vec2<f32>,
};

@vertex
fn vs_round(vertex: VertexInput) -> RoundVertex {
    let scale = vec2<f32>(camera.view_proj[0][0], -camera.view_proj[1][1]) * camera.surface * 0.5;
    let radii = abs(vertex.reach) * scale;
    // What is thinner than a pixel is a pixel wide and lighter, so that it does not flicker
    let shown = max(radii, vec2<f32>(0.5));
    let at = sign(vertex.reach) * (shown + 1.0);
    let middle = camera.view_proj * vec4<f32>(vertex.position, 0.0, 1.0);
    var out: RoundVertex;
    out.clip_position = vec4<f32>(middle.xy + at * vec2<f32>(2.0, -2.0) / camera.surface, middle.zw);
    out.color = vec4<f32>(to_linear(vertex.color.rgb), vertex.color.a * (radii.x / shown.x) * (radii.y / shown.y));
    out.radii = shown;
    out.at = at;
    return out;
}

// The pixel in four slices, across the way that the edge goes. In each, the ellipse covers what lies between two heights.
@fragment
fn fs_round(in: RoundVertex) -> @location(0) vec4<f32> {
    var at = abs(in.at);
    var radii = in.radii;
    let slope = at / (radii * radii);
    if slope.x > slope.y {
        at = at.yx;
        radii = radii.yx;
    }
    let x = at.x + vec4<f32>(-0.375, -0.125, 0.125, 0.375);
    let height = radii.y / radii.x * sqrt(max((radii.x - x) * (radii.x + x), vec4<f32>(0.0)));
    let covered = min(height, vec4<f32>(at.y + 0.5)) - max(-height, vec4<f32>(at.y - 0.5));
    return vec4<f32>(in.color.rgb, in.color.a * dot(max(covered, vec4<f32>(0.0)), vec4<f32>(0.25)));
}

// Shapes that were drawn with four samples per pixel, as their mean. Colors are multiplied by their alpha.
@group(0) @binding(0)
var layer: texture_2d<f32>;

// One triangle around the whole surface.
@vertex
fn vs_layer(@builtin(vertex_index) corner: u32) -> @builtin(position) vec4<f32> {
    return vec4<f32>(f32(corner & 1u) * 4.0 - 1.0, f32(corner & 2u) * 2.0 - 1.0, 0.0, 1.0);
}

@fragment
fn fs_layer(@builtin(position) at: vec4<f32>) -> @location(0) vec4<f32> {
    return textureLoad(layer, vec2<i32>(at.xy), 0);
}
