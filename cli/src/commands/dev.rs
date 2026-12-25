use std::cell::RefCell;
use std::collections::HashSet;
use std::path::Path;
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use anyhow::{Context, Result};
use arcane_core::agent::{dispatch, InspectorRequest, InspectorResponse, PendingCapture, ReloadParams, ResponseSender};
use arcane_core::audio;
use arcane_core::platform::window::{DevConfig, RenderState};
use arcane_core::platform::touch::TouchPoint;
use arcane_core::platform::{GamepadAxis, GamepadButton, GamepadManager};
use arcane_core::scripting::frame_ops::{FrameInput, Gamepad, Mouse, Touch, Viewport};
use serde_json::{json, Value};

use super::reload::Session;
use super::type_check;

/// Whether the game's frames are called.
#[derive(Clone, Copy, PartialEq)]
enum Pause {
    No,
    /// By an agent.
    Asked,
    /// A frame hung. New code, or an agent, lets it go on.
    Hung,
}

/// Errors of frames that the running code has already reported. A frame that throws usually throws every time.
#[derive(Default)]
struct FrameErrors {
    last: Option<String>,
    saved: HashSet<String>,
}

impl FrameErrors {
    /// Messages can hold numbers that change, so the number of snapshots needs a limit of its own.
    const MAX_SNAPSHOTS: usize = 10;

    /// Whether to print an error, and whether to save a snapshot with it.
    fn report(&mut self, error: &str) -> (bool, bool) {
        let print = self.last.as_deref() != Some(error);
        self.last = Some(error.to_string());
        let save = self.saved.len() < Self::MAX_SNAPSHOTS && self.saved.insert(error.to_string());
        (print, save)
    }
}

