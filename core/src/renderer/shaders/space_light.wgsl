// Sprites that say where they are in space, for frames with lights that have a height. This is compiled together
// with sprite.wgsl and material.wgsl, whose bindings it keeps. Sprites without a place never use it.

const MAX_SPACE_LIGHTS: u32 = 8u;
const MAX_SPACE_BOXES: u32 = 256u;
/// Units of space to a tile, and the distance at which an intensity of 1 is full light.
const TILE: f32 = 64.0;
/// Light is the same all over a pixel of the image, up to this size of one. A larger one is not pixel art, but a plain color.
const LARGEST_TEXEL: f32 = 4.0;
/// How far a line to a light starts from its surface, so that rounding does not put it inside.
const LIFT: f32 = 0.05;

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
    @location(6) @interpolate(flat) high: vec4<f32>,
    // How far the picture goes along u (xy) and along v (zw)
    @location(7) @interpolate(flat) spans: vec4<f32>,
};

@vertex
fn vs_space(vertex: VertexInput, instance: InstanceInput, place: PlaceInput) -> SpaceVertex {
    let m = material_vertex(vertex, instance);
    let turn = vec2<f32>(cos(instance.rotation_origin.x), sin(instance.rotation_origin.x));
    let span = instance.size / instance.uv_size;
    let spans = vec4<f32>(span.x * turn, span.y * vec2<f32>(-turn.y, turn.x));
    return SpaceVertex(
        m.clip_position, m.tex_coords, m.tint, m.world_position, m.axes, m.target_uv, place.low, place.high, spans,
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

/// A pixel of a sprite in space. `right` and `up` are the directions along the surface that go right and up in the picture.
struct Surface {
    at: vec3<f32>,
    normal: vec3<f32>,
    right: vec3<f32>,
    up: vec3<f32>,
};

/// The point at height `z` that is drawn at a pixel. The inverse of spaceToPixels() in runtime/spatial/iso-view.ts.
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

/// Whether a box stops the line from `at` along `way` before its end. An upright picture stands inside the box of its
/// own body, so for those a box around `at` does not count.
fn blocked(at: vec3<f32>, way: vec3<f32>, upright: bool) -> bool {
    // A direction of 0 would divide by it
    let along = select(way, vec3<f32>(1e-6), abs(way) < vec3<f32>(1e-6));
    for (var i = 0u; i < space.counts.y; i = i + 1u) {
        let low = space.boxes[i].low.xyz;
        let high = space.boxes[i].high.xyz;
        if space.counts.z == 0u {
            // Floors: only where the line goes through the height of its middle
            let t = ((low.z + high.z) * 0.5 - at.z) / along.z;
            let there = at.xy + along.xy * t;
            if t > 0.0 && t < 1.0 && all(there >= low.xy) && all(there < high.xy) {
                return true;
            }
            continue;
        }
        let a = (low - at) / along;
        let b = (high - at) / along;
        let near = max(max(min(a.x, b.x), min(a.y, b.y)), min(a.z, b.z));
        let far = min(min(max(a.x, b.x), max(a.y, b.y)), max(a.z, b.z));
        if near <= far && far > 0.0 && near < 1.0 && (near > 0.0 || !upright) {
            return true;
        }
    }
    return false;
}

fn shade_space(in: SpaceVertex) -> vec4<f32> {
    let m = MaterialVertex(in.clip_position, in.tex_coords, in.tint, in.world_position, in.axes, in.target_uv);
    let normal = decode_normal(textureSample(normal_map, s_diffuse, in.tex_coords).rgb);
    let slope = normal.x * in.axes.xy + normal.y * in.axes.zw;
    let surface = surface_at(in);
    let upright = in.low.w == 1.0;
    // The relief as a direction in space. The picture goes down where the surface goes up.
    let relief = slope.x * surface.right - slope.y * surface.up;

    var light_color = space.ambient.rgb;
    for (var i = 0u; i < space.counts.x; i = i + 1u) {
        let light = space.lights[i];
        let start = surface.at + select(surface.normal * LIFT, vec3<f32>(0.0), upright);
        let way = light.pos_radius.xyz - start;
        let distance = max(length(way), 0.001);
        let toward = way / distance;
        // A flat picture has no back. It gets the same light from everywhere, and relief changes that, as in material.wgsl.
        let front = dot(surface.normal, toward);
        let facing = select(dot(relief + normal.z * surface.normal, toward), normal.z + dot(relief, toward), upright);
        if distance >= light.pos_radius.w || facing <= 0.0 || (front <= 0.0 && !upright) || blocked(start, way, upright) {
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
    let color = shade_space(in);
    if color.a < 0.5 {
        discard;
    }
    return vec4<f32>(color.rgb, 1.0);
}
