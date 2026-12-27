use std::cell::RefCell;
use std::rc::Rc;
use std::sync::Arc;
use std::time::Instant;

use anyhow::{bail, Context, Result};
use winit::application::ApplicationHandler;
use winit::event::{ElementState, WindowEvent};
use winit::event_loop::{ActiveEventLoop, EventLoop};
use winit::platform::modifier_supplement::KeyEventExtModifierSupplement;
use winit::keyboard::{KeyCode, ModifiersState, PhysicalKey};
use winit::window::{Fullscreen, Icon, Window, WindowId};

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
    /// The window fills the screen, whether the game, the player or the system did it.
    pub fullscreen: bool,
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
            fullscreen: false,
            frame_interval: 0.0,
            pending_capture: None,
        }
    }
}

/// The window of a game when it opens. Width and height are in points.
pub struct WindowConfig {
    pub title: String,
    pub width: u32,
    pub height: u32,
    pub fullscreen: bool,
    /// A PNG for [`read_icon`]. macOS takes the icon of an app and not of a window.
    pub icon: Option<Vec<u8>>,
}

/// The longest side of an icon in a window. Larger ones do not reach every window manager.
const ICON_SIZE: u32 = 256;

fn square_picture(png: &[u8]) -> Result<image::DynamicImage> {
    let image = image::load_from_memory_with_format(png, image::ImageFormat::Png).context("It is no PNG")?;
    if image.width() != image.height() {
        bail!("An icon is square, and this has {} by {} pixels", image.width(), image.height());
    }
    Ok(image)
}

/// Read a square PNG as the icon of a window.
pub fn read_icon(png: &[u8]) -> Result<Icon> {
    let image = square_picture(png)?;
    let size = image.width().min(ICON_SIZE);
    let image = image.resize(size, size, image::imageops::FilterType::Triangle).into_rgba8();
    Ok(Icon::from_rgba(image.into_raw(), size, size)?)
}

/// A square PNG as one of another size, for icons in files.
pub fn scaled_icon(png: &[u8], size: u32) -> Result<Vec<u8>> {
    let mut scaled = std::io::Cursor::new(Vec::new());
    square_picture(png)?.resize(size, size, image::imageops::FilterType::Lanczos3).into_rgba8().write_to(&mut scaled, image::ImageFormat::Png)?;
    Ok(scaled.into_inner())
}

/// Whether a key switches between a window and the whole screen, as players know it: F11, Alt+Enter, and on macOS,
/// where the system has F11 for itself, Control+Command+F.
fn switches_fullscreen(key: PhysicalKey, held: ModifiersState) -> bool {
    match key {
        PhysicalKey::Code(KeyCode::F11) => held.is_empty(),
        PhysicalKey::Code(KeyCode::Enter) => held == ModifiersState::ALT,
        PhysicalKey::Code(KeyCode::KeyF) => cfg!(target_os = "macos") && held == ModifiersState::CONTROL | ModifiersState::SUPER,
        _ => false,
    }
}

fn set_fullscreen(window: &Window, on: bool) {
    if on != window.fullscreen().is_some() {
        window.set_fullscreen(on.then_some(Fullscreen::Borderless(None)));
    }
}

/// Runs the game for one frame and leaves what it draws in [`RenderState::frame`].
pub type FrameCallback = Box<dyn FnMut(&mut RenderState) -> Result<()>>;

struct AppState {
    window: Option<Arc<Window>>,
    config: WindowConfig,
    render_state: Rc<RefCell<RenderState>>,
    frame_callback: FrameCallback,
    last_frame: Instant,
    /// Display scale factor (e.g. 2.0 on Retina).
    scale_factor: f64,
    modifiers: ModifiersState,
    /// Why there is no window or nothing that draws into it.
    failure: Option<anyhow::Error>,
}

