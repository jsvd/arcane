// Sprite instanced quad shader with lighting support
//
// Bind groups:
// @group(0) — Camera uniform (vertex)
// @group(1) — Texture + sampler (fragment)
// @group(2) — Lighting uniform (fragment)

struct CameraUniform {
    view_proj: mat4x4<f32>,
};

@group(0) @binding(0)
var<uniform> camera: CameraUniform;

@group(1) @binding(0)
var t_diffuse: texture_2d<f32>;

@group(1) @binding(1)
var s_diffuse: sampler;

struct LightData {
    pos_radius: vec4<f32>,      // xy = position, z = radius, w = 1 for a directional light, which has neither
    color_intensity: vec4<f32>, // rgb = color, a = intensity
    cone: vec4<f32>,            // xy = direction, z and w = cosines of the angles where it ends and where it begins to fade
};

struct LightingUniform {
    ambient: vec3<f32>,
    light_count: u32,
    lights: array<LightData, 16>,
};

@group(2) @binding(0)
var<uniform> lighting: LightingUniform;

struct VertexInput {
    @location(0) position: vec2<f32>,
    @location(1) uv: vec2<f32>,
};

struct InstanceInput {
    @location(2) world_pos: vec2<f32>,
    @location(3) size: vec2<f32>,
    @location(4) uv_offset: vec2<f32>,
    @location(5) uv_size: vec2<f32>,
    @location(6) tint: vec4<f32>,
    @location(7) rotation_origin: vec4<f32>,
};

struct VertexOutput {
    @builtin(position) clip_position: vec4<f32>,
    @location(0) tex_coords: vec2<f32>,
    @location(1) tint: vec4<f32>,
    @location(2) world_position: vec2<f32>,
};

@vertex
fn vs_main(vertex: VertexInput, instance: InstanceInput) -> VertexOutput {
    return place_vertex(vertex, instance);
}

// A mesh with a color for each vertex.
@vertex
fn vs_colored(vertex: VertexInput, instance: InstanceInput, @location(8) color: vec4<f32>) -> VertexOutput {
    var out = place_vertex(vertex, instance);
    out.tint = out.tint * vec4<f32>(to_linear(color.rgb), color.a);
    return out;
}

fn place_vertex(vertex: VertexInput, instance: InstanceInput) -> VertexOutput {
    var out: VertexOutput;

    let rotation = instance.rotation_origin.x;
    let origin = vec2<f32>(instance.rotation_origin.y, instance.rotation_origin.z);

    // Scale unit quad by sprite size
    var pos = vertex.position * instance.size;

    // Rotate around origin point
    let pivot = origin * instance.size;
    pos = pos - pivot;

    let cos_r = cos(rotation);
    let sin_r = sin(rotation);
    let rotated = vec2<f32>(
        pos.x * cos_r - pos.y * sin_r,
        pos.x * sin_r + pos.y * cos_r,
    );

    pos = rotated + pivot;

    // Translate to world position
    let world_xy = pos + instance.world_pos;

    // Only sprites with a depth have a last value other than 0. The camera keeps z as it is.
    let world = vec4<f32>(world_xy.x, world_xy.y, instance.rotation_origin.w, 1.0);
    out.clip_position = camera.view_proj * world;
    out.tex_coords = instance.uv_offset + vertex.uv * instance.uv_size;
    out.tint = vec4<f32>(to_linear(instance.tint.rgb), instance.tint.a);
    out.world_position = world_xy;

    return out;
}

/// How bright a light is at a place, whatever its color.
fn light_strength(light: LightData, position: vec2<f32>) -> f32 {
    if light.pos_radius.w == 1.0 {
        return light.color_intensity.a;
    }
    let way = position - light.pos_radius.xy;
    let dist = length(way);
    let ahead = dot(way, light.cone.xy) / max(dist, 0.001);
    return smoothstep(light.pos_radius.z, 0.0, dist) * smoothstep(light.cone.z, light.cone.w, ahead) * light.color_intensity.a;
}

/// Ambient light and all lights together at a place, from 0 to 1 per channel. Custom shaders can call it too.
fn light_at(position: vec2<f32>) -> vec3<f32> {
    var light_color = lighting.ambient;
    for (var i = 0u; i < lighting.light_count; i = i + 1u) {
        light_color = light_color + lighting.lights[i].color_intensity.rgb * light_strength(lighting.lights[i], position);
    }
    return clamp(light_color, vec3<f32>(0.0), vec3<f32>(1.0));
}

@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
    return shade_sprite(in);
}

// A pixel is either opaque or not there, which is what a depth buffer and a mask can hold.
@fragment
fn fs_cutout(in: VertexOutput) -> @location(0) vec4<f32> {
    let color = shade_sprite(in);
    if color.a < 0.5 {
        discard;
    }
    return vec4<f32>(color.rgb, 1.0);
}

fn shade_sprite(in: VertexOutput) -> vec4<f32> {
    let tex_color = textureSample(t_diffuse, s_diffuse, in.tex_coords);
    return vec4<f32>(tex_color.rgb * in.tint.rgb * light_at(in.world_position), tex_color.a * in.tint.a);
}