/// Run the dev server: open a window, load TS entry file, run game loop.
pub fn run(entry: String, inspector_port: Option<u16>, mcp_port: Option<u16>) -> Result<()> {
    let entry_path = std::fs::canonicalize(&entry)
        .with_context(|| format!("Cannot find entry file: {entry}"))?;

    // Resolve asset paths relative to the entry script's directory
    // This allows demos to have their own assets/ directories
    let base_dir = entry_path
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .to_path_buf();

    let title = format!(
        "Arcane — {}",
        entry_path.file_name().unwrap_or_default().to_string_lossy()
    );

    let config = DevConfig {
        entry_file: entry_path.clone(),
        title,
        width: 800,
        height: 600,
    };

    let mut session = Session::start(entry_path.clone(), !type_check::should_skip_type_check())?;

    println!("Entry file loaded. Opening window...");

    // Start HTTP inspector if requested
    let inspector_rx = inspector_port.map(|port| {
        let (tx, rx) = arcane_core::agent::inspector_channel();
        let (_handle, port_rx) = arcane_core::agent::inspector::start_inspector(port, tx);
        // Leak the handle — inspector runs for the lifetime of the process
        std::mem::forget(_handle);
        if let Ok(actual_port) = port_rx.recv() {
            eprintln!("[arcane] Inspector on http://localhost:{actual_port}");
        }
        rx
    });

    // Hot-reload: file watcher sets a flag when .ts files change
    let changed = Arc::new(AtomicBool::new(false));
    let _watcher = start_file_watcher(&base_dir, &entry_path, changed.clone());

    // Start MCP server if requested
    let mcp_rx = mcp_port.map(|port| {
        let (tx, rx) = arcane_core::agent::inspector_channel();
        let (_handle, port_rx) = arcane_core::agent::mcp::start_mcp_server(port, tx);
        std::mem::forget(_handle);
        if let Ok(actual_port) = port_rx.recv() {
            write_mcp_port_file(actual_port);
            eprintln!("[arcane] MCP server on http://localhost:{actual_port}");
        }
        rx
    });

    // Start audio thread
    let (audio_tx, audio_rx) = audio::audio_channel();
    let (ended_tx, ended_rx) = std::sync::mpsc::channel();
    let _audio_thread = audio::start_audio_thread(audio_rx, ended_tx);
    // Sounds that ended and that no frame has heard of yet
    let mut sounds_ended: Vec<f64> = Vec::new();

    // Initialize gamepad manager (gilrs)
    let mut gamepad_manager = GamepadManager::new();

    // Create the render state for the window
    let render_state = Rc::new(RefCell::new(RenderState::new()));

    // False until the loaded game has run a frame. Some games set themselves up in it.
    let mut started = false;
    // Whether the last round took time that the game must not see, for a reload or an agent's frames.
    let mut waited = false;
    let mut pause = Pause::No;
    let mut running = session.revision;
    let mut errors = FrameErrors::default();

    // Frame callback: reload → sync input → answer agents → call TS → collect sprite commands
    let frame_callback = Box::new(move |state: &mut RenderState| -> Result<()> {
        // Whether the bridge has a frame already, of new code or of an agent
        let mut played = false;
        if changed.swap(false, Ordering::SeqCst) {
            let revision = session.revision;
            session.reload(&ReloadParams::default());
            played = session.revision != revision;
            waited = true;
        }

        if std::mem::take(&mut waited) {
            state.delta_time = state.delta_time.min(1.0 / 60.0);
        }
        {
            let mut bridge = session.bridge.borrow_mut();
            bridge.input = frame_input(state, gamepad_manager.as_mut());
            if pause == Pause::No {
                bridge.elapsed_time += state.delta_time;
            }
            // Built-in uniforms of custom shaders
            if let Some(ref mut renderer) = state.renderer {
                renderer.elapsed_time = bridge.elapsed_time as f32;
                renderer.delta_time = state.delta_time as f32;
                renderer.mouse_pos = [state.input.mouse_x, state.input.mouse_y];
            }
        }

        // Answer agents before the frame, so that it shows what they did.
        let mut acted = false;
        if started {
            for rx in [&inspector_rx, &mcp_rx].into_iter().flatten() {
                // Played frames and a picture end the round. What comes later must not change what they show.
                while !played && state.pending_capture.is_none() {
                    let Ok((req, resp_tx)) = rx.try_recv() else { break };
                    acted |= matches!(
                        req, InspectorRequest::Agent { method: "execute_action", .. } | InspectorRequest::Rewind
                    );
                    waited |= matches!(req, InspectorRequest::HotReload { .. } | InspectorRequest::PlayFrames { .. });
                    played = answer(&mut session, req, resp_tx, state, &mut pause);
                }
            }
        }

        // New code took over, so what hung is gone.
        if session.revision != running {
            running = session.revision;
            errors = FrameErrors::default();
            // The new code counts its sounds from 1 again
            ended_rx.try_iter().for_each(drop);
            sounds_ended.clear();
            if pause == Pause::Hung {
                pause = Pause::No;
            }
        }

        // A paused game keeps its picture. After an action it shows the result in a frame that takes no time.
        let frame_start = std::time::Instant::now();
        let mut frame_result = Ok(());
        if !played && (pause == Pause::No || acted) {
            if pause != Pause::No {
                let mut bridge = session.bridge.borrow_mut();
                bridge.input = FrameInput { viewport: bridge.input.viewport.clone(), ..Default::default() };
            }
            sounds_ended.extend(ended_rx.try_iter().map(|id: u64| id as f64));
            session.bridge.borrow_mut().input.sounds_ended = sounds_ended.clone();
            let limit = if started { session.limits.frame } else { session.limits.load };
            let (result, hung) = session.play_frame(limit);
            if hung {
                pause = Pause::Hung;
                eprintln!(
                    "[watchdog] A frame took longer than {} s and was stopped. The game is paused. Save a fix to go on \
                     from its last tick, or call resume to try the frame again",
                    limit.as_secs()
                );
            } else {
                frame_result = result;
                played = true;
                sounds_ended.clear();
            }
        }
        started = true;
        let frame_elapsed_ms = frame_start.elapsed().as_secs_f64() * 1000.0;
        // Store frame profiling stats in bridge
        if played {
            let mut bridge = session.bridge.borrow_mut();
            bridge.frame_interval_ms = state.frame_interval * 1000.0;
            bridge.script_time_ms = frame_elapsed_ms;
        }

        // Warn on slow frames (>32ms = below 30fps)
        if frame_elapsed_ms > 32.0 {
            eprintln!("[perf] Slow frame: {frame_elapsed_ms:.1}ms");
        }

        // Handle frame callback errors with error snapshots
        if let Err(ref e) = frame_result {
            let error_msg = format!("{e:#}");
            let (print, save) = errors.report(&error_msg);
            if print {
                eprintln!("[frame] {error_msg}\n[frame] It is printed again only after a different error");
            }
            if save {
                let snapshot_script = "JSON.stringify(globalThis.__arcaneAgent?.captureSnapshot())";
                if let Ok(snapshot_json) = session.runtime.eval_to_string(snapshot_script) {
                    if snapshot_json != "undefined" && snapshot_json != "null" {
                        write_error_snapshot(&snapshot_json, &error_msg);
                    }
                }
            }
        }

        // Take what the game asked for and what it drew
        if played {
            let mut bridge = session.bridge.borrow_mut();
            let requests = std::mem::take(&mut bridge.requests);
            if let Some(ref mut renderer) = state.renderer {
                for request in requests {
                    renderer.handle(request);
                }
            }
            for command in bridge.audio.drain(..) {
                let _ = audio_tx.send(command);
            }
            state.frame = std::mem::take(&mut bridge.frame);
        }

        // Say which frame a picture shows while nothing can change it any more.
        if let Some(capture) = &mut state.pending_capture {
            capture.response.get_or_insert_with(|| dispatch::describe_frame(&mut session.runtime));
        }

        Ok(())
    });

    // Run the winit event loop (blocks until window closes)
    arcane_core::platform::run_event_loop(config, render_state, frame_callback)?;

    // Clean up MCP port file on exit
    cleanup_mcp_port_file();
    Ok(())
}

