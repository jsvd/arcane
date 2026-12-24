use std::collections::{HashMap, HashSet};

use winit::keyboard::{Key, NamedKey, PhysicalKey};

/// Tracks keyboard and mouse state each frame.
#[derive(Debug, Default)]
pub struct InputState {
    /// Names of the keys currently held down. See [`key_names`].
    pub keys_down: HashSet<String>,
    /// Keys pressed this frame (went from up to down).
    pub keys_pressed: HashSet<String>,
    /// Keys released this frame (went from down to up).
    pub keys_released: HashSet<String>,
    /// Text typed this frame, including repeats from a held key.
    pub typed_text: String,
    /// The names each held key went down with. Its name can change before it is
    /// released, when Shift goes down or up in between.
    held: HashMap<PhysicalKey, Vec<String>>,
    /// Mouse position in window coordinates.
    pub mouse_x: f32,
    pub mouse_y: f32,
    /// Mouse buttons currently held.
    pub mouse_buttons: HashSet<u8>,
    /// Mouse buttons pressed this frame.
    pub mouse_buttons_pressed: HashSet<u8>,
    /// Mouse buttons released this frame.
    pub mouse_buttons_released: HashSet<u8>,
}

impl InputState {
    /// Call at the start of each frame to clear per-frame events.
    pub fn begin_frame(&mut self) {
        self.keys_pressed.clear();
        self.keys_released.clear();
        self.typed_text.clear();
        self.mouse_buttons_pressed.clear();
        self.mouse_buttons_released.clear();
    }

    /// Record that a physical key went down. Repeats are ignored.
    pub fn press(&mut self, key: PhysicalKey, names: Vec<String>) {
        if self.held.contains_key(&key) {
            return;
        }
        for name in &names {
            self.key_down(name);
        }
        self.held.insert(key, names);
    }

    /// Record that a physical key went up. A name stays down while another held
    /// key has it, such as the other Shift.
    pub fn release(&mut self, key: PhysicalKey) {
        for name in self.held.remove(&key).unwrap_or_default() {
            if !self.held.values().flatten().any(|other| *other == name) {
                self.key_up(&name);
            }
        }
    }

    /// Release everything. A window without focus does not hear about releases.
    pub fn release_all(&mut self) {
        self.held.clear();
        self.keys_released.extend(self.keys_down.drain());
        self.mouse_buttons_released.extend(self.mouse_buttons.drain());
    }

    /// Record text that a key press produced. Shortcuts such as Ctrl+C type nothing.
    pub fn type_text(&mut self, text: &str) {
        // Windows reports AltGr, which types characters, as Control with Alt.
        let alt = self.is_key_down("Alt") || self.is_key_down("AltGraph");
        if self.is_key_down("Super") || (self.is_key_down("Control") && !alt) {
            return;
        }
        self.typed_text.extend(text.chars().filter(|c| !c.is_control()));
    }

    /// Record a key press event.
    pub fn key_down(&mut self, key: &str) {
        if self.keys_down.insert(key.to_string()) {
            self.keys_pressed.insert(key.to_string());
        }
    }

    /// Record a key release event.
    pub fn key_up(&mut self, key: &str) {
        if self.keys_down.remove(key) {
            self.keys_released.insert(key.to_string());
        }
    }

    /// Record mouse movement.
    pub fn mouse_move(&mut self, x: f32, y: f32) {
        self.mouse_x = x;
        self.mouse_y = y;
    }

    /// Record a mouse button press event.
    pub fn mouse_button_down(&mut self, button: u8) {
        if self.mouse_buttons.insert(button) {
            self.mouse_buttons_pressed.insert(button);
        }
    }

    /// Record a mouse button release event.
    pub fn mouse_button_up(&mut self, button: u8) {
        if self.mouse_buttons.remove(&button) {
            self.mouse_buttons_released.insert(button);
        }
    }

    /// Check if a key is currently held.
    pub fn is_key_down(&self, key: &str) -> bool {
        self.keys_down.contains(key)
    }

    /// Check if a key was pressed this frame.
    pub fn is_key_pressed(&self, key: &str) -> bool {
        self.keys_pressed.contains(key)
    }
}

/// The names a key press answers to: the symbol it typed and the one the key has
/// without modifiers. Shift+1 is both "!" and "1". Letters are always lowercase.
pub fn key_names(logical: &Key, unmodified: &Key) -> Vec<String> {
    let mut names = vec![key_name(logical)];
    // Without modifiers a numpad digit is an arrow key, so take only characters.
    if let (Key::Character(_) | Key::Dead(_), Key::Character(_)) = (logical, unmodified) {
        let name = key_name(unmodified);
        if name != names[0] {
            names.push(name);
        }
    }
    names
}

