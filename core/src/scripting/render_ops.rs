//! What a windowed game asks of its host besides frames: assets, sound and save files.
//! The other side of these ops is runtime/host/native.ts.

use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::path::PathBuf;
use std::rc::Rc;
use std::time::{Duration, Instant};

use deno_core::OpState;
use deno_error::JsErrorBox;

use super::frame_ops::FrameInput;
use super::save_files;
use crate::audio::{AudioBus, AudioCommand};
use crate::renderer::{Frame, Material, MeshData, Request, Sampling, TextureSource};

/// Shared between the ops and the window's main loop.
/// The loop fills `input` before a frame, and takes `frame`, `requests` and `audio` after it.
pub struct RenderBridgeState {
    pub input: FrameInput,
    pub frame: Frame,
    /// Assets to create or free, in the order the game asked.
    pub requests: Vec<Request>,
    pub audio: Vec<AudioCommand>,
    /// Folder of the entry file. Asset paths are relative to it.
    pub base_dir: PathBuf,
    /// The images and sounds that the game asked for, as it named them.
    pub files: BTreeSet<String>,
    /// Folder of the save files.
    pub save_dir: PathBuf,
    /// Saves that code on trial wrote or, for `None`, deleted. They reach the folder if the code is accepted.
    held_saves: Option<BTreeMap<String, Option<String>>>,
    textures: Ids,
    /// The images from files, by the ID of their texture.
    images: HashMap<u32, ImageState>,
    /// Those that were asked for in the background and that no frame has needed yet.
    not_needed: HashSet<u32>,
    /// Images count as there as soon as they are asked for. For pictures of a game without a window, which plays many
    /// frames before one is drawn, and always has to give the same.
    images_at_once: bool,
    materials: Ids,
    sounds: Ids,
    /// Shaders are new every time.
    next_shader_id: u32,
    next_effect_id: u32,
    next_mesh_id: u32,
    /// Seconds the game has been running since it was loaded.
    pub elapsed_time: f64,
    /// Milliseconds from the start of the previous frame to the start of the last one.
    pub frame_interval_ms: f64,
    /// Milliseconds the last frame spent in the game's script.
    pub script_time_ms: f64,
}

/// The numbers are those that runtime/host/native.ts knows.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum ImageState {
    Loading = 0,
    Loaded = 1,
    /// Shown in pink.
    Failed = 2,
}

/// Hands out IDs from 1. An asset with a key keeps its ID.
struct Ids {
    next: u32,
    by_key: HashMap<String, u32>,
}

impl Ids {
    fn new() -> Self {
        Self { next: 1, by_key: HashMap::new() }
    }

    fn add(&mut self) -> u32 {
        self.next += 1;
        self.next - 1
    }

    /// The ID of a key, and whether it is new.
    fn get(&mut self, key: String) -> (u32, bool) {
        if let Some(&id) = self.by_key.get(&key) {
            return (id, false);
        }
        let id = self.add();
        self.by_key.insert(key, id);
        (id, true)
    }
}

impl RenderBridgeState {
    pub fn new(base_dir: PathBuf) -> Self {
        Self {
            input: FrameInput::default(),
            frame: Frame::default(),
            requests: Vec::new(),
            audio: Vec::new(),
            save_dir: base_dir.join(".arcane").join("saves"),
            held_saves: None,
            base_dir,
            files: BTreeSet::new(),
            textures: Ids::new(),
            images: HashMap::new(),
            not_needed: HashSet::new(),
            images_at_once: false,
            materials: Ids::new(),
            sounds: Ids::new(),
            next_shader_id: 1,
            next_effect_id: 1,
            next_mesh_id: 1,
            elapsed_time: 0.0,
            frame_interval_ms: 0.0,
            script_time_ms: 0.0,
        }
    }

    /// A bridge for a game that nobody plays. It finds no saves, and what it saves is forgotten.
    pub fn without_saves(base_dir: PathBuf) -> Self {
        let mut bridge = Self::new(base_dir);
        bridge.save_dir.push("none"); // Has no files, because a key names no folder
        bridge.held_saves = Some(BTreeMap::new());
        bridge.images_at_once = true;
        bridge
    }

