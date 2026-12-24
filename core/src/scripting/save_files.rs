//! Save files: one `<key>.json` per key in the save folder.

use std::fs::{self, File};
use std::io::{self, ErrorKind, Write};
use std::path::{Path, PathBuf};

use deno_error::JsErrorBox;

fn is_key(key: &str) -> bool {
    !key.is_empty()
        && key
            .chars()
            .all(|c| c.is_alphanumeric() || c == '_' || c == '-')
}

/// A rejected key is a `TypeError` in scripts, unlike a failure of the disk.
pub fn check_key(key: &str) -> Result<(), JsErrorBox> {
    if is_key(key) {
        return Ok(());
    }
    Err(JsErrorBox::type_error(format!(
        "invalid save key {key:?}: use letters, digits, \"_\" and \"-\""
    )))
}

/// The file of a key. Every operation on a named save goes through this.
fn save_path(dir: &Path, key: &str) -> Result<PathBuf, JsErrorBox> {
    check_key(key)?;
    Ok(dir.join(format!("{key}.json")))
}

fn failed(action: &str, key: &str, error: io::Error) -> JsErrorBox {
    JsErrorBox::generic(format!("cannot {action} save {key:?}: {error}"))
}

/// Write a save. If this fails or the process dies, the previous save is intact.
pub fn write(dir: &Path, key: &str, value: &str) -> Result<(), JsErrorBox> {
    let path = save_path(dir, key)?;
    fs::create_dir_all(dir)
        .and_then(|()| replace(&path, |file| file.write_all(value.as_bytes())))
        .map_err(|e| failed("write", key, e))
}

/// Replace a file by renaming a complete, synced temporary file over it.
///
/// The temporary file is `<key>.tmp`, which is never a save. One left by a crash
/// is overwritten by the next write of that key, or removed with the save.
fn replace(path: &Path, fill: impl FnOnce(&mut File) -> io::Result<()>) -> io::Result<()> {
    let temporary = path.with_extension("tmp");
    let result = File::create(&temporary).and_then(|mut file| {
        fill(&mut file)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temporary, path)
    });
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    // Sync the folder so that the rename survives a power cut. The new save is
    // already in place, so a failure here is not a failed write.
    #[cfg(unix)]
    if let (Ok(()), Some(dir)) = (&result, path.parent()) {
        let _ = File::open(dir).and_then(|dir| dir.sync_all());
    }
    result
}

/// The text of a save, or `None` if there is none.
pub fn read(dir: &Path, key: &str) -> Result<Option<String>, JsErrorBox> {
    match fs::read_to_string(save_path(dir, key)?) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(failed("read", key, e)),
    }
}

/// Delete a save. Deleting one that does not exist succeeds.
pub fn delete(dir: &Path, key: &str) -> Result<(), JsErrorBox> {
    let path = save_path(dir, key)?;
    let _ = fs::remove_file(path.with_extension("tmp"));
    match fs::remove_file(path) {
        Err(e) if e.kind() != ErrorKind::NotFound => Err(failed("delete", key, e)),
        _ => Ok(()),
    }
}

/// The keys of all saves, sorted.
pub fn list(dir: &Path) -> Result<Vec<String>, JsErrorBox> {
    let error = |e: io::Error| JsErrorBox::generic(format!("cannot list saves: {e}"));
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(error(e)),
    };
    let mut keys = Vec::new();
    for entry in entries {
        let name = entry.map_err(error)?.file_name();
        let key = name.to_str().and_then(|name| name.strip_suffix(".json"));
        if let Some(key) = key.filter(|key| is_key(key)) {
            keys.push(key.to_string());
        }
    }
    keys.sort();
    Ok(keys)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn files(dir: &Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        names.sort();
        names
    }

    #[test]
    fn write_replaces_the_save_and_leaves_no_temporary_file() {
        let dir = tempfile::tempdir().unwrap();
        write(dir.path(), "slot", "a longer first save").unwrap();
        write(dir.path(), "slot", "second").unwrap();
        assert_eq!(read(dir.path(), "slot").unwrap().as_deref(), Some("second"));
        assert_eq!(files(dir.path()), ["slot.json"]);
    }

    #[test]
    fn a_write_that_fails_part_way_keeps_the_old_save() {
        let dir = tempfile::tempdir().unwrap();
        write(dir.path(), "slot", "old").unwrap();
        let error = replace(&dir.path().join("slot.json"), |file| {
            file.write_all(b"half of the ne")?;
            Err(io::Error::other("disk full"))
        })
        .unwrap_err();
        assert_eq!(error.to_string(), "disk full");
        assert_eq!(read(dir.path(), "slot").unwrap().as_deref(), Some("old"));
        assert_eq!(files(dir.path()), ["slot.json"]);
    }

    #[test]
    fn the_save_is_untouched_until_the_new_text_is_complete() {
        // What a process that dies during a write leaves behind.
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("slot.json");
        write(dir.path(), "slot", "old").unwrap();
        replace(&path, |file| {
            file.write_all(b"new")?;
            assert_eq!(fs::read_to_string(&path).unwrap(), "old");
            Ok(())
        })
        .unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "new");
    }

    #[test]
    fn a_temporary_file_left_by_a_crash_is_not_a_save() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("slot.tmp"), "half a sa").unwrap();
        assert_eq!(list(dir.path()).unwrap(), Vec::<String>::new());
        assert_eq!(read(dir.path(), "slot").unwrap(), None);

        write(dir.path(), "slot", "new").unwrap();
        assert_eq!(files(dir.path()), ["slot.json"]);

        fs::write(dir.path().join("slot.tmp"), "half a sa").unwrap();
        delete(dir.path(), "slot").unwrap();
        assert_eq!(files(dir.path()), Vec::<String>::new());
    }

    #[test]
    fn a_write_that_cannot_start_reports_it() {
        let dir = tempfile::tempdir().unwrap();
        write(dir.path(), "slot", "old").unwrap();
        fs::create_dir(dir.path().join("slot.tmp")).unwrap();
        let error = write(dir.path(), "slot", "new").unwrap_err();
        assert!(
            error.to_string().contains("cannot write save \"slot\""),
            "{error}"
        );
        assert_eq!(read(dir.path(), "slot").unwrap().as_deref(), Some("old"));
    }

    #[test]
    fn a_missing_save_folder_is_empty() {
        let dir = tempfile::tempdir().unwrap();
        let saves = dir.path().join("saves");
        assert_eq!(list(&saves).unwrap(), Vec::<String>::new());
        assert_eq!(read(&saves, "slot").unwrap(), None);
        delete(&saves, "slot").unwrap();
    }

    #[test]
    fn keys_that_the_engine_builds_are_valid() {
        // Default store prefix with the default slot, and the autosave example.
        for key in [
            "arcane_save_default",
            "arcane_save_auto",
            "menu_flow_game_default",
        ] {
            assert!(save_path(Path::new("saves"), key).is_ok(), "{key}");
        }
    }
}
