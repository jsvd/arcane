use std::cell::RefCell;
use std::path::PathBuf;
use std::rc::Rc;

use deno_core::OpState;
use deno_error::JsErrorBox;

use super::save_files;

use crate::renderer::SpriteCommand;
use crate::renderer::{
    DirectionalLight, EmissiveSurface, LightingState, Occluder, PointLight, RadianceState, SpotLight,
};

/// Audio command queued from TS ops, drained by the frame callback.
#[derive(Clone, Debug)]
pub enum BridgeAudioCommand {
    LoadSound { id: u32, path: String },
    StopAll,
    SetMasterVolume { volume: f32 },

    // Phase 20: New instance-based commands
    PlaySoundEx {
        sound_id: u32,
        instance_id: u64,
        volume: f32,
        looping: bool,
        bus: u32,
        pan: f32,
        pitch: f32,
        low_pass_freq: u32,
        reverb_mix: f32,
        reverb_delay_ms: u32,
    },
    PlaySoundSpatial {
        sound_id: u32,
        instance_id: u64,
        volume: f32,
        looping: bool,
        bus: u32,
        pitch: f32,
        source_x: f32,
        source_y: f32,
        listener_x: f32,
        listener_y: f32,
    },
    StopInstance { instance_id: u64 },
    SetInstanceVolume { instance_id: u64, volume: f32 },
    SetInstancePitch { instance_id: u64, pitch: f32 },
    UpdateSpatialPositions {
        updates: Vec<(u64, f32, f32)>, // (instance_id, source_x, source_y)
        listener_x: f32,
        listener_y: f32,
    },
    SetBusVolume { bus: u32, volume: f32 },
}

/// Shared state between render ops and the main loop.
/// This is placed into `OpState` when running in renderer mode.
#[derive(Clone)]
pub struct RenderBridgeState {
    pub sprite_commands: Vec<SpriteCommand>,
    pub camera_x: f32,
    pub camera_y: f32,
    pub camera_zoom: f32,
    pub delta_time: f64,
    /// Accumulated elapsed time in seconds (reset on hot-reload).
    pub elapsed_time: f64,
    /// Input state snapshot (updated each frame by the event loop).
    pub keys_down: std::collections::HashSet<String>,
    pub keys_pressed: std::collections::HashSet<String>,
    pub typed_text: String,
    pub mouse_x: f32,
    pub mouse_y: f32,
    pub mouse_buttons_down: std::collections::HashSet<u8>,
    pub mouse_buttons_pressed: std::collections::HashSet<u8>,
    /// Gamepad state: buttons down per button name string.
    pub gamepad_buttons_down: std::collections::HashSet<String>,
    /// Gamepad buttons pressed this frame.
    pub gamepad_buttons_pressed: std::collections::HashSet<String>,
    /// Gamepad axis values: axis name -> value.
    pub gamepad_axes: std::collections::HashMap<String, f32>,
    /// Number of connected gamepads.
    pub gamepad_count: u32,
    /// Name of the primary gamepad.
    pub gamepad_name: String,
    /// Touch state: active touch points as (id, x, y).
    pub touch_points: Vec<(u64, f32, f32)>,
    /// Number of active touches.
    pub touch_count: u32,
    /// Pending texture load requests (path → result channel).
    pub texture_load_queue: Vec<(String, u32)>,
    /// Pending texture load requests with linear filtering.
    pub texture_load_queue_linear: Vec<(String, u32)>,
    /// Base directory for resolving relative texture paths.
    pub base_dir: PathBuf,
    /// Next texture ID to assign (for pre-registration before GPU load).
    pub next_texture_id: u32,
    /// Map of path → already-assigned texture ID.
    pub texture_path_to_id: std::collections::HashMap<String, u32>,
    /// Ambient light and point lights of this frame.
    pub lighting: LightingState,
    /// Global illumination of this frame, with the lights that only it uses.
    pub radiance: RadianceState,
    /// Audio commands queued by TS, drained each frame.
    pub audio_commands: Vec<BridgeAudioCommand>,
    /// Next sound ID to assign.
    pub next_sound_id: u32,
    /// Map of sound path → assigned sound ID.
    pub sound_path_to_id: std::collections::HashMap<String, u32>,
    /// Font texture creation queue (texture IDs to create as built-in font).
    pub font_texture_queue: Vec<u32>,
    /// Current viewport dimensions in logical pixels (synced from renderer each frame).
    pub viewport_width: f32,
    pub viewport_height: f32,
    /// Display scale factor (e.g. 2.0 on Retina).
    pub scale_factor: f32,
    /// Clear/background color [r, g, b, a] in 0.0-1.0 range.
    pub clear_color: [f32; 4],
    /// Directory for save files (.arcane/saves/ relative to game entry file).
    pub save_dir: PathBuf,
    /// Custom shader creation queue: (id, name, wgsl_source).
    pub shader_create_queue: Vec<(u32, String, String)>,
    /// Custom shader param updates: (shader_id, index, [x, y, z, w]).
    pub shader_param_queue: Vec<(u32, u32, [f32; 4])>,
    /// Next shader ID to assign.
    pub next_shader_id: u32,
    /// Post-process effect creation queue: (id, effect_type_name).
    pub effect_create_queue: Vec<(u32, String)>,
    /// Post-process effect param updates: (effect_id, index, [x, y, z, w]).
    pub effect_param_queue: Vec<(u32, u32, [f32; 4])>,
    /// Post-process effect removal queue.
    pub effect_remove_queue: Vec<u32>,
    /// Flag to clear all post-process effects.
    pub effect_clear: bool,
    /// Next effect ID to assign.
    pub next_effect_id: u32,
    /// Texture IDs to create as the atlas of the built-in MSDF font.
    pub msdf_builtin_queue: Vec<u32>,
    /// Shader IDs to create as the MSDF text shader.
    pub msdf_shader_queue: Vec<u32>,
    /// Pending MSDF texture loads (needs linear sampling, not sRGB).
    pub msdf_texture_load_queue: Vec<(String, u32)>,
    /// Raw RGBA texture upload queue: (texture_id, width, height, pixels).
    pub raw_texture_upload_queue: Vec<(u32, u32, u32, Vec<u8>)>,
    /// Milliseconds from the start of the previous frame to the start of the last one.
    pub frame_interval_ms: f64,
    /// Milliseconds the last frame spent in the game's script.
    pub script_time_ms: f64,
    /// Frame timing: number of draw calls (sprite commands) queued last frame.
    pub draw_call_count: usize,
}