    /// A bridge to try new code of the same game with. The old code goes on with this one unless the new
    /// code is accepted. It starts everything over, except textures from files, which are slow to load and
    /// rarely change. Sounds are small, so they are loaded again.
    pub fn trial(&self) -> Self {
        let mut textures = Ids { next: self.textures.next, by_key: self.textures.by_key.clone() };
        textures.by_key.retain(|key, _| key.starts_with("file:"));
        let keep: HashSet<u32> = textures.by_key.values().copied().collect();
        // The old code may have asked for a kept texture just now.
        let mut requests: Vec<Request> = self.requests.iter()
            .filter(|request| matches!(request, Request::Texture { id, .. } | Request::NeedTexture(id) if keep.contains(id)))
            .cloned()
            .collect();
        requests.push(Request::Reload { keep });
        Self {
            input: FrameInput { viewport: self.input.viewport.clone(), ..Default::default() },
            requests,
            audio: vec![AudioCommand::Reset],
            save_dir: self.save_dir.clone(),
            held_saves: Some(BTreeMap::new()),
            textures,
            images: self.images.clone(),
            not_needed: self.not_needed.clone(),
            images_at_once: self.images_at_once,
            ..Self::new(self.base_dir.clone())
        }
    }

    /// End a trial: write the saves that the new code asked for. Returns what failed.
    pub fn accept(&mut self) -> Vec<String> {
        let held = self.held_saves.take().unwrap_or_default();
        held.iter()
            .filter_map(|(key, value)| match value {
                Some(value) => save_files::write(&self.save_dir, key, value).err(),
                None => save_files::delete(&self.save_dir, key).err(),
            })
            .map(|error| error.to_string())
            .collect()
    }

    /// The ID of a texture that is created at most once per key.
    fn texture(&mut self, key: String, sampling: Sampling, source: impl FnOnce(&Self) -> TextureSource) -> u32 {
        let (id, new) = self.textures.get(key);
        if new {
            let source = source(self);
            self.requests.push(Request::Texture { id, source, sampling, background: false });
        }
        id
    }

    /// An image that is not in the background is there for the next frame, also if it was asked for in the background
    /// before.
    fn texture_file(&mut self, path: &str, sampling: Sampling, background: bool) -> u32 {
        self.files.insert(path.to_string());
        let path = self.base_dir.join(path);
        let (id, new) = self.textures.get(format!("file:{sampling:?}:{}", path.display()));
        if new {
            self.images.insert(id, match self.images_at_once {
                false => ImageState::Loading,
                true if path.is_file() => ImageState::Loaded,
                true => ImageState::Failed,
            });
            let source = TextureSource::File(path.to_string_lossy().into_owned());
            let background = background && !self.images_at_once;
            if background {
                self.not_needed.insert(id);
            }
            self.requests.push(Request::Texture { id, source, sampling, background });
        } else if !background && self.not_needed.remove(&id) {
            self.requests.push(Request::NeedTexture(id));
        }
        id
    }

    /// Free a texture. Loading it again gives a new ID, so that nobody draws the new one with the old ID by chance.
    fn unload_texture(&mut self, id: u32) {
        self.textures.by_key.retain(|_, known| *known != id);
        self.images.remove(&id);
        self.not_needed.remove(&id);
        self.requests.push(Request::RemoveTexture(id));
    }

    fn unload_sound(&mut self, id: u32) {
        self.sounds.by_key.retain(|_, known| *known != id);
        self.audio.push(AudioCommand::UnloadSound { id });
    }

    /// What the renderer says about images. The next frame reads it.
    pub fn images_arrived(&mut self, arrived: Vec<(u32, bool)>) {
        for (id, there) in arrived {
            if let Some(state) = self.images.get_mut(&id) {
                *state = if there { ImageState::Loaded } else { ImageState::Failed };
            }
        }
    }

    fn shader(&mut self, name: &str, source: &str) -> u32 {
        let id = self.next_shader_id;
        self.next_shader_id += 1;
        self.requests.push(Request::Shader { id, name: name.into(), source: source.into() });
        id
    }
}

type Bridge = Rc<RefCell<RenderBridgeState>>;

fn bridge(state: &mut OpState) -> std::cell::RefMut<'_, RenderBridgeState> {
    state.borrow::<Bridge>().borrow_mut()
}

const COLORS: Sampling = Sampling { smooth: false, srgb: true, red: false };
const DISTANCES: Sampling = Sampling { smooth: true, srgb: false, red: false };

// --- Assets. The ID comes back at once, and the data is loaded before the frame is drawn, except in the background. ---

