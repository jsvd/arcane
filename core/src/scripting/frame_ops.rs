//! The two values that cross the boundary every frame: what the game reads and what it shows.
//! They mirror `FrameInput` and `FrameOutput` in runtime/host/types.ts. The other side of these
//! ops is runtime/host/native.ts.

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::rc::Rc;

use deno_core::serde::Serialize;
use deno_core::OpState;

use super::render_ops::RenderBridgeState;
use crate::renderer::{
    Area, DirectionalLight, EmissiveSurface, GeoCommand, Mask, MeshUse, Mist, Occluder, Pass, PointLight, SdfCommand, SdfFill,
    ShaderUse, SpaceBox, SpaceLight, SpaceLighting, SpotLight, SpriteCommand, SpritePlace, LOOK_FLOATS, SHADER_SLOTS, STEP_FLOATS,
};

type Bridge = Rc<RefCell<RenderBridgeState>>;

// --- Input ---

/// Everything a frame may read. Lists of keys and buttons are sorted, so equal input is equal data.
#[derive(Clone, Debug, Serialize)]
#[serde(crate = "deno_core::serde", rename_all = "camelCase")]
pub struct FrameInput {
    /// Seconds since the previous frame.
    pub dt: f64,
    pub viewport: Viewport,
    pub keys_down: Vec<String>,
    pub keys_pressed: Vec<String>,
    pub typed_text: String,
    pub mouse: Mouse,
    pub gamepad: Gamepad,
    pub touches: Vec<Touch>,
    pub touch_device: bool,
    /// The window closes after this frame.
    pub leaving: bool,
    pub fullscreen: bool,
    /// Instances of sounds. Rarely any, so it is left out when empty.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub sounds_ended: Vec<f64>,
}

/// Logical pixels, and how many device pixels one of them covers.
#[derive(Clone, Debug, Serialize)]
#[serde(crate = "deno_core::serde")]
pub struct Viewport {
    pub width: f32,
    pub height: f32,
    pub scale: f32,
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(crate = "deno_core::serde")]
pub struct Mouse {
    pub x: f32,
    pub y: f32,
    pub down: Vec<u8>,
    pub pressed: Vec<u8>,
}

/// The first gamepad. `count` covers all of them.
#[derive(Clone, Debug, Default, Serialize)]
#[serde(crate = "deno_core::serde")]
pub struct Gamepad {
    pub count: u32,
    pub name: String,
    pub down: Vec<String>,
    pub pressed: Vec<String>,
    /// Axes that are not at rest.
    pub axes: BTreeMap<String, f32>,
}

#[derive(Clone, Copy, Debug, Serialize)]
#[serde(crate = "deno_core::serde")]
pub struct Touch {
    pub id: u32,
    pub x: f32,
    pub y: f32,
}

impl Default for FrameInput {
    fn default() -> Self {
        Self {
            dt: 0.0,
            viewport: Viewport { width: 800.0, height: 600.0, scale: 1.0 },
            keys_down: Vec::new(),
            keys_pressed: Vec::new(),
            typed_text: String::new(),
            mouse: Mouse::default(),
            gamepad: Gamepad::default(),
            touches: Vec::new(),
            touch_device: false,
            leaving: false,
            fullscreen: false,
            sounds_ended: Vec::new(),
        }
    }
}

#[deno_core::op2]
#[serde]
fn op_read_frame(state: &mut OpState) -> FrameInput {
    state.borrow::<Bridge>().borrow().input.clone()
}

// --- Camera, background and lights ---

#[deno_core::op2(fast)]
fn op_set_camera(state: &mut OpState, x: f64, y: f64, zoom: f64) {
    let frame = &mut state.borrow::<Bridge>().borrow_mut().frame;
    frame.camera_x = x as f32;
    frame.camera_y = y as f32;
    frame.camera_zoom = zoom as f32;
}

