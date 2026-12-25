// Geometry pipeline shader: colored triangles/lines without textures.
//
// Bind groups:
// @group(0) — Camera uniform (vertex), same layout as sprite.wgsl group 0. For vs_layer and fs_layer, the layer

struct CameraUniform {
    view_proj: mat4x4<f32>,
};

@group(0) @binding(0)
var<uniform> camera: CameraUniform;

struct VertexInput {
    @location(0) position: vec2<f32>,
    @location(1) color: vec4<f32>,
};

struct VertexOutput {
    @builtin(position) clip_position: vec4<f32>,
    @location(0) color: vec4<f32>,
};

@vertex
fn vs_main(vertex: VertexInput) -> VertexOutput {
    var out: VertexOutput;
    let world = vec4<f32>(vertex.position.x, vertex.position.y, 0.0, 1.0);
    out.clip_position = camera.view_proj * world;
    out.color = vec4<f32>(to_linear(vertex.color.rgb), vertex.color.a);
    return out;
}

@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
    return in.color;
}

// The area of a mask. Nothing is shown, so only whether the pixel counts matters.
@fragment
fn fs_area(in: VertexOutput) -> @location(0) vec4<f32> {
    if in.color.a < 0.5 {
        discard;
    }
    return in.color;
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
