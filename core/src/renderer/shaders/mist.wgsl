// Shows the mist of drawMist(). It comes after sprite.wgsl, material.wgsl and space_light.wgsl, and uses their sprites in
// space, their lamps and the boxes that stop light. Three passes:
//
// 1. "reach": how high above the floor of the mist the line of sight of each dot ends, at a sprite in space
// 2. "mist": looks through the mist from its top down to there. A dot is larger than a pixel, so this is cheap
// 3. "over": puts the picture over the world, smooth between the dots

/// Slices of mist that a line of sight goes through at most.
const SLICES: i32 = 18;
/// Steps of height in `reach`, which has 11 bits for a whole number.
const REACH_STEPS: f32 = 500.0;

/// Numbers of the picture. `pictureNumbers` in runtime/rendering/mist.ts packs them. The area is in units of space, the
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

/// As `vs_space`, without looking for boxes, because nothing is lit here.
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

/// Light on a drop of mist: that of `shade_space` without a side that it looks to.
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
