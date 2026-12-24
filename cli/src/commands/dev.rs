use std::cell::RefCell;
use std::path::Path;
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use anyhow::{Context, Result};
use arcane_core::audio::{self, AudioCommand, AudioSender};
use arcane_core::platform::window::{DevConfig, RenderState};
use arcane_core::scripting::render_ops::{BridgeAudioCommand, RenderBridgeState};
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
            write_mcp_port_file(actual_port);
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
    let mut gamepad_manager = arcane_core::platform::GamepadManager::new();

    // Create the render state for the window
    let render_state = Rc::new(RefCell::new(RenderState::new()));

    let bridge_for_loop = bridge_state.clone();
    let entry_for_reload = entry_path.clone();
    let base_for_reload = base_dir.clone();

    // Frame callback: sync input → call TS → collect sprite commands
    let frame_callback = Box::new(move |state: &mut RenderState| -> Result<()> {
        // Sync viewport (logical pixels), scale factor, and clear color between renderer and bridge.
        // Also sync the renderer's clamped camera position back to the bridge so that
        // getCamera() returns the position the GPU actually rendered with (after bounds clamping),
        // not the unclamped position TS requested. Without this, screenToWorld() computes
        // wrong world coordinates whenever camera bounds clamp the position.
        if let Some(ref mut renderer) = state.renderer {
            let mut bridge = bridge_for_loop.borrow_mut();
            bridge.viewport_width = renderer.camera.viewport_size[0];
            bridge.viewport_height = renderer.camera.viewport_size[1];
            bridge.scale_factor = renderer.scale_factor;
            // Only sync clamped camera back if TS hasn't called setCamera() since last frame.
            // Without this guard, a setCamera() during module init gets clobbered by the
            // renderer's default (0, 0) before the renderer ever reads the TS value.
            if !bridge.camera_dirty {
                bridge.camera_x = renderer.camera.x;
                bridge.camera_y = renderer.camera.y;
            }
            // Sync clear color from bridge → renderer (TS can set it via op)
            renderer.clear_color = bridge.clear_color;

            // Sync built-in shader uniform sources to renderer
            renderer.elapsed_time = bridge.elapsed_time as f32;
            renderer.delta_time = bridge.delta_time as f32;
            renderer.mouse_pos = [bridge.mouse_x, bridge.mouse_y];
        }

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
        }

        // Get runtime reference — skip frame if None (shouldn't happen in practice)
        let Some(ref mut rt) = runtime else {
            return Ok(());
        };

        // Sync input state to the bridge so TS ops can read it
        {
            let mut bridge = bridge_for_loop.borrow_mut();
            bridge.keys_down = state.input.keys_down.clone();
            bridge.keys_pressed = state.input.keys_pressed.clone();
            bridge.mouse_x = state.input.mouse_x;
            bridge.mouse_y = state.input.mouse_y;
            bridge.mouse_buttons_down = state.input.mouse_buttons.clone();
            bridge.mouse_buttons_pressed = state.input.mouse_buttons_pressed.clone();
            bridge.delta_time = state.delta_time;
            bridge.elapsed_time += state.delta_time;
        }

        // Poll gamepad state and sync to bridge
        if let Some(ref mut gpm) = gamepad_manager {
            gpm.begin_frame();
            gpm.update();

            let mut bridge = bridge_for_loop.borrow_mut();
            bridge.gamepad_count = gpm.connected_count;

            // Sync primary gamepad state
            let primary = gpm.primary();
            bridge.gamepad_name = primary.name.clone();
            bridge.gamepad_buttons_down.clear();
            bridge.gamepad_buttons_pressed.clear();
            for btn in &primary.buttons_down {
                bridge.gamepad_buttons_down.insert(btn.as_str().to_string());
            }
            for btn in &primary.buttons_pressed {
                bridge.gamepad_buttons_pressed.insert(btn.as_str().to_string());
            }
            bridge.gamepad_axes.clear();
            use arcane_core::platform::GamepadAxis;
            let axes = [
                (GamepadAxis::LeftStickX, "LeftStickX"),
                (GamepadAxis::LeftStickY, "LeftStickY"),
                (GamepadAxis::RightStickX, "RightStickX"),
                (GamepadAxis::RightStickY, "RightStickY"),
                (GamepadAxis::LeftTrigger, "LeftTrigger"),
                (GamepadAxis::RightTrigger, "RightTrigger"),
            ];
            for (axis, name) in axes {
                let val = primary.get_axis(axis);
                if val.abs() > 0.001 {
                    bridge.gamepad_axes.insert(name.to_string(), val);
                }
            }
        }

        // Sync touch state to bridge
        {
            let mut bridge = bridge_for_loop.borrow_mut();
            bridge.touch_count = state.touch.count() as u32;
            bridge.touch_points.clear();
            for point in &state.touch.points {
                bridge.touch_points.push((point.id, point.x, point.y));
            }
        }

        // Call the TS frame callback (timed for profiling, with watchdog)
        let _ = watchdog_tx.send(true); // signal frame start
        let frame_start = std::time::Instant::now();
        let frame_result = rt.inner().execute_script(
            "<frame>",
            "if (globalThis.__frameCallback) { globalThis.__frameCallback(); }",
        );
        let frame_elapsed_ms = frame_start.elapsed().as_secs_f64() * 1000.0;
        let _ = watchdog_tx.send(false); // signal frame end

        // Store frame profiling stats in bridge
        {
            let mut bridge = bridge_for_loop.borrow_mut();
            let draw_calls = bridge.sprite_commands.len();
            bridge.frame_time_ms = frame_elapsed_ms;
            bridge.draw_call_count = draw_calls;
        }

        // Warn on slow frames (>32ms = below 30fps)
        if frame_elapsed_ms > 32.0 {
            eprintln!("[perf] Slow frame: {frame_elapsed_ms:.1}ms");
        }

        // Handle frame callback errors with error snapshots
        if let Err(ref e) = frame_result {
            let error_msg = escape_js(&format!("{e}"));
            let snapshot_script =
                "JSON.stringify(globalThis.__arcaneAgent?.captureSnapshot())".to_string();
            if let Ok(snapshot_json) = rt.eval_to_string(&snapshot_script) {
                if snapshot_json != "undefined" && snapshot_json != "null" {
                    write_error_snapshot(&snapshot_json, &error_msg);
                }
            }
            eprintln!("[frame] Error: {e}");
        }

        // Process any pending texture loads
        let pending_textures: Vec<(String, u32)> = {
            let mut bridge = bridge_for_loop.borrow_mut();
            std::mem::take(&mut bridge.texture_load_queue)
        };

        if let Some(ref mut renderer) = state.renderer {
            for (path, id) in pending_textures {
                if path.starts_with("__solid__:") {
                    // Parse solid color: __solid__:name:r:g:b:a
                    let parts: Vec<&str> = path.splitn(6, ':').collect();
                    if parts.len() == 6 {
                        let r = parts[2].parse::<u8>().unwrap_or(255);
                        let g = parts[3].parse::<u8>().unwrap_or(255);
                        let b = parts[4].parse::<u8>().unwrap_or(255);
                        let a = parts[5].parse::<u8>().unwrap_or(255);
                        // Use upload_raw with the bridge-assigned ID to avoid ID mismatch
                        renderer.textures.upload_raw(
                            &renderer.gpu.device, &renderer.gpu.queue,
                            &renderer.sprites.texture_bind_group_layout,
                            id,
                            &[r, g, b, a],
                            1,
                            1,
                        );
                    }
                } else {
                    // For file textures, also use upload_raw with pre-assigned ID
                    match std::fs::read(&path) {
                        Ok(img_data) => match image::load_from_memory(&img_data) {
                            Ok(img) => {
                                let rgba = img.to_rgba8();
                                let (w, h) = rgba.dimensions();
                                renderer.textures.upload_raw(
                                    &renderer.gpu.device, &renderer.gpu.queue,
                                    &renderer.sprites.texture_bind_group_layout,
                                    id,
                                    &rgba,
                                    w,
                                    h,
                                );
                            }
                            Err(e) => eprintln!("Failed to decode texture {path}: {e}"),
                        },
                        Err(e) => eprintln!("Failed to read texture {path}: {e}"),
                    }
                }
            }
        }

        // Process pending texture loads with linear filtering
        let pending_textures_linear: Vec<(String, u32)> = {
            let mut bridge = bridge_for_loop.borrow_mut();
            std::mem::take(&mut bridge.texture_load_queue_linear)
        };

        if let Some(ref mut renderer) = state.renderer {
            for (path, id) in pending_textures_linear {
                if path.starts_with("__solid__:") {
                    // Parse solid color: __solid__:name:r:g:b:a
                    let parts: Vec<&str> = path.splitn(6, ':').collect();
                    if parts.len() == 6 {
                        let r = parts[2].parse::<u8>().unwrap_or(255);
                        let g = parts[3].parse::<u8>().unwrap_or(255);
                        let b = parts[4].parse::<u8>().unwrap_or(255);
                        let a = parts[5].parse::<u8>().unwrap_or(255);
                        renderer.textures.upload_raw_linear(
                            &renderer.gpu.device, &renderer.gpu.queue,
                            &renderer.sprites.texture_bind_group_layout,
                            id,
                            &[r, g, b, a],
                            1,
                            1,
                        );
                    }
                } else {
                    match std::fs::read(&path) {
                        Ok(img_data) => match image::load_from_memory(&img_data) {
                            Ok(img) => {
                                let rgba = img.to_rgba8();
                                let (w, h) = rgba.dimensions();
                                renderer.textures.upload_raw_linear(
                                    &renderer.gpu.device, &renderer.gpu.queue,
                                    &renderer.sprites.texture_bind_group_layout,
                                    id,
                                    &rgba,
                                    w,
                                    h,
                                );
                            }
                            Err(e) => eprintln!("Failed to decode texture {path}: {e}"),
                        },
                        Err(e) => eprintln!("Failed to read texture {path}: {e}"),
                    }
                }
            }
        }

        // Process raw RGBA texture uploads (from op_upload_rgba_texture)
        let pending_raw_textures: Vec<(u32, u32, u32, Vec<u8>)> = {
            let mut bridge = bridge_for_loop.borrow_mut();
            std::mem::take(&mut bridge.raw_texture_upload_queue)
        };

        if let Some(ref mut renderer) = state.renderer {
            for (tex_id, w, h, pixels) in pending_raw_textures {
                renderer.textures.upload_raw(
                    &renderer.gpu.device, &renderer.gpu.queue,
                    &renderer.sprites.texture_bind_group_layout,
                    tex_id,
                    &pixels,
                    w,
                    h,
                );
            }
        }

        // Process font texture creation requests
        let pending_fonts: Vec<u32> = {
            let mut bridge = bridge_for_loop.borrow_mut();
            std::mem::take(&mut bridge.font_texture_queue)
        };

        if let Some(ref mut renderer) = state.renderer {
            for font_tex_id in pending_fonts {
                let (pixels, width, height) =
                    arcane_core::renderer::font::generate_builtin_font();
                renderer.textures.upload_raw(
                    &renderer.gpu.device, &renderer.gpu.queue,
                    &renderer.sprites.texture_bind_group_layout,
                    font_tex_id,
                    &pixels,
                    width,
                    height,
                );
            }
        }

        // Process MSDF builtin font texture creation requests
        let pending_msdf_builtin: Vec<(u32, u32)> = {
            let mut bridge = bridge_for_loop.borrow_mut();
            std::mem::take(&mut bridge.msdf_builtin_queue)
        };

        if let Some(ref mut renderer) = state.renderer {
            for (_font_id, tex_id) in pending_msdf_builtin {
                let (pixels, width, height, _font) =
                    arcane_core::renderer::msdf::generate_builtin_msdf_font();
                renderer.textures.upload_raw_linear(
                    &renderer.gpu.device, &renderer.gpu.queue,
                    &renderer.sprites.texture_bind_group_layout,
                    tex_id,
                    &pixels,
                    width,
                    height,
                );
            }
        }

        // Process MSDF texture loads (needs linear format, not sRGB)
        let pending_msdf_textures: Vec<(String, u32)> = {
            let mut bridge = bridge_for_loop.borrow_mut();
            std::mem::take(&mut bridge.msdf_texture_load_queue)
        };

        if let Some(ref mut renderer) = state.renderer {
            for (path, id) in pending_msdf_textures {
                match std::fs::read(&path) {
                    Ok(img_data) => match image::load_from_memory(&img_data) {
                        Ok(img) => {
                            let rgba = img.to_rgba8();
                            let (w, h) = rgba.dimensions();
                            renderer.textures.upload_raw_linear(
                                &renderer.gpu.device, &renderer.gpu.queue,
                                &renderer.sprites.texture_bind_group_layout,
                                id,
                                &rgba,
                                w,
                                h,
                            );
                        }
                        Err(e) => eprintln!("Failed to decode MSDF texture {path}: {e}"),
                    },
                    Err(e) => eprintln!("Failed to read MSDF texture {path}: {e}"),
                }
            }
        }

        // Process MSDF shader creation requests
        let pending_msdf_shaders: Vec<(u32, String)> = {
            let mut bridge = bridge_for_loop.borrow_mut();
            std::mem::take(&mut bridge.msdf_shader_queue)
        };

        if let Some(ref mut renderer) = state.renderer {
            for (id, source) in pending_msdf_shaders {
                renderer.shaders.create(&renderer.gpu.device, id, "msdf", &source);
            }
        }

        // Process custom shader creation requests
        let pending_shaders: Vec<(u32, String, String)> = {
            let mut bridge = bridge_for_loop.borrow_mut();
            std::mem::take(&mut bridge.shader_create_queue)
        };

        // Process shader param updates
        let shader_params: Vec<(u32, u32, [f32; 4])> = {
            let mut bridge = bridge_for_loop.borrow_mut();
            std::mem::take(&mut bridge.shader_param_queue)
        };

        if let Some(ref mut renderer) = state.renderer {
            for (id, name, source) in pending_shaders {
                renderer.shaders.create(&renderer.gpu.device, id, &name, &source);
            }
            for (shader_id, index, values) in shader_params {
                renderer
                    .shaders
                    .set_param(shader_id, index, values[0], values[1], values[2], values[3]);
            }
        }

        // Process post-process effect queue
        let pending_effects: Vec<(u32, String)> = {
            let mut bridge = bridge_for_loop.borrow_mut();
            std::mem::take(&mut bridge.effect_create_queue)
        };
        let effect_params: Vec<(u32, u32, [f32; 4])> = {
            let mut bridge = bridge_for_loop.borrow_mut();
            std::mem::take(&mut bridge.effect_param_queue)
        };
        let effect_removes: Vec<u32> = {
            let mut bridge = bridge_for_loop.borrow_mut();
            std::mem::take(&mut bridge.effect_remove_queue)
        };
        let effect_clear = {
            let mut bridge = bridge_for_loop.borrow_mut();
            std::mem::replace(&mut bridge.effect_clear, false)
        };

        if let Some(ref mut renderer) = state.renderer {
            if effect_clear {
                renderer.postprocess.clear();
            }
            for id in effect_removes {
                renderer.postprocess.remove(id);
            }
            for (id, type_name) in pending_effects {
                if let Some(effect_type) =
                    arcane_core::renderer::postprocess::EffectType::from_str(&type_name)
                {
                    renderer
                        .postprocess
                        .add(&renderer.gpu.device, id, effect_type);
                }
            }
            for (effect_id, index, values) in effect_params {
                renderer.postprocess.set_param(
                    effect_id,
                    index,
                    values[0],
                    values[1],
                    values[2],
                    values[3],
                );
            }
        }

        // Drain audio commands from bridge and send to audio thread
        let audio_cmds: Vec<BridgeAudioCommand> = {
            let mut bridge = bridge_for_loop.borrow_mut();
            std::mem::take(&mut bridge.audio_commands)
        };

        for cmd in audio_cmds {
            let _ = process_audio_command(&audio_tx, cmd, &bridge_for_loop);
        }

        // Drain geometry commands from GeoState and pass to renderer
        {
            use arcane_core::scripting::geometry_ops::GeoState;
            let geo_cmds = {
                let op_state = rt.inner().op_state();
                let op_state = op_state.borrow();
                let geo = op_state.borrow::<Rc<RefCell<GeoState>>>();
                std::mem::take(&mut geo.borrow_mut().commands)
            };
            if let Some(ref mut renderer) = state.renderer {
                renderer.set_geo_commands(geo_cmds);
            }
        }

        // Drain SDF commands from SdfState and pass to renderer
        {
            use arcane_core::scripting::sdf_ops::SdfState;
            let sdf_cmds = {
                let op_state = rt.inner().op_state();
                let op_state = op_state.borrow();
                let sdf = op_state.borrow::<Rc<RefCell<SdfState>>>();
                std::mem::take(&mut sdf.borrow_mut().commands)
            };
            if let Some(ref mut renderer) = state.renderer {
                renderer.set_sdf_commands(sdf_cmds);
            }
        }

        // Process render targets: create/destroy GPU resources, render target sprite queues
        {
            use arcane_core::scripting::target_ops::TargetState;

            // Drain create/destroy/render queues from TargetState
            let (create_queue, target_sprite_queues, destroy_queue) = {
                let op_state = rt.inner().op_state();
                let op_state = op_state.borrow();
                let ts = op_state.borrow::<Rc<RefCell<TargetState>>>();
                let mut ts = ts.borrow_mut();
                (
                    std::mem::take(&mut ts.create_queue),
                    std::mem::take(&mut ts.target_sprite_queues),
                    std::mem::take(&mut ts.destroy_queue),
                )
            };

            if let Some(ref mut renderer) = state.renderer {
                for (id, w, h) in create_queue {
                    renderer.create_render_target(id, w, h);
                }
                renderer.render_targets_prepass(target_sprite_queues);
                for id in destroy_queue {
                    renderer.destroy_render_target(id);
                }
            }
        }

        // Collect sprite commands and lighting from bridge
        {
            let mut bridge = bridge_for_loop.borrow_mut();
            state.sprite_commands.append(&mut bridge.sprite_commands);
            state.camera_x = bridge.camera_x;
            state.camera_y = bridge.camera_y;
            state.camera_zoom = bridge.camera_zoom;
            state.camera_bounds = bridge.camera_bounds;
            bridge.camera_dirty = false;

            // Sync lighting state to renderer
            if let Some(ref mut renderer) = state.renderer {
                renderer.lighting.ambient = bridge.ambient_light;
                renderer.lighting.lights = bridge.point_lights.drain(..).collect();

                // Sync GI / radiance cascade state
                renderer.radiance_state.enabled = bridge.gi_enabled;
                renderer.radiance_state.gi_intensity = bridge.gi_intensity;
                renderer.radiance_state.probe_spacing = bridge.gi_probe_spacing;
                renderer.radiance_state.interval = bridge.gi_interval;
                renderer.radiance_state.cascade_count = bridge.gi_cascade_count;

                renderer.radiance_state.emissives = bridge.emissives.drain(..).map(|e| {
                    arcane_core::renderer::EmissiveSurface {
                        x: e[0], y: e[1], width: e[2], height: e[3],
                        r: e[4], g: e[5], b: e[6], intensity: e[7],
                    }
                }).collect();

                renderer.radiance_state.occluders = bridge.occluders.drain(..).map(|o| {
                    arcane_core::renderer::Occluder {
                        x: o[0], y: o[1], width: o[2], height: o[3],
                    }
                }).collect();

                renderer.radiance_state.directional_lights = bridge.directional_lights.drain(..).map(|d| {
                    arcane_core::renderer::DirectionalLight {
                        angle: d[0], r: d[1], g: d[2], b: d[3], intensity: d[4],
                    }
                }).collect();

                renderer.radiance_state.spot_lights = bridge.spot_lights.drain(..).map(|s| {
                    arcane_core::renderer::SpotLight {
                        x: s[0], y: s[1], angle: s[2], spread: s[3], range: s[4],
                        r: s[5], g: s[6], b: s[7], intensity: s[8],
                    }
                }).collect();
            } else {
                bridge.point_lights.clear();
                bridge.emissives.clear();
                bridge.occluders.clear();
                bridge.directional_lights.clear();
                bridge.spot_lights.clear();
            }
        }

        // Poll inspector requests (if inspector is active)
        if let Some(ref rx) = inspector_rx {
            while let Ok((req, resp_tx)) = rx.try_recv() {
                if let arcane_core::agent::InspectorRequest::CaptureFrame { options } = &req {
                    // Defer: set capture flag, store sender for window.rs to complete
                    if let Some(ref mut renderer) = state.renderer {
                        renderer.capture_options = options.clone();
                        renderer.capture_pending = true;
                        state.pending_capture_tx = Some(resp_tx);
                    } else {
                        let _ = resp_tx.send(arcane_core::agent::InspectorResponse::error(
                            503, "Renderer not available".into(),
                        ));
                    }
                } else {
                    let response = process_inspector_request(rt, req, &reload_flag, &bridge_for_loop);
                    let _ = resp_tx.send(response);
                }
            }
        }

        // Poll MCP requests (if MCP server is active)
        if let Some(ref rx) = mcp_rx {
            while let Ok((req, resp_tx)) = rx.try_recv() {
                if let arcane_core::agent::InspectorRequest::CaptureFrame { options } = &req {
                    // Defer: set capture flag, store sender for window.rs to complete
                    if let Some(ref mut renderer) = state.renderer {
                        renderer.capture_options = options.clone();
                        renderer.capture_pending = true;
                        state.pending_capture_tx = Some(resp_tx);
                    } else {
                        let _ = resp_tx.send(arcane_core::agent::InspectorResponse::error(
                            503, "Renderer not available".into(),
                        ));
                    }
                } else {
                    let response = process_inspector_request(rt, req, &reload_flag, &bridge_for_loop);
                    let _ = resp_tx.send(response);
                }
            }
        }

        Ok(())
    });

    // Run the winit event loop (blocks until window closes)
    arcane_core::platform::run_event_loop(config, render_state, frame_callback)?;

    // Clean up MCP port file on exit
    cleanup_mcp_port_file();
    Ok(())
}

