/** The WGSL of the mist. The grid lies on the floor, seen from above. The picture looks through it along the view. */

/** Cells along each side, unless a test asks for another number. A cell is 2 2/3 units, so walls end between cells. */
export const CELLS = 120;
/** Rounds that spread the pressure. The last pressure is the first guess, so a few are enough. */
export const ROUNDS = 16;
export const MAX_BODIES = 4, MAX_BLOCKS = 8, MAX_LAMPS = 4, MAX_BOXES = 48, MAX_COVERS = 8;

export const flowShader = (cells: number) => `
const N = ${cells};
const FLOOR = 320.0;
const CELL = FLOOR / f32(N);

struct Body { at: vec2f, speed: vec2f, radius: f32, push: f32, pad: vec2f };
struct Step {
  dt: f32, time: f32,
  fresh: vec2f,                 // 1 in the step in which the first or second memory starts again
  gust: vec4f,                  // where, how far, and how much air comes out of it
  counts: vec4u,                // bodies
  bodies: array<Body, ${MAX_BODIES}>,
};
@group(0) @binding(0) var<uniform> now: Step;
@group(0) @binding(1) var linear: sampler;
@group(0) @binding(2) var flow: texture_2d<f32>;       // speed in units a second, and how much mist
@group(0) @binding(3) var memory: texture_2d<f32>;     // two ways back to where this air was
@group(0) @binding(4) var pressure: texture_2d<f32>;
@group(0) @binding(5) var gain: texture_2d<f32>;       // how much air has to leave a cell
@group(0) @binding(6) var flow_out: texture_storage_2d<rgba16float, write>;
@group(0) @binding(7) var memory_out: texture_storage_2d<rgba16float, write>;
@group(0) @binding(8) var number_out: texture_storage_2d<r32float, write>;
@group(0) @binding(9) var walls: texture_2d<f32>;      // 1 where a wall stands

fn middle(c: vec2i) -> vec2f { return (vec2f(c) + 0.5) * CELL; }
fn outside(c: vec2i) -> bool { return any(c < vec2i(0)) || any(c >= vec2i(N)); }
fn wall(c: vec2i) -> bool { return textureLoad(walls, c, 0).x > 0.5; }
/** How much mist lies here when nobody comes. Less towards the open edges. */
fn rest(p: vec2f) -> f32 {
  let edge = min(min(p.x, p.y), min(FLOOR - p.x, FLOOR - p.y));
  return smoothstep(0.0, 34.0, edge);
}
fn speed(beside: vec2i) -> vec2f {
  let c = clamp(beside, vec2i(0), vec2i(N - 1));
  return select(textureLoad(flow, c, 0).xy, vec2f(0.0), wall(c));
}
fn turning(c: vec2i) -> f32 {
  return (speed(c + vec2i(1, 0)).y - speed(c - vec2i(1, 0)).y - speed(c + vec2i(0, 1)).x + speed(c - vec2i(0, 1)).x) / (2.0 * CELL);
}

/** The air carries itself, the mist and its memory. Then bodies push it. */
@compute @workgroup_size(8, 8) fn carry(@builtin(global_invocation_id) id: vec3u) {
  let c = vec2i(id.xy);
  if outside(c) { return; }
  let p = middle(c);
  if wall(c) {
    textureStore(flow_out, c, vec4f(0.0, 0.0, rest(p), 0.0));
    textureStore(memory_out, c, vec4f(0.0));
    return;
  }
  let origin = p - textureLoad(flow, c, 0).xy * now.dt;
  let was = textureSampleLevel(flow, linear, origin / FLOOR, 0.0);
  var v = was.xy;
  var mist = was.z;
  let back = textureSampleLevel(memory, linear, origin / FLOOR, 0.0) + (p - origin).xyxy;
  textureStore(memory_out, c, back * vec4f(1.0 - now.fresh.xx, 1.0 - now.fresh.yy));

  // Small whirls get lost between the cells. Give them some of their speed back
  let here = turning(c);
  let more = vec2f(abs(turning(c + vec2i(1, 0))) - abs(turning(c - vec2i(1, 0))), abs(turning(c + vec2i(0, 1))) - abs(turning(c - vec2i(0, 1))));
  v += vec2f(more.y, -more.x) / (length(more) + 0.5) * here * CELL * 7.0 * now.dt;

  // A slow draft, so that still mist lives. It has no sources: it is the turn of a field of waves
  let a = p * 0.021 + vec2f(now.time * 0.11, -now.time * 0.07);
  let draft = vec2f(cos(a.y + sin(a.x * 1.7)), sin(a.x * 1.3 - now.time * 0.05)) * 7.0;
  v = mix(draft, v, exp(-0.55 * now.dt));
  mist += (rest(p) - mist) * (1.0 - exp(-0.2 * now.dt));

  for (var i = 0u; i < now.counts.x; i++) {
    let body = now.bodies[i];
    let far = distance(p, body.at);
    // Only the middle takes the air along. A wider one would pull its own hole behind it, and leave no trail
    v = mix(v, body.speed, smoothstep(body.radius * 0.6, body.radius * 0.3, far) * body.push);
    // Whoever walks lifts the mist away. Whoever stands is surrounded by it
    let inside = smoothstep(body.radius + 5.0, body.radius - 5.0, far);
    mist *= 1.0 - inside * min(body.push * 3.0, 1.0) * min(length(body.speed) / 90.0, 1.0) * min(now.dt * 22.0, 1.0);
  }
  let blown = exp(-dot(p - now.gust.xy, p - now.gust.xy) / (now.gust.z * now.gust.z + 0.01)) * now.gust.w;
  mist *= exp(-blown * 0.6 * now.dt);
  textureStore(flow_out, c, vec4f(clamp(v, vec2f(-420.0), vec2f(420.0)), mist, 0.0));
}

/** What flows out of a cell more than into it. A gust brings new air. */
@compute @workgroup_size(8, 8) fn measure(@builtin(global_invocation_id) id: vec3u) {
  let c = vec2i(id.xy);
  if outside(c) { return; }
  let out = (speed(c + vec2i(1, 0)).x - speed(c - vec2i(1, 0)).x + speed(c + vec2i(0, 1)).y - speed(c - vec2i(0, 1)).y) / (2.0 * CELL);
  let way = middle(c) - now.gust.xy;
  textureStore(number_out, c, vec4f(out - now.gust.w * exp(-dot(way, way) / (now.gust.z * now.gust.z + 0.01)), 0.0, 0.0, 0.0));
}

/** The pressure beyond the edge is 0, because the room is open. A wall gives back that of the cell. */
fn pressure_at(c: vec2i, own: f32) -> f32 {
  if outside(c) { return 0.0; }
  if wall(c) { return own; }
  return textureLoad(pressure, c, 0).x;
}
@compute @workgroup_size(8, 8) fn spread(@builtin(global_invocation_id) id: vec3u) {
  let c = vec2i(id.xy);
  if outside(c) { return; }
  let own = textureLoad(pressure, c, 0).x;
  let around = pressure_at(c + vec2i(1, 0), own) + pressure_at(c - vec2i(1, 0), own) + pressure_at(c + vec2i(0, 1), own) + pressure_at(c - vec2i(0, 1), own);
  textureStore(number_out, c, vec4f((around - textureLoad(gain, c, 0).x * CELL * CELL) * 0.25, 0.0, 0.0, 0.0));
}

/** Air flows from high pressure to low, and then no cell gains or loses any. */
@compute @workgroup_size(8, 8) fn settle(@builtin(global_invocation_id) id: vec3u) {
  let c = vec2i(id.xy);
  if outside(c) { return; }
  let was = textureLoad(flow, c, 0);
  let own = textureLoad(pressure, c, 0).x;
  let slope = vec2f(pressure_at(c + vec2i(1, 0), own) - pressure_at(c - vec2i(1, 0), own), pressure_at(c + vec2i(0, 1), own) - pressure_at(c - vec2i(0, 1), own)) / (2.0 * CELL);
  textureStore(flow_out, c, vec4f(select(was.xy - slope, vec2f(0.0), wall(c)), was.zw));
}
`;