/// What the next frame reads. Lists are sorted, so that the order of a hash set does not show.
fn frame_input(state: &RenderState, gamepads: Option<&mut GamepadManager>) -> FrameInput {
    fn sorted<T: Ord>(items: impl IntoIterator<Item = T>) -> Vec<T> {
        let mut items: Vec<T> = items.into_iter().collect();
        items.sort();
        items
    }
    let input = &state.input;
    FrameInput {
        dt: state.delta_time,
        viewport: state.renderer.as_ref().map_or(FrameInput::default().viewport, |renderer| Viewport {
            width: renderer.camera.viewport_size[0],
            height: renderer.camera.viewport_size[1],
            scale: renderer.scale_factor,
        }),
        keys_down: sorted(input.keys_down.iter().cloned()),
        keys_pressed: sorted(input.keys_pressed.iter().cloned()),
        typed_text: input.typed_text.clone(),
        mouse: Mouse {
            x: input.mouse_x,
            y: input.mouse_y,
            down: sorted(input.mouse_buttons.iter().copied()),
            pressed: sorted(input.mouse_buttons_pressed.iter().copied()),
        },
        gamepad: gamepads.map(read_gamepad).unwrap_or_default(),
        touches: state.touch.points().map(|TouchPoint { id, x, y }| Touch { id, x, y }).collect(),
        touch_device: state.touch.was_used(),
        leaving: state.closing,
        sounds_ended: Vec::new(),
    }
}