impl RenderBridgeState {
    pub fn new(base_dir: PathBuf) -> Self {
        let save_dir = base_dir.join(".arcane").join("saves");
        Self {
            sprite_commands: Vec::new(),
            camera_x: 0.0,
            camera_y: 0.0,
            camera_zoom: 1.0,
            delta_time: 0.0,
            elapsed_time: 0.0,
            keys_down: std::collections::HashSet::new(),
            keys_pressed: std::collections::HashSet::new(),
            typed_text: String::new(),
            mouse_x: 0.0,
            mouse_y: 0.0,
            mouse_buttons_down: std::collections::HashSet::new(),
            mouse_buttons_pressed: std::collections::HashSet::new(),
            gamepad_buttons_down: std::collections::HashSet::new(),
            gamepad_buttons_pressed: std::collections::HashSet::new(),
            gamepad_axes: std::collections::HashMap::new(),
            gamepad_count: 0,
            gamepad_name: String::new(),
            touch_points: Vec::new(),
            touch_count: 0,
            texture_load_queue: Vec::new(),
            texture_load_queue_linear: Vec::new(),
            base_dir,
            next_texture_id: 1,
            texture_path_to_id: std::collections::HashMap::new(),
            lighting: LightingState::default(),
            radiance: RadianceState::default(),
            audio_commands: Vec::new(),
            next_sound_id: 1,
            sound_path_to_id: std::collections::HashMap::new(),
            font_texture_queue: Vec::new(),
            viewport_width: 800.0,
            viewport_height: 600.0,
            scale_factor: 1.0,
            clear_color: [0.1, 0.1, 0.15, 1.0],
            save_dir,
            shader_create_queue: Vec::new(),
            shader_param_queue: Vec::new(),
            next_shader_id: 1,
            effect_create_queue: Vec::new(),
            effect_param_queue: Vec::new(),
            effect_remove_queue: Vec::new(),
            effect_clear: false,
            next_effect_id: 1,
            msdf_builtin_queue: Vec::new(),
            msdf_shader_queue: Vec::new(),
            msdf_texture_load_queue: Vec::new(),
            raw_texture_upload_queue: Vec::new(),
            frame_interval_ms: 0.0,
            script_time_ms: 0.0,
            draw_call_count: 0,
        }
    }
}

/// Clear all queued sprite commands for this frame.
#[deno_core::op2(fast)]
pub fn op_clear_sprites(state: &mut OpState) {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow_mut().sprite_commands.clear();
}

/// Number of f32 values per sprite in the batch buffer.
/// Layout: [texture_id, x, y, w, h, layer, uv_x, uv_y, uv_w, uv_h,
///          tint_r, tint_g, tint_b, tint_a, rotation, origin_x, origin_y,
///          flags, opacity, blend_mode, shader_id]
pub const SPRITE_STRIDE: usize = 21;

/// Bits of the `flags` slot. Matches sprites.ts.
const FLAG_FLIP_X: u32 = 1;
const FLAG_FLIP_Y: u32 = 2;
const FLAG_SCREEN_SPACE: u32 = 4;

fn parse_sprite(s: &[f32]) -> SpriteCommand {
    let flags = s[17].to_bits();
    SpriteCommand {
        texture_id: s[0].to_bits(),
        x: s[1],
        y: s[2],
        w: s[3],
        h: s[4],
        layer: s[5].to_bits() as i32,
        uv_x: s[6],
        uv_y: s[7],
        uv_w: s[8],
        uv_h: s[9],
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
        blend_mode: (s[19] as u8).min(3),
        shader_id: s[20].to_bits(),
        screen_space: flags & FLAG_SCREEN_SPACE != 0,
    }
}

