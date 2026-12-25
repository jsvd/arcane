/// What happened to a finger, as in winit.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TouchPhase {
    Start,
    Move,
    End,
    Cancel,
}

/// A finger on the screen, in logical pixels.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TouchPoint {
    /// No two fingers ever have the same one.
    pub id: u32,
    pub x: f32,
    pub y: f32,
}

#[derive(Debug)]
struct Finger {
    /// What the system calls it. The next finger can have the same name.
    system_id: u64,
    point: TouchPoint,
    seen: bool,
    lifted: bool,
}

/// The fingers on the screen, oldest first. The same as `PageInput` in runtime/browser/input.ts.
#[derive(Debug, Default)]
pub struct TouchState {
    fingers: Vec<Finger>,
    count: u32,
}

impl TouchState {
    pub fn points(&self) -> impl Iterator<Item = TouchPoint> + '_ {
        self.fingers.iter().map(|finger| finger.point)
    }

    /// Whether there was ever a finger.
    pub fn was_used(&self) -> bool {
        self.count > 0
    }

    /// Call after a frame has read the fingers.
    pub fn begin_frame(&mut self) {
        self.fingers.retain(|finger| !finger.lifted);
        for finger in &mut self.fingers {
            finger.seen = true;
        }
    }

    /// Record a touch event. A finger that is lifted before a frame has seen it stays for that frame.
    pub fn touch_event(&mut self, system_id: u64, x: f32, y: f32, phase: TouchPhase) {
        if phase == TouchPhase::Start {
            self.count += 1;
            let point = TouchPoint { id: self.count, x, y };
            self.fingers.push(Finger { system_id, point, seen: false, lifted: false });
        } else if let Some(finger) = self.fingers.iter_mut().find(|f| f.system_id == system_id && !f.lifted) {
            finger.point = TouchPoint { x, y, ..finger.point };
            finger.lifted = phase != TouchPhase::Move;
            self.fingers.retain(|finger| !(finger.seen && finger.lifted));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn points(state: &TouchState) -> Vec<(u32, f32, f32)> {
        state.points().map(|TouchPoint { id, x, y }| (id, x, y)).collect()
    }

    #[test]
    fn a_finger_keeps_its_name_when_another_is_lifted() {
        let mut state = TouchState::default();
        state.touch_event(7, 10.0, 20.0, TouchPhase::Start);
        state.touch_event(3, 300.0, 400.0, TouchPhase::Start);
        state.touch_event(7, 15.0, 25.0, TouchPhase::Move);
        assert_eq!(points(&state), [(1, 15.0, 25.0), (2, 300.0, 400.0)]);
        state.begin_frame();
        state.touch_event(7, 15.0, 25.0, TouchPhase::Cancel);
        assert_eq!(points(&state), [(2, 300.0, 400.0)]);
        state.begin_frame();
        state.touch_event(3, 300.0, 400.0, TouchPhase::End);
        assert_eq!(points(&state), []);
    }

    #[test]
    fn a_tap_between_two_frames_is_seen_once_and_its_name_never_again() {
        let mut state = TouchState::default();
        state.touch_event(0, 1.0, 1.0, TouchPhase::Start);
        state.touch_event(0, 2.0, 2.0, TouchPhase::End);
        state.touch_event(0, 9.0, 9.0, TouchPhase::Start);
        assert_eq!(points(&state), [(1, 2.0, 2.0), (2, 9.0, 9.0)]);
        state.begin_frame();
        assert_eq!(points(&state), [(2, 9.0, 9.0)]);
        assert!(state.was_used() && !TouchState::default().was_used());
    }
}