fn read_gamepad(gamepads: &mut GamepadManager) -> Gamepad {
    gamepads.begin_frame();
    gamepads.update();
    let primary = gamepads.primary();
    let names = |buttons: &HashSet<GamepadButton>| {
        let mut names: Vec<String> = buttons.iter().map(|button| button.as_str().to_string()).collect();
        names.sort();
        names
    };
    let axes = [
        (GamepadAxis::LeftStickX, "LeftStickX"),
        (GamepadAxis::LeftStickY, "LeftStickY"),
        (GamepadAxis::RightStickX, "RightStickX"),
        (GamepadAxis::RightStickY, "RightStickY"),
        (GamepadAxis::LeftTrigger, "LeftTrigger"),
        (GamepadAxis::RightTrigger, "RightTrigger"),
    ];
    Gamepad {
        count: gamepads.connected_count,
        name: primary.name.clone(),
        down: names(&primary.buttons_down),
        pressed: names(&primary.buttons_pressed),
        axes: axes
            .into_iter()
            .map(|(axis, name)| (name.to_string(), primary.get_axis(axis)))
            .filter(|(_, value)| value.abs() > 0.001)
            .collect(),
    }
}

/// Answer one request, or leave a capture for the renderer to answer. Requests that need the window
/// are handled here. Returns whether that left a frame to be drawn: of new code, or the last one played.
fn answer(
    session: &mut Session, req: InspectorRequest, sender: ResponseSender, state: &mut RenderState, pause: &mut Pause,
) -> bool {
    let mut played = false;
    let picture = match &req {
        InspectorRequest::CaptureFrame { options } => Some(options),
        InspectorRequest::PlayFrames { capture, .. } => capture.as_ref(),
        _ => None,
    };
    if let Some(problem) = picture.and_then(|options| state.renderer.as_ref()?.problem_with(options)) {
        let _ = sender.send(InspectorResponse::bad_request(&problem));
        return played;
    }
    let (response, capture) = match req {
        InspectorRequest::CaptureFrame { options } => (None, Some(options)),
        InspectorRequest::PlayFrames { params, capture } => {
            let response = ask_game(session, InspectorRequest::PlayFrames { params, capture: None });
            played = response.status < 400;
            (Some(response), capture.filter(|_| played))
        }
        InspectorRequest::HotReload { params } => {
            let revision = session.revision;
            let response = ReloadParams::parse(&params).map_or_else(|bad| bad, |params| session.reload(&params));
            played = session.revision != revision;
            (Some(response), None)
        }
        InspectorRequest::Pause(on) => {
            *pause = if on { Pause::Asked } else { Pause::No };
            (Some(describe_pause(session, on)), None)
        }
        InspectorRequest::GetFrameStats => {
            let b = session.bridge.borrow();
            let mut stats = frame_stats(b.frame_interval_ms, b.script_time_ms);
            if let Some(renderer) = &state.renderer {
                stats["draw_calls"] = renderer.cost.draws.into();
                stats["render_passes"] = renderer.cost.render_passes.into();
                stats["textures"] = renderer.textures.count().into();
            }
            stats["revision"] = session.revision.into();
            stats["paused"] = (*pause != Pause::No).into();
            (Some(InspectorResponse::json(stats.to_string())), None)
        }
        other => (Some(ask_game(session, other)), None),
    };
    match (capture, state.renderer.as_mut()) {
        (Some(options), Some(renderer)) => {
            renderer.capture_options = options;
            renderer.capture_pending = true;
            state.pending_capture = Some(PendingCapture { sender, response });
        }
        (Some(_), None) => {
            let _ = sender.send(InspectorResponse::error(503, "Renderer not available".into()));
        }
        (None, _) => {
            let _ = sender.send(response.expect("only a capture is answered later"));
        }
    }
    played
}

/// Let the game answer. An action that never ends must not freeze the window.
fn ask_game(session: &mut Session, req: InspectorRequest) -> InspectorResponse {
    let limit = req.timeout();
    let (response, hung) =
        session.watchdog.run(limit, &mut session.runtime, |runtime| dispatch::handle_request(runtime, req));
    if hung {
        let error = format!("The game did not answer within {} s, so its script was stopped", limit.as_secs());
        return InspectorResponse::error(500, error);
    }
    response
}

/// Where the game stands, as in `observe`, and whether it is paused.
fn describe_pause(session: &mut Session, paused: bool) -> InspectorResponse {
    let seen = dispatch::describe_frame(&mut session.runtime);
    let mut body: Value = serde_json::from_str(&seen.body).unwrap_or_else(|_| json!({}));
    if seen.status >= 400 || !body.is_object() {
        body = json!({}); // Without an agent the game can be paused all the same
    }
    body["paused"] = paused.into();
    InspectorResponse::json(body.to_string())
}