/// Load an image. `smooth` blends its pixels when it is scaled. `raw` takes its values as they are,
/// not as sRGB colors. `red` does too, and keeps only that channel. In the `background`, it arrives some frames later.
#[deno_core::op2(fast)]
fn op_load_texture(state: &mut OpState, #[string] path: &str, smooth: bool, raw: bool, red: bool, background: bool) -> u32 {
    bridge(state).texture_file(path, Sampling { smooth, srgb: !raw && !red, red }, background)
}

#[deno_core::op2(fast)]
fn op_unload_texture(state: &mut OpState, id: u32) {
    bridge(state).unload_texture(id);
}

/// An [`ImageState`]. What is not an image from a file is always there.
#[deno_core::op2(fast)]
fn op_texture_state(state: &mut OpState, id: u32) -> u32 {
    bridge(state).images.get(&id).copied().unwrap_or(ImageState::Loaded) as u32
}

/// Load the atlas of an MSDF font. Distances must not be converted from sRGB.
#[deno_core::op2(fast)]
fn op_load_msdf_atlas(state: &mut OpState, #[string] path: &str) -> u32 {
    bridge(state).texture_file(path, DISTANCES, false)
}

/// Create a texture of one color, with channels from 0 to 255.
#[deno_core::op2(fast)]
fn op_create_solid_texture(state: &mut OpState, #[string] name: &str, r: u32, g: u32, b: u32, a: u32) -> u32 {
    bridge(state).texture(format!("color:{name}"), COLORS, |_| TextureSource::Pixels {
        width: 1,
        height: 1,
        rgba: [r, g, b, a].map(|channel| channel.min(255) as u8).to_vec(),
    })
}

/// Create a texture from RGBA pixels. `smooth` and `raw` as in `op_load_texture`.
#[deno_core::op2(fast)]
fn op_upload_rgba_texture(
    state: &mut OpState, #[string] name: &str, width: u32, height: u32, #[buffer] pixels: &[u8],
    smooth: bool, raw: bool,
) -> u32 {
    let sampling = Sampling { smooth, srgb: !raw, red: false };
    bridge(state).texture(format!("pixels:{smooth}:{raw}:{name}"), sampling, |_| TextureSource::Pixels {
        width,
        height,
        rgba: pixels.to_vec(),
    })
}

/// Create the built-in 8x8 bitmap font.
#[deno_core::op2(fast)]
fn op_create_font_texture(state: &mut OpState) -> u32 {
    bridge(state).texture("bitmap-font".into(), COLORS, |_| {
        let (rgba, width, height) = crate::renderer::font::generate_builtin_font();
        TextureSource::Pixels { width, height, rgba }
    })
}

/// Create the atlas of the built-in MSDF font. Its metrics are in runtime/rendering/msdf-metrics.ts.
#[deno_core::op2(fast)]
fn op_create_msdf_builtin_atlas(state: &mut OpState) -> u32 {
    bridge(state).texture("msdf-atlas".into(), DISTANCES, |_| {
        let (rgba, width, height) = crate::renderer::msdf::generate_builtin_msdf_font();
        TextureSource::Pixels { width, height, rgba }
    })
}

/// Create a material from textures. 0 leaves a channel out. The same material keeps its ID.
#[deno_core::op2(fast)]
fn op_create_material(state: &mut OpState, normal: u32, emissive: u32, emissive_intensity: f64) -> u32 {
    let material = Material { normal, emissive, emissive_intensity: emissive_intensity as f32 };
    let mut bridge = bridge(state);
    let (id, new) = bridge.materials.get(format!("{normal}:{emissive}:{emissive_intensity}"));
    if new {
        bridge.requests.push(Request::Material { id, material });
    }
    id
}

/// Create a mesh from two floats per position, two per UV and three 16-bit indices per triangle. It is new
/// every time. runtime/rendering/mesh.ts asks once for each.
#[deno_core::op2(fast)]
fn op_create_mesh(state: &mut OpState, #[buffer] positions: &[u8], #[buffer] uvs: &[u8], #[buffer] indices: &[u8]) -> u32 {
    let mut b = bridge(state);
    let id = b.next_mesh_id;
    b.next_mesh_id += 1;
    let mesh = MeshData {
        positions: bytemuck::pod_collect_to_vec(positions),
        uvs: bytemuck::pod_collect_to_vec(uvs),
        indices: bytemuck::pod_collect_to_vec(indices),
    };
    b.requests.push(Request::Mesh { id, mesh });
    id
}

