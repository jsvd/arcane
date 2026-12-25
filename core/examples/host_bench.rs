//! Measures the host boundary for docs/audits/host-boundaries.md. Driven by scripts/bench-host.mjs.
//!
//! Runs an unmodified entry file against the real ops and the real bridge, and times each stage
//! that `arcane dev` runs in its frame callback. Prints one JSON object.
//!
//!   host_bench headless <entry.ts> [--frames N] [--warmup N] [--keys a,b --every N]
//!                                  [--prelude file.js] [--install module.ts]... [--stages a(),b()] [--drawn] [--without-window]
//!   host_bench window   <entry.ts> [--frames N] ...   needs a display
//!   host_bench reload   <entry.ts> [--reloads N]      memory of the isolate and bridge alone
//!   host_bench eval     <entry.ts> --expr "js"        prints String(expr) after loading
use std::cell::RefCell;
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::sync::Arc;
use std::time::Instant;

use arcane_core::renderer::{Frame, Renderer, SpriteCommand};
use arcane_core::scripting::render_ops::RenderBridgeState;
use arcane_core::scripting::{ArcaneRuntime, ImportMap};
use deno_core::{JsRuntime, ModuleSpecifier};

type Bridge = Rc<RefCell<RenderBridgeState>>;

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

/// The runtime of `arcane dev`, or the one of `arcane describe`. IDs are the same in every run.
fn create_runtime(entry: &Path, bridge: &Bridge, window: bool) -> ArcaneRuntime {
    let mut runtime = if window {
        ArcaneRuntime::new_with_render_bridge_and_import_map(bridge.clone(), import_map(entry))
    } else {
        ArcaneRuntime::new_with_import_map(import_map(entry), entry.parent().unwrap().into())
    };
    runtime
        .execute_script("<crypto>", "{ let n = 0; crypto.randomUUID = () => `bench-${n++}`; }")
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
    drawn: bool,
    without_window: bool,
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

/// What a frame draws, in drawing order, so that two versions of the engine can be compared.
/// Numbers are rounded, because the versions may compute them in different precisions.
fn drawn_text(bridge: &RenderBridgeState) -> String {
    let mut frame = bridge.frame.clone();
    let mut text = String::new();
    for pass in &mut frame.passes {
        arcane_core::renderer::sort_sprites(&mut pass.sprites);
        pass.shapes.sort_by_key(|c| c.layer());
        pass.sdf.sort_by_key(|c| c.layer);
        text += &format!("pass {:?} {}\n", pass.target, pass.screen_space);
        for sprite in &pass.sprites {
            text += &format!("{sprite:.3?}\n");
        }
        for shape in &pass.shapes {
            text += &format!("{shape:.3?}\n");
        }
        text += &format!("{:.3?}\n", pass.sdf);
    }
    let last = |params: &[(u32, u32, [f32; 4])]| {
        params.iter().map(|(id, slot, v)| ((*id, *slot), *v)).collect::<std::collections::BTreeMap<_, _>>()
    };
    text += &format!("{:.3?}\n{:.3?}\n", last(&frame.shader_params), last(&frame.effect_params));
    text += &format!("{:.3?}\n{:.3?}\n{:.3?}\n", frame.clear_color, frame.lighting, frame.radiance);
    text += &format!("{:.3} {:.3} {:.3}\n", frame.camera_x, frame.camera_y, frame.camera_zoom);
    text += &format!("{} audio commands\n", bridge.audio.len());
    text.replace("-0.000", "0.000")
}

struct Session {
    runtime: ArcaneRuntime,
    bridge: Bridge,
    samples: Samples,
    hashes: Vec<String>,
    counts: (usize, usize, usize),
}

const FRAME: &str = "if (globalThis.__frameCallback) { globalThis.__frameCallback(); }";

impl Session {
    /// Mirrors the order in cli/src/commands/dev.rs: sync input, call the frame, drain the queues.
    fn frame(&mut self, index: usize, options: &Options) -> Frame {
        let pressed = index >= 2 && !options.keys.is_empty() && index % options.every == 0;
        let key = options.keys.get((index / options.every.max(1)) % options.keys.len().max(1));

        let start = Instant::now();
        let script_keys;
        {
            let mut bridge = self.bridge.borrow_mut();
            let keys: Vec<String> = key.filter(|_| pressed).cloned().into_iter().collect();
            script_keys = format!("{keys:?}");
            bridge.input.keys_down = keys.clone();
            bridge.input.keys_pressed = keys;
            bridge.input.dt = 1.0 / 60.0;
            bridge.elapsed_time += 1.0 / 60.0;
        }
        if options.without_window {
            // scripts/host/trace.ts defines this
            self.runtime.execute_script_string("<input>", format!("__input({script_keys})")).unwrap();
        }
        self.samples.add("input", start);

        if !options.stages.is_empty() {
            // Scenes in scripts/host expose their stages, so each can be timed on its own.
            for stage in &options.stages {
                let start = Instant::now();
                self.runtime.inner().execute_script("<stage>", stage.clone()).unwrap();
                self.samples.add(stage, start);
            }
        } else {
            let start = Instant::now();
            self.runtime.inner().execute_script("<frame>", FRAME).unwrap();
            self.samples.add(if pressed { "script_turn" } else { "script" }, start);
        }

        let mut bridge = self.bridge.borrow_mut();
        if options.drawn {
            let text = drawn_text(&bridge);
            if std::env::var("DUMP").is_ok() {
                eprintln!("=== frame {index}\n{text}");
            }
            self.hashes.push(fnv(&text));
        }
        let start = Instant::now();
        let frame = std::mem::take(&mut bridge.frame);
        self.samples.add("drain", start);
        let count = |size: fn(&arcane_core::renderer::Pass) -> usize| frame.passes.iter().map(size).sum();
        self.counts = (count(|p| p.sprites.len()), count(|p| p.shapes.len()), count(|p| p.sdf.len()));
        bridge.audio.clear();
        frame
    }

    /// Requests that a headless run has no use for.
    fn discard(&mut self) {
        self.bridge.borrow_mut().requests.clear();
    }

    fn json(&mut self) -> String {
        let report = eval_string(self.runtime.inner(), "JSON.stringify(globalThis.__report?.() ?? null)".into());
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
    // Demos that save must find the same files in every run: none.
    let saves = std::env::temp_dir().join(format!("host-bench-saves-{}", std::process::id()));
    bridge.borrow_mut().save_dir = saves;
    let start = Instant::now();
    let mut runtime = create_runtime(&options.entry, &bridge, !options.without_window);
    samples.add("isolate", start);
    if let Some(prelude) = &options.prelude {
        runtime.inner().execute_script("<prelude>", prelude.clone()).unwrap();
    }
    let start = Instant::now();
    load(runtime.inner(), &options.entry, &options.installs);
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
    /// Frames alternate between the engine's own `render_frame` and the same steps taken apart.
    fn render(&mut self, mut frame: Frame) {
        let start = Instant::now();
        let requests = std::mem::take(&mut self.session.bridge.borrow_mut().requests);
        let samples = &mut self.session.samples;
        let (_, r) = self.renderer.as_mut().unwrap();
        for request in requests {
            r.handle(request);
        }
        samples.add("upload", start);
        // Leave no GPU work from the last frame in this one's numbers.
        r.gpu.device.poll(wgpu::Maintain::Wait);

        if self.index % 2 == 0 {
            let start = Instant::now();
            r.render_frame(&mut frame).unwrap();
            samples.add("render_frame", start);
            r.gpu.device.poll(wgpu::Maintain::Wait);
            samples.add("render_frame_and_gpu", start);
            return;
        }

        // The split covers sprites in the window, and keeps the parameters of the frame before.
        let mut passes = frame.passes;
        assert!(passes.iter().all(|p| p.shapes.is_empty() && p.sdf.is_empty() && p.target.is_none()));
        let whole = Instant::now();
        let start = Instant::now();
        let (texture, output) = r.gpu.next_texture().unwrap();
        let view = texture.create_view(&Default::default());
        samples.add("acquire", start);

        let start = Instant::now();
        for pass in &mut passes {
            arcane_core::renderer::sort_sprites(&mut pass.sprites);
        }
        samples.add("sort", start);

        let start = Instant::now();
        let mut encoder = r.gpu.device.create_command_encoder(&Default::default());
        r.shaders.flush(&r.gpu.queue, 0.0, 0.0, r.camera.viewport_size, [0.0; 2]);
        r.sprites.prepare(&r.gpu.device, &r.gpu.queue, &r.camera, &frame.lighting.to_uniform());
        let mut clear = Some(wgpu::Color::BLACK);
        for pass in &passes {
            r.sprites.render(
                &r.gpu.device, &r.gpu.queue, &r.textures, &r.shaders, &pass.sprites, &pass.vertices, pass.screen_space,
                &view, &mut encoder, clear.take(), None,
            );
        }
        samples.add("encode", start);

        let start = Instant::now();
        r.gpu.queue.submit(Some(encoder.finish()));
        samples.add("queue_submit", start);

        let start = Instant::now();
        r.gpu.device.poll(wgpu::Maintain::Wait);
        samples.add("gpu_wait", start);

        let start = Instant::now();
        output.expect("the bench has a window").present();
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
            let frame = self.session.frame(self.index, &self.options);
            self.render(frame);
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
        let mut runtime = create_runtime(&options.entry, &bridge, true);
        load(runtime.inner(), &options.entry, &[]);
        times.push(format!("{:.1}", start.elapsed().as_secs_f64() * 1e3));
        for _ in 0..10 {
            runtime.inner().execute_script("<frame>", FRAME).unwrap();
        }
        bridge.borrow_mut().frame = Frame::default();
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
        drawn: flag("--drawn"),
        without_window: flag("--without-window"),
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
            let _ = std::fs::remove_dir_all(&session.bridge.borrow().save_dir);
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
            println!("{}", eval_string(session.runtime.inner(), options.expr.clone()));
        }
        other => panic!("unknown mode {other}"),
    }
}