impl AppState {
    fn open_window(&self, event_loop: &ActiveEventLoop) -> Result<(Arc<Window>, Renderer)> {
        let icon = self.config.icon.as_deref().map(read_icon).transpose().context("The icon of the window")?;
        let attrs = Window::default_attributes()
            .with_title(&self.config.title)
            .with_inner_size(winit::dpi::LogicalSize::new(self.config.width, self.config.height))
            .with_fullscreen(self.config.fullscreen.then_some(Fullscreen::Borderless(None)))
            .with_window_icon(icon);
        let window = Arc::new(event_loop.create_window(attrs).context("Failed to create a window")?);
        let renderer = Renderer::new(window.clone()).context("Failed to initialize the renderer")?;
        Ok((window, renderer))
    }
}

impl ApplicationHandler for AppState {
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.window.is_some() {
            return;
        }

        let (window, renderer) = match self.open_window(event_loop) {
            Ok(opened) => opened,
            Err(error) => {
                self.failure = Some(error);
                event_loop.exit();
                return;
            }
        };
        self.scale_factor = window.scale_factor();
        self.render_state.borrow_mut().renderer = Some(renderer);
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

            WindowEvent::ModifiersChanged(modifiers) => self.modifiers = modifiers.state(),

            // The game does not hear of this key
            WindowEvent::KeyboardInput { event, .. }
                if event.state == ElementState::Pressed && switches_fullscreen(event.physical_key, self.modifiers) =>
            {
                if let Some(window) = self.window.as_ref().filter(|_| !event.repeat) {
                    set_fullscreen(window, window.fullscreen().is_none());
                }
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
                    state.fullscreen = self.window.as_ref().is_some_and(|window| window.fullscreen().is_some());
                }

                {
                    let mut state = self.render_state.borrow_mut();
                    if let Err(e) = (self.frame_callback)(&mut state) {
                        eprintln!("Frame callback error: {e}");
                    }
                }

                if let (Some(on), Some(window)) = (self.render_state.borrow_mut().frame.fullscreen.take(), &self.window) {
                    set_fullscreen(window, on);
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

/// Run the event loop. This blocks until the window is closed. Without a window or a graphics device, it is an error.
pub fn run_event_loop(
    config: WindowConfig,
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
        modifiers: ModifiersState::empty(),
        failure: None,
    };

    event_loop.run_app(&mut app)?;
    app.failure.map_or(Ok(()), Err)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn png(width: u32, height: u32) -> Vec<u8> {
        let mut file = std::io::Cursor::new(Vec::new());
        image::RgbaImage::new(width, height).write_to(&mut file, image::ImageFormat::Png).unwrap();
        file.into_inner()
    }

    #[test]
    fn an_icon_is_a_square_png_of_any_size() {
        for size in [16, 256, 1024] {
            read_icon(&png(size, size)).unwrap();
        }
        let scaled = scaled_icon(&png(64, 64), 16).unwrap();
        assert_eq!(image::load_from_memory(&scaled).unwrap().width(), 16);
        assert!(scaled_icon(&png(64, 32), 16).is_err());
        assert!(read_icon(&png(64, 32)).unwrap_err().to_string().contains("64 by 32"));
        assert!(read_icon(b"GIF89a").is_err());
    }

    #[test]
    fn only_the_keys_that_players_know_switch_to_the_whole_screen() {
        let of = |code, held| switches_fullscreen(PhysicalKey::Code(code), held);
        assert!(of(KeyCode::F11, ModifiersState::empty()));
        assert!(of(KeyCode::Enter, ModifiersState::ALT));
        assert_eq!(of(KeyCode::KeyF, ModifiersState::CONTROL | ModifiersState::SUPER), cfg!(target_os = "macos"));
        for (code, held) in [
            (KeyCode::Enter, ModifiersState::empty()), (KeyCode::Enter, ModifiersState::ALT | ModifiersState::SHIFT),
            (KeyCode::F11, ModifiersState::SHIFT), (KeyCode::KeyF, ModifiersState::empty()), (KeyCode::KeyF, ModifiersState::CONTROL),
        ] {
            assert!(!of(code, held), "{code:?} with {held:?}");
        }
    }
}
