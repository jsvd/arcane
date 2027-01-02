// Written by scripts/generate-native.mjs from core/src/renderer. Do not edit it.

/** The built-in font as hexadecimal digits, 8 bytes for each glyph. */
export const glyphs = "000000000000000018181818180018006c6c6c00000000006c6cfe6cfe6c6c00183e603c067c180000c6cc183066c600386c3876dccc760018183000000000000c18303030180c0030180c0c0c18300000663cff3c6600000018187e1818000000000000001818300000007e000000000000000000181800060c183060c080007ccedef6e6c67c001838181818187e007cc6067cc0c0fe007cc6063c06c67c000c2c4c8cfe0c0c00fec0fc0606c67c007cc0c0fcc6c67c00fe060c18303030007cc6c67cc6c67c007cc6c67e06067c00001818001818000000181800181830000c18306030180c0000007e007e00000030180c060c1830007cc60c18180018007cc6dededcc07c00386cc6c6fec6c600fcc6c6fcc6c6fc007cc6c0c0c0c67c00f8ccc6c6c6ccf800fec0c0fcc0c0fe00fec0c0fcc0c0c0007cc6c0cec6c67e00c6c6c6fec6c6c6007e18181818187e0006060606c6c67c00c6ccd8f0d8ccc600c0c0c0c0c0c0fe00c6eefed6c6c6c600c6e6f6decec6c6007cc6c6c6c6c67c00fcc6c6fcc0c0c0007cc6c6c6d6cc7600fcc6c6fcd8ccc6007cc6c07c06c67c00fe18181818181800c6c6c6c6c6c67c00c6c6c6c66c381000c6c6c6d6feeec600c6c66c386cc6c600c6c66c3818181800fe060c183060fe003c30303030303c00c06030180c0602003c0c0c0c0c0c3c0010386cc600000000000000000000fe0018180c000000000000007c067ec67e00c0c0fcc6c6c6fc0000007cc6c0c67c0006067ec6c6c67e0000007cc6fec07c001c36307c3030300000007ec6c67e067cc0c0fcc6c6c6c6001800381818183c000600060606c6c67cc0c0ccd8f0d8cc003818181818183c000000ccfed6c6c6000000fcc6c6c6c60000007cc6c6c67c000000fcc6c6fcc0c000007ec6c67e06060000dce6c0c0c00000007ec07c06fc0030307c3030361c000000c6c6c6c67e000000c6c6c66c38000000c6c6d6fe6c000000c66c386cc6000000c6c6c67e067c0000fe0c3860fe000e18187018180e0018181800181818007018180e1818700076dc000000000000fefefefefefefe00";