/// Channels from 0.0 to 1.0.
#[deno_core::op2(fast)]
fn op_set_background_color(state: &mut OpState, r: f64, g: f64, b: f64) {
    state.borrow::<Bridge>().borrow_mut().frame.clear_color = [r as f32, g as f32, b as f32, 1.0];
}

#[deno_core::op2(fast)]
fn op_set_fullscreen(state: &mut OpState, on: bool) {
    state.borrow::<Bridge>().borrow_mut().frame.fullscreen = Some(on);
}

#[deno_core::op2(fast)]
fn op_set_ambient_light(state: &mut OpState, r: f64, g: f64, b: f64) {
    state.borrow::<Bridge>().borrow_mut().frame.lighting.ambient = [r as f32, g as f32, b as f32];
}

#[deno_core::op2(fast)]
fn op_set_gi(
    state: &mut OpState, enabled: bool, intensity: f64, probe_spacing: f64, interval: f64, cascade_count: u32,
) {
    let radiance = &mut state.borrow::<Bridge>().borrow_mut().frame.radiance;
    radiance.enabled = enabled;
    radiance.gi_intensity = intensity as f32;
    radiance.probe_spacing = Some(probe_spacing as f32);
    radiance.interval = Some(interval as f32);
    radiance.cascade_count = Some(cascade_count);
}

#[deno_core::op2(fast)]
fn op_add_point_light(
    state: &mut OpState, x: f64, y: f64, radius: f64, r: f64, g: f64, b: f64, intensity: f64,
) {
    state.borrow::<Bridge>().borrow_mut().frame.lighting.lights.push(PointLight {
        x: x as f32, y: y as f32, radius: radius as f32,
        r: r as f32, g: g as f32, b: b as f32, intensity: intensity as f32,
    });
}

#[deno_core::op2(fast)]
fn op_add_directional_light(state: &mut OpState, angle: f64, r: f64, g: f64, b: f64, intensity: f64) {
    state.borrow::<Bridge>().borrow_mut().frame.lighting.directional_lights.push(DirectionalLight {
        angle: angle as f32, r: r as f32, g: g as f32, b: b as f32, intensity: intensity as f32,
    });
}

#[deno_core::op2(fast)]
fn op_add_spot_light(
    state: &mut OpState, x: f64, y: f64, angle: f64, spread: f64, range: f64, r: f64, g: f64, b: f64, intensity: f64,
) {
    state.borrow::<Bridge>().borrow_mut().frame.lighting.spot_lights.push(SpotLight {
        x: x as f32, y: y as f32, angle: angle as f32, spread: spread as f32, range: range as f32,
        r: r as f32, g: g as f32, b: b as f32, intensity: intensity as f32,
    });
}

#[deno_core::op2(fast)]
fn op_add_emissive(
    state: &mut OpState, x: f64, y: f64, w: f64, h: f64, r: f64, g: f64, b: f64, intensity: f64,
) {
    state.borrow::<Bridge>().borrow_mut().frame.radiance.emissives.push(EmissiveSurface {
        x: x as f32, y: y as f32, width: w as f32, height: h as f32,
        r: r as f32, g: g as f32, b: b as f32, intensity: intensity as f32,
    });
}

#[deno_core::op2(fast)]
fn op_add_occluder(state: &mut OpState, x: f64, y: f64, w: f64, h: f64) {
    state.borrow::<Bridge>().borrow_mut().frame.radiance.occluders.push(Occluder {
        x: x as f32, y: y as f32, width: w as f32, height: h as f32,
    });
}

/// Light sprites that have a place in space. `boxes` has six floats each: x0, y0, bottom, x1, y1, top.
#[deno_core::op2(fast)]
fn op_light_space(
    state: &mut OpState, rays: bool, tile_w: f64, tile_h: f64, tile_z: f64, r: f64, g: f64, b: f64, #[buffer] boxes: &[u8],
) {
    state.borrow::<Bridge>().borrow_mut().frame.lighting.space = Some(SpaceLighting {
        rays,
        view: [tile_w as f32, tile_h as f32, tile_z as f32],
        ambient: [r as f32, g as f32, b as f32],
        lights: Vec::new(),
        boxes: records(boxes, 6).map(parse_box).collect(),
    });
}

