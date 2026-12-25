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
    @location(6) @interpolate(flat) high: vec4<f32>, // w has the lamps of `Casters`
    // How far the picture goes along u (xy) and along v (zw)
    @location(7) @interpolate(flat) spans: vec4<f32>,
    // See `Casters`. A vertex cannot hand over an array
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

/// The words of one of the vectors, with this bit if the word is among them. `boxes[word / 4u][word % 4u] |= bit` says the
/// same, but DirectX cannot write to a place that it does not know in advance. It then unrolls the loops, and gives up.
fn in_vector(vector: u32, word: u32, bit: u32) -> vec4<u32> {
    return select(vec4<u32>(0u), vec4<u32>(bit), vec4<u32>(word) == vector * 4u + vec4<u32>(0u, 1u, 2u, 3u));
}

/// Whether `blocked` could say yes for a pixel of the sprite. It may be wrong in one direction only.
fn can_shade(box: u32, lamp: vec3<f32>, low: vec3<f32>, high: vec3<f32>, upright: bool) -> bool {
    var box_low = space.boxes[box].low.xyz;
    var box_high = space.boxes[box].high.xyz;
    if space.counts.z == 0u {
        box_low.z = (box_low.z + box_high.z) * 0.5;
        box_high.z = box_low.z;
    }
    if upright {
        // Nothing around the whole figure counts, see `blocked`
        let around = space.counts.z == 1u && all(box_low <= low) && all(high <= box_high);
        return !around && between(box_low, box_high, lamp, low, high);
    }
    // One side after the other, because the box of the sprite itself is behind each of them
    return (lamp.x > high.x && between(box_low, box_high, lamp, vec3<f32>(high.x, low.yz), high))
        || (lamp.y > high.y && between(box_low, box_high, lamp, vec3<f32>(low.x, high.y, low.z), high))
        || (lamp.z > high.z && between(box_low, box_high, lamp, vec3<f32>(low.xy, high.z), high));
}

/// Whether a box reaches into the space between a lamp and the points from `low` to `high`.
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

/// One of the words of `Casters`, from where the corners left it. Copying them into an array, and an index that is only known
/// here, cost time on a phone.
fn word_at(in: ptr<function, SpaceVertex>, at: u32) -> u32 {
    let low = select((*in).casters_0, (*in).casters_1, (at & 4u) != 0u);
    let high = select((*in).casters_2, (*in).casters_3, (at & 4u) != 0u);
    let found = select(vec4<u32>(0u), select(low, high, (at & 8u) != 0u), vec4<u32>(at & 3u) == vec4<u32>(0u, 1u, 2u, 3u));
    return found.x | found.y | found.z | found.w;
}

/// Whether one of the boxes of a lamp stops the line from `at` along `way` before its end. An upright picture stands inside
/// the box of its own body, so for those a box around `at` does not count.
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
    var in = given; // `blocked` can only point to a variable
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
    // Half of the picture of an isometric tile is empty. A shader goes on after `discard`, so the light needs the other branch
    if textureSample(t_diffuse, s_diffuse, in.tex_coords).a * in.tint.a < 0.5 {
        discard;
    } else {
        color = vec4<f32>(shade_space(in).rgb, 1.0);
    }
    return color;
}