/// Process a single inspector request by evaluating TS via the agent protocol.
fn process_inspector_request(
    runtime: &mut ArcaneRuntime,
    req: arcane_core::agent::InspectorRequest,
    reload_flag: &Arc<AtomicBool>,
    bridge: &Rc<RefCell<RenderBridgeState>>,
) -> arcane_core::agent::InspectorResponse {
    use arcane_core::agent::{InspectorRequest, InspectorResponse};

    match req {
        InspectorRequest::Health => InspectorResponse::json(r#"{"status":"ok"}"#.into()),
        InspectorRequest::GetState { path: None } => eval_json(
            runtime,
            "JSON.stringify(globalThis.__arcaneAgent?.getState(), null, 2)",
        ),
        InspectorRequest::GetState { path: Some(p) } => {
            let escaped = escape_js(&p);
            eval_json(
                runtime,
                &format!(
                    "JSON.stringify(globalThis.__arcaneAgent?.inspect('{}'), null, 2)",
                    escaped
                ),
            )
        }
        InspectorRequest::Describe { verbosity } => {
            let v = verbosity
                .map(|v| format!("'{}'", escape_js(&v)))
                .unwrap_or_else(|| "undefined".to_string());
            let script = format!(
                "globalThis.__arcaneAgent?.describe({{ verbosity: {} }}) ?? 'No agent registered.'",
                v
            );
            match runtime.eval_to_string(&script) {
                Ok(result) => InspectorResponse::text(result),
                Err(e) => InspectorResponse::error(500, format!("{e}")),
            }
        }
        InspectorRequest::ListActions => eval_json(
            runtime,
            "JSON.stringify(globalThis.__arcaneAgent?.listActions())",
        ),
        InspectorRequest::ExecuteAction { name, payload } => {
            let escaped_name = escape_js(&name);
            let escaped_payload = escape_js(&payload);
            eval_json(
                runtime,
                &format!(
                    "JSON.stringify(globalThis.__arcaneAgent?.executeAction('{}', '{}'))",
                    escaped_name, escaped_payload
                ),
            )
        }
        InspectorRequest::Simulate { action } => {
            if action == "__hot_reload__" {
                reload_flag.store(true, Ordering::SeqCst);
                return arcane_core::agent::InspectorResponse::json(
                    r#"{"ok":true,"reloading":true}"#.into(),
                );
            }
            let escaped = escape_js(&action);
            eval_json(
                runtime,
                &format!(
                    "JSON.stringify(globalThis.__arcaneAgent?.simulateAction('{}'))",
                    escaped
                ),
            )
        }
        InspectorRequest::Rewind { steps: _ } => eval_json(
            runtime,
            "JSON.stringify(globalThis.__arcaneAgent?.rewind())",
        ),
        InspectorRequest::GetHistory => eval_json(
            runtime,
            "JSON.stringify(globalThis.__arcaneAgent?.captureSnapshot())",
        ),
        InspectorRequest::GetFrameStats => {
            let b = bridge.borrow();
            let frame_time_ms = b.frame_time_ms;
            let draw_calls = b.draw_call_count;
            let fps = if frame_time_ms > 0.0 {
                1000.0 / frame_time_ms
            } else {
                0.0
            };
            InspectorResponse::json(format!(
                "{{\"frame_time_ms\":{frame_time_ms:.2},\"draw_calls\":{draw_calls},\"fps\":{fps:.1}}}"
            ))
        }
        InspectorRequest::CaptureFrame { .. } => {
            // Should be handled as a deferred capture in the polling loop.
            // If we get here, it means capture was routed incorrectly.
            InspectorResponse::error(500, "Frame capture must be deferred to render loop".into())
        }
    }
}

/// Evaluate a script that returns JSON and wrap it as an InspectorResponse.
fn eval_json(
    runtime: &mut ArcaneRuntime,
    script: &str,
) -> arcane_core::agent::InspectorResponse {
    match runtime.eval_to_string(script) {
        Ok(result) => arcane_core::agent::InspectorResponse::json(result),
        Err(e) => arcane_core::agent::InspectorResponse::error(500, format!("{e}")),
    }
}

/// Escape single quotes and backslashes in a string for safe JS interpolation.
fn escape_js(s: &str) -> String {
    s.replace('\\', "\\\\").replace('\'', "\\'")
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
        "{{\"error\":\"{}\",\"snapshot\":{}}}",
        escape_js(error_msg),
        snapshot_json
    );

    match std::fs::write(&filename, &content) {
        Ok(()) => eprintln!("[snapshot] Error snapshot saved to {}", filename.display()),
        Err(e) => eprintln!("[snapshot] Failed to write snapshot: {e}"),
    }
}