/// The interval covers everything between frames: script, rendering and waiting for
/// the display. Only it gives the frame rate.
fn frame_stats(interval_ms: f64, script_ms: f64) -> Value {
    let round = |value: f64, unit: f64| (value * unit).round() / unit;
    let fps = if interval_ms > 0.0 { 1000.0 / interval_ms } else { 0.0 };
    json!({ "fps": round(fps, 10.0), "frame_ms": round(interval_ms, 100.0), "script_ms": round(script_ms, 100.0) })
}

/// Write an error snapshot to .arcane/snapshots/<timestamp>.json
fn write_error_snapshot(snapshot_json: &str, error_msg: &str) {
    let dir = std::path::PathBuf::from(".arcane/snapshots");
    if std::fs::create_dir_all(&dir).is_err() {
        return;
    }
    let timestamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let filename = dir.join(format!("{timestamp}.json"));

    // Wrap snapshot with error context
    let content = format!(
        "{{\"error\":{},\"snapshot\":{}}}",
        serde_json::Value::from(error_msg),
        snapshot_json
    );

    match std::fs::write(&filename, &content) {
        Ok(()) => eprintln!("[snapshot] Error snapshot saved to {}", filename.display()),
        Err(e) => eprintln!("[snapshot] Failed to write snapshot: {e}"),
    }
}

/// Write the MCP port to `.arcane/mcp-port` for discovery by the stdio bridge.
fn write_mcp_port_file(port: u16) {
    let dir = std::path::PathBuf::from(".arcane");
    if std::fs::create_dir_all(&dir).is_err() {
        return;
    }
    let _ = std::fs::write(dir.join("mcp-port"), port.to_string());
}

/// Remove the MCP port file on shutdown.
fn cleanup_mcp_port_file() {
    let _ = std::fs::remove_file(".arcane/mcp-port");
}
/// Whether a watcher event can mean that a .ts file has new content.
/// Reading a file raises events too, and a reload reads every file.
fn changes_script(event: &notify::Event) -> bool {
    use notify::event::{EventKind, ModifyKind};
    // The watcher dropped events, so anything may have changed.
    if event.need_rescan() {
        return true;
    }
    let may_change = matches!(
        event.kind,
        EventKind::Any
            | EventKind::Create(_)
            | EventKind::Remove(_)
            | EventKind::Modify(ModifyKind::Any | ModifyKind::Data(_) | ModifyKind::Name(_))
    );
    may_change && event.paths.iter().any(|p| p.extension().is_some_and(|ext| ext == "ts"))
}

/// Start a file watcher that sets the reload flag when .ts files change.
fn start_file_watcher(
    base_dir: &Path,
    entry_path: &Path,
    reload_flag: Arc<AtomicBool>,
) -> Option<notify::RecommendedWatcher> {
    use notify::{RecursiveMode, Watcher};
    use std::time::Duration;

    let (changed, changes) = std::sync::mpsc::channel();
    let mut watcher = match notify::recommended_watcher(
        move |res: notify::Result<notify::Event>| match res {
            Ok(event) if changes_script(&event) => {
                let _ = changed.send(());
            }
            Ok(_) => {}
            Err(e) => eprintln!("[watcher] Error: {e:?}"),
        },
    ) {
        Ok(w) => w,
        Err(e) => {
            eprintln!("[watcher] Failed to start file watcher: {e}");
            return None;
        }
    };

    // One save raises several events, so wait for a quiet moment before reloading.
    // The thread ends when the watcher is dropped.
    std::thread::spawn(move || {
        while changes.recv().is_ok() {
            while changes.recv_timeout(Duration::from_millis(200)).is_ok() {}
            reload_flag.store(true, Ordering::Relaxed);
        }
    });

    // Watch the entry file's directory and the runtime directory
    let _ = watcher.watch(base_dir, RecursiveMode::Recursive);

    // Also watch the runtime/ directory if it's not under base_dir
    let runtime_dir = entry_path
        .ancestors()
        .find(|p| p.join("runtime").is_dir())
        .map(|p| p.join("runtime"));

    if let Some(ref rd) = runtime_dir {
        let _ = watcher.watch(rd, RecursiveMode::Recursive);
    }

    Some(watcher)
}