/// Submit a batch of sprites from a packed Float32Array.
/// Each sprite is SPRITE_STRIDE (21) f32 values. See layout above.
/// Called from TS sprites.ts flush path for bulk submission.
#[deno_core::op2(fast)]
pub fn op_submit_sprite_batch(state: &mut OpState, #[buffer] data: &[u8]) {
    let floats: &[f32] = bytemuck::cast_slice(data);
    let sprite_count = floats.len() / SPRITE_STRIDE;

    // Check if a render target is active — batch goes to target or main surface
    let active_target = {
        use super::target_ops::TargetState;
        let ts = state.borrow::<Rc<RefCell<TargetState>>>();
        ts.borrow().active_target
    };

    if let Some(target_id) = active_target {
        use super::target_ops::TargetState;
        let ts = state.borrow::<Rc<RefCell<TargetState>>>();
        let mut ts = ts.borrow_mut();
        let queue = ts.target_sprite_queues.entry(target_id).or_default();
        queue.reserve(sprite_count);
        for i in 0..sprite_count {
            let base = i * SPRITE_STRIDE;
            queue.push(parse_sprite(&floats[base..base + SPRITE_STRIDE]));
        }
    } else {
        let bridge = state.borrow::<Rc<RefCell<RenderBridgeState>>>();
        let mut b = bridge.borrow_mut();
        b.sprite_commands.reserve(sprite_count);
        for i in 0..sprite_count {
            let base = i * SPRITE_STRIDE;
            b.sprite_commands.push(parse_sprite(&floats[base..base + SPRITE_STRIDE]));
        }
    }
}

/// Update the camera position and zoom.
/// Accepts f64 (JavaScript's native number type), converts to f32 for GPU.
#[deno_core::op2(fast)]
pub fn op_set_camera(state: &mut OpState, x: f64, y: f64, zoom: f64) {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    let mut b = bridge.borrow_mut();
    b.camera_x = x as f32;
    b.camera_y = y as f32;
    b.camera_zoom = zoom as f32;
}

/// Register a texture to be loaded. Returns a texture ID immediately.
/// The actual GPU upload happens on the main thread before the next render.
#[deno_core::op2(fast)]
pub fn op_load_texture(state: &mut OpState, #[string] path: &str) -> u32 {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    let mut b = bridge.borrow_mut();

    // Resolve relative paths against base_dir
    let resolved = if std::path::Path::new(path).is_absolute() {
        path.to_string()
    } else {
        b.base_dir.join(path).to_string_lossy().to_string()
    };

    // Check cache
    if let Some(&id) = b.texture_path_to_id.get(&resolved) {
        return id;
    }

    let id = b.next_texture_id;
    b.next_texture_id += 1;
    b.texture_path_to_id.insert(resolved.clone(), id);
    b.texture_load_queue.push((resolved, id));
    id
}

/// Load a texture with linear filtering (smooth, blended).
/// Use for gradients, photos, or pre-rendered 3D sprites.
/// For pixel art, use op_load_texture (nearest filtering).
#[deno_core::op2(fast)]
pub fn op_load_texture_linear(state: &mut OpState, #[string] path: &str) -> u32 {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    let mut b = bridge.borrow_mut();

    // Resolve relative paths against base_dir
    let resolved = if std::path::Path::new(path).is_absolute() {
        path.to_string()
    } else {
        b.base_dir.join(path).to_string_lossy().to_string()
    };

    // Check cache (note: linear textures share the same ID space but use separate queue)
    if let Some(&id) = b.texture_path_to_id.get(&resolved) {
        return id;
    }

    let id = b.next_texture_id;
    b.next_texture_id += 1;
    b.texture_path_to_id.insert(resolved.clone(), id);
    b.texture_load_queue_linear.push((resolved, id));
    id
}

/// Check if a key is currently held down.
#[deno_core::op2(fast)]
pub fn op_is_key_down(state: &mut OpState, #[string] key: &str) -> bool {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow().keys_down.contains(key)
}

/// Check if a key was pressed this frame.
#[deno_core::op2(fast)]
pub fn op_is_key_pressed(state: &mut OpState, #[string] key: &str) -> bool {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow().keys_pressed.contains(key)
}

/// Get the text typed this frame.
#[deno_core::op2]
#[string]
pub fn op_get_typed_text(state: &mut OpState) -> String {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow().typed_text.clone()
}

/// Get mouse position as [x, y].
#[deno_core::op2]
#[serde]
pub fn op_get_mouse_position(state: &mut OpState) -> Vec<f64> {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    let b = bridge.borrow();
    vec![b.mouse_x as f64, b.mouse_y as f64]
}

