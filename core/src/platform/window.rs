use std::cell::RefCell;
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::Arc;
use std::time::Instant;

use anyhow::Result;
use winit::application::ApplicationHandler;
use winit::event::{ElementState, WindowEvent};
use winit::event_loop::{ActiveEventLoop, EventLoop};
use winit::platform::modifier_supplement::KeyEventExtModifierSupplement;
use winit::window::{Window, WindowId};

use crate::agent::{InspectorResponse, PendingCapture};
use crate::renderer::{Frame, Renderer};

use super::input::{key_names, InputState};
use super::touch::{TouchState, TouchPhase};

/// Shared render state accessible from both the event loop and scripting ops.
pub struct RenderState {
    pub renderer: Option<Renderer>,
    pub input: InputState,
    pub touch: TouchState,
    /// What to draw. It stays until the frame callback replaces it, so a paused game keeps its picture.
    pub frame: Frame,
    /// Seconds since the previous frame, at most 0.25, for the game.
    pub delta_time: f64,
    /// The window closes after this frame.
    pub closing: bool,
    /// Seconds since the previous frame, as measured.
    pub frame_interval: f64,
    /// The capture that the next rendered frame answers.
    pub pending_capture: Option<PendingCapture>,
}

impl RenderState {
    pub fn new() -> Self {
        Self {
            renderer: None,
            input: InputState::default(),
            touch: TouchState::default(),
            frame: Frame::default(),
            delta_time: 0.0,
            closing: false,
            frame_interval: 0.0,
            pending_capture: None,
        }
    }
}

/// Configuration for the dev window.
pub struct DevConfig {
    pub entry_file: PathBuf,
    pub title: String,
    pub width: u32,
    pub height: u32,
}

/// Runs the game for one frame and leaves what it draws in [`RenderState::frame`].
pub type FrameCallback = Box<dyn FnMut(&mut RenderState) -> Result<()>>;

struct AppState {
    window: Option<Arc<Window>>,
    config: DevConfig,
    render_state: Rc<RefCell<RenderState>>,
    frame_callback: FrameCallback,
    last_frame: Instant,
    /// Display scale factor (e.g. 2.0 on Retina).
    scale_factor: f64,
}

impl ApplicationHandler for AppState {
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.window.is_some() {
            return;
        }

        let attrs = Window::default_attributes()
            .with_title(&self.config.title)
            .with_inner_size(winit::dpi::LogicalSize::new(
                self.config.width,
                self.config.height,
            ));

        let window = Arc::new(
            event_loop
                .create_window(attrs)
                .expect("Failed to create window"),
        );

        self.scale_factor = window.scale_factor();

        match Renderer::new(window.clone()) {
            Ok(renderer) => {
                self.render_state.borrow_mut().renderer = Some(renderer);
            }
            Err(e) => {
                eprintln!("Failed to initialize renderer: {e}");
                event_loop.exit();
                return;
            }
        }

