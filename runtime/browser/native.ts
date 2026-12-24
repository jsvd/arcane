// Written by scripts/generate-native.mjs from core/src/renderer. Do not edit it.

/** The built-in font as hexadecimal digits, 8 bytes for each glyph. */
export const glyphs = "000000000000000018181818180018006c6c6c00000000006c6cfe6cfe6c6c00183e603c067c180000c6cc183066c600386c3876dccc760018183000000000000c18303030180c0030180c0c0c18300000663cff3c6600000018187e1818000000000000001818300000007e000000000000000000181800060c183060c080007ccedef6e6c67c001838181818187e007cc6067cc0c0fe007cc6063c06c67c000c2c4c8cfe0c0c00fec0fc0606c67c007cc0c0fcc6c67c00fe060c18303030007cc6c67cc6c67c007cc6c67e06067c00001818001818000000181800181830000c18306030180c0000007e007e00000030180c060c1830007cc60c18180018007cc6dededcc07c00386cc6c6fec6c600fcc6c6fcc6c6fc007cc6c0c0c0c67c00f8ccc6c6c6ccf800fec0c0fcc0c0fe00fec0c0fcc0c0c0007cc6c0cec6c67e00c6c6c6fec6c6c6007e18181818187e0006060606c6c67c00c6ccd8f0d8ccc600c0c0c0c0c0c0fe00c6eefed6c6c6c600c6e6f6decec6c6007cc6c6c6c6c67c00fcc6c6fcc0c0c0007cc6c6c6d6cc7600fcc6c6fcd8ccc6007cc6c07c06c67c00fe18181818181800c6c6c6c6c6c67c00c6c6c6c66c381000c6c6c6d6feeec600c6c66c386cc6c600c6c66c3818181800fe060c183060fe003c30303030303c00c06030180c0602003c0c0c0c0c0c3c0010386cc600000000000000000000fe0018180c000000000000007c067ec67e00c0c0fcc6c6c6fc0000007cc6c0c67c0006067ec6c6c67e0000007cc6fec07c001c36307c3030300000007ec6c67e067cc0c0fcc6c6c6c6001800381818183c000600060606c6c67cc0c0ccd8f0d8cc003818181818183c000000ccfed6c6c6000000fcc6c6c6c60000007cc6c6c67c000000fcc6c6fcc0c000007ec6c67e06060000dce6c0c0c00000007ec07c06fc0030307c3030361c000000c6c6c6c67e000000c6c6c66c38000000c6c6d6fe6c000000c66c386cc6000000c6c6c67e067c0000fe0c3860fe000e18187018180e0018181800181818007018180e1818700076dc000000000000fefefefefefefe00";

