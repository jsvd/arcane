//! Measures the host boundary for docs/audits/host-boundaries.md. Driven by scripts/bench-host.mjs.
//!
//! Runs an unmodified entry file against the real ops and the real bridge, and times each stage
//! that `arcane dev` runs in its frame callback. Prints one JSON object.
//!
//!   host_bench headless <entry.ts> [--frames N] [--warmup N] [--keys a,b --every N]
//!                                  [--prelude file.js] [--install module.ts]... [--stages a(),b()] [--hash]
//!   host_bench window   <entry.ts> [--frames N] ...   needs a display
//!   host_bench reload   <entry.ts> [--reloads N]      memory of the isolate and bridge alone
//!   host_bench eval     <entry.ts> --expr "js"        prints String(expr) after loading
use std::cell::RefCell;
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::sync::Arc;
use std::time::Instant;

use arcane_core::renderer::{Renderer, SpriteCommand};
use arcane_core::scripting::geometry_ops::{GeoCommand, GeoState};
use arcane_core::scripting::render_ops::RenderBridgeState;
use arcane_core::scripting::sdf_ops::SdfState;
use arcane_core::scripting::{
    geometry_ops, particle_ops, physics_ops, render_ops, sdf_ops, target_ops, ArcaneRuntime,
    ImportMap, TsModuleLoader,
};
use deno_core::{JsRuntime, ModuleSpecifier, OpState, RuntimeOptions};

type Bridge = Rc<RefCell<RenderBridgeState>>;

// --- Ops that only the prototype host uses (scripts/host/native.ts) ---

/// Values in the input block: dt, viewport w/h, scale, camera x/y/zoom, mouse x/y,
/// buttons down/pressed as bit sets, then the byte length of the key list that follows.
const INPUT_FLOATS: usize = 12;

/// Everything a frame reads, in one crossing. Keys follow the numbers as `down\0..\x01pressed\0..`.
#[deno_core::op2(fast)]
fn op_proto_read_frame(state: &mut OpState, #[buffer] out: &mut [u8]) -> u32 {
    let bridge = state.borrow::<Bridge>().borrow();
    let bits = |set: &std::collections::HashSet<u8>| set.iter().fold(0u32, |acc, b| acc | 1 << b);
    let list = |set: &std::collections::HashSet<String>| {
        set.iter().cloned().collect::<Vec<_>>().join("\0")
    };
    let keys = format!("{}\x01{}", list(&bridge.keys_down), list(&bridge.keys_pressed));
    let numbers: [f64; INPUT_FLOATS] = [
        bridge.delta_time,
        bridge.viewport_width as f64,
        bridge.viewport_height as f64,
        bridge.scale_factor as f64,
        bridge.camera_x as f64,
        bridge.camera_y as f64,
        bridge.camera_zoom as f64,
        bridge.mouse_x as f64,
        bridge.mouse_y as f64,
        bits(&bridge.mouse_buttons_down) as f64,
        bits(&bridge.mouse_buttons_pressed) as f64,
        keys.len() as f64,
    ];
    let bytes = bytemuck::bytes_of(&numbers);
    let end = bytes.len() + keys.len();
    if end > out.len() {
        return 0;
    }
    out[..bytes.len()].copy_from_slice(bytes);
    out[bytes.len()..end].copy_from_slice(keys.as_bytes());
    end as u32
}

/// f32 per shape: kind (1 for a line, plus 2 in screen space), layer, r g b a, then `x1 y1 x2 y2 x3 y3` or `x1 y1 x2 y2 thickness 0`.
const SHAPE_FLOATS: usize = 12;

/// All triangles and lines of a frame in draw order, in one crossing.
#[deno_core::op2(fast)]
fn op_proto_submit_geometry(state: &mut OpState, #[buffer] data: &[u8]) {
    let geo = state.borrow::<Rc<RefCell<GeoState>>>();
    let mut geo = geo.borrow_mut();
    let floats: &[f32] = bytemuck::cast_slice(data);
    geo.commands.extend(floats.chunks_exact(SHAPE_FLOATS).map(|s| {
        let (layer, r, g, b, a) = (s[1] as i32, s[2], s[3], s[4], s[5]);
        let (x1, y1, x2, y2) = (s[6], s[7], s[8], s[9]);
        let kind = s[0] as u32;
        let screen_space = kind & 2 != 0;
        if kind & 1 == 0 {
            GeoCommand::Triangle { x1, y1, x2, y2, x3: s[10], y3: s[11], r, g, b, a, layer, screen_space }
        } else {
            GeoCommand::LineSeg { x1, y1, x2, y2, thickness: s[10], r, g, b, a, layer, screen_space }
        }
    }));
}