/// Create a custom fragment shader from WGSL source.
#[deno_core::op2(fast)]
fn op_create_shader(state: &mut OpState, #[string] name: &str, #[string] source: &str) -> u32 {
    bridge(state).shader(name, source)
}

/// Create one more copy of the MSDF text shader. Each has its own parameters.
#[deno_core::op2(fast)]
fn op_create_msdf_shader(state: &mut OpState) -> u32 {
    bridge(state).shader("msdf", crate::renderer::msdf::MSDF_FRAGMENT_SOURCE)
}

/// Add a post-process effect: "bloom", "blur", "vignette" or "crt".
#[deno_core::op2(fast)]
fn op_add_effect(state: &mut OpState, #[string] name: &str) -> u32 {
    let mut b = bridge(state);
    let id = b.next_effect_id;
    b.next_effect_id += 1;
    b.requests.push(Request::Effect { id, name: name.into() });
    id
}

#[deno_core::op2(fast)]
fn op_remove_effect(state: &mut OpState, effect_id: u32) {
    bridge(state).requests.push(Request::RemoveEffect(effect_id));
}

/// Create an off-screen render target. Its ID is also a texture ID.
#[deno_core::op2(fast)]
fn op_create_render_target(state: &mut OpState, width: u32, height: u32, smooth: bool) -> u32 {
    let mut b = bridge(state);
    let id = b.textures.add();
    b.requests.push(Request::Target { id, width, height, smooth });
    id
}

#[deno_core::op2(fast)]
fn op_destroy_render_target(state: &mut OpState, id: u32) {
    bridge(state).requests.push(Request::RemoveTarget(id));
}

// --- Audio ---

/// Load a sound file.
#[deno_core::op2(fast)]
fn op_load_sound(state: &mut OpState, #[string] path: &str) -> u32 {
    let mut b = bridge(state);
    b.files.insert(path.to_string());
    let path = b.base_dir.join(path).to_string_lossy().into_owned();
    let (id, new) = b.sounds.get(path.clone());
    if new {
        match std::fs::read(&path) {
            Ok(data) => b.audio.push(AudioCommand::LoadSound { id, data }),
            Err(e) => eprintln!("[audio] Failed to read sound file {path}: {e}"),
        }
    }
    id
}

/// Take the bytes of a sound file that the game made. The same name is taken once.
#[deno_core::op2(fast)]
fn op_upload_sound(state: &mut OpState, #[string] name: &str, #[buffer] bytes: &[u8]) -> u32 {
    let mut b = bridge(state);
    // No path has a zero in it, so a file and a sound that was made can have the same name
    let (id, new) = b.sounds.get(format!("\0{name}"));
    if new {
        b.audio.push(AudioCommand::LoadSound { id, data: bytes.to_vec() });
    }
    id
}

#[deno_core::op2(fast)]
fn op_unload_sound(state: &mut OpState, id: u32) {
    bridge(state).unload_sound(id);
}

/// The number of a bus comes from runtime/host/native.ts.
fn audio_bus(bus: u32) -> AudioBus {
    AudioBus::from_u32(bus).unwrap_or(AudioBus::Sfx)
}

/// Milliseconds from a game. None is longer than 71 minutes, and nothing is shorter than 0.
fn milliseconds(ms: f64) -> Duration {
    Duration::from_micros((ms * 1000.0) as u32 as u64)
}

#[deno_core::op2(fast)]
fn op_play_sound(
    state: &mut OpState,
    sound_id: u32,
    instance_id: f64,
    volume: f64,
    looping: bool,
    bus: u32,
    pan: f64,
    pitch: f64,
    low_pass_freq: f64,
    echo: f64,
    echo_delay: f64,
    delay: f64,
) {
    bridge(state).audio.push(AudioCommand::PlaySound {
        sound_id,
        instance_id: instance_id as u64,
        volume: volume as f32,
        looping,
        bus: audio_bus(bus),
        pan: pan as f32,
        pitch: pitch as f32,
        low_pass_freq: low_pass_freq as f32,
        echo: echo as f32,
        echo_delay: milliseconds(echo_delay),
        start: Instant::now() + milliseconds(delay),
    });
}

/// An instance ID, a volume and a pan for each sound.
#[deno_core::op2]
fn op_place_sounds(state: &mut OpState, #[serde] places: Vec<f64>) {
    let places = places.chunks_exact(3).map(|p| (p[0] as u64, p[1] as f32, p[2] as f32)).collect();
    bridge(state).audio.push(AudioCommand::PlaceSounds(places));
}