/// Check if a mouse button is currently held down.
/// Button 0 = left, 1 = right, 2 = middle.
#[deno_core::op2(fast)]
pub fn op_is_mouse_button_down(state: &mut OpState, button: u8) -> bool {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow().mouse_buttons_down.contains(&button)
}

/// Check if a mouse button was pressed this frame.
/// Button 0 = left, 1 = right, 2 = middle.
#[deno_core::op2(fast)]
pub fn op_is_mouse_button_pressed(state: &mut OpState, button: u8) -> bool {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow().mouse_buttons_pressed.contains(&button)
}

/// Get the delta time (seconds since last frame).
#[deno_core::op2(fast)]
pub fn op_get_delta_time(state: &mut OpState) -> f64 {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow().delta_time
}

/// Create a solid-color texture from TS. Returns texture ID.
/// The actual GPU upload happens on the main thread.
#[deno_core::op2(fast)]
pub fn op_create_solid_texture(
    state: &mut OpState,
    #[string] name: &str,
    r: u32,
    g: u32,
    b: u32,
    a: u32,
) -> u32 {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    let mut br = bridge.borrow_mut();

    let key = format!("__solid__{name}");
    if let Some(&id) = br.texture_path_to_id.get(&key) {
        return id;
    }

    let id = br.next_texture_id;
    br.next_texture_id += 1;
    br.texture_path_to_id.insert(key.clone(), id);
    // Encode color in the path as a signal to the loader
    br.texture_load_queue
        .push((format!("__solid__:{name}:{r}:{g}:{b}:{a}"), id));
    id
}

/// Upload a raw RGBA texture from a pixel buffer. Cached by name.
/// Returns existing texture ID if a texture with the same name was already uploaded.
#[deno_core::op2(fast)]
pub fn op_upload_rgba_texture(
    state: &mut OpState,
    #[string] name: &str,
    width: f64,
    height: f64,
    #[buffer] pixels: &[u8],
) -> u32 {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    let mut b = bridge.borrow_mut();

    let key = format!("__raw__:{name}");
    if let Some(&id) = b.texture_path_to_id.get(&key) {
        return id;
    }

    let id = b.next_texture_id;
    b.next_texture_id += 1;
    b.texture_path_to_id.insert(key, id);
    b.raw_texture_upload_queue.push((
        id,
        width as u32,
        height as u32,
        pixels.to_vec(),
    ));
    id
}

// --- Lighting ops ---

/// Set the ambient light color (0-1 per channel).
/// Accepts f64 (JavaScript's native number type), converts to f32 for GPU.
#[deno_core::op2(fast)]
pub fn op_set_ambient_light(state: &mut OpState, r: f64, g: f64, b: f64) {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow_mut().lighting.ambient = [r as f32, g as f32, b as f32];
}

/// Add a point light at world position (x,y) with radius, color, and intensity.
/// Accepts f64 (JavaScript's native number type), converts to f32 for GPU.
#[deno_core::op2(fast)]
pub fn op_add_point_light(
    state: &mut OpState,
    x: f64,
    y: f64,
    radius: f64,
    r: f64,
    g: f64,
    b: f64,
    intensity: f64,
) {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow_mut().lighting.lights.push(PointLight {
        x: x as f32,
        y: y as f32,
        radius: radius as f32,
        r: r as f32,
        g: g as f32,
        b: b as f32,
        intensity: intensity as f32,
    });
}

// --- Audio ops ---

/// Load a sound file. Returns a sound ID.
#[deno_core::op2(fast)]
pub fn op_load_sound(state: &mut OpState, #[string] path: &str) -> u32 {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    let mut b = bridge.borrow_mut();

    let resolved = if std::path::Path::new(path).is_absolute() {
        path.to_string()
    } else {
        b.base_dir.join(path).to_string_lossy().to_string()
    };

    if let Some(&id) = b.sound_path_to_id.get(&resolved) {
        return id;
    }

    let id = b.next_sound_id;
    b.next_sound_id += 1;
    b.sound_path_to_id.insert(resolved.clone(), id);
    b.audio_commands.push(BridgeAudioCommand::LoadSound { id, path: resolved });
    id
}

/// Stop all sounds.
#[deno_core::op2(fast)]
pub fn op_stop_all_sounds(state: &mut OpState) {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow_mut().audio_commands.push(BridgeAudioCommand::StopAll);
}

/// Set the master volume.
/// Accepts f64 (JavaScript's native number type), converts to f32 for audio.
#[deno_core::op2(fast)]
pub fn op_set_master_volume(state: &mut OpState, volume: f64) {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow_mut().audio_commands.push(BridgeAudioCommand::SetMasterVolume { volume: volume as f32 });
}

// --- Font ops ---

/// Create the built-in font texture. Returns a texture ID.
#[deno_core::op2(fast)]
pub fn op_create_font_texture(state: &mut OpState) -> u32 {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    let mut b = bridge.borrow_mut();

    let key = "__builtin_font__".to_string();
    if let Some(&id) = b.texture_path_to_id.get(&key) {
        return id;
    }

    let id = b.next_texture_id;
    b.next_texture_id += 1;
    b.texture_path_to_id.insert(key, id);
    b.font_texture_queue.push(id);
    id
}

