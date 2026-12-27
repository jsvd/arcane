//! What a game in a window needs beside its code: input, time, sound and what it draws. For `arcane dev` and for
//! the games that `arcane build` makes.

use std::collections::HashSet;
use std::sync::mpsc::{channel, Receiver};

use arcane_core::audio::{self, AudioSender};
use arcane_core::platform::touch::TouchPoint;
use arcane_core::platform::window::RenderState;
use arcane_core::platform::{GamepadAxis, GamepadButton, GamepadManager};
use arcane_core::scripting::frame_ops::{FrameInput, Gamepad, Mouse, Touch, Viewport};
use arcane_core::scripting::render_ops::RenderBridgeState;

/// Errors of frames that the running code has already reported. A frame that throws usually throws every time.
#[derive(Default)]
pub struct FrameErrors {
    last: Option<String>,
    saved: HashSet<String>,
}

impl FrameErrors {
    /// Messages can hold numbers that change, so the number of snapshots needs a limit of its own.
    const MAX_SNAPSHOTS: usize = 10;

    /// Whether to print an error, and whether to save a snapshot with it.
    pub fn report(&mut self, error: &str) -> (bool, bool) {
        let print = self.last.as_deref() != Some(error);
        self.last = Some(error.to_string());
        let save = self.saved.len() < Self::MAX_SNAPSHOTS && self.saved.insert(error.to_string());
        (print, save)
    }
}

pub struct Stage {
    audio: AudioSender,
    ended: Receiver<u64>,
    /// Sounds that ended and that no frame has heard of yet.
    sounds_ended: Vec<f64>,
    gamepads: Option<GamepadManager>,
}

impl Stage {
    pub fn new() -> Self {
        let (audio, commands) = audio::audio_channel();
        let (ended_tx, ended) = channel();
        audio::start_audio_thread(commands, ended_tx);
        Self { audio, ended, sounds_ended: Vec::new(), gamepads: GamepadManager::new() }
    }

    /// Before each frame. The time of a game that does not run stands still.
    pub fn give_input(&mut self, state: &mut RenderState, bridge: &mut RenderBridgeState, runs: bool) {
        bridge.input = frame_input(state, self.gamepads.as_mut());
        if runs {
            bridge.elapsed_time += state.delta_time;
        }
        // Built-in uniforms of custom shaders
        if let Some(renderer) = &mut state.renderer {
            renderer.elapsed_time = bridge.elapsed_time as f32;
            renderer.delta_time = state.delta_time as f32;
            renderer.mouse_pos = [state.input.mouse_x, state.input.mouse_y];
        }
    }

    /// Tell the next frame which sounds ended.
    pub fn give_sounds(&mut self, bridge: &mut RenderBridgeState) {
        self.sounds_ended.extend(self.ended.try_iter().map(|id| id as f64));
        bridge.input.sounds_ended = self.sounds_ended.clone();
    }

    /// A frame that was stopped has not heard of them. The next one gets them again.
    pub fn sounds_were_heard(&mut self) {
        self.sounds_ended.clear();
    }

    pub fn forget_sounds(&mut self) {
        self.ended.try_iter().for_each(drop);
        self.sounds_ended.clear();
    }

    /// Take what a frame asked for and what it drew.
    pub fn show(&mut self, state: &mut RenderState, bridge: &mut RenderBridgeState) {
        let requests = std::mem::take(&mut bridge.requests);
        if let Some(renderer) = &mut state.renderer {
            for request in requests {
                renderer.handle(request);
            }
            renderer.add_arrived();
            bridge.images_arrived(renderer.take_arrived());
        }
        for command in bridge.audio.drain(..) {
            let _ = self.audio.send(command);
        }
        state.frame = std::mem::take(&mut bridge.frame);
    }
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
        fullscreen: state.fullscreen,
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

#[cfg(test)]
mod tests {
    use super::FrameErrors;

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
}
