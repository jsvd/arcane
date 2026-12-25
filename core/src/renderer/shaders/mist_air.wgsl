// Moves the air of drawMist(): a grid over the floor, seen from above. It holds the speed of the air, how much mist lies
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

/// Numbers of a step. `stepNumbers` in runtime/rendering/mist.ts packs them. Everything is in units of space, from the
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

/// A number from 0 to 1 for a point of a grid that repeats after `size`.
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