// --- Viewport ops ---

/// Get the current viewport size as [width, height].
#[deno_core::op2]
#[serde]
pub fn op_get_viewport_size(state: &mut OpState) -> Vec<f64> {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    let b = bridge.borrow();
    vec![b.viewport_width as f64, b.viewport_height as f64]
}

/// Get the display scale factor (e.g. 2.0 on Retina).
#[deno_core::op2(fast)]
pub fn op_get_scale_factor(state: &mut OpState) -> f64 {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow().scale_factor as f64
}

/// Set the background/clear color (r, g, b in 0.0-1.0 range).
#[deno_core::op2(fast)]
pub fn op_set_background_color(state: &mut OpState, r: f64, g: f64, b: f64) {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    let mut br = bridge.borrow_mut();
    br.clear_color = [r as f32, g as f32, b as f32, 1.0];
}

// --- File I/O ops (save/load) ---

fn save_dir(state: &mut OpState) -> PathBuf {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow().save_dir.clone()
}

/// Write a save file.
#[deno_core::op2(fast)]
pub fn op_save_file(
    state: &mut OpState,
    #[string] key: &str,
    #[string] value: &str,
) -> Result<(), JsErrorBox> {
    save_files::write(&save_dir(state), key, value)
}

/// Load a save file. Returns null if there is none.
#[deno_core::op2]
#[string]
pub fn op_load_file(state: &mut OpState, #[string] key: &str) -> Result<Option<String>, JsErrorBox> {
    save_files::read(&save_dir(state), key)
}

/// Delete a save file, if there is one.
#[deno_core::op2(fast)]
pub fn op_delete_file(state: &mut OpState, #[string] key: &str) -> Result<(), JsErrorBox> {
    save_files::delete(&save_dir(state), key)
}

/// List all save file keys.
#[deno_core::op2]
#[serde]
pub fn op_list_save_files(state: &mut OpState) -> Result<Vec<String>, JsErrorBox> {
    save_files::list(&save_dir(state))
}

// --- Shader ops ---

/// Create a custom fragment shader from WGSL source. Returns a shader ID.
#[deno_core::op2(fast)]
pub fn op_create_shader(state: &mut OpState, #[string] name: &str, #[string] source: &str) -> u32 {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    let mut b = bridge.borrow_mut();
    let id = b.next_shader_id;
    b.next_shader_id += 1;
    b.shader_create_queue
        .push((id, name.to_string(), source.to_string()));
    id
}

/// Set a vec4 parameter slot on a custom shader. Index 0-15.
#[deno_core::op2(fast)]
pub fn op_set_shader_param(
    state: &mut OpState,
    shader_id: u32,
    index: u32,
    x: f64,
    y: f64,
    z: f64,
    w: f64,
) {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow_mut().shader_param_queue.push((
        shader_id,
        index,
        [x as f32, y as f32, z as f32, w as f32],
    ));
}

// --- Post-process effect ops ---

/// Add a post-process effect. Returns an effect ID.
#[deno_core::op2(fast)]
pub fn op_add_effect(state: &mut OpState, #[string] effect_type: &str) -> u32 {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    let mut b = bridge.borrow_mut();
    let id = b.next_effect_id;
    b.next_effect_id += 1;
    b.effect_create_queue
        .push((id, effect_type.to_string()));
    id
}

/// Set a vec4 parameter slot on a post-process effect. Index 0-3.
#[deno_core::op2(fast)]
pub fn op_set_effect_param(
    state: &mut OpState,
    effect_id: u32,
    index: u32,
    x: f64,
    y: f64,
    z: f64,
    w: f64,
) {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow_mut().effect_param_queue.push((
        effect_id,
        index,
        [x as f32, y as f32, z as f32, w as f32],
    ));
}

/// Remove a single post-process effect by ID.
#[deno_core::op2(fast)]
pub fn op_remove_effect(state: &mut OpState, effect_id: u32) {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow_mut().effect_remove_queue.push(effect_id);
}

/// Remove all post-process effects.
#[deno_core::op2(fast)]
pub fn op_clear_effects(state: &mut OpState) {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow_mut().effect_clear = true;
}

// --- Global Illumination ops ---

/// Global illumination settings, sent with every frame.
#[deno_core::op2(fast)]
pub fn op_set_gi(
    state: &mut OpState,
    enabled: bool,
    intensity: f64,
    probe_spacing: f64,
    interval: f64,
    cascade_count: u32,
) {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    let radiance = &mut bridge.borrow_mut().radiance;
    radiance.enabled = enabled;
    radiance.gi_intensity = intensity as f32;
    radiance.probe_spacing = Some(probe_spacing as f32);
    radiance.interval = Some(interval as f32);
    radiance.cascade_count = Some(cascade_count);
}