deno_core::extension!(proto_ext, ops = [op_proto_read_frame, op_proto_submit_geometry]);

// --- Runtime ---

fn import_map(entry: &Path) -> ImportMap {
    let mut map = ImportMap::new();
    if let Some(root) = entry.ancestors().find(|p| p.join("runtime/state").exists()) {
        let url = format!("file://{}/runtime/", root.display());
        for prefix in ["@arcane/runtime", "@arcane-engine/runtime"] {
            for module in ["state", "rendering", "ui", "physics", "agent", "game", "tweening"] {
                map.add(format!("{prefix}/{module}"), format!("{url}{module}/index.ts"));
            }
        }
    }
    map
}

/// The extensions and state of `ArcaneRuntime::new_with_render_bridge`, plus the prototype ops.
fn create_runtime(entry: &Path, bridge: &Bridge) -> JsRuntime {
    let mut runtime = JsRuntime::new(RuntimeOptions {
        module_loader: Some(Rc::new(TsModuleLoader::with_import_map(import_map(entry)))),
        extensions: vec![
            render_ops::render_ext::init(),
            physics_ops::physics_ext::init(),
            geometry_ops::geometry_ext::init(),
            particle_ops::particle_ext::init(),
            target_ops::target_ext::init(),
            sdf_ops::sdf_ext::init(),
            proto_ext::init(),
        ],
        ..Default::default()
    });
    {
        let state = runtime.op_state();
        let mut state = state.borrow_mut();
        state.put(bridge.clone());
        state.put(Rc::new(RefCell::new(physics_ops::PhysicsState(None))));
        state.put(Rc::new(RefCell::new(GeoState::new())));
        state.put(Rc::new(RefCell::new(particle_ops::ParticleState::new())));
        state.put(Rc::new(RefCell::new(target_ops::TargetState::new())));
        state.put(Rc::new(RefCell::new(SdfState::new())));
    }
    runtime
        .execute_script(
            "<crypto>",
            "globalThis.crypto ??= {}; let n = 0; crypto.randomUUID ??= () => `bench-${n++}`;",
        )
        .unwrap();
    runtime
}

/// Evaluate `entry` after the modules in `installs`.
fn load(runtime: &mut JsRuntime, entry: &Path, installs: &[String]) {
    tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(async {
        for path in installs.iter().map(Path::new).chain([entry]) {
            let specifier = ModuleSpecifier::from_file_path(path.canonicalize().unwrap()).unwrap();
            let id = runtime.load_side_es_module(&specifier).await.unwrap();
            let done = runtime.mod_evaluate(id);
            runtime.run_event_loop(Default::default()).await.unwrap();
            done.await.unwrap();
        }
    });
}

fn eval_string(runtime: &mut JsRuntime, source: String) -> String {
    let value = runtime.execute_script("<eval>", format!("String({source})")).unwrap();
    deno_core::scope!(scope, runtime);
    deno_core::v8::Local::new(scope, value).to_rust_string_lossy(scope)
}

// --- Frames ---

#[derive(Default)]
struct Options {
    entry: PathBuf,
    frames: usize,
    warmup: usize,
    keys: Vec<String>,
    every: usize,
    prelude: Option<String>,
    installs: Vec<String>,
    expr: String,
    stages: Vec<String>,
    hash: bool,
}

#[derive(Default)]
struct Samples(Vec<(String, Vec<f64>)>);

impl Samples {
    fn add(&mut self, name: &str, start: Instant) {
        self.value(name, start.elapsed().as_secs_f64() * 1e6);
    }
    fn value(&mut self, name: &str, value: f64) {
        match self.0.iter_mut().find(|(n, _)| *n == name) {
            Some((_, values)) => values.push(value),
            None => self.0.push((name.into(), vec![value])),
        }
    }
    fn json(&self) -> String {
        let stages: Vec<String> = self
            .0
            .iter()
            .map(|(name, values)| {
                let values: Vec<String> = values.iter().map(|v| format!("{v:.1}")).collect();
                format!("\"{name}\":[{}]", values.join(","))
            })
            .collect();
        format!("{{{}}}", stages.join(","))
    }
}

/// What one frame hands to the renderer.
struct Drained {
    sprites: Vec<SpriteCommand>,
    geometry: Vec<GeoCommand>,
    sdf: usize,
}