#[deno_core::op2(fast)]
fn op_stop_instance(state: &mut OpState, instance_id: f64) {
    bridge(state).audio.push(AudioCommand::StopInstance { instance_id: instance_id as u64 });
}

#[deno_core::op2(fast)]
fn op_stop_all_sounds(state: &mut OpState) {
    bridge(state).audio.push(AudioCommand::StopAll);
}

#[deno_core::op2(fast)]
fn op_set_instance_volume(state: &mut OpState, instance_id: f64, volume: f64) {
    bridge(state).audio.push(AudioCommand::SetInstanceVolume {
        instance_id: instance_id as u64,
        volume: volume as f32,
    });
}

#[deno_core::op2(fast)]
fn op_set_bus_volume(state: &mut OpState, bus: u32, volume: f64) {
    bridge(state).audio.push(AudioCommand::SetBusVolume { bus: audio_bus(bus), volume: volume as f32 });
}

#[deno_core::op2(fast)]
fn op_set_master_volume(state: &mut OpState, volume: f64) {
    bridge(state).audio.push(AudioCommand::SetMasterVolume { volume: volume as f32 });
}

// --- Save files ---

/// Write a save file.
#[deno_core::op2(fast)]
fn op_save_file(state: &mut OpState, #[string] key: &str, #[string] value: &str) -> Result<(), JsErrorBox> {
    let b = &mut *bridge(state);
    match &mut b.held_saves {
        Some(held) => {
            save_files::check_key(key)?;
            held.insert(key.into(), Some(value.into()));
            Ok(())
        }
        None => save_files::write(&b.save_dir, key, value),
    }
}

/// Load a save file. Returns null if there is none.
#[deno_core::op2]
#[string]
fn op_load_file(state: &mut OpState, #[string] key: &str) -> Result<Option<String>, JsErrorBox> {
    let b = bridge(state);
    match b.held_saves.as_ref().and_then(|held| held.get(key)) {
        Some(value) => Ok(value.clone()),
        None => save_files::read(&b.save_dir, key),
    }
}

/// Delete a save file, if there is one.
#[deno_core::op2(fast)]
fn op_delete_file(state: &mut OpState, #[string] key: &str) -> Result<(), JsErrorBox> {
    let b = &mut *bridge(state);
    match &mut b.held_saves {
        Some(held) => {
            save_files::check_key(key)?;
            held.insert(key.into(), None);
            Ok(())
        }
        None => save_files::delete(&b.save_dir, key),
    }
}

/// List all save file keys.
#[deno_core::op2]
#[serde]
fn op_list_save_files(state: &mut OpState) -> Result<Vec<String>, JsErrorBox> {
    let b = bridge(state);
    let mut keys = save_files::list(&b.save_dir)?;
    if let Some(held) = &b.held_saves {
        keys.retain(|key| !held.contains_key(key));
        keys.extend(held.iter().filter(|(_, value)| value.is_some()).map(|(key, _)| key.clone()));
        keys.sort();
    }
    Ok(keys)
}