/// Add an emissive surface (light source) for GI.
#[deno_core::op2(fast)]
pub fn op_add_emissive(
    state: &mut OpState,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    r: f64,
    g: f64,
    b: f64,
    intensity: f64,
) {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow_mut().radiance.emissives.push(EmissiveSurface {
        x: x as f32,
        y: y as f32,
        width: w as f32,
        height: h as f32,
        r: r as f32,
        g: g as f32,
        b: b as f32,
        intensity: intensity as f32,
    });
}

/// Add a rectangular occluder that blocks light.
#[deno_core::op2(fast)]
pub fn op_add_occluder(state: &mut OpState, x: f64, y: f64, w: f64, h: f64) {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow_mut().radiance.occluders.push(Occluder {
        x: x as f32,
        y: y as f32,
        width: w as f32,
        height: h as f32,
    });
}

/// Add a directional light (infinite distance, parallel rays).
#[deno_core::op2(fast)]
pub fn op_add_directional_light(
    state: &mut OpState,
    angle: f64,
    r: f64,
    g: f64,
    b: f64,
    intensity: f64,
) {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow_mut().radiance.directional_lights.push(DirectionalLight {
        angle: angle as f32,
        r: r as f32,
        g: g as f32,
        b: b as f32,
        intensity: intensity as f32,
    });
}

/// Add a spot light with position, direction, and spread.
#[deno_core::op2(fast)]
pub fn op_add_spot_light(
    state: &mut OpState,
    x: f64,
    y: f64,
    angle: f64,
    spread: f64,
    range: f64,
    r: f64,
    g: f64,
    b: f64,
    intensity: f64,
) {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow_mut().radiance.spot_lights.push(SpotLight {
        x: x as f32,
        y: y as f32,
        angle: angle as f32,
        spread: spread as f32,
        range: range as f32,
        r: r as f32,
        g: g as f32,
        b: b as f32,
        intensity: intensity as f32,
    });
}

// --- Phase 20: New audio ops ---

/// Play a sound with extended parameters (pan, pitch, effects, bus).
/// Accepts f64 for all numeric params (deno_core convention), converts to f32/u32/u64 internally.
#[deno_core::op2(fast)]
pub fn op_play_sound_ex(
    state: &mut OpState,
    sound_id: u32,
    instance_id: f64,
    volume: f64,
    looping: bool,
    bus: u32,
    pan: f64,
    pitch: f64,
    low_pass_freq: u32,
    reverb_mix: f64,
    reverb_delay_ms: u32,
) {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow_mut().audio_commands.push(BridgeAudioCommand::PlaySoundEx {
        sound_id,
        instance_id: instance_id as u64,
        volume: volume as f32,
        looping,
        bus,
        pan: pan as f32,
        pitch: pitch as f32,
        low_pass_freq,
        reverb_mix: reverb_mix as f32,
        reverb_delay_ms,
    });
}

/// Play a sound with spatial audio (3D positioning).
/// Accepts f64 for all numeric params (deno_core convention), converts to f32/u64 internally.
#[deno_core::op2(fast)]
pub fn op_play_sound_spatial(
    state: &mut OpState,
    sound_id: u32,
    instance_id: f64,
    volume: f64,
    looping: bool,
    bus: u32,
    pitch: f64,
    source_x: f64,
    source_y: f64,
    listener_x: f64,
    listener_y: f64,
) {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow_mut().audio_commands.push(BridgeAudioCommand::PlaySoundSpatial {
        sound_id,
        instance_id: instance_id as u64,
        volume: volume as f32,
        looping,
        bus,
        pitch: pitch as f32,
        source_x: source_x as f32,
        source_y: source_y as f32,
        listener_x: listener_x as f32,
        listener_y: listener_y as f32,
    });
}

/// Stop a specific audio instance.
/// Accepts f64 (deno_core convention), converts to u64 internally.
#[deno_core::op2(fast)]
pub fn op_stop_instance(state: &mut OpState, instance_id: f64) {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow_mut().audio_commands.push(BridgeAudioCommand::StopInstance {
        instance_id: instance_id as u64,
    });
}

/// Set the volume of a specific audio instance.
/// Accepts f64 (deno_core convention), converts to u64/f32 internally.
#[deno_core::op2(fast)]
pub fn op_set_instance_volume(state: &mut OpState, instance_id: f64, volume: f64) {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow_mut().audio_commands.push(BridgeAudioCommand::SetInstanceVolume {
        instance_id: instance_id as u64,
        volume: volume as f32,
    });
}

/// Set the pitch of a specific audio instance.
/// Accepts f64 (deno_core convention), converts to u64/f32 internally.
#[deno_core::op2(fast)]
pub fn op_set_instance_pitch(state: &mut OpState, instance_id: f64, pitch: f64) {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow_mut().audio_commands.push(BridgeAudioCommand::SetInstancePitch {
        instance_id: instance_id as u64,
        pitch: pitch as f32,
    });
}