struct Session {
    runtime: JsRuntime,
    bridge: Bridge,
    samples: Samples,
    hashes: Vec<String>,
    counts: (usize, usize, usize),
}

const FRAME: &str = "if (globalThis.__frameCallback) { globalThis.__frameCallback(); }";

impl Session {
    /// Mirrors the order in cli/src/commands/dev.rs: sync input, call the frame, drain the queues.
    fn frame(&mut self, index: usize, options: &Options) -> Drained {
        let pressed = index >= 2 && !options.keys.is_empty() && index % options.every == 0;
        let key = options.keys.get((index / options.every.max(1)) % options.keys.len().max(1));

        let start = Instant::now();
        {
            let mut bridge = self.bridge.borrow_mut();
            bridge.keys_down = Default::default();
            bridge.keys_pressed = Default::default();
            if let (true, Some(key)) = (pressed, key) {
                bridge.keys_down.insert(key.clone());
                bridge.keys_pressed.insert(key.clone());
            }
            bridge.delta_time = 1.0 / 60.0;
            bridge.elapsed_time += 1.0 / 60.0;
        }
        self.samples.add("input", start);

        if !options.stages.is_empty() {
            // Scenes in scripts/host expose their stages, so each can be timed on its own.
            for stage in &options.stages {
                let start = Instant::now();
                self.runtime.execute_script("<stage>", stage.clone()).unwrap();
                self.samples.add(stage, start);
            }
        } else {
            let start = Instant::now();
            self.runtime.execute_script("<frame>", FRAME).unwrap();
            self.samples.add(if pressed { "script_turn" } else { "script" }, start);
        }

        let start = Instant::now();
        let drained = {
            let state = self.runtime.op_state();
            let state = state.borrow();
            let geometry =
                std::mem::take(&mut state.borrow::<Rc<RefCell<GeoState>>>().borrow_mut().commands);
            let sdf = std::mem::take(&mut state.borrow::<Rc<RefCell<SdfState>>>().borrow_mut().commands);
            let mut sprites = Vec::new();
            sprites.append(&mut self.bridge.borrow_mut().sprite_commands);
            Drained { sprites, geometry, sdf: sdf.len() }
        };
        self.samples.add("drain", start);
        self.counts = (drained.sprites.len(), drained.geometry.len(), drained.sdf);
        if options.hash {
            let b = self.bridge.borrow();
            self.hashes.push(fnv(&format!(
                "{:?}{:?}{:?}{:?}{:?}{:?}",
                drained.sprites, drained.geometry, (b.camera_x, b.camera_y, b.camera_zoom),
                b.point_lights.iter().map(|l| (l.x, l.y, l.radius, l.intensity)).collect::<Vec<_>>(),
                b.ambient_light, b.clear_color,
            )));
        }
        drained
    }

    /// Queues that a headless run has no use for.
    fn discard(&mut self) {
        let mut b = self.bridge.borrow_mut();
        b.point_lights.clear();
        b.emissives.clear();
        b.occluders.clear();
        b.directional_lights.clear();
        b.spot_lights.clear();
        b.shader_param_queue.clear();
        b.effect_param_queue.clear();
        b.audio_commands.clear();
    }

    fn json(&mut self) -> String {
        let report = eval_string(&mut self.runtime, "JSON.stringify(globalThis.__report?.() ?? null)".into());
        let hashes: Vec<String> = self.hashes.iter().map(|h| format!("\"{h}\"")).collect();
        let (sprites, geometry, sdf) = self.counts;
        format!(
            "{{\"debug\":{},\"sprites\":{sprites},\"geometry\":{geometry},\"sdf\":{sdf},\
             \"commandBytes\":{},\"samples\":{},\"hashes\":[{}],\"report\":{report}}}",
            cfg!(debug_assertions),
            std::mem::size_of::<SpriteCommand>(),
            self.samples.json(),
            hashes.join(",")
        )
    }
}

fn fnv(text: &str) -> String {
    let hash = text.bytes().fold(0xcbf29ce484222325u64, |h, b| {
        (h ^ b as u64).wrapping_mul(0x100000001b3)
    });
    format!("{hash:016x}")
}

fn open(options: &Options) -> Session {
    let mut samples = Samples::default();
    let bridge = Rc::new(RefCell::new(RenderBridgeState::new(options.entry.parent().unwrap().into())));
    let start = Instant::now();
    let mut runtime = create_runtime(&options.entry, &bridge);
    samples.add("isolate", start);
    if let Some(prelude) = &options.prelude {
        runtime.execute_script("<prelude>", prelude.clone()).unwrap();
    }
    let start = Instant::now();
    load(&mut runtime, &options.entry, &options.installs);
    samples.add("load", start);
    Session { runtime, bridge, samples, hashes: Vec::new(), counts: (0, 0, 0) }
}