deno_core::extension!(
    render_ext,
    ops = [
        op_load_texture,
        op_texture_state,
        op_unload_texture,
        op_load_msdf_atlas,
        op_create_solid_texture,
        op_upload_rgba_texture,
        op_create_font_texture,
        op_create_msdf_builtin_atlas,
        op_create_material,
        op_create_mesh,
        op_create_shader,
        op_create_msdf_shader,
        op_add_effect,
        op_remove_effect,
        op_create_render_target,
        op_destroy_render_target,
        op_load_sound,
        op_upload_sound,
        op_unload_sound,
        op_play_sound,
        op_place_sounds,
        op_stop_instance,
        op_stop_all_sounds,
        op_set_instance_volume,
        op_set_bus_volume,
        op_set_master_volume,
        op_save_file,
        op_load_file,
        op_delete_file,
        op_list_save_files,
    ],
);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_reload_keeps_image_files_and_starts_everything_else_over() {
        let mut b = RenderBridgeState::new(PathBuf::from("/game"));
        let image = b.texture_file("a.png", COLORS, false);
        assert_eq!(b.texture_file("a.png", COLORS, false), image);
        assert_ne!(b.texture_file("a.png", DISTANCES, false), image);
        let pixels = |_: &RenderBridgeState| TextureSource::Pixels { width: 1, height: 1, rgba: vec![0; 4] };
        let red = b.texture("color:red".into(), COLORS, pixels);
        assert_eq!(b.shader("glow", ""), 1);

        b.frame.camera_zoom = 3.0;
        let mut next = b.trial();
        // The image was not on the GPU yet, so it still has to be created. The rest is freed.
        let [Request::Texture { id, .. }, Request::Texture { .. }, Request::Reload { keep }] = &next.requests[..] else {
            panic!("{:?}", next.requests);
        };
        assert_eq!(*id, image);
        assert!(keep.contains(&image) && !keep.contains(&red));
        assert!(matches!(next.audio[..], [AudioCommand::Reset]));
        assert_eq!(next.frame.camera_zoom, 1.0);
        assert_eq!(next.texture_file("a.png", COLORS, false), image);
        assert_ne!(next.texture("color:red".into(), COLORS, pixels), red);
        assert_eq!(next.shader("glow", ""), 1);
        // Trying has not touched the old code.
        assert_eq!(b.texture("color:red".into(), COLORS, pixels), red);
        assert_eq!(b.shader("glow", ""), 2);
    }

    #[test]
    fn an_image_from_the_background_is_waited_for_once_somebody_needs_it() {
        let mut b = RenderBridgeState::new(PathBuf::from("/game"));
        let id = b.texture_file("a.png", COLORS, true);
        assert_eq!(b.texture_file("a.png", COLORS, true), id);
        assert!(matches!(b.requests[..], [Request::Texture { background: true, .. }]), "{:?}", b.requests);
        assert_eq!(b.images[&id], ImageState::Loading);
        assert_eq!(b.texture_file("a.png", COLORS, false), id);
        assert!(matches!(b.requests[1..], [Request::NeedTexture(needed)] if needed == id));

        // New code that takes over has to know what the old code asked for
        let mut next = b.trial();
        assert!(matches!(next.requests[..], [Request::Texture { .. }, Request::NeedTexture(_), Request::Reload { .. }]));
        next.requests.clear();
        next.texture_file("a.png", COLORS, false);
        assert!(next.requests.is_empty(), "one request to wait is enough");
        assert_eq!(next.images[&id], ImageState::Loading);
        next.images_arrived(vec![(id, true), (99, true)]);
        assert_eq!((next.images[&id], next.images.len()), (ImageState::Loaded, 1));
        next.images_arrived(vec![(id, false)]);
        assert_eq!(next.images[&id], ImageState::Failed);
    }

    #[test]
    fn a_texture_that_was_given_back_gets_a_new_id() {
        let mut b = RenderBridgeState::new(PathBuf::from("/game"));
        let (id, other) = (b.texture_file("a.png", COLORS, true), b.texture_file("b.png", COLORS, false));
        b.unload_texture(id);
        assert!(matches!(b.requests.last(), Some(Request::RemoveTexture(gone)) if *gone == id));
        b.images_arrived(vec![(id, true)]); // Was on its way
        assert!(!b.images.contains_key(&id));
        assert_eq!((b.texture_file("a.png", COLORS, false), b.texture_file("b.png", COLORS, false)), (other + 1, other));

        // New code of the game keeps only what is still there
        let next = b.trial();
        let Some(Request::Reload { keep }) = next.requests.last() else { panic!("{:?}", next.requests) };
        assert_eq!(*keep, HashSet::from([other, other + 1]));
    }

    #[test]
    fn a_sound_that_was_given_back_gets_a_new_id() {
        let mut b = RenderBridgeState::new(PathBuf::from("/game"));
        let (id, other) = (b.sounds.get("a.ogg".into()).0, b.sounds.get("b.ogg".into()).0);
        b.unload_sound(id);
        assert!(matches!(b.audio[..], [AudioCommand::UnloadSound { id: gone }] if gone == id));
        assert_eq!((b.sounds.get("a.ogg".into()), b.sounds.get("b.ogg".into())), ((other + 1, true), (other, false)));
    }

    #[test]
    fn without_a_window_an_image_is_there_at_once_or_failed() {
        let folder = tempfile::tempdir().unwrap();
        std::fs::write(folder.path().join("a.png"), "").unwrap();
        let mut b = RenderBridgeState::without_saves(folder.path().into());
        let (there, gone) = (b.texture_file("a.png", COLORS, true), b.texture_file("gone.png", COLORS, true));
        assert_eq!((b.images[&there], b.images[&gone]), (ImageState::Loaded, ImageState::Failed));
        assert!(b.requests.iter().all(|request| matches!(request, Request::Texture { background: false, .. })));
    }
}