/// Update positions for multiple spatial audio instances in a batch.
/// Uses JSON string for variable-length data (simplest approach with deno_core 0.385.0).
/// Format: {"instanceIds": [id1, id2, ...], "sourceXs": [x1, x2, ...], "sourceYs": [y1, y2, ...], "listenerX": x, "listenerY": y}
#[deno_core::op2(fast)]
pub fn op_update_spatial_positions(state: &mut OpState, #[string] data_json: &str, listener_x: f64, listener_y: f64) {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();

    // Parse JSON (simple ad-hoc parsing for array data)
    // In production, we'd use serde_json, but for minimal dependencies, parse manually
    let mut updates = Vec::new();

    // Extract arrays from JSON manually (hacky but works for simple structure)
    if let Some(ids_start) = data_json.find("\"instanceIds\":[") {
        if let Some(xs_start) = data_json.find("\"sourceXs\":[") {
            if let Some(ys_start) = data_json.find("\"sourceYs\":[") {
                let ids_str = &data_json[ids_start + 15..];
                let xs_str = &data_json[xs_start + 12..];
                let ys_str = &data_json[ys_start + 12..];

                let ids_end = ids_str.find(']').unwrap_or(0);
                let xs_end = xs_str.find(']').unwrap_or(0);
                let ys_end = ys_str.find(']').unwrap_or(0);

                let ids: Vec<u64> = ids_str[..ids_end]
                    .split(',')
                    .filter_map(|s| s.trim().parse().ok())
                    .collect();
                let xs: Vec<f32> = xs_str[..xs_end]
                    .split(',')
                    .filter_map(|s| s.trim().parse().ok())
                    .collect();
                let ys: Vec<f32> = ys_str[..ys_end]
                    .split(',')
                    .filter_map(|s| s.trim().parse().ok())
                    .collect();

                for i in 0..ids.len().min(xs.len()).min(ys.len()) {
                    updates.push((ids[i], xs[i], ys[i]));
                }
            }
        }
    }

    bridge.borrow_mut().audio_commands.push(BridgeAudioCommand::UpdateSpatialPositions {
        updates,
        listener_x: listener_x as f32,
        listener_y: listener_y as f32,
    });
}

/// Set the volume for an audio bus (affects all sounds on that bus).
/// Accepts f64 (deno_core convention), converts to f32 internally.
#[deno_core::op2(fast)]
pub fn op_set_bus_volume(state: &mut OpState, bus: u32, volume: f64) {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow_mut().audio_commands.push(BridgeAudioCommand::SetBusVolume {
        bus,
        volume: volume as f32,
    });
}

// --- MSDF text ops ---

/// The atlas of the built-in font. Returns its texture ID.
/// Its metrics are in runtime/rendering/msdf-metrics.ts.
#[deno_core::op2(fast)]
pub fn op_create_msdf_builtin_atlas(state: &mut OpState) -> u32 {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    let mut b = bridge.borrow_mut();
    let key = "__msdf_builtin__";
    if let Some(&id) = b.texture_path_to_id.get(key) {
        return id;
    }
    let id = b.next_texture_id;
    b.next_texture_id += 1;
    b.texture_path_to_id.insert(key.to_string(), id);
    b.msdf_builtin_queue.push(id);
    id
}

/// Load the atlas image of an MSDF font. Returns its texture ID.
#[deno_core::op2(fast)]
pub fn op_load_msdf_atlas(state: &mut OpState, #[string] path: &str) -> u32 {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    let mut b = bridge.borrow_mut();
    let resolved = b.base_dir.join(path).to_string_lossy().to_string();
    if let Some(&id) = b.texture_path_to_id.get(&resolved) {
        return id;
    }
    let id = b.next_texture_id;
    b.next_texture_id += 1;
    b.texture_path_to_id.insert(resolved.clone(), id);
    b.msdf_texture_load_queue.push((resolved, id));
    id
}

/// Read a text file of the game, such as font metrics.
#[deno_core::op2]
#[string]
pub fn op_read_text(state: &mut OpState, #[string] path: &str) -> Result<String, JsErrorBox> {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    let path = bridge.borrow().base_dir.join(path);
    std::fs::read_to_string(&path)
        .map_err(|e| JsErrorBox::generic(format!("cannot read {}: {e}", path.display())))
}

/// Create one more copy of the MSDF text shader. Each has its own parameters. Returns a shader ID.
#[deno_core::op2(fast)]
pub fn op_create_msdf_shader(state: &mut OpState) -> u32 {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    let mut b = bridge.borrow_mut();
    let id = b.next_shader_id;
    b.next_shader_id += 1;
    b.msdf_shader_queue.push(id);
    id
}

// --- Gamepad ops ---

/// Get the number of connected gamepads.
#[deno_core::op2(fast)]
pub fn op_get_gamepad_count(state: &mut OpState) -> u32 {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow().gamepad_count
}

/// Get the name of the primary gamepad.
#[deno_core::op2]
#[string]
pub fn op_get_gamepad_name(state: &mut OpState) -> String {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow().gamepad_name.clone()
}

