use std::cell::RefCell;
use std::collections::HashSet;
use std::path::Path;
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use anyhow::{Context, Result};
use arcane_core::agent::{dispatch, InspectorRequest, InspectorResponse, PendingCapture, ResponseSender};
use arcane_core::audio;
use arcane_core::platform::window::{DevConfig, RenderState};
use arcane_core::platform::{GamepadAxis, GamepadButton, GamepadManager};
use arcane_core::scripting::frame_ops::{FrameInput, Gamepad, Mouse, Point, Viewport};
use arcane_core::scripting::render_ops::RenderBridgeState;
use arcane_core::scripting::ArcaneRuntime;

use super::{create_import_map, type_check};

/// Run the dev server: open a window, load TS entry file, run game loop.
pub fn run(entry: String, inspector_port: Option<u16>, mcp_port: Option<u16>) -> Result<()> {
    let entry_path = std::fs::canonicalize(&entry)
        .with_context(|| format!("Cannot find entry file: {entry}"))?;

    // Type check before running (unless explicitly skipped)
    if !type_check::should_skip_type_check() {
        type_check::check_types(&entry_path)?;
    }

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

    // Create shared render bridge state
    let bridge_state = Rc::new(RefCell::new(RenderBridgeState::new(base_dir.clone())));

    // Create import map for resolving @arcane/runtime imports
    let import_map = create_import_map(&base_dir);

    // Create the JS runtime with both base and render extensions
    // Wrapped in Option so hot-reload can drop the old V8 isolate before creating a new one
    let mut runtime: Option<ArcaneRuntime> = Some(
        ArcaneRuntime::new_with_render_bridge_and_import_map(bridge_state.clone(), import_map),
    );

    // Load and execute the entry file
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()?;

    rt.block_on(async { runtime.as_mut().unwrap().execute_file(&entry_path).await })?;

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
    let reload_flag = Arc::new(AtomicBool::new(false));
    let _watcher = start_file_watcher(&base_dir, &entry_path, reload_flag.clone());

    // Start MCP server if requested (after reload_flag so it can bypass hung frames)
    let mcp_rx = mcp_port.map(|port| {
        let (tx, rx) = arcane_core::agent::inspector_channel();
        let (_handle, port_rx) = arcane_core::agent::mcp::start_mcp_server(port, tx, reload_flag.clone());
        std::mem::forget(_handle);
        if let Ok(actual_port) = port_rx.recv() {
            write_mcp_port_file(actual_port);
            eprintln!("[arcane] MCP server on http://localhost:{actual_port}");
        }
        rx
    });

    // Start audio thread
    let (audio_tx, audio_rx) = audio::audio_channel();
    let _audio_thread = audio::start_audio_thread(audio_rx);

    // Watchdog: detects hung frames and triggers recovery via reload
    let frame_hung = Arc::new(AtomicBool::new(false));
    let (watchdog_tx, watchdog_rx) = std::sync::mpsc::channel::<bool>(); // true=start, false=end
    {
        let frame_hung_wd = frame_hung.clone();
        let reload_flag_wd = reload_flag.clone();
        std::thread::Builder::new()
            .name("frame-watchdog".into())
            .spawn(move || {
                use std::time::Duration;
                loop {
                    // Wait for frame start signal
                    match watchdog_rx.recv() {
                        Ok(true) => {} // frame started
                        _ => break,    // channel closed or end signal without start
                    }
                    // Wait for frame end with timeout
                    match watchdog_rx.recv_timeout(Duration::from_secs(2)) {
                        Ok(false) => {} // frame ended normally
                        Ok(true) => {
                            // Another start arrived before end — previous frame hung
                            frame_hung_wd.store(true, Ordering::SeqCst);
                            reload_flag_wd.store(true, Ordering::SeqCst);
                            eprintln!("[watchdog] Frame hung (>2s), triggering reload");
                        }
                        Err(_) => {
                            // Timeout — frame hung
                            frame_hung_wd.store(true, Ordering::SeqCst);
                            reload_flag_wd.store(true, Ordering::SeqCst);
                            eprintln!("[watchdog] Frame hung (>2s), triggering reload");
                        }
                    }
                }
            })
            .ok();
    }

    // Initialize gamepad manager (gilrs)
    let mut gamepad_manager = GamepadManager::new();

    // Create the render state for the window
    let render_state = Rc::new(RefCell::new(RenderState::new()));

    let bridge_for_loop = bridge_state.clone();
    let entry_for_reload = entry_path.clone();
    let base_for_reload = base_dir.clone();

    // False until the loaded game has run a frame. Some games set themselves up in it.
    let mut started = false;
    // Whether the last frame was played for an agent, which took time that the game must not see.
    let mut played = false;

    // Frame callback: sync input → answer agents → call TS → collect sprite commands
    let frame_callback = Box::new(move |state: &mut RenderState| -> Result<()> {
        // Check for hung frame recovery (watchdog triggered)
        if frame_hung.swap(false, Ordering::SeqCst) {
            eprintln!("[watchdog] Recovering from hung frame, forcing reload...");
            match reload_runtime(
                &entry_for_reload,
                &base_for_reload,
                &bridge_for_loop,
                &mut runtime,
            ) {
                Ok(()) => eprintln!("[watchdog] Recovery reload successful"),
                Err(e) => eprintln!("[watchdog] Recovery reload failed: {e}"),
            }
            started = false;
            return Ok(());
        }

        // Check for hot-reload
        if reload_flag.swap(false, Ordering::Relaxed) {
            eprintln!("[hot-reload] File change detected, reloading...");
            match reload_runtime(
                &entry_for_reload,
                &base_for_reload,
                &bridge_for_loop,
                &mut runtime,
            ) {
                Ok(()) => eprintln!("[hot-reload] Reload successful"),
                Err(e) => eprintln!("[hot-reload] Reload failed: {e}"),
            }
            started = false;
        }

        // Get runtime reference — skip frame if None (shouldn't happen in practice)
        let Some(ref mut rt) = runtime else {
            return Ok(());
        };

        if std::mem::take(&mut played) {
            state.delta_time = state.delta_time.min(1.0 / 60.0);
        }
        {
            let mut bridge = bridge_for_loop.borrow_mut();
            bridge.input = frame_input(state, gamepad_manager.as_mut());
            bridge.elapsed_time += state.delta_time;
            // Built-in uniforms of custom shaders
            if let Some(ref mut renderer) = state.renderer {
                renderer.elapsed_time = bridge.elapsed_time as f32;
                renderer.delta_time = state.delta_time as f32;
                renderer.mouse_pos = [state.input.mouse_x, state.input.mouse_y];
            }
        }

        // Answer agents before the frame, so that it shows what they did.
        if started {
            for rx in [&inspector_rx, &mcp_rx].into_iter().flatten() {
                // Played frames and a picture end the round. What comes later must not change what they show.
                while !played && state.pending_capture.is_none() {
                    let Ok((req, resp_tx)) = rx.try_recv() else { break };
                    played = answer(rt, req, resp_tx, state, &reload_flag, &bridge_for_loop);
                }
            }
        }

        // Call the TS frame callback (timed for profiling, with watchdog). Played frames have left
        // their last one in the bridge.
        let _ = watchdog_tx.send(true); // signal frame start
        let frame_start = std::time::Instant::now();
        let frame_result = if played {
            Ok(())
        } else {
            rt.inner()
                .execute_script("<frame>", "if (globalThis.__frameCallback) { globalThis.__frameCallback(); }")
                .map(|_| ())
        };
        let frame_elapsed_ms = frame_start.elapsed().as_secs_f64() * 1000.0;
        let _ = watchdog_tx.send(false); // signal frame end
        started = true;

        // Store frame profiling stats in bridge
        {
            let mut bridge = bridge_for_loop.borrow_mut();
            bridge.frame_interval_ms = state.frame_interval * 1000.0;
            bridge.script_time_ms = frame_elapsed_ms;
            bridge.draw_call_count = bridge.frame.passes.iter().map(|pass| pass.sprites.len()).sum();
        }

        // Warn on slow frames (>32ms = below 30fps)
        if frame_elapsed_ms > 32.0 {
            eprintln!("[perf] Slow frame: {frame_elapsed_ms:.1}ms");
        }

        // Handle frame callback errors with error snapshots
        if let Err(ref e) = frame_result {
            let error_msg = format!("{e}");
            let snapshot_script =
                "JSON.stringify(globalThis.__arcaneAgent?.captureSnapshot())".to_string();
            if let Ok(snapshot_json) = rt.eval_to_string(&snapshot_script) {
                if snapshot_json != "undefined" && snapshot_json != "null" {
                    write_error_snapshot(&snapshot_json, &error_msg);
                }
            }
            eprintln!("[frame] Error: {e}");
        }

        // Take what the game asked for and what it drew
        {
            let mut bridge = bridge_for_loop.borrow_mut();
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
            capture.response.get_or_insert_with(|| dispatch::describe_frame(rt));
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
        touches: state.touch.points.iter().map(|touch| Point { x: touch.x, y: touch.y }).collect(),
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
/// are handled here. Returns whether frames were played, which leaves the last one to be drawn.
fn answer(
    runtime: &mut ArcaneRuntime,
    req: InspectorRequest,
    sender: ResponseSender,
    state: &mut RenderState,
    reload_flag: &Arc<AtomicBool>,
    bridge: &Rc<RefCell<RenderBridgeState>>,
) -> bool {
    let mut played = false;
    let (response, capture) = match req {
        InspectorRequest::CaptureFrame { options } => (None, Some(options)),
        InspectorRequest::PlayFrames { params, capture } => {
            let request = InspectorRequest::PlayFrames { params, capture: None };
            let response = dispatch::handle_request(runtime, request);
            played = response.status < 400;
            (Some(response), capture.filter(|_| played))
        }
        InspectorRequest::HotReload => {
            reload_flag.store(true, Ordering::SeqCst);
            (Some(InspectorResponse::json(r#"{"ok":true,"reloading":true}"#.into())), None)
        }
        InspectorRequest::GetFrameStats => {
            let b = bridge.borrow();
            let stats = frame_stats(b.frame_interval_ms, b.script_time_ms, b.draw_call_count);
            (Some(InspectorResponse::json(stats)), None)
        }
        other => (Some(dispatch::handle_request(runtime, other)), None),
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

/// The interval covers everything between frames: script, rendering and waiting for
/// the display. Only it gives the frame rate.
fn frame_stats(interval_ms: f64, script_ms: f64, draw_calls: usize) -> String {
    let fps = if interval_ms > 0.0 { 1000.0 / interval_ms } else { 0.0 };
    format!(
        r#"{{"fps":{fps:.1},"frame_ms":{interval_ms:.2},"script_ms":{script_ms:.2},"draw_calls":{draw_calls}}}"#
    )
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
/// Reload the JS runtime: drop old V8 isolate first, then create a new one.
///
/// V8 uses an enter/exit stack per thread. Creating isolate B while A is still entered
/// puts the stack at [A, B]. Dropping A while B is on top violates V8's LIFO ordering,
/// causing an abort. By dropping A first, the stack goes [A] → [] → [B] — clean lifecycle.
fn reload_runtime(
    entry_path: &Path,
    base_dir: &Path,
    bridge: &Rc<RefCell<RenderBridgeState>>,
    runtime: &mut Option<ArcaneRuntime>,
) -> Result<()> {
    // Type check BEFORE dropping the old runtime — if types fail, keep the old runtime alive
    if !type_check::should_skip_type_check() {
        type_check::check_types(entry_path)?;
    }

    // Drop the old V8 isolate BEFORE creating the new one.
    // This is the key fix: ensures only one isolate exists on the thread at a time.
    *runtime = None;

    // The new runtime writes to the same bridge that the frame callback reads from.
    bridge.borrow_mut().reload();

    // Create new runtime with the SAME bridge Rc and import map
    let import_map = create_import_map(base_dir);
    let mut new_runtime =
        ArcaneRuntime::new_with_render_bridge_and_import_map(bridge.clone(), import_map);

    // Re-execute entry file
    let tokio_rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()?;

    let exec_result = tokio_rt.block_on(async { new_runtime.execute_file(entry_path).await });

    // Always install the new runtime, even if execute_file failed.
    // This ensures subsequent frames have a live V8 isolate.
    // If __frameCallback wasn't registered (due to error), the frame callback's
    // "if (globalThis.__frameCallback)" check handles it gracefully — game freezes
    // until the user fixes and saves, triggering another reload.
    *runtime = Some(new_runtime);

    // Report execution error after installing runtime
    exec_result?;

    Ok(())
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
    use super::{changes_script, frame_stats};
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
            frame_stats(20.0, 1.25, 7),
            r#"{"fps":50.0,"frame_ms":20.00,"script_ms":1.25,"draw_calls":7}"#
        );
        assert!(frame_stats(0.0, 0.0, 0).starts_with(r#"{"fps":0.0,"#));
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