export const pictureShader = `
const FLOOR = 320.0;
const HEIGHT = 52.0;            // units, of the highest billows. A hero is 96
const SLICES = array(7, 18);     // with large dots, and smooth

struct Lamp { at: vec4f, color: vec4f };
struct Block { low: vec4f, high: vec4f };
struct Cover { place: vec4f, image: vec4f };   // left, top, dots to a texel, x + y in space; place and size in the atlas
struct Look {
  origin: vec2f, dot: f32, flows: f32,         // the pixel of the art at the first dot, and its size
  parts: vec2f, time: f32, soft: f32,          // how much each memory counts, and 1 without steps of opacity
  ambient: vec4f,
  counts: vec4u,                               // lamps, boxes that stop light, blocks that hide mist, covers
  lamps: array<Lamp, ${MAX_LAMPS}>,
  boxes: array<Block, ${MAX_BOXES}>,
  blocks: array<Block, ${MAX_BLOCKS}>,
  covers: array<Cover, ${MAX_COVERS}>,
};
@group(0) @binding(0) var<uniform> look: Look;
@group(0) @binding(1) var linear: sampler;
@group(0) @binding(2) var repeating: sampler;
@group(0) @binding(3) var flow: texture_2d<f32>;
@group(0) @binding(4) var memory: texture_2d<f32>;
@group(0) @binding(5) var noise: texture_2d<f32>;
@group(0) @binding(6) var atlas: texture_2d<f32>;

@vertex fn whole(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(f32(i & 1u) * 4.0 - 1.0, f32(i >> 1u) * 4.0 - 1.0, 0.0, 1.0);
}

/** Whether a box stands between a point and a lamp. */
fn shaded(at: vec3f, way: vec3f) -> bool {
  let along = select(way, vec3f(1e-6), abs(way) < vec3f(1e-6));
  for (var i = 0u; i < look.counts.y; i++) {
    let a = (look.boxes[i].low.xyz - at) / along;
    let b = (look.boxes[i].high.xyz - at) / along;
    let near = max(max(min(a.x, b.x), min(a.y, b.y)), min(a.z, b.z));
    let far = min(min(max(a.x, b.x), max(a.y, b.y)), max(a.z, b.z));
    if near <= far && far > 0.0 && near < 1.0 { return true; }
  }
  return false;
}
/** Light on a drop of mist: that of the engine for surfaces, without a side that it looks to. */
fn light(at: vec3f) -> vec3f {
  var sum = look.ambient.rgb;
  for (var i = 0u; i < look.counts.x; i++) {
    let way = look.lamps[i].at.xyz - at;
    let far = max(length(way), 48.0);
    if far >= look.lamps[i].at.w || shaded(at, way) { continue; }
    let part = far / look.lamps[i].at.w;
    let ending = 1.0 - part * part * part * part;
    sum += look.lamps[i].color.rgb * (look.lamps[i].color.a * 4096.0 / (far * far) * ending * ending);
  }
  return sum;
}

/** Billows: two sizes of noise, read where the air came from. */
fn billow(p: vec2f) -> f32 {
  let wide = textureSampleLevel(noise, repeating, p / 210.0, 0.0).x;
  let fine = textureSampleLevel(noise, repeating, p / 74.0 + wide * 0.12, 0.0).x;
  return wide * 0.62 + fine * 0.38;
}
/** How high the mist stands above a point of the floor. */
fn height_at(p: vec2f) -> f32 {
  if any(p < vec2f(0.0)) || any(p > vec2f(FLOOR)) { return 0.0; }
  let edge = min(min(p.x, p.y), min(FLOOR - p.x, FLOOR - p.y));
  var mist = smoothstep(0.0, 34.0, edge);
  var ways = vec4f(look.time * vec2f(7.0, -4.0), look.time * vec2f(7.0, -4.0));
  if look.flows > 0.5 {
    mist *= textureSampleLevel(flow, linear, p / FLOOR, 0.0).z;
    ways = textureSampleLevel(memory, linear, p / FLOOR, 0.0);
  }
  let shape = billow(p - ways.xy) * look.parts.x + billow(p - ways.zw + vec2f(91.0, 37.0)) * look.parts.y;
  return HEIGHT * mist * smoothstep(0.18, 0.86, shape);
}

/** One dot of mist: its light, and how much it hides. */
@fragment fn mist(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let dots = floor(at.xy);
  let pixel = look.origin + (dots + 0.5) * look.dot;
  // Every point that is drawn at this pixel is start + z in x and in y. See spaceToPixels()
  let down = pixel.y * 4.0 + 64.0;
  let start = vec2f(down * 0.5 + pixel.x, down * 0.5 - pixel.x);

  // The height at which the line of sight ends: the floor, a block or a figure
  var end = select(-1e4, 0.0, all(start >= vec2f(0.0)) && all(start < vec2f(FLOOR)));
  var most = 1.0;
  for (var i = 0u; i < look.counts.z; i++) {
    let low = look.blocks[i].low.xyz;
    let high = look.blocks[i].high.xyz;
    let enter = min(high.z, min(high.x - start.x, high.y - start.y));
    let leave = max(low.z, max(low.x - start.x, low.y - start.y));
    if enter > leave { end = max(end, enter); }
  }
  for (var i = 0u; i < look.counts.w; i++) {
    let cover = look.covers[i];
    let texel = floor((pixel - cover.place.xy) / cover.place.z);
    if any(texel < vec2f(0.0)) || any(texel >= cover.image.zw) { continue; }
    if textureLoad(atlas, vec2i(cover.image.xy + texel), 0).x > 0.5 {
      end = max(end, (cover.place.w - start.x - start.y) * 0.5);
      // A game has to show its figures, so mist in front of them is thinner than it would be
      most = 0.5;
    }
  }
  if end >= HEIGHT { return vec4f(0.0); }

  var through = 1.0;
  var color = vec3f(0.0);
  let slices = select(SLICES[0], SLICES[1], look.soft > 0.5);
  let step = HEIGHT / f32(slices);
  for (var i = 0; i < slices; i++) {
    let z = HEIGHT - (f32(i) + 0.5) * step;
    // The slice in which the line of sight ends counts in part, or its edge would show as a line on the floor and on walls
    let part = mix(f32(z >= end), saturate((z - end) / step + 0.5), look.soft);
    if part <= 0.0 || through < 0.04 { break; }
    let p = start + z;
    let depth = height_at(p) - z;
    if depth <= 0.0 { continue; }
    // Smooth mist begins thin, so that the slices do not show as lines on its slopes
    let thick = mix(min(depth, 24.0), 26.0 * smoothstep(0.0, 30.0, depth), look.soft);
    let hides = 1.0 - exp(-thick * step * part * 0.0078);
    // The top of a billow is brighter than its inside
    color += light(vec3f(p, z)) * mix(1.0, 0.62, clamp(depth / 34.0, 0.0, 1.0)) * through * hides;
    through *= 1.0 - hides;
  }
  let hidden = 1.0 - through;
  if look.soft > 0.5 { return vec4f(color * vec3f(0.86, 0.9, 1.0), hidden) * most; }
  // Steps of opacity with a pattern between them, as an artist would do with few colors
  if hidden < 0.02 { return vec4f(0.0); }
  let d = vec2u(dots + 4096.0) % 4u;
  let x = d.x ^ d.y;
  let pattern = (f32(((x & 1u) << 3u) | ((d.y & 1u) << 2u) | (x & 2u) | ((d.y & 2u) >> 1u)) + 0.5) / 16.0;
  let shown = floor(hidden * most * 7.0 + pattern) / 7.0;
  return vec4f(color / hidden * vec3f(0.86, 0.9, 1.0) * shown, shown);
}
`;

export const overlayShader = `
struct Look { origin: vec2f, dot: f32, scale: f32, soft: vec4f };  // the pixel of the art at the corner of the screen, relative to the first dot
@group(0) @binding(0) var<uniform> look: Look;
@group(0) @binding(1) var scene: texture_2d<f32>;
@group(0) @binding(2) var mist: texture_2d<f32>;
@group(0) @binding(3) var linear: sampler;

@vertex fn whole(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(f32(i & 1u) * 4.0 - 1.0, f32(i >> 1u) * 4.0 - 1.0, 0.0, 1.0);
}
@fragment fn both(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let below = textureLoad(scene, vec2i(at.xy), 0);
  let dot = (look.origin + at.xy / look.scale) / look.dot;
  let size = vec2f(textureDimensions(mist));
  var over = textureLoad(mist, vec2i(dot), 0);
  if look.soft.x > 0.5 && all(dot >= vec2f(0.0)) && all(dot < size) { over = textureSampleLevel(mist, linear, dot / size, 0.0); }
  return vec4f(below.rgb * (1.0 - over.a) + over.rgb, 1.0);
}
`;