/// Forget the frames measured so far, and keep the one-off startup numbers.
fn end_warmup(samples: &mut Samples) {
    samples.0.retain(|(name, _)| ["isolate", "load", "renderer"].contains(&name.as_str()));
}

// --- Window ---

struct App {
    options: Options,
    session: Session,
    renderer: Option<(Arc<winit::window::Window>, Renderer)>,
    index: usize,
}

impl App {
    /// The uploads that dev.rs performs for solid colors and the built-in MSDF font.
    fn upload(&mut self) {
        let (_, renderer) = self.renderer.as_mut().unwrap();
        let mut b = self.session.bridge.borrow_mut();
        let layout = &renderer.sprites.texture_bind_group_layout;
        let (device, queue) = (&renderer.gpu.device, &renderer.gpu.queue);
        for (path, id) in b.texture_load_queue.drain(..) {
            let part = |i| path.rsplitn(5, ':').nth(i).and_then(|p: &str| p.parse().ok());
            let rgba = [part(3), part(2), part(1), part(0)].map(|c| c.expect("only solid textures"));
            renderer.textures.upload_raw(device, queue, layout, id, &rgba, 1, 1);
        }
        for (_, id) in b.msdf_builtin_queue.drain(..) {
            let (pixels, w, h, _) = arcane_core::renderer::msdf::generate_builtin_msdf_font();
            renderer.textures.upload_raw_linear(device, queue, layout, id, &pixels, w, h);
        }
        for (id, source) in b.msdf_shader_queue.drain(..) {
            renderer.shaders.create(device, id, "msdf", &source);
        }
        for (id, index, v) in b.shader_param_queue.drain(..) {
            renderer.shaders.set_param(id, index, v[0], v[1], v[2], v[3]);
        }
        renderer.lighting.ambient = b.ambient_light;
        renderer.lighting.lights = b.point_lights.drain(..).collect();
        renderer.camera.x = b.camera_x;
        renderer.camera.y = b.camera_y;
        renderer.camera.zoom = b.camera_zoom;
    }

    /// Frames alternate between the engine's own `render_frame` and the same steps taken apart.
    fn render(&mut self, drained: Drained) {
        assert!(drained.geometry.is_empty() && drained.sdf == 0, "the split covers sprites only");
        let start = Instant::now();
        self.upload();
        self.session.samples.add("upload", start);
        let samples = &mut self.session.samples;
        let (_, r) = self.renderer.as_mut().unwrap();
        // Leave no GPU work from the last frame in this one's numbers.
        r.gpu.device.poll(wgpu::Maintain::Wait);

        if self.index % 2 == 0 {
            r.frame_commands = drained.sprites;
            let start = Instant::now();
            r.render_frame().unwrap();
            samples.add("render_frame", start);
            r.gpu.device.poll(wgpu::Maintain::Wait);
            samples.add("render_frame_and_gpu", start);
            return;
        }

        let whole = Instant::now();
        let start = Instant::now();
        let output = r.gpu.surface.get_current_texture().unwrap();
        let view = output.texture.create_view(&Default::default());
        samples.add("acquire", start);

        let start = Instant::now();
        let mut commands = drained.sprites;
        commands.sort_by(|a, b| {
            a.layer
                .cmp(&b.layer)
                .then(a.shader_id.cmp(&b.shader_id))
                .then(a.blend_mode.cmp(&b.blend_mode))
                .then(a.texture_id.cmp(&b.texture_id))
        });
        samples.add("sort", start);

        let start = Instant::now();
        let mut encoder = r.gpu.device.create_command_encoder(&Default::default());
        r.shaders.flush(&r.gpu.queue, 0.0, 0.0, r.camera.viewport_size, [0.0; 2]);
        r.sprites.prepare(&r.gpu.device, &r.gpu.queue, &r.camera, &r.lighting.to_uniform());
        r.sprites.render(
            &r.gpu.device, &r.gpu.queue, &r.textures, &r.shaders, &commands, &view, &mut encoder,
            Some(wgpu::Color::BLACK),
        );
        samples.add("encode", start);

        let start = Instant::now();
        r.gpu.queue.submit(Some(encoder.finish()));
        samples.add("queue_submit", start);

        let start = Instant::now();
        r.gpu.device.poll(wgpu::Maintain::Wait);
        samples.add("gpu_wait", start);

        let start = Instant::now();
        output.present();
        samples.add("present", start);
        samples.add("split_total", whole);
    }
}