/// Check if a gamepad button is currently held down.
/// Button name is the canonical string (e.g. "A", "B", "LeftBumper", "DPadUp").
#[deno_core::op2(fast)]
pub fn op_is_gamepad_button_down(state: &mut OpState, #[string] button: &str) -> bool {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow().gamepad_buttons_down.contains(button)
}

/// Check if a gamepad button was pressed this frame.
#[deno_core::op2(fast)]
pub fn op_is_gamepad_button_pressed(state: &mut OpState, #[string] button: &str) -> bool {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow().gamepad_buttons_pressed.contains(button)
}

/// Get a gamepad axis value (-1.0 to 1.0 for sticks, 0.0 to 1.0 for triggers).
/// Axis name: "LeftStickX", "LeftStickY", "RightStickX", "RightStickY", "LeftTrigger", "RightTrigger".
#[deno_core::op2(fast)]
pub fn op_get_gamepad_axis(state: &mut OpState, #[string] axis: &str) -> f64 {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow().gamepad_axes.get(axis).copied().unwrap_or(0.0) as f64
}

// --- Touch ops ---

/// Get the number of active touch points.
#[deno_core::op2(fast)]
pub fn op_get_touch_count(state: &mut OpState) -> u32 {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow().touch_count
}

/// Get a touch point position by index. Returns [x, y] or empty array if not found.
#[deno_core::op2]
#[serde]
pub fn op_get_touch_position(state: &mut OpState, index: u32) -> Vec<f64> {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    let b = bridge.borrow();
    if let Some(&(_, x, y)) = b.touch_points.get(index as usize) {
        vec![x as f64, y as f64]
    } else {
        vec![]
    }
}

/// Check if any touch is currently active.
#[deno_core::op2(fast)]
pub fn op_is_touch_active(state: &mut OpState) -> bool {
    let bridge = state.borrow_mut::<Rc<RefCell<RenderBridgeState>>>();
    bridge.borrow().touch_count > 0
}

deno_core::extension!(
    render_ext,
    ops = [
        op_clear_sprites,
        op_submit_sprite_batch,
        op_set_camera,
        op_load_texture,
        op_load_texture_linear,
        op_upload_rgba_texture,
        op_is_key_down,
        op_is_key_pressed,
        op_get_typed_text,
        op_get_mouse_position,
        op_is_mouse_button_down,
        op_is_mouse_button_pressed,
        op_get_delta_time,
        op_create_solid_texture,
        op_set_ambient_light,
        op_add_point_light,
        op_load_sound,
        op_stop_all_sounds,
        op_set_master_volume,
        op_play_sound_ex,
        op_play_sound_spatial,
        op_stop_instance,
        op_set_instance_volume,
        op_set_instance_pitch,
        op_update_spatial_positions,
        op_set_bus_volume,
        op_create_font_texture,
        op_get_viewport_size,
        op_get_scale_factor,
        op_set_background_color,
        op_save_file,
        op_load_file,
        op_delete_file,
        op_list_save_files,
        op_create_shader,
        op_set_shader_param,
        op_add_effect,
        op_set_effect_param,
        op_remove_effect,
        op_clear_effects,
        op_set_gi,
        op_add_emissive,
        op_add_occluder,
        op_add_directional_light,
        op_add_spot_light,
        op_create_msdf_builtin_atlas,
        op_load_msdf_atlas,
        op_create_msdf_shader,
        op_read_text,
        op_get_gamepad_count,
        op_get_gamepad_name,
        op_is_gamepad_button_down,
        op_is_gamepad_button_pressed,
        op_get_gamepad_axis,
        op_get_touch_count,
        op_get_touch_position,
        op_is_touch_active,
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
        slots[19] = 2.0;
        slots[20] = f32::from_bits(9);
        // Bits as sprites.ts writes them: 1 flips x, 2 flips y, 4 is screen space.
        for (bits, flags) in [
            (0, [false, false, false]),
            (1, [true, false, false]),
            (2, [false, true, false]),
            (4, [false, false, true]),
            (7, [true, true, true]),
        ] {
            slots[17] = f32::from_bits(bits);
            let c = parse_sprite(&slots);
            assert_eq!([c.flip_x, c.flip_y, c.screen_space], flags, "flags {bits}");
            assert_eq!((c.texture_id, c.layer, c.blend_mode, c.shader_id), (7, -3, 2, 9));
            assert_eq!([c.x, c.y, c.w, c.h], [1.0, 2.0, 3.0, 4.0]);
            assert_eq!([c.uv_x, c.uv_y, c.uv_w, c.uv_h], [6.0, 7.0, 8.0, 9.0]);
            assert_eq!([c.tint_r, c.tint_g, c.tint_b, c.tint_a], [10.0, 11.0, 12.0, 13.0]);
            assert_eq!([c.rotation, c.origin_x, c.origin_y, c.opacity], [14.0, 15.0, 16.0, 18.0]);
        }
    }
}