fn parse_box(s: &[f32]) -> SpaceBox {
    SpaceBox { low: [s[0], s[1], s[2]], high: [s[3], s[4], s[5]] }
}

/// Add a light to those that `op_light_space` started.
#[deno_core::op2(fast)]
fn op_add_space_light(
    state: &mut OpState, x: f64, y: f64, z: f64, radius: f64, r: f64, g: f64, b: f64, intensity: f64,
) {
    if let Some(space) = &mut state.borrow::<Bridge>().borrow_mut().frame.lighting.space {
        space.lights.push(SpaceLight {
            at: [x as f32, y as f32, z as f32], radius: radius as f32,
            color: [r as f32, g as f32, b as f32], intensity: intensity as f32,
        });
    }
}

/// Sprites say which of these they are drawn with, counted from 1.
#[deno_core::op2(fast)]
fn op_use_shader(state: &mut OpState, shader: u32, #[buffer] values: &[u8]) {
    let mut slots = [[0.0; 4]; SHADER_SLOTS];
    for (slot, value) in slots.iter_mut().zip(records(values, 4)) {
        slot.copy_from_slice(value);
    }
    state.borrow::<Bridge>().borrow_mut().frame.shader_uses.push(ShaderUse { shader, values: slots });
}

/// Set a vec4 slot of a post-process effect. Slots 0 to 3.
#[deno_core::op2(fast)]
fn op_set_effect_param(state: &mut OpState, effect_id: u32, slot: u32, x: f64, y: f64, z: f64, w: f64) {
    let value = [x as f32, y as f32, z as f32, w as f32];
    state.borrow::<Bridge>().borrow_mut().frame.effect_params.push((effect_id, slot, value));
}

// --- Passes ---

/// Start a pass. The draws that follow belong to it. `target` 0 is the window.
#[deno_core::op2(fast)]
fn op_begin_pass(state: &mut OpState, target: u32, screen_space: bool) {
    state.borrow::<Bridge>().borrow_mut().frame.passes.push(Pass {
        target: (target != 0).then_some(target),
        screen_space,
        ..Default::default()
    });
}

/// Run `add` on the pass that was started last.
fn with_pass(state: &mut OpState, add: impl FnOnce(&mut Pass)) {
    if let Some(pass) = state.borrow::<Bridge>().borrow_mut().frame.passes.last_mut() {
        add(pass);
    }
}

/// Lay mist over the pass that was started last. `sizes` has the layer, 1 for fresh air, the cells and the dots. `steps` has
/// the numbers of all steps one after the other, and `light` the view and the ambient light.
#[deno_core::op2(fast)]
fn op_draw_mist(
    state: &mut OpState, #[buffer] sizes: &[u8], #[buffer] walls: &[u8], #[buffer] steps: &[u8], #[buffer] look: &[u8], #[buffer] light: &[u8],
) {
    let (Some(sizes), Some(light)) = (records(sizes, 6).next(), records(light, 6).next()) else { return };
    let [layer, fresh, cells_x, cells_y, dots_x, dots_y] = [0, 1, 2, 3, 4, 5].map(|i| sizes[i].to_bits());
    let look = records(look, LOOK_FLOATS).next().map(<[f32]>::to_vec);
    with_pass(state, |pass| {
        pass.mist = look.map(|look| Mist {
            layer: layer as i32,
            fresh: fresh == 1,
            cells: [cells_x, cells_y],
            walls: walls.to_vec(),
            steps: records(steps, STEP_FLOATS).map(<[f32]>::to_vec).collect(),
            dots: [dots_x, dots_y],
            look,
            view: [light[0], light[1], light[2]],
            ambient: [light[3], light[4], light[5]],
        });
    });
}