#[cfg(test)]
mod tests {
    use super::{changes_script, frame_stats, FrameErrors};
    use serde_json::json;
    use notify::event::{
        AccessKind, AccessMode, CreateKind, DataChange, Flag, MetadataKind, ModifyKind, RemoveKind,
        RenameMode,
    };
    use notify::{Event, EventKind};

    fn event(kind: EventKind, paths: &[&str]) -> Event {
        paths.iter().fold(Event::new(kind), |e, p| e.add_path(p.into()))
    }

    #[test]
    fn frame_rate_comes_from_the_interval_and_not_from_script_time() {
        assert_eq!(
            frame_stats(20.0, 1.25),
            json!({ "fps": 50.0, "frame_ms": 20.0, "script_ms": 1.25 })
        );
        assert_eq!(frame_stats(0.0, 0.0)["fps"], 0.0);
    }

    #[test]
    fn an_error_that_repeats_is_reported_once() {
        let mut errors = FrameErrors::default();
        assert_eq!(errors.report("no such font"), (true, true));
        for _ in 0..1000 {
            assert_eq!(errors.report("no such font"), (false, false));
        }
        assert_eq!(errors.report("no such boss"), (true, true));
        // Seen before, but it is news after another one
        assert_eq!(errors.report("no such font"), (true, false));
    }

    #[test]
    fn errors_that_always_differ_save_a_limited_number_of_snapshots() {
        let mut errors = FrameErrors::default();
        let saved = (0..1000).filter(|i| errors.report(&format!("tick {i}")).1).count();
        assert_eq!(saved, 10);
    }

    #[test]
    fn reading_a_script_is_not_a_change() {
        for kind in [
            EventKind::Access(AccessKind::Open(AccessMode::Any)),
            EventKind::Access(AccessKind::Close(AccessMode::Read)),
            // A write also raises Modify(Data), which is what counts.
            EventKind::Access(AccessKind::Close(AccessMode::Write)),
            EventKind::Modify(ModifyKind::Metadata(MetadataKind::Any)),
            EventKind::Other,
        ] {
            assert!(!changes_script(&event(kind, &["game/a.ts"])), "{kind:?}");
        }
    }

    #[test]
    fn writing_creating_renaming_and_removing_a_script_are_changes() {
        for kind in [
            EventKind::Create(CreateKind::File),
            EventKind::Modify(ModifyKind::Data(DataChange::Any)),
            EventKind::Modify(ModifyKind::Any),
            EventKind::Modify(ModifyKind::Name(RenameMode::To)),
            EventKind::Modify(ModifyKind::Name(RenameMode::From)),
            EventKind::Remove(RemoveKind::File),
        ] {
            assert!(changes_script(&event(kind, &["game/a.ts"])), "{kind:?}");
        }
    }

    #[test]
    fn renaming_a_temporary_file_over_a_script_is_a_change() {
        let kind = EventKind::Modify(ModifyKind::Name(RenameMode::Both));
        assert!(changes_script(&event(kind, &["game/.a.swp", "game/a.ts"])));
    }

    #[test]
    fn other_files_are_ignored() {
        let kind = EventKind::Modify(ModifyKind::Data(DataChange::Any));
        for path in ["game/save.json", "game/a.ts~", "game/ts"] {
            assert!(!changes_script(&event(kind, &[path])), "{path}");
        }
    }

    #[test]
    fn lost_events_count_as_a_change() {
        assert!(changes_script(&Event::new(EventKind::Other).set_flag(Flag::Rescan)));
    }
}