export const shaders = {
  sprite: `// Sprite instanced quad shader with lighting support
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
    pos_radius: vec4<f32>,      // xy = position, z = radius, w = padding
    color_intensity: vec4<f32>, // rgb = color, a = intensity
};

struct LightingUniform {
    ambient: vec3<f32>,
    light_count: u32,
    lights: array<LightData, 8>,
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
    out.tint = instance.tint;
    out.world_position = world_xy;

    return out;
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

    // Accumulate lighting
    var light_color = lighting.ambient;

    for (var i = 0u; i < lighting.light_count; i = i + 1u) {
        let light = lighting.lights[i];
        let light_pos = light.pos_radius.xy;
        let radius = light.pos_radius.z;
        let color = light.color_intensity.rgb;
        let intensity = light.color_intensity.a;

        let dist = length(in.world_position - light_pos);
        let atten = smoothstep(radius, 0.0, dist) * intensity;
        light_color = light_color + color * atten;
    }

    // Clamp light contribution to [0, 1] per channel
    light_color = clamp(light_color, vec3<f32>(0.0), vec3<f32>(1.0));

    return vec4<f32>(tex_color.rgb * in.tint.rgb * light_color, tex_color.a * in.tint.a);
}
`,
  material: `// Sprites with a material. This is compiled together with sprite.wgsl, which declares the camera,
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

// Height of a point light above the sprites, as a part of its radius.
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
    out.tint = instance.tint;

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
    if n.z <= 0.0 {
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

fn shade_material(in: MaterialVertex) -> vec4<f32> {
    let tex_color = textureSample(t_diffuse, s_diffuse, in.tex_coords);
    let normal = decode_normal(textureSample(normal_map, s_diffuse, in.tex_coords).rgb);
    let emissive = textureSample(emissive_map, s_diffuse, in.tex_coords);
    let gi = textureSample(gi_light, gi_sampler, in.target_uv).rgb;

    let slope = normal.x * in.axes.xy + normal.y * in.axes.zw;
    var light_color = lighting.ambient;
    for (var i = 0u; i < lighting.light_count; i = i + 1u) {
        let light = lighting.lights[i];
        let radius = light.pos_radius.z;
        let to_light = light.pos_radius.xy - in.world_position;
        let atten = smoothstep(radius, 0.0, length(to_light)) * light.color_intensity.a;
        // Lambert, divided by what a flat surface gets. So 1 for a flat normal, as without a material.
        let facing = max(normal.z + dot(slope, to_light) / max(radius * LIGHT_HEIGHT, 0.001), 0.0);
        light_color = light_color + light.color_intensity.rgb * atten * facing;
    }
    light_color = clamp(light_color, vec3<f32>(0.0), vec3<f32>(1.0));

    // Emission is not lit. GI scales everything that is in the target by (1 + light), so take that out.
    let emission = emissive.rgb * emissive.a * material.emissive_intensity / (1.0 + gi);
    return vec4<f32>(tex_color.rgb * in.tint.rgb * light_color + emission, tex_color.a * in.tint.a);
}
`,
  geom: `// Geometry pipeline shader: colored triangles/lines without textures.
//
// Bind groups:
// @group(0) — Camera uniform (vertex), same layout as sprite.wgsl group 0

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
    out.color = vertex.color;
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
`,
  msdf: `// MSDF (Multi-channel Signed Distance Field) text fragment shader.
//
// This is a standalone fragment shader intended for use with the custom shader system
// (ShaderStore). The standard preamble (camera, texture, lighting, vertex shader) and
// ShaderParams uniform are prepended automatically by ShaderStore::create().
//
// The fragment shader computes median(R, G, B) from the MSDF atlas, then uses
// smoothstep for crisp anti-aliased edges at any scale.
//
// Uniform slots (shader_params.values[]):
//   [0]: [distance_range, font_size_px, screen_px_range, _pad]
//   [1]: outline [width, r, g, b]
//   [2]: outline [a, _, _, _]
//   [3]: shadow [offset_x, offset_y, softness, _]
//   [4]: shadow [r, g, b, a]
//
// Supports:
// - Resolution-independent text rendering
// - Configurable outline (width + color)
// - Configurable shadow (offset + color + softness)

/// Compute median of three values (the core MSDF operation).
fn median3(r: f32, g: f32, b: f32) -> f32 {
    return max(min(r, g), min(max(r, g), b));
}

/// Sample the MSDF atlas and return the screen-space distance.
fn msdf_sample_distance(uv: vec2<f32>, screen_px_range: f32) -> f32 {
    let msd = textureSample(t_diffuse, s_diffuse, uv);
    let sd = median3(msd.r, msd.g, msd.b);
    return (sd - 0.5) * screen_px_range;
}

@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
    let screen_px_range = shader_params.values[0].z;

    // --- Shadow pass ---
    let shadow_offset = shader_params.values[3].xy;
    let shadow_softness = shader_params.values[3].z;
    let shadow_color = shader_params.values[4];
    var shadow_alpha = 0.0;

    if (shadow_color.a > 0.0) {
        // Convert shadow offset from screen pixels to UV space.
        // shadow_offset is in screen pixels. To show shadow at +offset, we sample SDF at -offset.
        // scale = screen_px_range / (2 * distance_range)
        // 1 screen pixel = 1/scale atlas pixels = 2 * distance_range / screen_px_range atlas pixels
        // 1 atlas pixel = 1/tex_size in UV
        // So 1 screen pixel = 2 * distance_range / (screen_px_range * tex_size) in UV
        let distance_range = shader_params.values[0].x;
        let tex_size = vec2<f32>(textureDimensions(t_diffuse, 0));
        let screen_to_uv = 2.0 * distance_range / (screen_px_range * tex_size);
        let shadow_uv = in.tex_coords - shadow_offset * screen_to_uv;
        let shadow_dist = msdf_sample_distance(shadow_uv, screen_px_range);
        let softness_factor = max(shadow_softness, 1.0);
        shadow_alpha = smoothstep(-softness_factor, softness_factor, shadow_dist) * shadow_color.a;
    }

    // --- Outline pass ---
    let outline_width = shader_params.values[1].x;
    let outline_rgb = shader_params.values[1].yzw;
    let outline_a = shader_params.values[2].x;

    let dist = msdf_sample_distance(in.tex_coords, screen_px_range);

    // Compute adaptive AA width using screen-space derivative.
    // Never 0: far from an edge the distance is constant, and smoothstep of two equal edges can be anything.
    let aa_width = max(fwidth(dist) * 0.5, 0.0001);

    var outline_alpha = 0.0;
    if (outline_width > 0.0 && outline_a > 0.0) {
        // Outline extends outward from the glyph edge
        outline_alpha = smoothstep(-outline_width - aa_width, -outline_width + aa_width, dist) * outline_a;
    }

    // --- Fill pass with adaptive AA (fwidth-based) ---
    let fill_alpha = smoothstep(-aa_width, aa_width, dist);

    // Composite: shadow behind outline behind fill
    var color = vec4<f32>(0.0);

    // Shadow layer
    if (shadow_alpha > 0.0) {
        color = vec4<f32>(shadow_color.rgb, shadow_alpha);
    }

    // Outline layer (over shadow)
    if (outline_alpha > 0.0) {
        let oa = outline_alpha * (1.0 - fill_alpha); // Only show outline where fill isn't
        color = vec4<f32>(
            mix(color.rgb, outline_rgb, oa),
            max(color.a, oa),
        );
    }

    // Fill layer (over outline and shadow)
    let fill_color = in.tint;
    if (fill_alpha > 0.0) {
        let fa = fill_alpha * fill_color.a;
        color = vec4<f32>(
            mix(color.rgb, fill_color.rgb, fa),
            max(color.a, fa),
        );
    }

    // Apply lighting
    var light_color = lighting.ambient;
    for (var i = 0u; i < lighting.light_count; i = i + 1u) {
        let light = lighting.lights[i];
        let light_pos = light.pos_radius.xy;
        let radius = light.pos_radius.z;
        let lcolor = light.color_intensity.rgb;
        let intensity = light.color_intensity.a;

        let d = length(in.world_position - light_pos);
        let atten = smoothstep(radius, 0.0, d) * intensity;
        light_color = light_color + lcolor * atten;
    }
    light_color = clamp(light_color, vec3<f32>(0.0), vec3<f32>(1.0));

    return vec4<f32>(color.rgb * light_color, color.a);
}
`,
};