/// Number of four-byte values per sprite in the batch buffer.
/// Layout: [texture_id, x, y, w, h, layer, uv_x, uv_y, uv_w, uv_h,
///          tint_r, tint_g, tint_b, tint_a, rotation, origin_x, origin_y,
///          flags, opacity, depth, shader_use]
/// With a mesh, uv_x is its ID, uv_y says where its vertices begin, from 1, or is 0 for its own, uv_w says the
/// same of the colors of its vertices, and uv_h is the number of triangles to draw, or 0 for all.
pub const SPRITE_STRIDE: usize = 21;

/// Bits of the `flags` slot. Matches runtime/host/layout.ts.
const FLAG_FLIP_X: u32 = 1;
const FLAG_FLIP_Y: u32 = 2;
const FLAG_DEPTH: u32 = 4;
const FLAG_REPEAT: u32 = 8;
/// Two bits of blend mode.
const BLEND_SHIFT: u32 = 4;
/// The material is above the other bits.
const MATERIAL_SHIFT: u32 = 6;
/// The top bit, above the material.
const FLAG_MESH: u32 = 1 << 31;

/// `vertices` is how many of them the pass had before those that came with this sprite.
fn parse_sprite(s: &[f32], vertices: u32) -> SpriteCommand {
    let flags = s[17].to_bits();
    let start = |slot: f32| slot.to_bits().checked_sub(1).map(|first| first + vertices);
    let mesh = (flags & FLAG_MESH != 0).then(|| MeshUse {
        id: s[6].to_bits(),
        first_vertex: start(s[7]),
        first_color: start(s[8]),
        triangles: s[9].to_bits(),
    });
    let uv = if mesh.is_some() { [0.0, 0.0, 1.0, 1.0] } else { [s[6], s[7], s[8], s[9]] };
    SpriteCommand {
        texture_id: s[0].to_bits(),
        x: s[1],
        y: s[2],
        w: s[3],
        h: s[4],
        layer: s[5].to_bits() as i32,
        uv_x: uv[0],
        uv_y: uv[1],
        uv_w: uv[2],
        uv_h: uv[3],
        repeat: flags & FLAG_REPEAT != 0,
        tint_r: s[10],
        tint_g: s[11],
        tint_b: s[12],
        tint_a: s[13],
        rotation: s[14],
        origin_x: s[15],
        origin_y: s[16],
        flip_x: flags & FLAG_FLIP_X != 0,
        flip_y: flags & FLAG_FLIP_Y != 0,
        opacity: s[18],
        blend_mode: (flags >> BLEND_SHIFT & 3) as u8,
        shader_use: s[20].to_bits(),
        material_id: (flags & !FLAG_MESH) >> MATERIAL_SHIFT,
        depth: (flags & FLAG_DEPTH != 0).then_some(s[19]),
        soft: false,
        mask: 0,
        mesh,
        place: None,
    }
}

/// Values for each place: which sprite of the batch, 1 if it is upright, and its box. Matches runtime/host/layout.ts.
const PLACE_STRIDE: usize = 8;

/// `vertices` holds the positions of deformed meshes, two floats each, and the colors of vertices, four each.
/// `places` says where some of the sprites are.
#[deno_core::op2(fast)]
fn op_submit_sprite_batch(state: &mut OpState, #[buffer] data: &[u8], #[buffer] vertices: &[u8], #[buffer] places: &[u8]) {
    with_pass(state, |pass| {
        let (mask, before, first) = (pass.masks.len() as u32, pass.vertices.len() as u32, pass.sprites.len());
        pass.sprites.extend(records(data, SPRITE_STRIDE).map(|s| SpriteCommand { mask, ..parse_sprite(s, before) }));
        pass.vertices.extend(points(vertices));
        for s in records(places, PLACE_STRIDE) {
            if let Some(sprite) = pass.sprites.get_mut(first + s[0].to_bits() as usize) {
                sprite.place = Some(SpritePlace { upright: s[1].to_bits() == 1, shows: parse_box(&s[2..]) });
            }
        }
    });
}

/// Packed records of `stride` floats. An empty buffer may have no usable address.
fn records(data: &[u8], stride: usize) -> std::slice::ChunksExact<'_, f32> {
    let floats: &[f32] = if data.is_empty() { &[] } else { bytemuck::cast_slice(data) };
    floats.chunks_exact(stride)
}

