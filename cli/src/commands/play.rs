//! A game that `arcane build` made. The program is a copy of `arcane` that finds the game in the folder beside it, and
//! then does nothing but play it: no commands, no type check, no reload, and no server that listens.

use std::cell::RefCell;
use std::path::{Path, PathBuf};
use std::rc::Rc;

use anyhow::{bail, Context, Result};
use arcane_core::platform::window::{RenderState, WindowConfig};
use arcane_core::scripting::render_ops::RenderBridgeState;
use arcane_core::scripting::ArcaneRuntime;
use serde_json::{json, Value};

use super::stage::{FrameErrors, Stage};
use super::{map_imports_to, start};

/// In here lie the files of the game, in the places that they had in its project.
pub const FOLDER: &str = "game";
/// Says what to play. It has this name so that nothing else is taken for a game.
const LABEL: &str = "arcane-game.json";
pub const FRAME: &str = "globalThis.__frameCallback?.()";

/// What `arcane build` writes down for the program.
pub struct Label {
    /// What the player reads.
    pub name: String,
    /// The entry file in [`FOLDER`], with slashes.
    pub entry: String,
}

impl Label {
    pub fn write(&self, folder: &Path) -> Result<()> {
        let engine = env!("CARGO_PKG_VERSION");
        let text = json!({ "name": self.name, "entry": self.entry, "engine": engine });
        std::fs::write(folder.join(LABEL), format!("{text:#}\n"))?;
        Ok(())
    }

    fn read(folder: &Path) -> Result<Self> {
        let path = folder.join(LABEL);
        let text = std::fs::read_to_string(&path).with_context(|| format!("Cannot read {}", path.display()))?;
        let label: Value = serde_json::from_str(&text).with_context(|| format!("{} is damaged", path.display()))?;
        let field = |name: &str| {
            label[name].as_str().map(str::to_string).with_context(|| format!("{} has no \"{name}\"", path.display()))
        };
        Ok(Self { name: field("name")?, entry: field("entry")? })
    }
}

/// The folder of the game that lies beside this program, or `None` if this is `arcane` itself.
pub fn game_beside_program() -> Option<PathBuf> {
    // Where the program really is, also if it was started through a link
    let program = super::without_prefix(std::env::current_exe().ok()?.canonicalize().ok()?);
    let folder = program.parent()?.join(FOLDER);
    is_game(&folder).then_some(folder)
}

pub fn is_game(folder: &Path) -> bool {
    folder.join(LABEL).is_file()
}

/// A name as a file or folder can have it on every system, for the program and for its saves.
pub fn file_name(name: &str) -> Result<String> {
    let plain: String = name.chars().filter(|c| !c.is_control() && !r#"/\:*?"<>|"#.contains(*c)).collect();
    let plain = plain.split_whitespace().collect::<Vec<_>>().join(" ");
    // Windows drops dots at the end, and Unix hides what starts with one
    let plain = plain.trim_matches(|c| c == '.' || c == ' ').to_string();
    let reserved = ["con", "prn", "aux", "nul", "com", "lpt"].contains(&plain.to_lowercase().trim_end_matches(|c: char| c.is_ascii_digit()));
    // Most systems allow 255 bytes, and Windows only 260 letters for a whole path
    if plain.is_empty() || reserved || plain.len() > 100 {
        bail!("The name {name:?} cannot be the name of a file on every system. Choose another one with --name");
    }
    Ok(plain)
}

/// Where a game keeps its saves: in the folder that the system has for such data, so that they stay when the game is moved
/// or replaced. The name of the game is their only address.
fn save_dir(name: &str) -> Result<PathBuf> {
    let folder = |variable: &str| std::env::var_os(variable).map(PathBuf::from).filter(|path| path.is_absolute());
    let data = if cfg!(windows) {
        folder("APPDATA")
    } else if cfg!(target_os = "macos") {
        folder("HOME").map(|home| home.join("Library/Application Support"))
    } else {
        folder("XDG_DATA_HOME").or_else(|| folder("HOME").map(|home| home.join(".local/share")))
    };
    Ok(data.context("The system does not say where games may keep their saves")?.join(file_name(name)?).join("saves"))
}

/// Play a built game until its window is closed.
pub fn run(folder: &Path) -> Result<()> {
    let Label { name, entry } = Label::read(folder)?;
    let entry = folder.join(entry);
    let mut bridge = RenderBridgeState::new(entry.parent().unwrap_or(folder).to_path_buf());
    bridge.save_dir = save_dir(&name)?;
    let bridge = Rc::new(RefCell::new(bridge));

    let mut imports = map_imports_to(&folder.join("runtime"));
    imports.built = true;
    let mut runtime = ArcaneRuntime::new_with_render_bridge_and_import_map(bridge.clone(), imports);
    start::give(&mut runtime, &[])?;
    tokio::runtime::Builder::new_current_thread().enable_all().build()?.block_on(runtime.execute_file(&entry))?;

    let mut stage = Stage::new();
    let mut errors = FrameErrors::default();
    let frame = Box::new(move |state: &mut RenderState| -> Result<()> {
        {
            let mut bridge = bridge.borrow_mut();
            stage.give_input(state, &mut bridge, true);
            stage.give_sounds(&mut bridge);
        }
        if let Err(error) = runtime.execute_script("<frame>", FRAME) {
            let error = format!("{error:#}");
            if errors.report(&error).0 {
                eprintln!("[frame] {error}");
            }
        }
        stage.sounds_were_heard();
        stage.show(state, &mut bridge.borrow_mut());
        Ok(())
    });
    let window = WindowConfig { title: name, width: 800, height: 600 };
    arcane_core::platform::run_event_loop(window, Rc::new(RefCell::new(RenderState::new())), frame)
}

#[cfg(test)]
mod tests {
    use super::{file_name, is_game, Label};

    #[test]
    fn a_title_becomes_a_name_that_every_system_takes() {
        for (title, name) in [
            ("The Museum Cat", "The Museum Cat"), ("Maré", "Maré"), ("Cat: Part 2", "Cat Part 2"), ("../../etc", "etc"),
            ("  a \t b/ ", "a b"), ("What?!", "What!"), (".hidden.", "hidden"), ("Console", "Console"),
        ] {
            assert_eq!(file_name(title).unwrap(), name);
        }
        for title in ["", "???", "..", "con", "LPT1", &"a".repeat(101)] {
            assert!(file_name(title).unwrap_err().to_string().contains("--name"), "{title}");
        }
    }

    #[test]
    fn a_label_is_read_as_it_was_written() {
        let folder = tempfile::tempdir().unwrap();
        assert!(!is_game(folder.path()));
        Label { name: "A \"cat\"".into(), entry: "src/visual.ts".into() }.write(folder.path()).unwrap();
        assert!(is_game(folder.path()));
        let Label { name, entry } = Label::read(folder.path()).unwrap();
        assert_eq!((name.as_str(), entry.as_str()), ("A \"cat\"", "src/visual.ts"));
        std::fs::write(folder.path().join(super::LABEL), "{}").unwrap();
        assert!(Label::read(folder.path()).is_err());
    }
}