/** Post-processing effects with the parameters that they start with. */
export const effects = {
  bloom: {
    wgsl: `@group(0) @binding(0)
var t_input: texture_2d<f32>;

@group(0) @binding(1)
var s_input: sampler;

struct EffectParams {
    resolution: vec4<f32>,
    values: array<vec4<f32>, 4>,
};

@group(1) @binding(0)
var<uniform> params: EffectParams;

struct VertexOutput {
    @builtin(position) position: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) idx: u32) -> VertexOutput {
    // Fullscreen triangle: 3 vertices cover clip space [-1,1]
    var out: VertexOutput;
    let uv = vec2<f32>(f32((idx << 1u) & 2u), f32(idx & 2u));
    out.position = vec4<f32>(uv * 2.0 - 1.0, 0.0, 1.0);
    out.uv = vec2<f32>(uv.x, 1.0 - uv.y);
    return out;
}


@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
    let resolution = params.resolution.xy;
    let threshold = params.values[0].x;
    let intensity = params.values[0].y;
    let radius = params.values[0].z;

    let texel = 1.0 / resolution;
    let original = textureSample(t_input, s_input, in.uv);

    // 3x3 Gaussian-weighted bright-pass blur
    var bloom = vec3<f32>(0.0);

    let s00 = textureSample(t_input, s_input, in.uv + vec2<f32>(-1.0, -1.0) * texel * radius).rgb;
    let s10 = textureSample(t_input, s_input, in.uv + vec2<f32>( 0.0, -1.0) * texel * radius).rgb;
    let s20 = textureSample(t_input, s_input, in.uv + vec2<f32>( 1.0, -1.0) * texel * radius).rgb;
    let s01 = textureSample(t_input, s_input, in.uv + vec2<f32>(-1.0,  0.0) * texel * radius).rgb;
    let s11 = textureSample(t_input, s_input, in.uv).rgb;
    let s21 = textureSample(t_input, s_input, in.uv + vec2<f32>( 1.0,  0.0) * texel * radius).rgb;
    let s02 = textureSample(t_input, s_input, in.uv + vec2<f32>(-1.0,  1.0) * texel * radius).rgb;
    let s12 = textureSample(t_input, s_input, in.uv + vec2<f32>( 0.0,  1.0) * texel * radius).rgb;
    let s22 = textureSample(t_input, s_input, in.uv + vec2<f32>( 1.0,  1.0) * texel * radius).rgb;

    let lum = vec3<f32>(0.2126, 0.7152, 0.0722);
    bloom += max(dot(s00, lum) - threshold, 0.0) * s00 * 0.0625;
    bloom += max(dot(s10, lum) - threshold, 0.0) * s10 * 0.125;
    bloom += max(dot(s20, lum) - threshold, 0.0) * s20 * 0.0625;
    bloom += max(dot(s01, lum) - threshold, 0.0) * s01 * 0.125;
    bloom += max(dot(s11, lum) - threshold, 0.0) * s11 * 0.25;
    bloom += max(dot(s21, lum) - threshold, 0.0) * s21 * 0.125;
    bloom += max(dot(s02, lum) - threshold, 0.0) * s02 * 0.0625;
    bloom += max(dot(s12, lum) - threshold, 0.0) * s12 * 0.125;
    bloom += max(dot(s22, lum) - threshold, 0.0) * s22 * 0.0625;

    return vec4<f32>(original.rgb + bloom * intensity, original.a);
}
`,
    params: [0.7,0.5,3,0,0,0,0,0,0,0,0,0,0,0,0,0],
  },
  blur: {
    wgsl: `@group(0) @binding(0)
var t_input: texture_2d<f32>;

@group(0) @binding(1)
var s_input: sampler;

struct EffectParams {
    resolution: vec4<f32>,
    values: array<vec4<f32>, 4>,
};

@group(1) @binding(0)
var<uniform> params: EffectParams;

struct VertexOutput {
    @builtin(position) position: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) idx: u32) -> VertexOutput {
    // Fullscreen triangle: 3 vertices cover clip space [-1,1]
    var out: VertexOutput;
    let uv = vec2<f32>(f32((idx << 1u) & 2u), f32(idx & 2u));
    out.position = vec4<f32>(uv * 2.0 - 1.0, 0.0, 1.0);
    out.uv = vec2<f32>(uv.x, 1.0 - uv.y);
    return out;
}


@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
    let resolution = params.resolution.xy;
    let strength = params.values[0].x;

    let texel = 1.0 / resolution * strength;

    var color = vec4<f32>(0.0);
    color += textureSample(t_input, s_input, in.uv + vec2<f32>(-1.0, -1.0) * texel) * 0.0625;
    color += textureSample(t_input, s_input, in.uv + vec2<f32>( 0.0, -1.0) * texel) * 0.125;
    color += textureSample(t_input, s_input, in.uv + vec2<f32>( 1.0, -1.0) * texel) * 0.0625;
    color += textureSample(t_input, s_input, in.uv + vec2<f32>(-1.0,  0.0) * texel) * 0.125;
    color += textureSample(t_input, s_input, in.uv) * 0.25;
    color += textureSample(t_input, s_input, in.uv + vec2<f32>( 1.0,  0.0) * texel) * 0.125;
    color += textureSample(t_input, s_input, in.uv + vec2<f32>(-1.0,  1.0) * texel) * 0.0625;
    color += textureSample(t_input, s_input, in.uv + vec2<f32>( 0.0,  1.0) * texel) * 0.125;
    color += textureSample(t_input, s_input, in.uv + vec2<f32>( 1.0,  1.0) * texel) * 0.0625;

    return color;
}
`,
    params: [1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
  },
  vignette: {
    wgsl: `@group(0) @binding(0)
var t_input: texture_2d<f32>;

@group(0) @binding(1)
var s_input: sampler;

struct EffectParams {
    resolution: vec4<f32>,
    values: array<vec4<f32>, 4>,
};

@group(1) @binding(0)
var<uniform> params: EffectParams;

struct VertexOutput {
    @builtin(position) position: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) idx: u32) -> VertexOutput {
    // Fullscreen triangle: 3 vertices cover clip space [-1,1]
    var out: VertexOutput;
    let uv = vec2<f32>(f32((idx << 1u) & 2u), f32(idx & 2u));
    out.position = vec4<f32>(uv * 2.0 - 1.0, 0.0, 1.0);
    out.uv = vec2<f32>(uv.x, 1.0 - uv.y);
    return out;
}


@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
    let intensity = params.values[0].x;
    let radius = params.values[0].y;

    let original = textureSample(t_input, s_input, in.uv);

    let center = in.uv - vec2<f32>(0.5);
    let dist = length(center) * 1.414;
    let vignette = smoothstep(radius, radius - 0.3, dist);
    let factor = mix(1.0, vignette, intensity);

    return vec4<f32>(original.rgb * factor, original.a);
}
`,
    params: [0.5,0.8,0,0,0,0,0,0,0,0,0,0,0,0,0,0],
  },
  crt: {
    wgsl: `@group(0) @binding(0)
var t_input: texture_2d<f32>;

@group(0) @binding(1)
var s_input: sampler;

struct EffectParams {
    resolution: vec4<f32>,
    values: array<vec4<f32>, 4>,
};

@group(1) @binding(0)
var<uniform> params: EffectParams;

struct VertexOutput {
    @builtin(position) position: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) idx: u32) -> VertexOutput {
    // Fullscreen triangle: 3 vertices cover clip space [-1,1]
    var out: VertexOutput;
    let uv = vec2<f32>(f32((idx << 1u) & 2u), f32(idx & 2u));
    out.position = vec4<f32>(uv * 2.0 - 1.0, 0.0, 1.0);
    out.uv = vec2<f32>(uv.x, 1.0 - uv.y);
    return out;
}


@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
    let scanline_freq = params.values[0].x;
    let distortion = params.values[0].y;
    let brightness = params.values[0].z;

    // Barrel distortion
    let center = in.uv - vec2<f32>(0.5);
    let dist2 = dot(center, center);
    let distorted_uv = in.uv + center * dist2 * distortion;

    // Black outside screen bounds
    if distorted_uv.x < 0.0 || distorted_uv.x > 1.0 || distorted_uv.y < 0.0 || distorted_uv.y > 1.0 {
        return vec4<f32>(0.0, 0.0, 0.0, 1.0);
    }

    let original = textureSample(t_input, s_input, distorted_uv);

    // Scanlines
    let scanline = sin(distorted_uv.y * scanline_freq) * 0.5 + 0.5;
    let scanline_effect = mix(0.8, 1.0, scanline);

    // Chromatic aberration (subtle RGB offset at edges)
    let ca_offset = center * dist2 * 0.003;
    let r = textureSample(t_input, s_input, distorted_uv + ca_offset).r;
    let g = original.g;
    let b = textureSample(t_input, s_input, distorted_uv - ca_offset).b;

    return vec4<f32>(vec3<f32>(r, g, b) * scanline_effect * brightness, original.a);
}
`,
    params: [800,0.1,1.1,0,0,0,0,0,0,0,0,0,0,0,0,0],
  },
};