fn points(data: &[u8]) -> impl Iterator<Item = [f32; 2]> + '_ {
    records(data, 2).map(|point| [point[0], point[1]])
}

/// Add a mask to the pass that was started last. The draws that follow in this pass are limited to it.
/// `within` is an earlier mask of the pass, counted from 1, or 0. The buffers are its area: sprites, vertices
/// of their meshes and shapes in the world, then on the screen.
#[deno_core::op2(fast)]
fn op_add_mask(
    state: &mut OpState, within: u32, inverted: bool,
    #[buffer] world_sprites: &[u8], #[buffer] world_vertices: &[u8], #[buffer] world_shapes: &[u8],
    #[buffer] screen_sprites: &[u8], #[buffer] screen_vertices: &[u8], #[buffer] screen_shapes: &[u8],
) {
    let area = |sprites, vertices, shapes| Area {
        sprites: records(sprites, SPRITE_STRIDE).map(|s| parse_sprite(s, 0)).collect(),
        vertices: points(vertices).collect(),
        shapes: records(shapes, SHAPE_STRIDE).map(|s| parse_shape(s, 0)).collect(),
    };
    with_pass(state, |pass| {
        let within = within.min(pass.masks.len() as u32);
        let world = area(world_sprites, world_vertices, world_shapes);
        let screen = area(screen_sprites, screen_vertices, screen_shapes);
        pass.masks.push(Mask { within, inverted, world, screen });
    });
}

/// Number of floats per shape: kind, layer, r, g, b, a, then the corners of a triangle (kind 0),
/// the two ends of a line, its thickness and a 0 (kind 1), or the middle of an ellipse, its two radii and two
/// zeros (kind 2). Matches runtime/host/layout.ts.
const SHAPE_STRIDE: usize = 12;

fn parse_shape(s: &[f32], mask: u32) -> GeoCommand {
    let (layer, r, g, b, a) = (s[1] as i32, s[2], s[3], s[4], s[5]);
    let (x1, y1, x2, y2) = (s[6], s[7], s[8], s[9]);
    match s[0] as u32 {
        0 => GeoCommand::Triangle { x1, y1, x2, y2, x3: s[10], y3: s[11], r, g, b, a, layer, mask },
        1 => GeoCommand::LineSeg { x1, y1, x2, y2, thickness: s[10], r, g, b, a, layer, mask },
        _ => GeoCommand::Ellipse { x: x1, y: y1, rx: x2, ry: y2, r, g, b, a, layer, mask },
    }
}

#[deno_core::op2(fast)]
fn op_submit_shapes(state: &mut OpState, #[buffer] data: &[u8]) {
    with_pass(state, |pass| {
        let mask = pass.masks.len() as u32;
        pass.shapes.extend(records(data, SHAPE_STRIDE).map(|s| parse_shape(s, mask)));
    });
}

/// Number of floats per SDF shape: fill type, color (4), second color (4), fill parameter, gradient
/// scale, x, y, bounds, layer, rotation, scale, opacity, cosine palette a, b, c and d (3 each).
/// Matches `packSdf` in runtime/host/native.ts.
const SDF_FLOATS: usize = 30;

fn parse_sdf(sdf_expr: &str, s: &[f32; SDF_FLOATS]) -> SdfCommand {
    let color = [s[1], s[2], s[3], s[4]];
    let color2 = [s[5], s[6], s[7], s[8]];
    let (param, gradient_scale) = (s[9], s[10]);
    let palette = |i: usize| [s[18 + 3 * i], s[19 + 3 * i], s[20 + 3 * i]];
    let fill = match s[0] as u32 {
        1 => SdfFill::Outline { color, thickness: param },
        2 => SdfFill::SolidWithOutline { fill: color, outline: color2, thickness: param },
        3 => SdfFill::Gradient { from: color, to: color2, angle: param, scale: gradient_scale },
        4 => SdfFill::Glow { color, intensity: param },
        5 => SdfFill::CosinePalette { a: palette(0), b: palette(1), c: palette(2), d: palette(3) },
        _ => SdfFill::Solid { color },
    };
    SdfCommand {
        sdf_expr: sdf_expr.to_string(),
        fill,
        x: s[11],
        y: s[12],
        bounds: s[13],
        layer: s[14] as i32,
        rotation: s[15],
        scale: s[16],
        opacity: s[17],
        mask: 0,
    }
}