        self.window = Some(window);
        self.last_frame = Instant::now();
    }

    fn window_event(
        &mut self,
        event_loop: &ActiveEventLoop,
        _window_id: WindowId,
        event: WindowEvent,
    ) {
        match event {
            WindowEvent::CloseRequested => {
                // The game gets one more frame, to save in it
                let mut state = self.render_state.borrow_mut();
                state.input.release_all();
                state.delta_time = 0.0;
                state.closing = true;
                if let Err(e) = (self.frame_callback)(&mut state) {
                    eprintln!("Frame callback error: {e}");
                }
                state.closing = false; // A redraw can still follow
                event_loop.exit();
            }

            WindowEvent::Resized(new_size) => {
                let mut state = self.render_state.borrow_mut();
                if let Some(ref mut renderer) = state.renderer {
                    renderer.resize(new_size.width, new_size.height, self.scale_factor as f32);
                }
            }

            WindowEvent::ScaleFactorChanged { scale_factor, .. } => {
                self.scale_factor = scale_factor;
            }

            WindowEvent::KeyboardInput { event, is_synthetic, .. } => {
                let input = &mut self.render_state.borrow_mut().input;
                match event.state {
                    ElementState::Pressed => {
                        let names = key_names(&event.logical_key, &event.key_without_modifiers());
                        input.press(event.physical_key, names);
                        // A synthetic press reports a key that was already held on focus.
                        if let Some(text) = event.text.as_ref().filter(|_| !is_synthetic) {
                            input.type_text(text);
                        }
                    }
                    ElementState::Released => input.release(event.physical_key),
                }
            }

            WindowEvent::Focused(false) => {
                self.render_state.borrow_mut().input.release_all();
            }

            WindowEvent::CursorMoved { position, .. } => {
                // Convert from physical pixels to logical pixels
                let logical_x = position.x as f32 / self.scale_factor as f32;
                let logical_y = position.y as f32 / self.scale_factor as f32;
                let mut state = self.render_state.borrow_mut();
                state.input.mouse_move(logical_x, logical_y);
            }

            WindowEvent::MouseInput { state: button_state, button, .. } => {
                let mut state = self.render_state.borrow_mut();
                let button_id: u8 = match button {
                    winit::event::MouseButton::Left => 0,
                    winit::event::MouseButton::Right => 1,
                    winit::event::MouseButton::Middle => 2,
                    winit::event::MouseButton::Back => 3,
                    winit::event::MouseButton::Forward => 4,
                    winit::event::MouseButton::Other(id) => id.min(255) as u8,
                };
                match button_state {
                    ElementState::Pressed => {
                        state.input.mouse_button_down(button_id);
                        // Also add to keys_pressed so isKeyPressed works (for backward compat)
                        let key_name = match button_id {
                            0 => "MouseLeft",
                            1 => "MouseRight",
                            2 => "MouseMiddle",
                            _ => return,
                        };
                        state.input.key_down(key_name);
                    }
                    ElementState::Released => {
                        state.input.mouse_button_up(button_id);
                        let key_name = match button_id {
                            0 => "MouseLeft",
                            1 => "MouseRight",
                            2 => "MouseMiddle",
                            _ => return,
                        };
                        state.input.key_up(key_name);
                    }
                }
            }

            WindowEvent::Touch(touch) => {
                let logical_x = touch.location.x as f32 / self.scale_factor as f32;
                let logical_y = touch.location.y as f32 / self.scale_factor as f32;
                let phase = match touch.phase {
                    winit::event::TouchPhase::Started => TouchPhase::Start,
                    winit::event::TouchPhase::Moved => TouchPhase::Move,
                    winit::event::TouchPhase::Ended => TouchPhase::End,
                    winit::event::TouchPhase::Cancelled => TouchPhase::Cancel,
                };
                self.render_state.borrow_mut().touch.touch_event(touch.id, logical_x, logical_y, phase);
            }

            WindowEvent::RedrawRequested => {
                let now = Instant::now();
                let interval = now.duration_since(self.last_frame).as_secs_f64();
                self.last_frame = now;

                {
                    let mut state = self.render_state.borrow_mut();
                    state.delta_time = interval.min(0.25);
                    state.frame_interval = interval;
                }

                {
                    let mut state = self.render_state.borrow_mut();
                    if let Err(e) = (self.frame_callback)(&mut state) {
                        eprintln!("Frame callback error: {e}");
                    }
                }

                // Clear per-frame input AFTER the callback has read it
                {
                    let mut state = self.render_state.borrow_mut();
                    state.input.begin_frame();
                    state.touch.begin_frame();
                }

                {
                    let mut state = self.render_state.borrow_mut();
                    let state = &mut *state; // Two fields are borrowed below
                    if let Some(ref mut renderer) = state.renderer {
                        if let Err(e) = renderer.render_frame(&mut state.frame) {
                            eprintln!("Render error: {e}");
                        }

                        // A frame that could not be shown leaves the capture for the next one.
                        if !renderer.capture_pending {
                            if let Some(capture) = state.pending_capture.take() {
                                let _ = capture.sender.send(match renderer.capture_result.take() {
                                    Some(png) => InspectorResponse {
                                        image: Some(crate::agent::mcp::base64_encode(&png)),
                                        ..capture.response.unwrap_or_else(|| InspectorResponse::json("{}".into()))
                                    },
                                    None => InspectorResponse::error(500, "The picture could not be read from the GPU".into()),
                                });
                            }
                        }
                    }
                }

                if let Some(ref window) = self.window {
                    window.request_redraw();
                }
            }

            _ => {}
        }
    }

    fn about_to_wait(&mut self, _event_loop: &ActiveEventLoop) {
        if let Some(ref window) = self.window {
            window.request_redraw();
        }
    }
}

/// Run the event loop. This blocks until the window is closed.
pub fn run_event_loop(
    config: DevConfig,
    render_state: Rc<RefCell<RenderState>>,
    frame_callback: FrameCallback,
) -> Result<()> {
    let event_loop = EventLoop::new()?;

    let mut app = AppState {
        window: None,
        config,
        render_state,
        frame_callback,
        last_frame: Instant::now(),
        scale_factor: 1.0,
    };

    event_loop.run_app(&mut app)?;
    Ok(())
}