impl winit::application::ApplicationHandler for App {
    fn resumed(&mut self, event_loop: &winit::event_loop::ActiveEventLoop) {
        let size = winit::dpi::LogicalSize::new(800, 600);
        let attributes = winit::window::Window::default_attributes().with_inner_size(size);
        let window = Arc::new(event_loop.create_window(attributes).unwrap());
        let start = Instant::now();
        let renderer = Renderer::new(window.clone()).unwrap();
        self.session.samples.add("renderer", start);
        window.request_redraw();
        self.renderer = Some((window, renderer));
    }

    fn window_event(
        &mut self,
        event_loop: &winit::event_loop::ActiveEventLoop,
        _: winit::window::WindowId,
        event: winit::event::WindowEvent,
    ) {
        if let winit::event::WindowEvent::RedrawRequested = event {
            if self.index == self.options.warmup {
                end_warmup(&mut self.session.samples);
            }
            if self.index == self.options.frames + self.options.warmup {
                println!("{}", self.session.json());
                event_loop.exit();
                return;
            }
            let drained = self.session.frame(self.index, &self.options);
            self.render(drained);
            self.session.discard();
            self.index += 1;
            self.renderer.as_ref().unwrap().0.request_redraw();
        }
    }
}

// --- Memory ---

/// Resident set in KiB, from /proc. Linux only.
fn resident() -> u64 {
    let status = std::fs::read_to_string("/proc/self/status").unwrap();
    let line = status.lines().find(|l| l.starts_with("VmRSS:")).unwrap();
    line.split_whitespace().nth(1).unwrap().parse().unwrap()
}

fn reload(options: &Options, reloads: usize) {
    let bridge = Rc::new(RefCell::new(RenderBridgeState::new(options.entry.parent().unwrap().into())));
    let (mut memory, mut times) = (Vec::new(), Vec::new());
    for _ in 0..=reloads {
        let start = Instant::now();
        let mut runtime = ArcaneRuntime::new_with_render_bridge_and_import_map(bridge.clone(), import_map(&options.entry));
        load(runtime.inner(), &options.entry, &[]);
        times.push(format!("{:.1}", start.elapsed().as_secs_f64() * 1e3));
        for _ in 0..10 {
            runtime.inner().execute_script("<frame>", FRAME).unwrap();
        }
        bridge.borrow_mut().sprite_commands.clear();
        drop(runtime);
        memory.push(resident().to_string());
    }
    println!("{{\"loadMs\":[{}],\"rssKiB\":[{}]}}", times.join(","), memory.join(","));
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let value = |name: &str| {
        args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).cloned()
    };
    let number = |name: &str, default| value(name).map_or(default, |v| v.parse().unwrap());
    let flag = |name: &str| args.iter().any(|a| a == name);
    let options = Options {
        entry: std::fs::canonicalize(&args[1]).expect("entry file"),
        frames: number("--frames", 300),
        warmup: number("--warmup", 60),
        keys: value("--keys").map_or(Vec::new(), |k| k.split(',').map(String::from).collect()),
        every: number("--every", 10),
        prelude: value("--prelude").map(|p| std::fs::read_to_string(p).unwrap()),
        installs: args
            .windows(2)
            .filter(|pair| pair[0] == "--install")
            .map(|pair| pair[1].clone())
            .collect(),
        expr: value("--expr").unwrap_or_default(),
        stages: value("--stages").map_or(Vec::new(), |s| s.split(',').map(String::from).collect()),
        hash: flag("--hash"),
    };
    match args[0].as_str() {
        "headless" => {
            let mut session = open(&options);
            for index in 0..options.frames + options.warmup {
                if index == options.warmup {
                    end_warmup(&mut session.samples);
                }
                session.frame(index, &options);
                session.discard();
            }
            println!("{}", session.json());
        }
        "window" => {
            let session = open(&options);
            let event_loop = winit::event_loop::EventLoop::new().unwrap();
            let mut app = App { options, session, renderer: None, index: 0 };
            event_loop.run_app(&mut app).unwrap();
        }
        "reload" => reload(&options, number("--reloads", 50)),
        "eval" => {
            let mut session = open(&options);
            println!("{}", eval_string(&mut session.runtime, options.expr.clone()));
        }
        other => panic!("unknown mode {other}"),
    }
}
