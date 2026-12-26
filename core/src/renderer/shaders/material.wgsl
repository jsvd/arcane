// Sprites with a material. This is compiled together with sprite.wgsl, which declares the camera,
// the color texture, the lights and the vertex inputs. Sprites without a material never use it.
//
// Bind groups 0 and 1 are those of sprite.wgsl, and so is @group(2) @binding(0).

// Light that global illumination is about to multiply the whole target by. Black without GI.
@group(2) @binding(1)
var gi_light: texture_2d<f32>;

@group(2) @binding(2)
var gi_sampler: sampler;

struct Material {
    emissive_intensity: f32,
};

// Both channels share the sampler and the UVs of the color texture.
@group(3) @binding(0)
var normal_map: texture_2d<f32>;

@group(3) @binding(1)
var emissive_map: texture_2d<f32>;

@group(3) @binding(2)
var<uniform> material: Material;

// Height of a point or spot light above the sprites, as a part of its radius.
const LIGHT_HEIGHT: f32 = 0.5;

struct MaterialVertex {
    @builtin(position) clip_position: vec4<f32>,
    @location(0) tex_coords: vec2<f32>,
    @location(1) tint: vec4<f32>,
    @location(2) world_position: vec2<f32>,
    // World directions of the texture's right (xy) and up (zw)
    @location(3) @interpolate(flat) axes: vec4<f32>,
    @location(4) target_uv: vec2<f32>,
};

@vertex
fn vs_material(vertex: VertexInput, instance: InstanceInput) -> MaterialVertex {
    return material_vertex(vertex, instance);
}

// See vs_colored in sprite.wgsl
@vertex
fn vs_material_colored(vertex: VertexInput, instance: InstanceInput, @location(8) color: vec4<f32>) -> MaterialVertex {
    var out = material_vertex(vertex, instance);
    out.tint = out.tint * vec4<f32>(to_linear(color.rgb), color.a);
    return out;
}

fn material_vertex(vertex: VertexInput, instance: InstanceInput) -> MaterialVertex {
    var out: MaterialVertex;

    // Same placement as vs_main in sprite.wgsl
    let pivot = instance.rotation_origin.yz * instance.size;
    let pos = vertex.position * instance.size - pivot;
    let cos_r = cos(instance.rotation_origin.x);
    let sin_r = sin(instance.rotation_origin.x);
    let rotated = vec2<f32>(pos.x * cos_r - pos.y * sin_r, pos.x * sin_r + pos.y * cos_r);
    out.world_position = rotated + pivot + instance.world_pos;
    out.clip_position = camera.view_proj * vec4<f32>(out.world_position, instance.rotation_origin.w, 1.0);
    out.tex_coords = instance.uv_offset + vertex.uv * instance.uv_size;
    out.tint = vec4<f32>(to_linear(instance.tint.rgb), instance.tint.a);

    // A flip arrives as a negative UV size
    let mirror = select(vec2<f32>(1.0), vec2<f32>(-1.0), instance.uv_size * instance.size < vec2<f32>(0.0));
    out.axes = vec4<f32>(mirror.x * vec2<f32>(cos_r, sin_r), mirror.y * vec2<f32>(sin_r, -cos_r));
    out.target_uv = out.clip_position.xy * vec2<f32>(0.5, -0.5) + 0.5;
    return out;
}

// A texel as a unit vector: right, up, towards the viewer. 128 is zero, so (128, 128, 255) is exactly
// flat. A texel that does not face the viewer is not a normal, such as black padding. It counts as flat.
fn decode_normal(texel: vec3<f32>) -> vec3<f32> {
    let n = (texel * 255.0 - 128.0) / 127.0;
    // Half of the smallest step, because Apple's chips do not get exactly zero for 128
    if n.z < 0.5 / 127.0 {
        return vec3<f32>(0.0, 0.0, 1.0);
    }
    return normalize(n);
}

@fragment
fn fs_material(in: MaterialVertex) -> @location(0) vec4<f32> {
    return shade_material(in);
}

// See fs_cutout in sprite.wgsl
@fragment
fn fs_material_cutout(in: MaterialVertex) -> @location(0) vec4<f32> {
    let color = shade_material(in);
    if color.a < 0.5 {
        discard;
    }
    return vec4<f32>(color.rgb, 1.0);
}

// A mesh turns differently in every triangle, so the directions of the texture come from the picture itself.
@fragment
fn fs_material_mesh(in: MaterialVertex) -> @location(0) vec4<f32> {
    return shade_material(with_mesh_axes(in));
}

@fragment
fn fs_material_mesh_cutout(in: MaterialVertex) -> @location(0) vec4<f32> {
    let color = shade_material(with_mesh_axes(in));
    if color.a < 0.5 {
        discard;
    }
    return vec4<f32>(color.rgb, 1.0);
}

fn with_mesh_axes(in: MaterialVertex) -> MaterialVertex {
    let place_x = dpdx(in.world_position);
    let place_y = dpdy(in.world_position);
    let uv_x = dpdx(in.tex_coords);
    let uv_y = dpdy(in.tex_coords);
    // How the place changes with u and with v, times the determinant
    let right = place_x * uv_y.y - place_y * uv_x.y;
    let down = place_y * uv_x.x - place_x * uv_y.x;
    let side = sign(uv_x.x * uv_y.y - uv_y.x * uv_x.y);
    var out = in;
    out.axes = vec4<f32>(side * right / max(length(right), 1e-20), -side * down / max(length(down), 1e-20));
    return out;
}

// Way from a place to a light, for each unit that the light is higher. A directional light comes in at 45 degrees.
fn sideways(light: LightData, position: vec2<f32>) -> vec2<f32> {
    if light.pos_radius.w == 1.0 {
        return -light.cone.xy;
    }
    return (light.pos_radius.xy - position) / max(light.pos_radius.z * LIGHT_HEIGHT, 0.001);
}

fn shade_material(in: MaterialVertex) -> vec4<f32> {
    let normal = decode_normal(textureSample(normal_map, s_diffuse, in.tex_coords).rgb);
    let slope = normal.x * in.axes.xy + normal.y * in.axes.zw;
    var light_color = lighting.ambient;
    for (var i = 0u; i < lighting.light_count; i = i + 1u) {
        let light = lighting.lights[i];
        // Lambert, divided by what a flat surface gets. So 1 for a flat normal, as without a material.
        let facing = max(normal.z + dot(slope, sideways(light, in.world_position)), 0.0);
        light_color = light_color + light.color_intensity.rgb * light_strength(light, in.world_position) * facing;
    }
    return material_color(in, light_color);
}

// The picture in a light, with what it gives off itself.
fn material_color(in: MaterialVertex, light: vec3<f32>) -> vec4<f32> {
    let tex_color = textureSample(t_diffuse, s_diffuse, in.tex_coords);
    let emissive = textureSample(emissive_map, s_diffuse, in.tex_coords);
    let gi = textureSample(gi_light, gi_sampler, in.target_uv).rgb;
    let light_color = clamp(light, vec3<f32>(0.0), vec3<f32>(1.0));

    // Emission is not lit. GI scales everything that is in the target by (1 + light), so take that out.
    let emission = emissive.rgb * emissive.a * material.emissive_intensity / (1.0 + gi);
    return vec4<f32>(tex_color.rgb * in.tint.rgb * light_color + emission, tex_color.a * in.tint.a);
}