export const shaders = {
  sprite: `// A color of the API is what a color picker shows (sRGB). A shader works with amounts of light, and turns one into the
// other here, once. This comes before every shader that is given a color.
fn to_linear(color: vec3<f32>) -> vec3<f32> {
    return select(pow((color + 0.055) / 1.055, vec3<f32>(2.4)), color / 12.92, color <= vec3<f32>(0.04045));
}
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
`,
  geom: `// A color of the API is what a color picker shows (sRGB). A shader works with amounts of light, and turns one into the
// other here, once. This comes before every shader that is given a color.
fn to_linear(color: vec3<f32>) -> vec3<f32> {
    return select(pow((color + 0.055) / 1.055, vec3<f32>(2.4)), color / 12.92, color <= vec3<f32>(0.04045));
}
// Geometry pipeline shader: triangles, lines and ellipses in one color, without textures.
//
// Where no two shapes touch, vs_cover and fs_cover draw each line and ellipse as one rectangle, and work out how much of a
// pixel it covers. All others come as triangles and go into a layer with four samples per pixel, so that no seam is open
// between them: vs_part and fs_main draw them there, and vs_layer and fs_layer put it over the surface. The layer is only as
// large as the shapes, so it is a part of the surface. The area of a mask is drawn with vs_main and fs_area.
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

struct VertexInput {
    /// A corner of a triangle, or the middle of an ellipse.
    @location(0) position: vec2<f32>,
    @location(1) color: vec4<f32>,
    /// From the middle of an ellipse to this corner of its rectangle, in a mask. 0 for a triangle, also for those of an ellipse.
    @location(2) reach: vec2<f32>,
};

struct VertexOutput {
    @builtin(position) clip_position: vec4<f32>,
    @location(0) color: vec4<f32>,
    /// Where it is in an ellipse, whose edge is 1 from the middle. 0 everywhere in a triangle.
    @location(1) at: vec2<f32>,
};

@vertex
fn vs_main(vertex: VertexInput) -> VertexOutput {
    return on_surface(vertex);
}

fn on_surface(vertex: VertexInput) -> VertexOutput {
    var out: VertexOutput;
    out.clip_position = camera.view_proj * vec4<f32>(vertex.position + vertex.reach, 0.0, 1.0);
    out.color = vec4<f32>(to_linear(vertex.color.rgb), vertex.color.a);
    out.at = sign(vertex.reach);
    return out;
}

@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
    return in.color;
}

// The area of a mask. Nothing is shown, so only whether the pixel counts matters.
@fragment
fn fs_area(in: VertexOutput) -> @location(0) vec4<f32> {
    if in.color.a < 0.5 || dot(in.at, in.at) > 1.0 {
        discard;
    }
    return in.color;
}

/// A part of a surface, in pixels.
struct Part {
    /// Its corner and its size.
    @location(3) place: vec4<f32>,
    /// The size of the whole surface.
    @location(4) surface: vec2<f32>,
};

@vertex
fn vs_part(vertex: VertexInput, part: Part) -> VertexOutput {
    var out = on_surface(vertex);
    let scale = part.surface / part.place.zw;
    let corner = part.place.xy / part.place.zw;
    let at = out.clip_position.xy;
    out.clip_position.x = (at.x + 1.0) * scale.x - 2.0 * corner.x - 1.0;
    out.clip_position.y = (at.y - 1.0) * scale.y + 2.0 * corner.y + 1.0;
    return out;
}

/// As the game packs it: its kind, its layer, its color, and then the numbers of its kind. See runtime/host/layout.ts.
struct Shape {
    @location(0) kind_layer_red_green: vec4<f32>,
    @location(1) blue_alpha_from: vec4<f32>,
    @location(2) to_thickness: vec4<f32>,
};

struct CoverVertex {
    @builtin(position) clip_position: vec4<f32>,
    @location(0) @interpolate(flat) color: vec4<f32>,
    /// Half of its length and thickness in pixels, or its radii. Then 1 for a line.
    @location(1) @interpolate(flat) size: vec3<f32>,
    /// Pixels from its middle, along it and across it.
    @location(2) at: vec2<f32>,
};

@vertex
fn vs_cover(@builtin(vertex_index) corner: u32, shape: Shape) -> CoverVertex {
    let is_line = shape.kind_layer_red_green.x < 1.5;
    let color = vec3<f32>(shape.kind_layer_red_green.zw, shape.blue_alpha_from.x);
    // The ends of a line, or the middle of an ellipse and its radii
    let first = shape.blue_alpha_from.zw;
    let second = shape.to_thickness.xy;
    let scale = vec2<f32>(camera.view_proj[0][0], -camera.view_proj[1][1]) * camera.surface * 0.5;
    let way = (second - first) * scale;
    let long = length(way);
    let along = select(vec2<f32>(1.0, 0.0), way / max(long, 1e-6), is_line && long > 1e-6);
    let size = select(abs(second) * scale, vec2<f32>(long, abs(shape.to_thickness.z) * scale.y) * 0.5, is_line);
    // What is thinner than a pixel is a pixel wide and lighter, so that it does not flicker
    let shown = max(size, vec2<f32>(0.5));
    let side = vec2<f32>(select(-1.0, 1.0, corner == 1u || corner == 2u || corner == 4u), select(-1.0, 1.0, corner == 2u || corner > 3u));
    let at = side * (shown + 1.0);
    let middle = camera.view_proj * vec4<f32>(select(first, (first + second) * 0.5, is_line), 0.0, 1.0);
    let moved = along * at.x + vec2<f32>(-along.y, along.x) * at.y;
    var out: CoverVertex;
    out.clip_position = vec4<f32>(middle.xy + moved * vec2<f32>(2.0, -2.0) / camera.surface, middle.zw);
    out.color = vec4<f32>(to_linear(color), shape.blue_alpha_from.y * (size.x / shown.x) * (size.y / shown.y));
    out.size = vec3<f32>(shown, select(0.0, 1.0, is_line));
    out.at = at;
    return out;
}

@fragment
fn fs_cover(in: CoverVertex) -> @location(0) vec4<f32> {
    // A line covers what lies between its sides and between its ends, as if the pixel were turned like the line
    let between = max(min(in.size.xy, in.at + 0.5) - max(-in.size.xy, in.at - 0.5), vec2<f32>(0.0));
    return vec4<f32>(in.color.rgb, in.color.a * select(ellipse(in.at, in.size.xy), between.x * between.y, in.size.z > 0.5));
}

/// How much of a pixel an ellipse covers: in four slices, across the way that the edge goes. In each, the ellipse covers
/// what lies between two heights.
fn ellipse(place: vec2<f32>, size: vec2<f32>) -> f32 {
    var at = abs(place);
    var radii = size;
    let slope = at / (radii * radii);
    if slope.x > slope.y {
        at = at.yx;
        radii = radii.yx;
    }
    let x = at.x + vec4<f32>(-0.375, -0.125, 0.125, 0.375);
    let height = radii.y / radii.x * sqrt(max((radii.x - x) * (radii.x + x), vec4<f32>(0.0)));
    let covered = min(height, vec4<f32>(at.y + 0.5)) - max(-height, vec4<f32>(at.y - 0.5));
    return dot(max(covered, vec4<f32>(0.0)), vec4<f32>(0.25));
}

// Shapes that were drawn with four samples per pixel, as their mean. Colors are multiplied by their alpha.
@group(0) @binding(0)
var layer: texture_2d<f32>;

struct LayerVertex {
    @builtin(position) at: vec4<f32>,
    /// Where the layer begins on the surface.
    @location(0) @interpolate(flat) corner: vec2<f32>,
};

@vertex
fn vs_layer(@builtin(vertex_index) corner: u32, part: Part) -> LayerVertex {
    let side = vec2<f32>(select(0.0, 1.0, corner == 1u || corner == 2u || corner == 4u), select(0.0, 1.0, corner == 2u || corner > 3u));
    let at = (part.place.xy + part.place.zw * side) / part.surface;
    return LayerVertex(vec4<f32>(at.x * 2.0 - 1.0, 1.0 - at.y * 2.0, 0.0, 1.0), part.place.xy);
}

@fragment
fn fs_layer(in: LayerVertex) -> @location(0) vec4<f32> {
    return textureLoad(layer, vec2<i32>(in.at.xy - in.corner), 0);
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
`,
  mist: `// Shows the mist of drawMist(). It comes after sprite.wgsl, material.wgsl and space_light.wgsl, and uses their sprites in
// space, their lamps and the boxes that stop light. Three passes:
//
// 1. "reach": how high above the floor of the mist the line of sight of each dot ends, at a sprite in space
// 2. "mist": looks through the mist from its top down to there. A dot is larger than a pixel, so this is cheap
// 3. "over": puts the picture over the world, smooth between the dots

/// Slices of mist that a line of sight goes through at most.
const SLICES: i32 = 18;
/// Steps of height in \`reach\`, which has 11 bits for a whole number.
const REACH_STEPS: f32 = 500.0;

/// Numbers of the picture. \`pictureNumbers\` in runtime/rendering/mist.ts packs them. The area is in units of space, the
/// picture in pixels of the world.
struct MistLook {
    origin: vec2<f32>, // the corner of the picture
    dot: f32, // the size of one
    floor: f32, // the height that the mist lies on
    dots: vec2<f32>, // of the picture. Its texture can be larger
    height: f32, // of the highest billows
    thickness: f32,
    corner: vec2<f32>, // of the area
    size: vec2<f32>, // of the area
    grid: vec2<f32>, // what the cells cover, from the corner
    parts: vec2<f32>, // how much each way back counts
    color: vec4<f32>,
};

@group(3) @binding(8) var<uniform> look: MistLook;
@group(3) @binding(9) var smooth_sampler: sampler;
@group(3) @binding(10) var repeat_sampler: sampler;
@group(3) @binding(11) var mist_air: texture_2d<f32>;
@group(3) @binding(12) var mist_ways: texture_2d<f32>;
@group(3) @binding(13) var mist_noise: texture_2d<f32>;
@group(3) @binding(14) var mist_reach: texture_2d<f32>;
@group(3) @binding(15) var mist_picture: texture_2d<f32>;

// --- Where lines of sight end ---

/// As \`vs_space\`, without looking for boxes, because nothing is lit here.
@vertex
fn vs_reach(vertex: VertexInput, instance: InstanceInput, place: PlaceInput) -> SpaceVertex {
    let m = material_vertex(vertex, instance);
    let turn = vec2<f32>(cos(instance.rotation_origin.x), sin(instance.rotation_origin.x));
    let span = instance.size / instance.uv_size;
    let spans = vec4<f32>(span.x * turn, span.y * vec2<f32>(-turn.y, turn.x));
    let none = vec4<u32>(0u);
    return SpaceVertex(m.clip_position, m.tex_coords, m.tint, m.world_position, m.axes, m.target_uv, place.low, place.high, spans, none, none, none, none);
}

/// The higher end is the nearer one, so the pipeline keeps the largest number and the sprites need no order. The last bit
/// says that it is an upright picture.
@fragment
fn fs_reach(in: SpaceVertex) -> @location(0) vec4<f32> {
    if textureSample(t_diffuse, s_diffuse, in.tex_coords).a * in.tint.a < 0.5 {
        discard;
    }
    let part = clamp((surface_at(in).at.z - look.floor) / look.height, 0.0, 1.0);
    return vec4<f32>(floor(part * REACH_STEPS) * 2.0 + in.low.w, 0.0, 0.0, 1.0);
}

// --- The mist ---

@vertex
fn vs_mist(@builtin(vertex_index) i: u32) -> @builtin(position) vec4<f32> {
    return vec4<f32>(f32(i & 1u) * 4.0 - 1.0, f32(i >> 1u) * 4.0 - 1.0, 0.0, 1.0);
}

/// Light on a drop of mist: that of \`shade_space\` without a side that it looks to.
fn light_in_mist(at: vec3<f32>) -> vec3<f32> {
    var sum = space.ambient.rgb;
    for (var i = 0u; i < space.counts.x; i = i + 1u) {
        let lamp = space.lights[i];
        let way = lamp.pos_radius.xyz - at;
        let far = max(length(way), 0.75 * TILE);
        if far >= lamp.pos_radius.w || is_shaded(at, way) {
            continue;
        }
        let part = far / lamp.pos_radius.w;
        let ending = 1.0 - part * part * part * part;
        let near = TILE / far;
        sum += lamp.color_intensity.rgb * (lamp.color_intensity.a * near * near * ending * ending);
    }
    return sum;
}

fn is_shaded(at: vec3<f32>, way: vec3<f32>) -> bool {
    let along = not_zero(way);
    for (var b = 0u; b < space.counts.y; b = b + 1u) {
        if stops(b, at, along, false) {
            return true;
        }
    }
    return false;
}

/// Billows: two sizes of the pattern, read where the air came from.
fn billow(p: vec2<f32>) -> f32 {
    let wide = textureSampleLevel(mist_noise, repeat_sampler, p / 210.0, 0.0).x;
    let fine = textureSampleLevel(mist_noise, repeat_sampler, p / 74.0 + wide * 0.12, 0.0).x;
    return wide * 0.62 + fine * 0.38;
}

/// How high the mist stands above a point of the area.
fn mist_height(p: vec2<f32>) -> f32 {
    let inside = min(p, look.size - p);
    let edge = min(inside.x, inside.y);
    if edge <= 0.0 {
        return 0.0;
    }
    let mist = smoothstep(0.0, 34.0, edge) * textureSampleLevel(mist_air, smooth_sampler, p / look.grid, 0.0).z;
    let ways = textureSampleLevel(mist_ways, smooth_sampler, p / look.grid, 0.0);
    let shape = billow(p - ways.xy) * look.parts.x + billow(p - ways.zw + vec2<f32>(91.0, 37.0)) * look.parts.y;
    return look.height * mist * smoothstep(0.18, 0.86, shape);
}

/// One dot of mist: its light, and how much it hides.
@fragment
fn fs_mist(@builtin(position) at: vec4<f32>) -> @location(0) vec4<f32> {
    let seen = textureLoad(mist_reach, vec2<i32>(at.xy), 0).x;
    let steps = floor(seen * 0.5);
    let end = steps / REACH_STEPS * look.height;
    // A game has to show its figures, so mist in front of them is thinner than it would be
    let most = select(1.0, 0.5, seen - steps * 2.0 > 0.5);
    if steps >= REACH_STEPS {
        return vec4<f32>(0.0);
    }
    let pixel = look.origin + at.xy * look.dot;
    let low = at_height(pixel, look.floor).xy - look.corner;
    let high = at_height(pixel, look.floor + look.height).xy - look.corner;

    var through = 1.0;
    var color = vec3<f32>(0.0);
    var light = vec3<f32>(0.0);
    var light_from = SLICES;
    let step = look.height / f32(SLICES);
    for (var i = 0; i < SLICES; i = i + 1) {
        let z = look.height - (f32(i) + 0.5) * step;
        // The slice in which the line of sight ends counts in part, or its edge would show as a line on floors and walls
        let part = clamp((z - end) / step + 0.5, 0.0, 1.0);
        if part <= 0.0 || through < 0.04 {
            break;
        }
        let p = mix(low, high, z / look.height);
        let depth = mist_height(p) - z;
        if depth <= 0.0 {
            continue;
        }
        // It begins thin, so that the slices do not show as lines on its slopes
        let thick = 26.0 * smoothstep(0.0, 30.0, depth);
        let hides = 1.0 - exp(-thick * step * part * 0.0078 * look.thickness);
        // Light changes little from one slice to the next, and costs the most
        if abs(i - light_from) > 1 {
            light = light_in_mist(vec3<f32>(p + look.corner, z + look.floor));
            light_from = i;
        }
        // The top of a billow is brighter than its inside
        color += light * mix(1.0, 0.62, clamp(depth / 34.0, 0.0, 1.0)) * through * hides;
        through *= 1.0 - hides;
    }
    return vec4<f32>(color * look.color.rgb, 1.0 - through) * most;
}

// --- Over the world ---

struct OverVertex {
    @builtin(position) clip_position: vec4<f32>,
    @location(0) dot: vec2<f32>,
};

@vertex
fn vs_over(@builtin(vertex_index) i: u32) -> OverVertex {
    // Two triangles
    var corners = array<vec2<f32>, 6>(
        vec2<f32>(0.0, 0.0), vec2<f32>(1.0, 0.0), vec2<f32>(1.0, 1.0), vec2<f32>(0.0, 0.0), vec2<f32>(1.0, 1.0), vec2<f32>(0.0, 1.0),
    );
    let dot = corners[i] * look.dots;
    return OverVertex(camera.view_proj * vec4<f32>(look.origin + dot * look.dot, 0.0, 1.0), dot);
}

@fragment
fn fs_over(in: OverVertex) -> @location(0) vec4<f32> {
    let size = vec2<f32>(textureDimensions(mist_picture));
    return textureSampleLevel(mist_picture, smooth_sampler, in.dot / size, 0.0);
}
`,
  mist_air: `// Moves the air of drawMist(): a grid over the floor, seen from above. It holds the speed of the air, how much mist lies
// there, and the way back to where the air came from.
//
// The solver is that of Jos Stam (Real-Time Fluid Dynamics for Games, 2003): the air carries itself, and pressure takes
// out what flows into a cell and not out of it. The way back is the idea of flow maps: the pattern of the mist is read
// where the air was, so it stays sharp on a coarse grid. Two of them start again in turn, or they would tear.

const MAX_MOVERS: u32 = 32u;
const MAX_GUSTS: u32 = 4u;
/// Units over which mist gets thinner towards the edges of its area.
const EDGE: f32 = 34.0;

struct Mover {
    at: vec2<f32>,
    speed: vec2<f32>, // units a second
    radius: f32,
    push: f32, // from 0 to 1: how much of its speed the air takes
    unused: vec2<f32>,
};

/// Numbers of a step. \`stepNumbers\` in runtime/rendering/mist.ts packs them. Everything is in units of space, from the
/// corner of the area.
struct AirStep {
    cell: f32, // the size of one
    dt: f32,
    time: f32,
    unused: f32,
    restarts: vec2<f32>, // 1 for the way back that starts again now
    size: vec2<f32>, // of the area. The grid can reach a little further
    counts: vec4<u32>, // movers and gusts
    movers: array<Mover, MAX_MOVERS>,
    gusts: array<vec4<f32>, MAX_GUSTS>, // where, how far, and how much air comes out
};

@group(0) @binding(0) var<uniform> now: AirStep;
@group(0) @binding(1) var air_sampler: sampler;
@group(0) @binding(2) var air: texture_2d<f32>; // speed, and the mist
@group(0) @binding(3) var ways: texture_2d<f32>; // two ways back
@group(0) @binding(4) var pressure: texture_2d<f32>;
@group(0) @binding(5) var gain: texture_2d<f32>; // how much air has to leave a cell
@group(0) @binding(6) var walls: texture_2d<f32>; // 1 where a wall stands
@group(0) @binding(7) var air_out: texture_storage_2d<rgba16float, write>;
@group(0) @binding(8) var ways_out: texture_storage_2d<rgba16float, write>;
@group(0) @binding(9) var number_out: texture_storage_2d<r32float, write>;
@group(0) @binding(10) var noise_out: texture_storage_2d<rgba8unorm, write>;

fn cells() -> vec2<i32> {
    return vec2<i32>(textureDimensions(air));
}

fn middle(c: vec2<i32>) -> vec2<f32> {
    return (vec2<f32>(c) + 0.5) * now.cell;
}

fn is_outside(c: vec2<i32>, size: vec2<i32>) -> bool {
    return any(c < vec2<i32>(0)) || any(c >= size);
}

fn is_wall(c: vec2<i32>) -> bool {
    return textureLoad(walls, c, 0).x > 0.5;
}

/// The mist that lies here when nobody comes.
fn rest(p: vec2<f32>) -> f32 {
    let inside = min(p, now.size - p);
    return smoothstep(0.0, EDGE, min(inside.x, inside.y));
}

fn speed_at(beside: vec2<i32>) -> vec2<f32> {
    let c = clamp(beside, vec2<i32>(0), cells() - 1);
    return select(textureLoad(air, c, 0).xy, vec2<f32>(0.0), is_wall(c));
}

fn turning(c: vec2<i32>) -> f32 {
    return (speed_at(c + vec2<i32>(1, 0)).y - speed_at(c - vec2<i32>(1, 0)).y
        - speed_at(c + vec2<i32>(0, 1)).x + speed_at(c - vec2<i32>(0, 1)).x) / (2.0 * now.cell);
}

/// The air carries itself, the mist and the ways back. Then those who walk push it.
@compute @workgroup_size(8, 8)
fn carry(@builtin(global_invocation_id) id: vec3<u32>) {
    let c = vec2<i32>(id.xy);
    if is_outside(c, cells()) {
        return;
    }
    let p = middle(c);
    if is_wall(c) {
        textureStore(air_out, c, vec4<f32>(0.0, 0.0, rest(p), 0.0));
        textureStore(ways_out, c, vec4<f32>(0.0));
        return;
    }
    let from_here = p - textureLoad(air, c, 0).xy * now.dt;
    let grid = vec2<f32>(cells()) * now.cell;
    let was = textureSampleLevel(air, air_sampler, from_here / grid, 0.0);
    var v = was.xy;
    var mist = was.z;
    let back = textureSampleLevel(ways, air_sampler, from_here / grid, 0.0) + (p - from_here).xyxy;
    textureStore(ways_out, c, back * (1.0 - now.restarts.xxyy));

    // Small whirls get lost between the cells. Give them some of their speed back
    let turn = turning(c);
    let more = vec2<f32>(
        abs(turning(c + vec2<i32>(1, 0))) - abs(turning(c - vec2<i32>(1, 0))),
        abs(turning(c + vec2<i32>(0, 1))) - abs(turning(c - vec2<i32>(0, 1))),
    );
    v += vec2<f32>(more.y, -more.x) / (length(more) + 0.5) * turn * now.cell * 7.0 * now.dt;

    // A slow draft, so that mist is never still. It has no sources, because it is the turn of a field of waves
    let a = p * 0.021 + vec2<f32>(now.time * 0.11, -now.time * 0.07);
    let draft = vec2<f32>(cos(a.y + sin(a.x * 1.7)), sin(a.x * 1.3 - now.time * 0.05)) * 7.0;
    v = mix(draft, v, exp(-0.55 * now.dt));
    mist += (rest(p) - mist) * (1.0 - exp(-0.2 * now.dt));

    for (var i = 0u; i < now.counts.x; i = i + 1u) {
        let mover = now.movers[i];
        let far = distance(p, mover.at);
        // Only the middle takes the air along. A wider one would pull its own hole behind it, and leave no trail
        v = mix(v, mover.speed, smoothstep(mover.radius * 0.6, mover.radius * 0.3, far) * mover.push);
        // Whoever walks lifts the mist away. Whoever stands is surrounded by it
        let inside = smoothstep(mover.radius + 5.0, mover.radius - 5.0, far);
        let lifts = min(mover.push * 3.0, 1.0) * min(length(mover.speed) / 90.0, 1.0) * min(now.dt * 22.0, 1.0);
        mist *= 1.0 - inside * lifts;
    }
    mist *= exp(-blowing(p) * 0.6 * now.dt);
    textureStore(air_out, c, vec4<f32>(clamp(v, vec2<f32>(-420.0), vec2<f32>(420.0)), mist, 0.0));
}

/// How much air comes out of the floor here.
fn blowing(p: vec2<f32>) -> f32 {
    var sum = 0.0;
    for (var i = 0u; i < now.counts.y; i = i + 1u) {
        let way = p - now.gusts[i].xy;
        sum += now.gusts[i].w * exp(-dot(way, way) / (now.gusts[i].z * now.gusts[i].z + 0.01));
    }
    return sum;
}

/// What flows out of a cell more than into it. A gust brings new air.
@compute @workgroup_size(8, 8)
fn measure(@builtin(global_invocation_id) id: vec3<u32>) {
    let c = vec2<i32>(id.xy);
    if is_outside(c, cells()) {
        return;
    }
    let out = (speed_at(c + vec2<i32>(1, 0)).x - speed_at(c - vec2<i32>(1, 0)).x
        + speed_at(c + vec2<i32>(0, 1)).y - speed_at(c - vec2<i32>(0, 1)).y) / (2.0 * now.cell);
    // Times the area of a cell, which is all that the pressure needs
    textureStore(number_out, c, vec4<f32>((out - blowing(middle(c))) * now.cell * now.cell, 0.0, 0.0, 0.0));
}

/// The pressure beyond the edge is 0, because the area is open. A wall gives back that of the cell.
fn pressure_at(c: vec2<i32>, own: f32) -> f32 {
    if is_outside(c, vec2<i32>(textureDimensions(pressure))) {
        return 0.0;
    }
    if is_wall(c) {
        return own;
    }
    return textureLoad(pressure, c, 0).x;
}

@compute @workgroup_size(8, 8)
fn spread(@builtin(global_invocation_id) id: vec3<u32>) {
    let c = vec2<i32>(id.xy);
    if is_outside(c, vec2<i32>(textureDimensions(pressure))) {
        return;
    }
    let own = textureLoad(pressure, c, 0).x;
    let around = pressure_at(c + vec2<i32>(1, 0), own) + pressure_at(c - vec2<i32>(1, 0), own)
        + pressure_at(c + vec2<i32>(0, 1), own) + pressure_at(c - vec2<i32>(0, 1), own);
    textureStore(number_out, c, vec4<f32>((around - textureLoad(gain, c, 0).x) * 0.25, 0.0, 0.0, 0.0));
}

/// Air flows from high pressure to low, and then no cell gains or loses any.
@compute @workgroup_size(8, 8)
fn settle(@builtin(global_invocation_id) id: vec3<u32>) {
    let c = vec2<i32>(id.xy);
    if is_outside(c, cells()) {
        return;
    }
    let was = textureLoad(air, c, 0);
    let own = textureLoad(pressure, c, 0).x;
    let slope = vec2<f32>(
        pressure_at(c + vec2<i32>(1, 0), own) - pressure_at(c - vec2<i32>(1, 0), own),
        pressure_at(c + vec2<i32>(0, 1), own) - pressure_at(c - vec2<i32>(0, 1), own),
    ) / (2.0 * now.cell);
    textureStore(air_out, c, vec4<f32>(select(was.xy - slope, vec2<f32>(0.0), is_wall(c)), was.zw));
}

/// The area is full of mist when it is first seen.
@compute @workgroup_size(8, 8)
fn fill(@builtin(global_invocation_id) id: vec3<u32>) {
    let c = vec2<i32>(id.xy);
    if !is_outside(c, vec2<i32>(textureDimensions(air_out))) {
        textureStore(air_out, c, vec4<f32>(0.0, 0.0, 1.0, 0.0));
    }
}

const NOISE: u32 = 128u;

/// A number from 0 to 1 for a point of a grid that repeats after \`size\`.
fn chance(x: u32, y: u32, size: u32, seed: u32) -> f32 {
    var h = (x % size + 374761393u * (y % size) + seed * 668265263u) * 1274126177u;
    h = (h ^ (h >> 13u)) * 1103515245u;
    return f32(h ^ (h >> 16u)) / 4294967296.0;
}

fn waves(id: vec2<u32>, size: u32, seed: u32) -> f32 {
    let at = vec2<f32>(id) * f32(size) / f32(NOISE);
    let c = vec2<u32>(at);
    let f = smoothstep(vec2<f32>(0.0), vec2<f32>(1.0), fract(at));
    let above = mix(chance(c.x, c.y, size, seed), chance(c.x + 1u, c.y, size, seed), f.x);
    let below = mix(chance(c.x, c.y + 1u, size, seed), chance(c.x + 1u, c.y + 1u, size, seed), f.x);
    return mix(above, below, f.y);
}

/// The pattern of the mist, once. It repeats on all sides.
@compute @workgroup_size(8, 8)
fn noise(@builtin(global_invocation_id) id: vec3<u32>) {
    let value = waves(id.xy, 8u, 1u) * 0.55 + waves(id.xy, 16u, 2u) * 0.3 + waves(id.xy, 32u, 3u) * 0.15;
    textureStore(noise_out, id.xy, vec4<f32>(value, 0.0, 0.0, 1.0));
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

    // How much of the pixel each part covers: the outline only where the letter is not, and the shadow where neither is.
    // The color is their mean. One that starts from black would darken every soft edge.
    let fill = fill_alpha * in.tint.a;
    let outline = outline_alpha * (1.0 - fill_alpha);
    let shadow = shadow_alpha * (1.0 - fill - outline);
    let alpha = fill + outline + shadow;
    let color = in.tint.rgb * fill + to_linear(outline_rgb) * outline + to_linear(shadow_color.rgb) * shadow;

    return vec4<f32>(color / max(alpha, 0.0001) * light_at(in.world_position), alpha);
}
`,
  radiance: `// Radiance Cascades 2D Global Illumination — Compute Shader
//
// Implementation of Alexander Sannikov's Radiance Cascades algorithm.
// Uses hierarchical probe-based sampling:
//   - Each cascade: N probes with R rays each
//   - Next cascade: N/4 probes with R*4 rays (same total memory)
//   - Rays march through an occupancy texture (SDF-like)
//   - Cascades merge top-down (coarse -> fine)
//   - Final radiance texture modulates sprite rendering
//
// Three compute passes:
//   1. Ray-march pass: cast rays for a single cascade level
//   2. Merge pass: merge upper cascade radiance into lower cascade
//   3. Finalize pass: sum rays per probe in cascade 0, write to light texture

// --- Shared types ---

struct RadianceParams {
    // [scene_width, scene_height, cascade_index, cascade_count]
    scene_dims: vec4<f32>,
    // [probe_spacing, ray_count, interval_length, gi_intensity]
    cascade_params: vec4<f32>,
    // [camera_x, camera_y, viewport_w, viewport_h]
    camera: vec4<f32>,
    // [ambient_r, ambient_g, ambient_b, _pad]
    ambient: vec4<f32>,
};

@group(0) @binding(0) var<uniform> params: RadianceParams;

// Scene texture: rgba8unorm
//   RGB = emissive color (0 if non-emissive)
//   A = 1.0 if occluder, 0.0 if empty
@group(0) @binding(1) var scene_tex: texture_2d<f32>;

// Merge pass: the ray-marched lower cascade. Finalize pass: the merged cascade 0.
@group(0) @binding(2) var cascade_in: texture_2d<f32>;

// Merge pass: the upper cascade, with all cascades above it already merged in
@group(0) @binding(4) var upper_in: texture_2d<f32>;

// Output: storage texture (write)
@group(0) @binding(3) var cascade_out: texture_storage_2d<rgba16float, write>;

const PI: f32 = 3.14159265359;
const TAU: f32 = 6.28318530718;

// Distance at which a cascade's rays start: interval * (1 + 4 + 16 + ...).
// It is also where the cascade below ends. Rounding keeps the steps of both on one grid.
fn cascade_start(cascade: u32) -> f32 {
    return round(params.cascade_params.z * f32(((1u << (2u * cascade)) - 1u) / 3u));
}

// --- Ray-march pass ---
// Workgroup: 8x8 threads, each handles one ray of one probe.
// Dispatch: ceil(tex_width/8) x ceil(tex_height/8) x 1

@compute @workgroup_size(8, 8, 1)
fn ray_march(@builtin(global_invocation_id) gid: vec3<u32>) {
    let scene_w = u32(params.scene_dims.x);
    let scene_h = u32(params.scene_dims.y);
    let cascade_idx = u32(params.scene_dims.z);

    let probe_spacing = params.cascade_params.x;
    let base_ray_count = u32(params.cascade_params.y);

    // Cascade scaling: probes get 2x spacing, rays get 4x count per level
    let level_probe_spacing = probe_spacing * f32(1u << cascade_idx);
    let level_ray_count = base_ray_count * (1u << (2u * cascade_idx));

    // Output texture dimensions (same for all cascades due to memory layout)
    let out_dims = textureDimensions(cascade_out);
    if gid.x >= out_dims.x || gid.y >= out_dims.y {
        return;
    }

    // Determine probe grid dimensions for this cascade
    let probes_x = u32(ceil(f32(scene_w) / level_probe_spacing));
    let probes_y = u32(ceil(f32(scene_h) / level_probe_spacing));
    if probes_x == 0u || probes_y == 0u {
        textureStore(cascade_out, gid.xy, vec4<f32>(0.0));
        return;
    }

    // Number of rays per probe stored as a square block
    let rays_per_side = u32(ceil(sqrt(f32(level_ray_count))));
    if rays_per_side == 0u {
        textureStore(cascade_out, gid.xy, vec4<f32>(0.0));
        return;
    }

    // Map pixel (gid.x, gid.y) to (probe_index, ray_index)
    // Layout: probes arranged in a grid, each probe owns a rays_per_side x rays_per_side block
    let block_x = gid.x / rays_per_side;
    let block_y = gid.y / rays_per_side;
    let ray_local_x = gid.x % rays_per_side;
    let ray_local_y = gid.y % rays_per_side;

    if block_x >= probes_x || block_y >= probes_y {
        textureStore(cascade_out, gid.xy, vec4<f32>(0.0));
        return;
    }

    let ray_idx = ray_local_y * rays_per_side + ray_local_x;
    if ray_idx >= level_ray_count {
        textureStore(cascade_out, gid.xy, vec4<f32>(0.0));
        return;
    }

    // Probe center in scene-space
    let probe_x = (f32(block_x) + 0.5) * level_probe_spacing;
    let probe_y = (f32(block_y) + 0.5) * level_probe_spacing;

    // Ray angle
    let angle = (f32(ray_idx) + 0.5) / f32(level_ray_count) * TAU;
    let dir = vec2<f32>(cos(angle), sin(angle));

    // March the ray through the scene texture in one-pixel steps
    let origin_dist = cascade_start(cascade_idx);
    let steps = u32(cascade_start(cascade_idx + 1u) - origin_dist);
    var accumulated_color = vec3<f32>(0.0);
    var visibility = 1.0;

    for (var s = 0u; s < steps; s = s + 1u) {
        let t = origin_dist + f32(s) + 0.5;
        let sample_pos = vec2<f32>(probe_x, probe_y) + dir * t;

        // Bounds check
        let sx = i32(floor(sample_pos.x));
        let sy = i32(floor(sample_pos.y));
        if sx < 0 || sy < 0 || sx >= i32(scene_w) || sy >= i32(scene_h) {
            break;
        }

        let scene_sample = textureLoad(scene_tex, vec2<i32>(sx, sy), 0);
        let emissive = scene_sample.rgb;
        let is_occluder = scene_sample.a;

        // If we hit an emissive surface, accumulate its contribution
        if emissive.r > 0.0 || emissive.g > 0.0 || emissive.b > 0.0 {
            accumulated_color = accumulated_color + emissive * visibility;
        }

        // If we hit an occluder, block further light
        if is_occluder > 0.5 {
            visibility = 0.0;
            break;
        }
    }

    textureStore(cascade_out, gid.xy, vec4<f32>(accumulated_color, visibility));
}

// --- Merge pass ---
// Merges the upper cascade (upper_in) into the lower cascade (cascade_in) and writes cascade_out.
// For each ray in the lower cascade, find matching direction rays in the
// 4 nearest upper-cascade probes, interpolate, and combine.

@compute @workgroup_size(8, 8, 1)
fn merge_cascades(@builtin(global_invocation_id) gid: vec3<u32>) {
    let scene_w = u32(params.scene_dims.x);
    let scene_h = u32(params.scene_dims.y);
    let cascade_idx = u32(params.scene_dims.z); // current (lower) cascade

    let probe_spacing = params.cascade_params.x;
    let base_ray_count = u32(params.cascade_params.y);

    // Lower cascade parameters
    let lower_probe_spacing = probe_spacing * f32(1u << cascade_idx);
    let lower_ray_count = base_ray_count * (1u << (2u * cascade_idx));
    let lower_probes_x = u32(ceil(f32(scene_w) / lower_probe_spacing));
    let lower_probes_y = u32(ceil(f32(scene_h) / lower_probe_spacing));
    let lower_rays_per_side = u32(ceil(sqrt(f32(lower_ray_count))));

    // Upper cascade parameters
    let upper_cascade = cascade_idx + 1u;
    let upper_probe_spacing = probe_spacing * f32(1u << upper_cascade);
    let upper_ray_count = base_ray_count * (1u << (2u * upper_cascade));
    let upper_probes_x = u32(ceil(f32(scene_w) / upper_probe_spacing));
    let upper_probes_y = u32(ceil(f32(scene_h) / upper_probe_spacing));
    let upper_rays_per_side = u32(ceil(sqrt(f32(upper_ray_count))));

    let out_dims = textureDimensions(cascade_out);
    if gid.x >= out_dims.x || gid.y >= out_dims.y {
        return;
    }

    // Decode lower cascade pixel -> probe + ray
    let block_x = gid.x / lower_rays_per_side;
    let block_y = gid.y / lower_rays_per_side;
    let ray_local_x = gid.x % lower_rays_per_side;
    let ray_local_y = gid.y % lower_rays_per_side;

    if block_x >= lower_probes_x || block_y >= lower_probes_y {
        textureStore(cascade_out, gid.xy, vec4<f32>(0.0));
        return;
    }

    let ray_idx = ray_local_y * lower_rays_per_side + ray_local_x;
    if ray_idx >= lower_ray_count {
        textureStore(cascade_out, gid.xy, vec4<f32>(0.0));
        return;
    }

    // Read the current lower cascade value (from ray_march pass)
    let current = textureLoad(cascade_in, vec2<i32>(gid.xy), 0);
    let current_color = current.rgb;
    let current_vis = current.a;

    // If this ray was blocked (visibility=0), no upper cascade contribution
    if current_vis < 0.01 {
        textureStore(cascade_out, gid.xy, current);
        return;
    }

    // Lower probe position in scene space
    let probe_x = (f32(block_x) + 0.5) * lower_probe_spacing;
    let probe_y = (f32(block_y) + 0.5) * lower_probe_spacing;

    // Ray angle for this lower cascade ray
    let angle = (f32(ray_idx) + 0.5) / f32(lower_ray_count) * TAU;

    // Find the 4 nearest upper-cascade probes (bilinear)
    let upper_fx = max(probe_x / upper_probe_spacing - 0.5, 0.0);
    let upper_fy = max(probe_y / upper_probe_spacing - 0.5, 0.0);
    let ux0 = u32(upper_fx);
    let uy0 = u32(upper_fy);
    let ux1 = min(ux0 + 1u, upper_probes_x - 1u);
    let uy1 = min(uy0 + 1u, upper_probes_y - 1u);
    let fx = fract(upper_fx);
    let fy = fract(upper_fy);

    // Find the matching ray direction in the upper cascade
    // Upper has 4x rays, so 4 rays map to this direction
    let upper_ray_base = ray_idx * 4u;

    // Sample 4 upper cascade probes, averaging their matching-direction rays
    var upper_radiance = vec3<f32>(0.0);
    var upper_vis = 0.0;

    // \`var\`, not \`let\`: naga 24 emits invalid SPIR-V when a \`let\` array is indexed at runtime more than once.
    var probes = array<vec2<u32>, 4>(
        vec2<u32>(ux0, uy0),
        vec2<u32>(ux1, uy0),
        vec2<u32>(ux0, uy1),
        vec2<u32>(ux1, uy1),
    );
    var weights = array<f32, 4>(
        (1.0 - fx) * (1.0 - fy),
        fx * (1.0 - fy),
        (1.0 - fx) * fy,
        fx * fy,
    );

    for (var p = 0u; p < 4u; p = p + 1u) {
        let up_bx = probes[p].x;
        let up_by = probes[p].y;
        let w = weights[p];

        if up_bx >= upper_probes_x || up_by >= upper_probes_y {
            continue;
        }

        // Average the 4 matching upper rays
        var probe_rad = vec3<f32>(0.0);
        var probe_vis = 0.0;

        for (var r = 0u; r < 4u; r = r + 1u) {
            let upper_ray = upper_ray_base + r;
            if upper_ray >= upper_ray_count {
                break;
            }
            let ury = upper_ray / upper_rays_per_side;
            let urx = upper_ray % upper_rays_per_side;
            let px = i32(up_bx * upper_rays_per_side + urx);
            let py = i32(up_by * upper_rays_per_side + ury);

            let in_dims = textureDimensions(upper_in);
            if u32(px) < in_dims.x && u32(py) < in_dims.y {
                let sample = textureLoad(upper_in, vec2<i32>(px, py), 0);
                probe_rad = probe_rad + sample.rgb;
                probe_vis = probe_vis + sample.a;
            }
        }

        probe_rad = probe_rad / 4.0;
        probe_vis = probe_vis / 4.0;

        upper_radiance = upper_radiance + probe_rad * w;
        upper_vis = upper_vis + probe_vis * w;
    }

    // Combine: current ray's local contribution + upper cascade's far-field contribution
    let merged_color = current_color + upper_radiance * current_vis;
    let merged_vis = current_vis * upper_vis;

    textureStore(cascade_out, gid.xy, vec4<f32>(merged_color, merged_vis));
}

// --- Finalize pass ---
// Reads cascade 0 and produces the final light texture.
// For each output pixel, find the nearest probes in cascade 0,
// bilinearly interpolate summed ray radiance, write to light texture.
//
// cascade_out here is the final light texture (scene resolution).

@compute @workgroup_size(8, 8, 1)
fn finalize(@builtin(global_invocation_id) gid: vec3<u32>) {
    let scene_w = u32(params.scene_dims.x);
    let scene_h = u32(params.scene_dims.y);

    if gid.x >= scene_w || gid.y >= scene_h {
        return;
    }

    let probe_spacing = params.cascade_params.x;
    let base_ray_count = u32(params.cascade_params.y);
    let gi_intensity = params.cascade_params.w;

    // Cascade 0 parameters
    let probes_x = u32(ceil(f32(scene_w) / probe_spacing));
    let probes_y = u32(ceil(f32(scene_h) / probe_spacing));
    let rays_per_side = u32(ceil(sqrt(f32(base_ray_count))));

    // Current pixel position in scene space
    let px = f32(gid.x) + 0.5;
    let py = f32(gid.y) + 0.5;

    // Bilinear interpolation between 4 nearest probes
    let probe_fx = max(px / probe_spacing - 0.5, 0.0);
    let probe_fy = max(py / probe_spacing - 0.5, 0.0);
    let p0x = u32(probe_fx);
    let p0y = u32(probe_fy);
    let p1x = min(p0x + 1u, max(probes_x, 1u) - 1u);
    let p1y = min(p0y + 1u, max(probes_y, 1u) - 1u);
    let fx = fract(probe_fx);
    let fy = fract(probe_fy);

    // \`var\`, not \`let\`: naga 24 emits invalid SPIR-V when a \`let\` array is indexed at runtime more than once.
    var probes = array<vec2<u32>, 4>(
        vec2<u32>(p0x, p0y),
        vec2<u32>(p1x, p0y),
        vec2<u32>(p0x, p1y),
        vec2<u32>(p1x, p1y),
    );
    var weights = array<f32, 4>(
        (1.0 - fx) * (1.0 - fy),
        fx * (1.0 - fy),
        (1.0 - fx) * fy,
        fx * fy,
    );

    var total_radiance = vec3<f32>(0.0);

    for (var p = 0u; p < 4u; p = p + 1u) {
        let bx = probes[p].x;
        let by = probes[p].y;
        let w = weights[p];

        if bx >= probes_x || by >= probes_y {
            continue;
        }

        // Sum all rays of this probe
        var probe_sum = vec3<f32>(0.0);
        var valid_rays = 0u;

        for (var ry = 0u; ry < rays_per_side; ry = ry + 1u) {
            for (var rx = 0u; rx < rays_per_side; rx = rx + 1u) {
                let ray_idx = ry * rays_per_side + rx;
                if ray_idx >= base_ray_count {
                    break;
                }
                let tex_x = i32(bx * rays_per_side + rx);
                let tex_y = i32(by * rays_per_side + ry);
                let in_dims = textureDimensions(cascade_in);
                if u32(tex_x) < in_dims.x && u32(tex_y) < in_dims.y {
                    let sample = textureLoad(cascade_in, vec2<i32>(tex_x, tex_y), 0);
                    probe_sum = probe_sum + sample.rgb;
                    valid_rays = valid_rays + 1u;
                }
            }
        }

        if valid_rays > 0u {
            probe_sum = probe_sum / f32(valid_rays);
        }

        total_radiance = total_radiance + probe_sum * w;
    }

    // GI radiance only (ambient is handled by sprite shader)
    let final_color = total_radiance * gi_intensity;

    // Clamp to [0, 1]
    let clamped = clamp(final_color, vec3<f32>(0.0), vec3<f32>(1.0));

    textureStore(cascade_out, gid.xy, vec4<f32>(clamped, 1.0));
}
`,
  random: `// Chance for custom shaders: two numbers from 0 up to 1 that belong to a cell. ShaderStore puts it before every custom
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
`,
  sheet: `// The colors of a frame sheet, for the shader of the engine and for those of games. ShaderStore puts it before every
// custom shader. A page of \`arcane frames\` has one byte for each pixel: the number of a color. Rows 0 to 2 hold the red,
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
// The color of the figure at \`in.tex_coords\`, as light, and its alpha. Without the tint.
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
`,
  space_light: `// Sprites that say where they are in space, for frames with lights that have a height. This is compiled together
// with sprite.wgsl and material.wgsl, whose bindings it keeps. Sprites without a place never use it.

const MAX_SPACE_LIGHTS: u32 = 8u;
const MAX_SPACE_BOXES: u32 = 256u;
/// Units of space to a tile, and the distance at which an intensity of 1 is full light.
const TILE: f32 = 64.0;
/// Light is the same all over a pixel of the image, up to this size of one. A larger one is not pixel art, but a plain color.
const LARGEST_TEXEL: f32 = 4.0;
/// How far a line to a light starts from its surface, so that rounding does not put it inside.
const LIFT: f32 = 0.05;
/// Words of 32 bits that say for a sprite which boxes can stand between it and its lamps.
const WORDS: u32 = 16u;
/// Units of space by which a box counts as larger there, so that rounding leaves none out.
const SLACK: f32 = 0.5;

struct SpaceLight {
    pos_radius: vec4<f32>,
    color_intensity: vec4<f32>,
};

struct SpaceBox {
    low: vec4<f32>,
    high: vec4<f32>,
};

struct SpaceLighting {
    view: vec4<f32>, // tile width, tile height and pixels of height to a tile
    ambient: vec4<f32>,
    counts: vec4<u32>, // lights, boxes, and 1 for rays
    lights: array<SpaceLight, MAX_SPACE_LIGHTS>,
    boxes: array<SpaceBox, MAX_SPACE_BOXES>,
};

@group(2) @binding(3)
var<uniform> space: SpaceLighting;

struct PlaceInput {
    @location(8) low: vec4<f32>, // w is 1 for an upright picture
    @location(9) high: vec4<f32>,
};

struct SpaceVertex {
    @builtin(position) clip_position: vec4<f32>,
    @location(0) tex_coords: vec2<f32>,
    @location(1) tint: vec4<f32>,
    @location(2) world_position: vec2<f32>,
    @location(3) @interpolate(flat) axes: vec4<f32>,
    @location(4) target_uv: vec2<f32>,
    @location(5) @interpolate(flat) low: vec4<f32>,
    @location(6) @interpolate(flat) high: vec4<f32>, // w has the lamps of \`Casters\`
    // How far the picture goes along u (xy) and along v (zw)
    @location(7) @interpolate(flat) spans: vec4<f32>,
    // See \`Casters\`. A vertex cannot hand over an array
    @location(8) @interpolate(flat) casters_0: vec4<u32>,
    @location(9) @interpolate(flat) casters_1: vec4<u32>,
    @location(10) @interpolate(flat) casters_2: vec4<u32>,
    @location(11) @interpolate(flat) casters_3: vec4<u32>,
};

/// What a sprite can be lit and shaded by: a bit for each lamp that reaches it, and one for each box that can stand before
/// that lamp. Worked out for each corner of a sprite, so that its pixels test nothing else.
struct Casters {
    lamps: u32, // and 8 bits further up one for each lamp that has every box
    boxes: array<vec4<u32>, WORDS / 4u>,
};

/// Words that a lamp needs for all boxes.
fn words_of_lamp() -> u32 {
    return max((space.counts.y + 31u) / 32u, 1u);
}

/// The first word of a lamp. If there is no room for all, some lamps share theirs, which then have the boxes of each.
/// Each has a power of two, because a division takes long and this is asked for every pixel.
fn first_word(lamp: u32) -> u32 {
    let shift = 32u - countLeadingZeros(words_of_lamp() - 1u);
    return (lamp & ((WORDS >> shift) - 1u)) << shift;
}

fn casters_of(low: vec3<f32>, high: vec3<f32>, upright: bool) -> Casters {
    var found: Casters;
    for (var i = 0u; i < space.counts.x; i = i + 1u) {
        let lamp = space.lights[i].pos_radius;
        let beside = max(max(low - lamp.xyz, lamp.xyz - high), vec3<f32>(0.0));
        // Only the sides that face the viewer are drawn: up, east and south. A lamp behind all of them lights nothing
        if length(beside) >= lamp.w + SLACK || (!upright && all(lamp.xyz <= high)) {
            continue;
        }
        found.lamps |= 1u << i;
        let first = first_word(i);
        var every = true;
        for (var b = 0u; b < space.counts.y; b = b + 1u) {
            if can_shade(b, lamp.xyz, low, high, upright) {
                let word = first + b / 32u;
                let bit = 1u << (b % 32u);
                found.boxes[0] |= in_vector(0u, word, bit);
                found.boxes[1] |= in_vector(1u, word, bit);
                found.boxes[2] |= in_vector(2u, word, bit);
                found.boxes[3] |= in_vector(3u, word, bit);
            } else {
                every = false;
            }
        }
        found.lamps |= select(0u, 256u << i, every);
    }
    return found;
}

/// The words of one of the vectors, with this bit if the word is among them. \`boxes[word / 4u][word % 4u] |= bit\` says the
/// same, but DirectX cannot write to a place that it does not know in advance. It then unrolls the loops, and gives up.
fn in_vector(vector: u32, word: u32, bit: u32) -> vec4<u32> {
    return select(vec4<u32>(0u), vec4<u32>(bit), vec4<u32>(word) == vector * 4u + vec4<u32>(0u, 1u, 2u, 3u));
}

/// Whether \`blocked\` could say yes for a pixel of the sprite. It may be wrong in one direction only.
fn can_shade(box: u32, lamp: vec3<f32>, low: vec3<f32>, high: vec3<f32>, upright: bool) -> bool {
    var box_low = space.boxes[box].low.xyz;
    var box_high = space.boxes[box].high.xyz;
    if space.counts.z == 0u {
        box_low.z = (box_low.z + box_high.z) * 0.5;
        box_high.z = box_low.z;
    }
    if upright {
        // Nothing around the whole figure counts, see \`blocked\`
        let around = space.counts.z == 1u && all(box_low <= low) && all(high <= box_high);
        return !around && between(box_low, box_high, lamp, low, high);
    }
    // One side after the other, because the box of the sprite itself is behind each of them
    return (lamp.x > high.x && between(box_low, box_high, lamp, vec3<f32>(high.x, low.yz), high))
        || (lamp.y > high.y && between(box_low, box_high, lamp, vec3<f32>(low.x, high.y, low.z), high))
        || (lamp.z > high.z && between(box_low, box_high, lamp, vec3<f32>(low.xy, high.z), high));
}

/// Whether a box reaches into the space between a lamp and the points from \`low\` to \`high\`.
fn between(box_low: vec3<f32>, box_high: vec3<f32>, lamp: vec3<f32>, low: vec3<f32>, high: vec3<f32>) -> bool {
    // A box that only touches this space from outside stops nothing, except in the plane of the lamp. No slack here:
    // the floor under a sprite and the tiles beside it always touch
    if any(box_high <= min(low, lamp)) || any((box_low >= max(high, lamp)) & (lamp != high)) {
        return false;
    }
    // After a part t of their way, the lines from all points are between low + t * from_low and high + t * from_high.
    // Each axis says for which t the box is there too
    let from_low = not_zero(lamp - low);
    let from_high = not_zero(lamp - high);
    let below = (box_high + SLACK - low) / from_low;
    let above = (box_low - SLACK - high) / from_high;
    let starts = max(select(below, vec3<f32>(0.0), from_low > vec3<f32>(0.0)), select(vec3<f32>(0.0), above, from_high > vec3<f32>(0.0)));
    let ends = min(select(vec3<f32>(1.0), below, from_low > vec3<f32>(0.0)), select(above, vec3<f32>(1.0), from_high > vec3<f32>(0.0)));
    return max(max(starts.x, starts.y), max(starts.z, 0.0)) <= min(min(ends.x, ends.y), min(ends.z, 1.0));
}

/// A direction of 0 would divide by it.
fn not_zero(way: vec3<f32>) -> vec3<f32> {
    return select(way, vec3<f32>(1e-6), abs(way) < vec3<f32>(1e-6));
}

@vertex
fn vs_space(vertex: VertexInput, instance: InstanceInput, place: PlaceInput) -> SpaceVertex {
    let m = material_vertex(vertex, instance);
    let turn = vec2<f32>(cos(instance.rotation_origin.x), sin(instance.rotation_origin.x));
    let span = instance.size / instance.uv_size;
    let spans = vec4<f32>(span.x * turn, span.y * vec2<f32>(-turn.y, turn.x));
    let casters = casters_of(place.low.xyz, place.high.xyz, place.low.w == 1.0);
    return SpaceVertex(
        m.clip_position, m.tex_coords, m.tint, m.world_position, m.axes, m.target_uv,
        place.low, vec4<f32>(place.high.xyz, f32(casters.lamps)), spans,
        casters.boxes[0], casters.boxes[1], casters.boxes[2], casters.boxes[3],
    );
}

/// The middle of the pixel of the image that is shown. Such a pixel can reach over the edge of the box, so other points
/// of it would show another face.
fn texel_position(in: SpaceVertex) -> vec2<f32> {
    let size = vec2<f32>(textureDimensions(t_diffuse));
    let texel = in.tex_coords * size;
    let shift = (floor(texel) + 0.5 - texel) / size;
    if max(length(in.spans.xy) / size.x, length(in.spans.zw) / size.y) > LARGEST_TEXEL {
        return in.world_position;
    }
    return in.world_position + in.spans.xy * shift.x + in.spans.zw * shift.y;
}

/// A pixel of a sprite in space. \`right\` and \`up\` are the directions along the surface that go right and up in the picture.
struct Surface {
    at: vec3<f32>,
    normal: vec3<f32>,
    right: vec3<f32>,
    up: vec3<f32>,
};

/// The point at height \`z\` that is drawn at a pixel. The inverse of spaceToPixels() in runtime/spatial/iso-view.ts.
fn at_height(pixel: vec2<f32>, z: f32) -> vec3<f32> {
    let across = pixel.x / space.view.x;
    let down = (pixel.y + z * space.view.z / TILE) / space.view.y + 0.5;
    return vec3<f32>((down + across) * TILE, (down - across) * TILE, z);
}

fn surface_at(in: SpaceVertex) -> Surface {
    let pixel = texel_position(in);
    let low = in.low.xyz;
    let high = in.high.xyz;
    // The line of sight goes on by this for every step
    let away = vec3<f32>(-1.0, -1.0, -space.view.y / space.view.z);
    let half = sqrt(0.5);
    let across = vec3<f32>(half, -half, 0.0);
    let up = vec3<f32>(0.0, 0.0, 1.0);
    if in.low.w == 1.0 {
        let foot = at_height(pixel, low.z);
        let middle = (low + high) * 0.5;
        let at = foot + away * dot(foot.xy - middle.xy, vec2<f32>(0.5));
        return Surface(clamp(at, low, high), vec3<f32>(half, half, 0.0), across, up);
    }
    // Down from the height of the top until the point is behind both sides that face the viewer
    let start = at_height(pixel, high.z);
    let past = start.xy - high.xy;
    let at = clamp(start + away * max(max(past.x, past.y), 0.0), low, high);
    if max(past.x, past.y) <= 0.0 {
        return Surface(at, up, across, vec3<f32>(-half, -half, 0.0));
    }
    if past.x > past.y {
        return Surface(at, vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, -1.0, 0.0), up);
    }
    return Surface(at, vec3<f32>(0.0, 1.0, 0.0), vec3<f32>(1.0, 0.0, 0.0), up);
}

/// One of the words of \`Casters\`, from where the corners left it. Copying them into an array, and an index that is only known
/// here, cost time on a phone.
fn word_at(in: ptr<function, SpaceVertex>, at: u32) -> u32 {
    let low = select((*in).casters_0, (*in).casters_1, (at & 4u) != 0u);
    let high = select((*in).casters_2, (*in).casters_3, (at & 4u) != 0u);
    let found = select(vec4<u32>(0u), select(low, high, (at & 8u) != 0u), vec4<u32>(at & 3u) == vec4<u32>(0u, 1u, 2u, 3u));
    return found.x | found.y | found.z | found.w;
}

/// Whether one of the boxes of a lamp stops the line from \`at\` along \`way\` before its end. An upright picture stands inside
/// the box of its own body, so for those a box around \`at\` does not count.
fn blocked(at: vec3<f32>, way: vec3<f32>, upright: bool, sprite: ptr<function, SpaceVertex>, lamp: u32) -> bool {
    let along = not_zero(way);
    // Ground that is one large sprite. Counting is faster than looking for the next bit
    if ((u32((*sprite).high.w) >> (lamp + 8u)) & 1u) == 1u {
        for (var box = 0u; box < space.counts.y; box = box + 1u) {
            if stops(box, at, along, upright) {
                return true;
            }
        }
        return false;
    }
    let first = first_word(lamp);
    for (var word = 0u; word < words_of_lamp(); word = word + 1u) {
        let at_word = first + word;
        for (var bits = word_at(sprite, at_word); bits != 0u; bits = bits & (bits - 1u)) {
            if stops(word * 32u + firstTrailingBit(bits), at, along, upright) {
                return true;
            }
        }
    }
    return false;
}

fn stops(box: u32, at: vec3<f32>, along: vec3<f32>, upright: bool) -> bool {
    let low = space.boxes[box].low.xyz;
    let high = space.boxes[box].high.xyz;
    if space.counts.z == 0u {
        // Floors: only where the line goes through the height of its middle
        let t = ((low.z + high.z) * 0.5 - at.z) / along.z;
        let there = at.xy + along.xy * t;
        return t > 0.0 && t < 1.0 && all(there >= low.xy) && all(there < high.xy);
    }
    let a = (low - at) / along;
    let b = (high - at) / along;
    let near = max(max(min(a.x, b.x), min(a.y, b.y)), min(a.z, b.z));
    let far = min(min(max(a.x, b.x), max(a.y, b.y)), max(a.z, b.z));
    return near <= far && far > 0.0 && near < 1.0 && (near > 0.0 || !upright);
}

fn shade_space(given: SpaceVertex) -> vec4<f32> {
    var in = given; // \`blocked\` can only point to a variable
    let m = MaterialVertex(in.clip_position, in.tex_coords, in.tint, in.world_position, in.axes, in.target_uv);
    let normal = decode_normal(textureSample(normal_map, s_diffuse, in.tex_coords).rgb);
    let slope = normal.x * in.axes.xy + normal.y * in.axes.zw;
    let surface = surface_at(in);
    let upright = in.low.w == 1.0;
    // The relief as a direction in space. The picture goes down where the surface goes up.
    let relief = slope.x * surface.right - slope.y * surface.up;

    let lamps = u32(in.high.w);
    var light_color = space.ambient.rgb;
    for (var i = 0u; i < space.counts.x; i = i + 1u) {
        if ((lamps >> i) & 1u) == 0u {
            continue;
        }
        let light = space.lights[i];
        let start = surface.at + select(surface.normal * LIFT, vec3<f32>(0.0), upright);
        let way = light.pos_radius.xyz - start;
        let distance = max(length(way), 0.001);
        let toward = way / distance;
        // A flat picture has no back. It gets the same light from everywhere, and relief changes that, as in material.wgsl.
        let front = dot(surface.normal, toward);
        let facing = select(dot(relief + normal.z * surface.normal, toward), normal.z + dot(relief, toward), upright);
        if distance >= light.pos_radius.w || facing <= 0.0 || (front <= 0.0 && !upright) || blocked(start, way, upright, &in, i) {
            continue;
        }
        let part = distance / light.pos_radius.w;
        let ending = 1.0 - part * part * part * part;
        let near = TILE / distance;
        light_color += light.color_intensity.rgb * (light.color_intensity.a * facing * near * near * ending * ending);
    }
    return material_color(m, light_color);
}

@fragment
fn fs_space(in: SpaceVertex) -> @location(0) vec4<f32> {
    return shade_space(in);
}

// See fs_cutout in sprite.wgsl
@fragment
fn fs_space_cutout(in: SpaceVertex) -> @location(0) vec4<f32> {
    var color = vec4<f32>(0.0);
    // Half of the picture of an isometric tile is empty. A shader goes on after \`discard\`, so the light needs the other branch
    if textureSample(t_diffuse, s_diffuse, in.tex_coords).a * in.tint.a < 0.5 {
        discard;
    } else {
        color = vec4<f32>(shade_space(in).rgb, 1.0);
    }
    return color;
}
`,
  compose: `@group(0) @binding(0)
var t_light: texture_2d<f32>;

@group(0) @binding(1)
var s_light: sampler;

struct VertexOutput {
    @builtin(position) position: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) idx: u32) -> VertexOutput {
    var out: VertexOutput;
    let uv = vec2<f32>(f32((idx << 1u) & 2u), f32(idx & 2u));
    out.position = vec4<f32>(uv * 2.0 - 1.0, 0.0, 1.0);
    out.uv = vec2<f32>(uv.x, 1.0 - uv.y);
    return out;
}

@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
    let light = textureSample(t_light, s_light, in.uv);
    // Output the light color — blend state does the multiplication with dst
    return light;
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

/** The parts of the shader of an SDF shape. */
export const sdf = {
  primitives: `// ---- SDF Primitives ----

fn sd_circle(p: vec2<f32>, r: f32) -> f32 {
    return length(p) - r;
}

fn sd_box(p: vec2<f32>, b: vec2<f32>) -> f32 {
    let d = abs(p) - b;
    return length(max(d, vec2<f32>(0.0))) + min(max(d.x, d.y), 0.0);
}

fn sd_rounded_box(p: vec2<f32>, b: vec2<f32>, r: vec4<f32>) -> f32 {
    // r.x = top-left, r.y = top-right, r.z = bottom-right, r.w = bottom-left
    var radius = r.x;
    if (p.x > 0.0 && p.y > 0.0) { radius = r.y; }  // top-right
    else if (p.x > 0.0 && p.y < 0.0) { radius = r.z; }  // bottom-right
    else if (p.x < 0.0 && p.y < 0.0) { radius = r.w; }  // bottom-left
    let q = abs(p) - b + vec2<f32>(radius);
    return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - radius;
}

fn sd_segment(p: vec2<f32>, a: vec2<f32>, b: vec2<f32>) -> f32 {
    let pa = p - a;
    let ba = b - a;
    let h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    return length(pa - ba * h);
}

fn sd_capsule(p: vec2<f32>, a: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    return sd_segment(p, a, b) - r;
}

fn sd_equilateral_triangle(p_in: vec2<f32>, r: f32) -> f32 {
    let k = sqrt(3.0);
    var p = p_in;
    p.x = abs(p.x) - r;
    p.y = p.y + r / k;
    if (p.x + k * p.y > 0.0) {
        p = vec2<f32>(p.x - k * p.y, -k * p.x - p.y) / 2.0;
    }
    p.x -= clamp(p.x, -2.0 * r, 0.0);
    return -length(p) * sign(p.y);
}

fn sd_ring(p: vec2<f32>, r: f32, thickness: f32) -> f32 {
    return abs(length(p) - r) - thickness;
}

fn sd_ellipse(p: vec2<f32>, ab: vec2<f32>) -> f32 {
    // Approximate ellipse SDF via scaling
    let scaled = p / ab;
    let d = length(scaled) - 1.0;
    return d * min(ab.x, ab.y);
}

fn sd_hexagon(p_in: vec2<f32>, r: f32) -> f32 {
    let k = vec3<f32>(-0.866025404, 0.5, 0.577350269);
    var p = abs(p_in);
    p = p - 2.0 * min(dot(k.xy, p), 0.0) * k.xy;
    p = p - vec2<f32>(clamp(p.x, -k.z * r, k.z * r), r);
    return length(p) * sign(p.y);
}

fn sd_star5(p_in: vec2<f32>, r: f32, rf: f32) -> f32 {
    let k1 = vec2<f32>(0.809016994, -0.587785252);
    let k2 = vec2<f32>(-k1.x, k1.y);
    var p = vec2<f32>(abs(p_in.x), p_in.y);
    p = p - 2.0 * max(dot(k1, p), 0.0) * k1;
    p = p - 2.0 * max(dot(k2, p), 0.0) * k2;
    p = vec2<f32>(abs(p.x), p.y - r);
    let ba = rf * vec2<f32>(-k1.y, k1.x) - vec2<f32>(0.0, 1.0);
    let h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
    return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}

fn sd_cross(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    var pp = abs(p);
    if (pp.y > pp.x) { pp = pp.yx; }
    let q = pp - b;
    let k = max(q.y, q.x);
    let w = select(vec2<f32>(b.y - pp.x, -k), q, k > 0.0);
    return sign(k) * length(max(w, vec2<f32>(0.0))) + r;
}

fn sd_triangle(p: vec2<f32>, p0: vec2<f32>, p1: vec2<f32>, p2: vec2<f32>) -> f32 {
    let e0 = p1 - p0;
    let e1 = p2 - p1;
    let e2 = p0 - p2;
    let v0 = p - p0;
    let v1 = p - p1;
    let v2 = p - p2;
    let pq0 = v0 - e0 * clamp(dot(v0, e0) / dot(e0, e0), 0.0, 1.0);
    let pq1 = v1 - e1 * clamp(dot(v1, e1) / dot(e1, e1), 0.0, 1.0);
    let pq2 = v2 - e2 * clamp(dot(v2, e2) / dot(e2, e2), 0.0, 1.0);
    let s = sign(e0.x * e2.y - e0.y * e2.x);
    let d0 = vec2<f32>(dot(pq0, pq0), s * (v0.x * e0.y - v0.y * e0.x));
    let d1 = vec2<f32>(dot(pq1, pq1), s * (v1.x * e1.y - v1.y * e1.x));
    let d2 = vec2<f32>(dot(pq2, pq2), s * (v2.x * e2.y - v2.y * e2.x));
    let d = min(min(d0, d1), d2);
    return -sqrt(d.x) * sign(d.y);
}

fn sd_egg(p_in: vec2<f32>, ra: f32, rb: f32) -> f32 {
    // Egg shape: ra is the main radius, rb is the bulge factor
    let k = sqrt(3.0);
    var p = vec2<f32>(abs(p_in.x), -p_in.y);  // flip Y for our coordinate system
    let r = ra - rb;
    if (p.y < 0.0) {
        return length(p) - r - rb;
    } else if (k * (p.x + r) < p.y) {
        return length(vec2<f32>(p.x, p.y - k * r)) - rb;
    } else {
        return length(vec2<f32>(p.x + r, p.y)) - 2.0 * r - rb;
    }
}

fn sd_heart(p_in: vec2<f32>, size: f32) -> f32 {
    // Normalize to unit heart, flip Y so point is at bottom
    var p = vec2<f32>(abs(p_in.x), p_in.y) / size;
    // IQ's heart SDF (modified for our coordinate system)
    if (p.y + p.x > 1.0) {
        return (sqrt(dot(p - vec2<f32>(0.25, 0.75), p - vec2<f32>(0.25, 0.75))) - sqrt(2.0) / 4.0) * size;
    }
    return sqrt(min(
        dot(p - vec2<f32>(0.0, 1.0), p - vec2<f32>(0.0, 1.0)),
        dot(p - 0.5 * max(p.x + p.y, 0.0), p - 0.5 * max(p.x + p.y, 0.0))
    )) * sign(p.x - p.y) * size;
}

fn sd_moon(p_in: vec2<f32>, d: f32, ra: f32, rb: f32) -> f32 {
    var p = vec2<f32>(p_in.x, abs(p_in.y));
    let a = (ra * ra - rb * rb + d * d) / (2.0 * d);
    let b = sqrt(max(ra * ra - a * a, 0.0));
    if (d * (p.x * b - p.y * a) > d * d * max(b - p.y, 0.0)) {
        return length(p - vec2<f32>(a, b));
    }
    return max(length(p) - ra, -(length(p - vec2<f32>(d, 0.0)) - rb));
}

fn sd_pentagon(p_in: vec2<f32>, r: f32) -> f32 {
    // Regular pentagon SDF
    let k = vec3<f32>(0.809016994, 0.587785252, 0.726542528);
    var p = vec2<f32>(abs(p_in.x), -p_in.y);  // flip Y for our coordinate system
    p = p - 2.0 * min(dot(vec2<f32>(-k.x, k.y), p), 0.0) * vec2<f32>(-k.x, k.y);
    p = p - 2.0 * min(dot(vec2<f32>(k.x, k.y), p), 0.0) * vec2<f32>(k.x, k.y);
    p = p - vec2<f32>(clamp(p.x, -r * k.z, r * k.z), r);
    return length(p) * sign(p.y);
}

fn sd_star(p_in: vec2<f32>, r: f32, n: f32, inner_ratio: f32) -> f32 {
    // n-pointed star with inner radius = r * inner_ratio
    // Based on IQ's approach but with inner_ratio parameter
    let pi = 3.141592653;
    let an = pi / n;  // half angle between points

    // Map to first sector using polar coordinates
    let angle = atan2(p_in.y, p_in.x);
    // Use fract-based modulo for correct handling of negative angles
    let sector = (angle / (2.0 * an));
    let sector_fract = sector - floor(sector);
    let bn = sector_fract * 2.0 * an - an;

    // Transform point to first sector
    let radius = length(p_in);
    var p = vec2<f32>(radius * cos(bn), abs(radius * sin(bn)));

    // Outer tip at (r, 0), inner valley at angle an
    let inner_r = r * inner_ratio;

    // Vector from outer tip to inner valley
    let tip = vec2<f32>(r, 0.0);
    let valley = vec2<f32>(inner_r * cos(an), inner_r * sin(an));

    // Distance to the edge line segment
    p = p - tip;
    let edge = valley - tip;
    let h = clamp(dot(p, edge) / dot(edge, edge), 0.0, 1.0);
    p = p - edge * h;

    // Sign: negative inside, positive outside
    // p.x < 0 means we're past the edge toward center (inside)
    return length(p) * sign(p.x);
}

// ---- Transform Operations ----

fn rotate_rad(p: vec2<f32>, angle: f32) -> vec2<f32> {
    let c = cos(angle);
    let s = sin(angle);
    return vec2<f32>(p.x * c - p.y * s, p.x * s + p.y * c);
}

fn op_symmetry_x(p: vec2<f32>) -> vec2<f32> {
    return vec2<f32>(abs(p.x), p.y);
}

// ---- Composition Operations ----

fn op_union(d1: f32, d2: f32) -> f32 {
    return min(d1, d2);
}

fn op_subtract(d1: f32, d2: f32) -> f32 {
    return max(d1, -d2);
}

fn op_intersect(d1: f32, d2: f32) -> f32 {
    return max(d1, d2);
}

fn op_smooth_union(d1: f32, d2: f32, k: f32) -> f32 {
    let h = clamp(0.5 + 0.5 * (d2 - d1) / k, 0.0, 1.0);
    return mix(d2, d1, h) - k * h * (1.0 - h);
}

fn op_smooth_subtract(d1: f32, d2: f32, k: f32) -> f32 {
    let h = clamp(0.5 - 0.5 * (d1 + d2) / k, 0.0, 1.0);
    return mix(d1, -d2, h) + k * h * (1.0 - h);
}

fn op_smooth_intersect(d1: f32, d2: f32, k: f32) -> f32 {
    let h = clamp(0.5 - 0.5 * (d2 - d1) / k, 0.0, 1.0);
    return mix(d2, d1, h) + k * h * (1.0 - h);
}

fn op_round(d: f32, r: f32) -> f32 {
    return d - r;
}

fn op_annular(d: f32, r: f32) -> f32 {
    return abs(d) - r;
}

fn op_repeat(p: vec2<f32>, spacing: vec2<f32>) -> vec2<f32> {
    return p - spacing * round(p / spacing);
}

fn op_translate(p: vec2<f32>, offset: vec2<f32>) -> vec2<f32> {
    return p - offset;
}

fn op_rotate(p: vec2<f32>, angle: f32) -> vec2<f32> {
    let c = cos(angle);
    let s = sin(angle);
    return vec2<f32>(p.x * c + p.y * s, -p.x * s + p.y * c);
}

fn op_scale(p: vec2<f32>, s: f32) -> vec2<f32> {
    return p / s;
}
`,
  shader: `// Auto-generated SDF shader
// Expression: {sdf_expr}

// A color of the API is what a color picker shows (sRGB). A shader works with amounts of light, and turns one into the
// other here, once. This comes before every shader that is given a color.
fn to_linear(color: vec3<f32>) -> vec3<f32> {
    return select(pow((color + 0.055) / 1.055, vec3<f32>(2.4)), color / 12.92, color <= vec3<f32>(0.04045));
}

{SDF_PRIMITIVES_WGSL}

// ---- Bindings ----

struct CameraUniform {
    view_proj: mat4x4<f32>,
};

@group(0) @binding(0)
var<uniform> camera: CameraUniform;

struct TimeUniform {
    time: f32,
};

@group(1) @binding(0)
var<uniform> time_data: TimeUniform;

// ---- Vertex stage ----

struct VertexInput {
    @location(0) position: vec2<f32>,
    @location(1) uv: vec2<f32>,
};

struct InstanceInput {
    @location(2) inst_position: vec2<f32>,
    @location(3) inst_bounds: f32,
    @location(4) inst_rotation: f32,
    @location(5) inst_scale: f32,
    @location(6) inst_opacity: f32,
    @location(7) inst_pad: vec2<f32>,
    @location(8) inst_color: vec4<f32>,
};

struct VertexOutput {
    @builtin(position) clip_position: vec4<f32>,
    @location(0) local_pos: vec2<f32>,
    @location(1) v_opacity: f32,
    @location(2) v_bounds: f32,
    @location(3) v_color: vec4<f32>,
    @location(4) v_scale: f32,
};

@vertex
fn vs_main(vertex: VertexInput, instance: InstanceInput) -> VertexOutput {
    var out: VertexOutput;

    let scaled_bounds = instance.inst_bounds * instance.inst_scale;

    // Quad vertex in local space: vertex.position is in [-1, 1]
    // Scale the quad for visual scaling
    var pos = vertex.position * scaled_bounds;

    // Apply instance rotation around center
    let cos_r = cos(instance.inst_rotation);
    let sin_r = sin(instance.inst_rotation);
    let rotated = vec2<f32>(
        pos.x * cos_r - pos.y * sin_r,
        pos.x * sin_r + pos.y * cos_r,
    );

    // Translate to world position
    let world_xy = rotated + instance.inst_position;
    let world = vec4<f32>(world_xy.x, world_xy.y, 0.0, 1.0);
    out.clip_position = camera.view_proj * world;

    // Pass local-space coordinate to fragment WITHOUT scale
    // This ensures SDF is evaluated in original coordinate space
    // Flip Y to match Arcane's screen coordinate system (Y=0 at top, Y increases down)
    out.local_pos = vec2<f32>(vertex.position.x, -vertex.position.y) * instance.inst_bounds;
    out.v_opacity = instance.inst_opacity;
    out.v_bounds = instance.inst_bounds;
    out.v_scale = instance.inst_scale;
    out.v_color = instance.inst_color;

    return out;
}

// ---- Fragment stage ----

@fragment
fn fs_main(in: VertexOutput) -> @location(0) vec4<f32> {
    let p = in.local_pos;
    let in_bounds = in.v_bounds;
    let in_opacity = in.v_opacity;
    let in_color = in.v_color;
    let in_scale = in.v_scale;
    let time = time_data.time;

    // Evaluate the SDF expression, then scale the distance for proper anti-aliasing
    let d = {sdf_expr} * in_scale;

    // Apply fill
    var out_color: vec4<f32>;
{fill_code}

    return out_color;
}
`,
  fills: {
    solid: `// Solid fill with adaptive AA (fwidth-based)
    let fill_color = vec4<f32>({:.6}, {:.6}, {:.6}, {:.6});
    let aa_width = fwidth(d) * 0.5;
    let aa = 1.0 - smoothstep(-aa_width, aa_width, d);
    out_color = vec4<f32>(to_linear(fill_color.rgb), fill_color.a * aa * in_opacity);
`,
    outline: `// Outline fill with adaptive AA (fwidth-based)
    let outline_color = vec4<f32>({:.6}, {:.6}, {:.6}, {:.6});
    let half_t = {:.6};
    let aa_width = fwidth(d) * 0.5;
    let aa_outer = 1.0 - smoothstep(-aa_width, aa_width, abs(d) - half_t);
    out_color = vec4<f32>(to_linear(outline_color.rgb), outline_color.a * aa_outer * in_opacity);
`,
    solid_outline: `// Solid + outline fill with adaptive AA (fwidth-based)
    let fill_color = vec4<f32>({:.6}, {:.6}, {:.6}, {:.6});
    let outline_color = vec4<f32>({:.6}, {:.6}, {:.6}, {:.6});
    let outline_t = {:.6};
    let aa_width = fwidth(d) * 0.5;
    let aa_fill = 1.0 - smoothstep(-aa_width, aa_width, d);
    let aa_outline = 1.0 - smoothstep(-aa_width, aa_width, abs(d) - outline_t);
    // Inside the shape: fill color. On the edge: outline color.
    let is_inside = smoothstep(aa_width, -aa_width, d + outline_t);
    // A pixel on the border between them shows light of both
    let base = mix(to_linear(outline_color.rgb), to_linear(fill_color.rgb), is_inside);
    let base_a = mix(outline_color.a, fill_color.a, is_inside);
    let alpha = max(aa_fill, aa_outline);
    out_color = vec4<f32>(base, base_a * alpha * in_opacity);
`,
    gradient: `// Gradient fill with adaptive AA (fwidth-based)
    let grad_from = vec4<f32>({:.6}, {:.6}, {:.6}, {:.6});
    let grad_to = vec4<f32>({:.6}, {:.6}, {:.6}, {:.6});
    let grad_angle = {:.6};
    let grad_scale = {:.6};
    let grad_dir = vec2<f32>(cos(grad_angle), sin(grad_angle));
    // Map local-space p through the gradient direction, normalized to 0..1
    // Scale > 1 makes the gradient span a smaller region (tighter fit to shape)
    let grad_t = clamp(dot(p / in_bounds, grad_dir) * grad_scale * 0.5 + 0.5, 0.0, 1.0);
    // Between two colors go colors, as in CSS and drawing programs. Light in between would look too bright
    let grad_color = mix(grad_from, grad_to, grad_t);
    let aa_width = fwidth(d) * 0.5;
    let aa = 1.0 - smoothstep(-aa_width, aa_width, d);
    out_color = vec4<f32>(to_linear(grad_color.rgb), grad_color.a * aa * in_opacity);
`,
    glow: `// Glow fill
    let glow_color = vec4<f32>({:.6}, {:.6}, {:.6}, {:.6});
    let glow_intensity = {:.6};
    // Exponential falloff: higher intensity = tighter glow
    // Inside shape (d <= 0): full opacity
    // Outside shape (d > 0): exponential decay based on intensity
    let glow_alpha = exp(-max(d, 0.0) * glow_intensity);
    out_color = vec4<f32>(to_linear(glow_color.rgb), glow_color.a * glow_alpha * in_opacity);
`,
    cosine_palette: `// Cosine palette fill with adaptive AA (fwidth-based)
    let pal_a = vec3<f32>({:.6}, {:.6}, {:.6});
    let pal_b = vec3<f32>({:.6}, {:.6}, {:.6});
    let pal_c = vec3<f32>({:.6}, {:.6}, {:.6});
    let pal_d = vec3<f32>({:.6}, {:.6}, {:.6});
    // t derived from distance, normalized by bounds
    let pal_t = d / in_bounds;
    let pal_color = pal_a + pal_b * cos(6.283185 * (pal_c * pal_t + pal_d));
    let aa_width = fwidth(d) * 0.5;
    let aa = 1.0 - smoothstep(-aa_width, aa_width, d);
    out_color = vec4<f32>(to_linear(clamp(pal_color, vec3<f32>(0.0), vec3<f32>(1.0))), aa * in_opacity);
`,
  },
};