/// `expr` is WGSL that gives the distance at a point `p`.
#[deno_core::op2(fast)]
fn op_submit_sdf(state: &mut OpState, #[string] expr: &str, #[buffer] data: &[u8]) {
    if let Ok(floats) = bytemuck::cast_slice::<u8, f32>(data).try_into() {
        with_pass(state, |pass| {
            let mask = pass.masks.len() as u32;
            pass.sdf.push(SdfCommand { mask, ..parse_sdf(expr, floats) });
        });
    }
}

deno_core::extension!(
    frame_ext,
    ops = [
        op_read_frame,
        op_set_camera,
        op_set_background_color,
        op_set_fullscreen,
        op_set_ambient_light,
        op_set_gi,
        op_add_point_light,
        op_add_directional_light,
        op_add_spot_light,
        op_add_emissive,
        op_add_occluder,
        op_light_space,
        op_add_space_light,
        op_draw_mist,
        op_use_shader,
        op_set_effect_param,
        op_begin_pass,
        op_submit_sprite_batch,
        op_submit_shapes,
        op_submit_sdf,
        op_add_mask,
    ],
);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_sprite_reads_every_slot() {
        let mut slots: Vec<f32> = (0..SPRITE_STRIDE).map(|i| i as f32).collect();
        slots[0] = f32::from_bits(7);
        slots[5] = f32::from_bits(-3i32 as u32);
        slots[20] = f32::from_bits(9);
        // Bits as sprites.ts writes them: 1 flips x, 2 flips y, 4 says that slot 19 is a depth, 8 repeats
        // the texture, the blend mode counts in sixteens and the material in 64s.
        for (bits, flags, depth, blend, repeat, material) in [
            (0, [false; 2], None, 0, false, 0), (1, [true, false], None, 0, false, 0),
            (2, [false, true], None, 0, false, 0), (4, [false; 2], Some(19.0), 0, false, 0),
            (16 * 3, [false; 2], None, 3, false, 0), (8, [false; 2], None, 0, true, 0), (64, [false; 2], None, 0, false, 1),
            (64 * 77 + 16 * 2 + 15, [true; 2], Some(19.0), 2, true, 77),
        ] {
            slots[17] = f32::from_bits(bits);
            let c = parse_sprite(&slots, 100);
            assert_eq!([c.flip_x, c.flip_y], flags, "flags {bits}");
            assert_eq!((c.depth, c.blend_mode, c.repeat, c.material_id), (depth, blend, repeat, material), "flags {bits}");
            assert_eq!((c.texture_id, c.layer, c.shader_use, c.mask), (7, -3, 9, 0));
            assert_eq!(c.mesh, None);
            assert_eq!([c.x, c.y, c.w, c.h], [1.0, 2.0, 3.0, 4.0]);
            assert_eq!([c.uv_x, c.uv_y, c.uv_w, c.uv_h], [6.0, 7.0, 8.0, 9.0]);
            assert_eq!([c.tint_r, c.tint_g, c.tint_b, c.tint_a], [10.0, 11.0, 12.0, 13.0]);
            assert_eq!([c.rotation, c.origin_x, c.origin_y, c.opacity], [14.0, 15.0, 16.0, 18.0]);
        }
    }

    /// A mesh takes the slots of the UVs. The largest material that fits next to its bit is 2^24 - 1.
    #[test]
    fn parse_sprite_reads_a_mesh() {
        let mut slots: Vec<f32> = (0..SPRITE_STRIDE).map(|i| i as f32).collect();
        slots[6] = f32::from_bits(5);
        slots[8] = f32::from_bits(21);
        slots[9] = f32::from_bits(4);
        for (first, want) in [(0, None), (1, Some(100)), (8, Some(107))] {
            slots[7] = f32::from_bits(first);
            slots[17] = f32::from_bits((1 << 31) + 64 * ((1 << 25) - 1) + 16 + 4);
            let c = parse_sprite(&slots, 100);
            assert_eq!(c.mesh, Some(MeshUse { id: 5, first_vertex: want, first_color: Some(120), triangles: 4 }));
            assert_eq!([c.uv_x, c.uv_y, c.uv_w, c.uv_h], [0.0, 0.0, 1.0, 1.0]);
            assert_eq!((c.material_id, c.blend_mode, c.depth, c.flip_x), ((1 << 25) - 1, 1, Some(19.0), false));
        }
    }

    #[test]
    fn parse_shape_reads_triangles_lines_and_ellipses() {
        let mut slots: Vec<f32> = (0..SHAPE_STRIDE).map(|i| i as f32).collect();
        slots[0] = 0.0;
        slots[1] = -4.0;
        assert_eq!(
            parse_shape(&slots, 2),
            GeoCommand::Triangle {
                x1: 6.0, y1: 7.0, x2: 8.0, y2: 9.0, x3: 10.0, y3: 11.0, r: 2.0, g: 3.0, b: 4.0, a: 5.0, layer: -4, mask: 2,
            }
        );
        slots[0] = 1.0;
        assert_eq!(
            parse_shape(&slots, 2),
            GeoCommand::LineSeg {
                x1: 6.0, y1: 7.0, x2: 8.0, y2: 9.0, thickness: 10.0, r: 2.0, g: 3.0, b: 4.0, a: 5.0, layer: -4, mask: 2,
            }
        );
        slots[0] = 2.0;
        assert_eq!(
            parse_shape(&slots, 2),
            GeoCommand::Ellipse { x: 6.0, y: 7.0, rx: 8.0, ry: 9.0, r: 2.0, g: 3.0, b: 4.0, a: 5.0, layer: -4, mask: 2 }
        );
    }

    #[test]
    fn parse_sdf_reads_every_fill() {
        let mut slots = [0.0; SDF_FLOATS];
        for (i, slot) in slots.iter_mut().enumerate() {
            *slot = i as f32;
        }
        let (first, second) = ([1.0, 2.0, 3.0, 4.0], [5.0, 6.0, 7.0, 8.0]);
        let mut fill = |kind: f32| {
            slots[0] = kind;
            let c = parse_sdf("length(p)", &slots);
            assert_eq!(c.sdf_expr, "length(p)");
            assert_eq!((c.x, c.y, c.bounds, c.layer), (11.0, 12.0, 13.0, 14));
            assert_eq!((c.rotation, c.scale, c.opacity), (15.0, 16.0, 17.0));
            c.fill
        };
        assert!(matches!(fill(0.0), SdfFill::Solid { color } if color == first));
        assert!(matches!(fill(1.0), SdfFill::Outline { color, thickness } if color == first && thickness == 9.0));
        assert!(matches!(fill(2.0), SdfFill::SolidWithOutline { fill, outline, thickness }
            if fill == first && outline == second && thickness == 9.0));
        assert!(matches!(fill(3.0), SdfFill::Gradient { from, to, angle, scale }
            if from == first && to == second && angle == 9.0 && scale == 10.0));
        assert!(matches!(fill(4.0), SdfFill::Glow { color, intensity } if color == first && intensity == 9.0));
        assert!(matches!(fill(5.0), SdfFill::CosinePalette { a, b, c, d }
            if a == [18.0, 19.0, 20.0] && b == [21.0, 22.0, 23.0] && c == [24.0, 25.0, 26.0] && d == [27.0, 28.0, 29.0]));
        assert!(matches!(fill(99.0), SdfFill::Solid { .. }));
    }
}