fn key_name(key: &Key) -> String {
    match key {
        Key::Named(NamedKey::Space) => "Space".to_string(),
        Key::Named(named) => format!("{named:?}"),
        Key::Character(c) => c.to_lowercase(),
        _ => "Unknown".to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use winit::keyboard::KeyCode;

    const A: PhysicalKey = PhysicalKey::Code(KeyCode::KeyA);
    const EQUAL: PhysicalKey = PhysicalKey::Code(KeyCode::Equal);
    const SHIFT_LEFT: PhysicalKey = PhysicalKey::Code(KeyCode::ShiftLeft);
    const SHIFT_RIGHT: PhysicalKey = PhysicalKey::Code(KeyCode::ShiftRight);

    fn character(c: &str) -> Key {
        Key::Character(c.into())
    }

    /// Press a key that types `typed`, and `plain` without modifiers.
    fn press(input: &mut InputState, key: PhysicalKey, typed: &str, plain: &str) {
        input.press(key, key_names(&character(typed), &character(plain)));
    }

    fn press_shift(input: &mut InputState, key: PhysicalKey) {
        let shift = Key::Named(NamedKey::Shift);
        input.press(key, key_names(&shift, &shift));
    }

    #[test]
    fn letters_keep_their_name_with_shift_held() {
        let mut input = InputState::default();
        press_shift(&mut input, SHIFT_LEFT);
        press(&mut input, A, "A", "a");
        assert!(input.is_key_down("a") && input.is_key_pressed("a"));
        assert!(input.is_key_down("Shift"));
    }

    #[test]
    fn releasing_a_key_after_shift_does_not_leave_it_down() {
        let mut input = InputState::default();
        press(&mut input, A, "a", "a");
        press_shift(&mut input, SHIFT_LEFT);
        input.release(A);
        input.release(SHIFT_LEFT);
        assert!(input.keys_down.is_empty());
        assert!(input.keys_released.contains("a"));
    }

    #[test]
    fn a_shifted_symbol_answers_to_both_names_until_released() {
        let mut input = InputState::default();
        press_shift(&mut input, SHIFT_LEFT);
        press(&mut input, EQUAL, "+", "=");
        input.release(SHIFT_LEFT);
        assert!(input.is_key_down("+") && input.is_key_down("="));
        input.release(EQUAL);
        assert!(input.keys_down.is_empty());
    }

    #[test]
    fn a_name_is_down_until_the_last_key_with_it_is_released() {
        let mut input = InputState::default();
        press_shift(&mut input, SHIFT_LEFT);
        press_shift(&mut input, SHIFT_RIGHT);
        input.release(SHIFT_LEFT);
        assert!(input.is_key_down("Shift"));
        input.release(SHIFT_RIGHT);
        assert!(!input.is_key_down("Shift"));
    }

    #[test]
    fn repeats_do_not_press_again_or_change_the_name() {
        let mut input = InputState::default();
        press(&mut input, EQUAL, "=", "=");
        input.begin_frame();
        press(&mut input, EQUAL, "+", "=");
        assert!(input.keys_pressed.is_empty());
        assert!(!input.is_key_down("+"));
    }

    #[test]
    fn numpad_digits_are_not_arrow_keys() {
        let names = key_names(&character("4"), &Key::Named(NamedKey::ArrowLeft));
        assert_eq!(names, ["4"]);
    }

    #[test]
    fn named_keys_have_their_documented_names() {
        use NamedKey::*;
        for (key, name) in [
            (Space, "Space"), (Enter, "Enter"), (Escape, "Escape"), (Backspace, "Backspace"),
            (Tab, "Tab"), (Shift, "Shift"), (Control, "Control"), (Alt, "Alt"),
            (ArrowUp, "ArrowUp"), (ArrowDown, "ArrowDown"), (ArrowLeft, "ArrowLeft"),
            (ArrowRight, "ArrowRight"), (Delete, "Delete"), (Home, "Home"), (End, "End"),
            (PageUp, "PageUp"), (PageDown, "PageDown"), (F1, "F1"), (F12, "F12"),
        ] {
            assert_eq!(key_names(&Key::Named(key), &Key::Named(key)), [name]);
        }
    }

    #[test]
    fn losing_focus_releases_keys_and_buttons() {
        let mut input = InputState::default();
        press(&mut input, A, "a", "a");
        input.mouse_button_down(0);
        input.release_all();
        assert!(input.keys_down.is_empty() && input.mouse_buttons.is_empty());
        assert!(input.keys_released.contains("a") && input.mouse_buttons_released.contains(&0));

        // The key works again after focus returns.
        press(&mut input, A, "a", "a");
        assert!(input.is_key_down("a"));
    }

    #[test]
    fn typed_text_keeps_case_and_drops_shortcuts_and_control_characters() {
        let mut input = InputState::default();
        for text in ["H", "i", " ", "!", "\r", "\u{8}", "\t"] {
            input.type_text(text);
        }
        assert_eq!(input.typed_text, "Hi !");
        input.begin_frame();

        input.key_down("Control");
        input.type_text("c");
        assert_eq!(input.typed_text, "");
        input.key_down("Alt");
        input.type_text("@");
        assert_eq!(input.typed_text, "@");
    }

    #[test]
    fn key_pressed_survives_until_read() {
        // Simulates the winit event loop sequence:
        // 1. Key event arrives between frames
        // 2. Frame callback reads input
        // 3. begin_frame() clears per-frame state for next frame
        let mut input = InputState::default();

        // Between frames: key event arrives
        input.key_down("ArrowUp");
        assert!(input.is_key_pressed("ArrowUp"));
        assert!(input.is_key_down("ArrowUp"));

        // Frame callback reads it — must still be visible
        assert!(input.is_key_pressed("ArrowUp"));

        // AFTER callback: clear for next frame
        input.begin_frame();
        assert!(!input.is_key_pressed("ArrowUp"));
        assert!(input.is_key_down("ArrowUp")); // still held
    }

    #[test]
    fn begin_frame_before_read_loses_input() {
        // Documents the bug we hit: if begin_frame() runs BEFORE
        // the callback reads, keys_pressed is empty.
        let mut input = InputState::default();

        input.key_down("w");
        assert!(input.is_key_pressed("w"));

        // Wrong order: clear before read
        input.begin_frame();
        assert!(!input.is_key_pressed("w")); // lost!
    }

    #[test]
    fn held_key_does_not_re_trigger_pressed() {
        let mut input = InputState::default();

        input.key_down("a");
        assert!(input.is_key_pressed("a"));

        input.begin_frame();

        // Same key still held — should NOT appear as pressed again
        input.key_down("a");
        assert!(!input.is_key_pressed("a"));
        assert!(input.is_key_down("a"));
    }

    #[test]
    fn key_release_tracked() {
        let mut input = InputState::default();

        input.key_down("Space");
        input.begin_frame();
        input.key_up("Space");

        assert!(!input.is_key_down("Space"));
        assert!(input.keys_released.contains("Space"));

        input.begin_frame();
        assert!(!input.keys_released.contains("Space"));
    }

    #[test]
    fn mouse_position_is_tracked() {
        let mut input = InputState::default();
        assert_eq!(input.mouse_x, 0.0);
        assert_eq!(input.mouse_y, 0.0);

        input.mouse_x = 100.5;
        input.mouse_y = 200.75;

        assert_eq!(input.mouse_x, 100.5);
        assert_eq!(input.mouse_y, 200.75);
    }

    #[test]
    fn multiple_keys_can_be_down_simultaneously() {
        let mut input = InputState::default();

        input.key_down("w");
        input.key_down("a");
        input.key_down("d");

        assert!(input.is_key_down("w"));
        assert!(input.is_key_down("a"));
        assert!(input.is_key_down("d"));
        assert!(input.is_key_pressed("w"));
        assert!(input.is_key_pressed("a"));
        assert!(input.is_key_pressed("d"));
    }

    #[test]
    fn releasing_one_key_does_not_affect_others() {
        let mut input = InputState::default();

        input.key_down("w");
        input.key_down("a");
        input.begin_frame();

        input.key_up("w");

        assert!(!input.is_key_down("w"));
        assert!(input.is_key_down("a"));
    }

    #[test]
    fn key_pressed_works_with_special_keys() {
        let mut input = InputState::default();

        input.key_down("Escape");
        input.key_down("Return");
        input.key_down("ArrowLeft");

        assert!(input.is_key_pressed("Escape"));
        assert!(input.is_key_pressed("Return"));
        assert!(input.is_key_pressed("ArrowLeft"));
    }

    #[test]
    fn default_input_state_has_no_keys_down() {
        let input = InputState::default();

        assert!(!input.is_key_down("a"));
        assert!(!input.is_key_down("Space"));
        assert!(!input.is_key_pressed("w"));
        assert_eq!(input.keys_down.len(), 0);
        assert_eq!(input.keys_pressed.len(), 0);
    }
}
