//! The engine files that a game uses without having them: the TypeScript of the engine, its declarations, and the shared page.
//!
//! They are in this program. What needs real files, such as tsc and Node, gets them from one folder for each build of the
//! program in the cache of the user. It can be deleted at any time. A program that was built in a checkout of Arcane and lies
//! there uses the files of the checkout, so that an edit of the engine needs no build.
use std::fs;
use std::path::{Path, PathBuf};

use anyhow::{Context, Result};
use include_dir::{include_dir, Dir};

use super::new::{RUNTIME_DIR, TEMPLATE_DIR};

static STUDIO_DIR: Dir<'static> = include_dir!("$OUT_DIR/studio");
/// Changes with every file that is written here.
const STAMP: &str = include_str!(concat!(env!("OUT_DIR"), "/template_stamp.txt"));

#[derive(Debug)]
pub struct Engine {
    pub runtime: PathBuf,
    /// Holds one declaration file for each module.
    pub types: PathBuf,
    /// The folder with `scripts/studio`, which reaches the runtime at `../../runtime`.
    pub root: PathBuf,
}

/// The engine of this program. Written first, if it is not there or not whole. It looks each time, which takes a few
/// milliseconds, because `arcane dev` runs for hours and somebody may empty the cache meanwhile.
pub fn get() -> Result<Engine> {
    let checkout = std::env::current_exe().ok().and_then(|program| super::new::repository_above(&program));
    match checkout {
        Some(root) => Ok(Engine { runtime: root.join("runtime"), types: root.join("templates/default/types"), root }),
        None => unpack(&cache_dir()?.join(format!("{}-{STAMP}", env!("CARGO_PKG_VERSION")))),
    }
}

/// Where the system wants files that can be made again.
fn cache_dir() -> Result<PathBuf> {
    let folder = |variable: &str| std::env::var_os(variable).map(PathBuf::from).filter(|path| path.is_absolute());
    if let Some(own) = folder("ARCANE_CACHE_DIR") {
        return Ok(own);
    }
    let cache = if cfg!(windows) {
        folder("LOCALAPPDATA")
    } else if cfg!(target_os = "macos") {
        folder("HOME").map(|home| home.join("Library/Caches"))
    } else {
        folder("XDG_CACHE_HOME").or_else(|| folder("HOME").map(|home| home.join(".cache")))
    };
    Ok(cache.context("The system does not say where to keep the files of the engine. Name a folder in ARCANE_CACHE_DIR")?.join("arcane"))
}

fn unpack(root: &Path) -> Result<Engine> {
    let types = TEMPLATE_DIR.get_dir("types").context("This program has no declarations")?;
    [(&RUNTIME_DIR, "runtime"), (types, ""), (&STUDIO_DIR, "scripts/studio")].into_iter()
        .try_for_each(|(files, place)| write_all(files, &root.join(place)))
        .with_context(|| format!("Cannot write the files of the engine to {}. Name another folder in ARCANE_CACHE_DIR", root.display()))?;
    // As a module names itself, which is how `arcane build` knows those of the engine
    let root = super::without_prefix(root.canonicalize()?);
    Ok(Engine { runtime: root.join("runtime"), types: root.join("types"), root })
}

/// Every command looks at every file, so one that is cut short or meets another at work leaves nothing half done.
fn write_all(files: &Dir<'_>, folder: &Path) -> Result<()> {
    for file in files.files() {
        let path = folder.join(file.path());
        // The length finds a file that somebody edited by mistake, most of the time. Reading all would take longer
        if !fs::metadata(&path).is_ok_and(|there| there.len() == file.contents().len() as u64) {
            replace(&path, file.contents())?;
        }
    }
    files.dirs().try_for_each(|dir| write_all(dir, folder))
}

/// Write a file so that whoever reads it at the same time gets the old one or the new one, and nothing between.
pub(super) fn replace(path: &Path, contents: &[u8]) -> Result<()> {
    let folder = path.parent().context("A file needs a folder")?;
    fs::create_dir_all(folder)?;
    let mut next = tempfile::NamedTempFile::new_in(folder)?;
    std::io::Write::write_all(&mut next, contents)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        next.as_file().set_permissions(fs::Permissions::from_mode(0o644))?;
    }
    // Windows refuses for a moment while another command reads the file or puts its own there. Other systems never do
    let mut tries = if cfg!(windows) { 100 } else { 1 };
    loop {
        // What another command has just put there stays, because somebody may be about to read it
        let placed = if cfg!(windows) && !path.exists() { next.persist_noclobber(path) } else { next.persist(path) };
        let Err(refused) = placed else { return Ok(()) };
        if fs::read(path).is_ok_and(|there| there == contents) {
            return Ok(());
        }
        tries -= 1;
        if tries == 0 {
            return Err(refused.error).with_context(|| format!("Cannot write {}", path.display()));
        }
        next = refused.file;
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_files_are_written_once_and_repaired() {
        let folder = tempfile::tempdir().unwrap();
        let root = folder.path().join("engine");
        let engine = unpack(&root).unwrap();
        for file in ["sim/index.ts", "env.d.ts", "node.mjs", "browser/build.mjs", "assets/sculpt.ts"] {
            assert!(engine.runtime.join(file).exists(), "{file}");
        }
        assert!(engine.types.join("sim.d.ts").exists());
        assert!(engine.root.join("scripts/studio/serve.mjs").exists());
        assert!(!engine.root.join("scripts/studio/studio.test.mjs").exists());

        let (kept, cut, gone) = (engine.runtime.join("sim/index.ts"), engine.runtime.join("node.mjs"), engine.types.join("ui.d.ts"));
        let written = fs::metadata(&kept).unwrap().modified().unwrap();
        let whole = fs::read(&cut).unwrap();
        fs::write(&cut, "half").unwrap();
        fs::remove_file(&gone).unwrap();
        unpack(&root).unwrap();
        assert_eq!(fs::metadata(&kept).unwrap().modified().unwrap(), written);
        assert_eq!(fs::read(&cut).unwrap(), whole);
        assert!(gone.exists());
    }

    #[test]
    fn several_commands_at_once_each_find_a_whole_engine() {
        // Windows refused only now and then, in 0.29.0. So try it many times
        for _ in 0..12 {
            let folder = tempfile::tempdir().unwrap();
            let root = folder.path().join("engine");
            std::thread::scope(|scope| for _ in 0..6 {
                scope.spawn(|| {
                    let engine = unpack(&root).unwrap();
                    write_nothing_missing(&RUNTIME_DIR, &engine.runtime);
                });
            });
            // Nothing is left of what was half written
            assert!(fs::read_dir(root.join("runtime")).unwrap().all(|file| !file.unwrap().file_name().to_string_lossy().starts_with(".tmp")));
        }
    }

    fn write_nothing_missing(files: &Dir<'_>, folder: &Path) {
        for file in files.files() {
            assert_eq!(fs::read(folder.join(file.path())).unwrap(), file.contents(), "{:?}", file.path());
        }
        files.dirs().for_each(|dir| write_nothing_missing(dir, folder));
    }
}