/// Process a bridge audio command and send it to the audio thread.
fn process_audio_command(
    audio_tx: &AudioSender,
    cmd: BridgeAudioCommand,
    bridge: &Rc<RefCell<RenderBridgeState>>,
) -> Result<()> {
    match cmd {
        BridgeAudioCommand::LoadSound { id, path } => match std::fs::read(&path) {
            Ok(data) => {
                let _ = audio_tx.send(AudioCommand::LoadSound { id, data });
            }
            Err(e) => {
                let _ = bridge;
                eprintln!("[audio] Failed to read sound file {path}: {e}");
            }
        },
        BridgeAudioCommand::StopAll => {
            let _ = audio_tx.send(AudioCommand::StopAll);
        }
        BridgeAudioCommand::SetMasterVolume { volume } => {
            let _ = audio_tx.send(AudioCommand::SetMasterVolume { volume });
        }

        // Phase 20: New instance-based commands
        BridgeAudioCommand::PlaySoundEx {
            sound_id,
            instance_id,
            volume,
            looping,
            bus,
            pan,
            pitch,
            low_pass_freq,
            reverb_mix,
            reverb_delay_ms,
        } => {
            if let Some(bus_enum) = arcane_core::audio::AudioBus::from_u32(bus) {
                let _ = audio_tx.send(AudioCommand::PlaySoundEx {
                    sound_id,
                    instance_id,
                    volume,
                    looping,
                    bus: bus_enum,
                    pan,
                    pitch,
                    low_pass_freq,
                    reverb_mix,
                    reverb_delay_ms,
                });
            }
        }

        BridgeAudioCommand::PlaySoundSpatial {
            sound_id,
            instance_id,
            volume,
            looping,
            bus,
            pitch,
            source_x,
            source_y,
            listener_x,
            listener_y,
        } => {
            if let Some(bus_enum) = arcane_core::audio::AudioBus::from_u32(bus) {
                let _ = audio_tx.send(AudioCommand::PlaySoundSpatial {
                    sound_id,
                    instance_id,
                    volume,
                    looping,
                    bus: bus_enum,
                    pitch,
                    source_x,
                    source_y,
                    listener_x,
                    listener_y,
                });
            }
        }

        BridgeAudioCommand::StopInstance { instance_id } => {
            let _ = audio_tx.send(AudioCommand::StopInstance { instance_id });
        }

        BridgeAudioCommand::SetInstanceVolume { instance_id, volume } => {
            let _ = audio_tx.send(AudioCommand::SetInstanceVolume { instance_id, volume });
        }

        BridgeAudioCommand::SetInstancePitch { instance_id, pitch } => {
            let _ = audio_tx.send(AudioCommand::SetInstancePitch { instance_id, pitch });
        }

        BridgeAudioCommand::UpdateSpatialPositions { updates, listener_x, listener_y } => {
            let _ = audio_tx.send(AudioCommand::UpdateSpatialPositions {
                updates,
                listener_x,
                listener_y,
            });
        }

        BridgeAudioCommand::SetBusVolume { bus, volume } => {
            if let Some(bus_enum) = arcane_core::audio::AudioBus::from_u32(bus) {
                let _ = audio_tx.send(AudioCommand::SetBusVolume { bus: bus_enum, volume });
            }
        }
    }
    Ok(())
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

    // Reset transient bridge state but preserve ID mappings and tilemaps.
    // We reuse the same Rc so the new runtime's ops write to the same bridge
    // that the frame callback reads from.
    {
        let mut b = bridge.borrow_mut();
        b.sprite_commands.clear();
        b.point_lights.clear();
        b.texture_load_queue.clear();
        b.texture_load_queue_linear.clear();
        b.raw_texture_upload_queue.clear();
        b.font_texture_queue.clear();
        b.audio_commands.clear();
        b.shader_create_queue.clear();
        b.shader_param_queue.clear();
        b.effect_create_queue.clear();
        b.effect_param_queue.clear();
        b.effect_remove_queue.clear();
        b.effect_clear = true;
        b.elapsed_time = 0.0;
        b.emissives.clear();
        b.occluders.clear();
        b.directional_lights.clear();
        b.spot_lights.clear();
        b.msdf_builtin_queue.clear();
        b.msdf_shader_queue.clear();
        b.msdf_texture_load_queue.clear();

        // Clear solid texture cache so they can be recreated with new colors.
        // Keep file texture cache to avoid re-uploading large images.
        b.texture_path_to_id.retain(|k, _| !k.starts_with("__solid__"));

        // Clear sound cache for the same reason (allow sound changes on reload).
        // Sound files are typically small, so reloading is cheap.
        b.sound_path_to_id.clear();
    }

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
    use super::changes_script;
    use notify::event::{
        AccessKind, AccessMode, CreateKind, DataChange, Flag, MetadataKind, ModifyKind, RemoveKind,
        RenameMode,
    };
    use notify::{Event, EventKind};

    fn event(kind: EventKind, paths: &[&str]) -> Event {
        paths.iter().fold(Event::new(kind), |e, p| e.add_path(p.into()))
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
