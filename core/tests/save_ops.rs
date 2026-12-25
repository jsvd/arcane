//! Tests for save/load file operations.

use std::fs;
use std::path::PathBuf;

fn setup_save_dir() -> (PathBuf, tempfile::TempDir) {
    let tmp = tempfile::tempdir().unwrap();
    let save_dir = tmp.path().join(".arcane").join("saves");
    fs::create_dir_all(&save_dir).unwrap();
    (save_dir, tmp)
}

#[test]
fn test_save_and_load_file() {
    let (save_dir, _tmp) = setup_save_dir();
    let path = save_dir.join("test_slot.json");
    let data = r#"{"__arcane":"save","state":{"score":42}}"#;
    fs::write(&path, data).unwrap();
    let loaded = fs::read_to_string(&path).unwrap();
    assert_eq!(loaded, data);
}

#[test]
fn test_delete_file() {
    let (save_dir, _tmp) = setup_save_dir();
    let path = save_dir.join("to_delete.json");
    fs::write(&path, "test").unwrap();
    assert!(path.exists());
    fs::remove_file(&path).unwrap();
    assert!(!path.exists());
}

#[test]
fn test_list_save_files() {
    let (save_dir, _tmp) = setup_save_dir();
    fs::write(save_dir.join("save1.json"), "{}").unwrap();
    fs::write(save_dir.join("save2.json"), "{}").unwrap();
    fs::write(save_dir.join("not_json.txt"), "{}").unwrap();

    let mut keys: Vec<String> = Vec::new();
    for entry in fs::read_dir(&save_dir).unwrap().flatten() {
        let path = entry.path();
        if path.extension().map_or(false, |ext| ext == "json") {
            if let Some(stem) = path.file_stem() {
                keys.push(stem.to_string_lossy().to_string());
            }
        }
    }
    keys.sort();
    assert_eq!(keys, vec!["save1", "save2"]);
}

#[test]
fn test_load_nonexistent_returns_empty() {
    let (save_dir, _tmp) = setup_save_dir();
    let path = save_dir.join("nonexistent.json");
    let result = fs::read_to_string(path).unwrap_or_default();
    assert_eq!(result, "");
}

#[test]
fn test_save_dir_created_from_base_dir() {
    let tmp = tempfile::tempdir().unwrap();
    let base_dir = tmp.path().to_path_buf();
    let save_dir = base_dir.join(".arcane").join("saves");
    assert!(save_dir.to_string_lossy().contains(".arcane"));
    assert!(save_dir.to_string_lossy().contains("saves"));
}

#[test]
fn test_key_sanitization() {
    // Valid keys
    assert!("my-save".chars().all(|c| c.is_alphanumeric() || c == '_' || c == '-'));
    assert!("save_01".chars().all(|c| c.is_alphanumeric() || c == '_' || c == '-'));
    assert!("TestSave".chars().all(|c| c.is_alphanumeric() || c == '_' || c == '-'));

    // Invalid keys (path traversal, special chars)
    assert!(!"../etc/passwd".chars().all(|c| c.is_alphanumeric() || c == '_' || c == '-'));
    assert!(!"/absolute".chars().all(|c| c.is_alphanumeric() || c == '_' || c == '-'));
    assert!(!"has spaces".chars().all(|c| c.is_alphanumeric() || c == '_' || c == '-'));
    assert!(!"has.dots".chars().all(|c| c.is_alphanumeric() || c == '_' || c == '-'));
}

/// The real ops and the real TypeScript store, in the runtime that `arcane dev` uses.
#[cfg(feature = "renderer")]
mod host_ops {
    use std::cell::RefCell;
    use std::fs;
    use std::path::Path;
    use std::rc::Rc;

    use arcane_core::scripting::render_ops::RenderBridgeState;
    use arcane_core::scripting::{ArcaneRuntime, ModuleSpecifier};

    const PRELUDE: &str = r#"
const ops = (globalThis as any).Deno.core.ops;
function check(ok: boolean, what: string) { if (!ok) throw new Error(what); }
function thrown(run: () => unknown): Error {
  try { run(); } catch (error) { return error as Error; }
  throw new Error(`accepted: ${run}`);
}
"#;

    /// Run a script as a game whose entry file is in `game`.
    fn run(game: &Path, script: &str) {
        let persistence = Path::new(env!("CARGO_MANIFEST_DIR")).join("../runtime/persistence/index.ts");
        let entry = game.join("entry.ts");
        let import = format!(
            "import {{ createFileStorage, createSaveStore }} from \"{}\";\n",
            ModuleSpecifier::from_file_path(persistence.canonicalize().unwrap()).unwrap()
        );
        fs::write(&entry, format!("{import}{PRELUDE}{script}")).unwrap();
        let bridge = Rc::new(RefCell::new(RenderBridgeState::new(game.to_path_buf())));
        let mut runtime = ArcaneRuntime::new_with_render_bridge(bridge);
        tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap()
            .block_on(runtime.execute_file(&entry))
            .unwrap_or_else(|error| panic!("{error:?}"));
    }

    #[test]
    fn no_op_accepts_a_key_that_is_not_a_plain_name() {
        let game = tempfile::tempdir().unwrap();
        fs::create_dir_all(game.path().join(".arcane/saves")).unwrap();
        let outside = game.path().join(".arcane/outside.json");
        fs::write(&outside, "untouched").unwrap();
        run(
            game.path(),
            r#"
const keys = ["../outside", "..", ".", "a/b", "a\\b", "/tmp/a", "C:a", "", "a\0b", "a.b", "my slot"];
for (const key of keys) {
  for (const op of [() => ops.op_save_file(key, "v"), () => ops.op_load_file(key), () => ops.op_delete_file(key)]) {
    const error = thrown(op);
    check(error instanceof TypeError && error.message.includes("invalid save key"), `${key}: ${error}`);
  }
}
"#,
        );
        assert_eq!(fs::read_to_string(outside).unwrap(), "untouched");
        assert_eq!(fs::read_dir(game.path().join(".arcane/saves")).unwrap().count(), 0);
    }

    #[test]
    fn a_read_that_fails_differs_from_a_missing_file() {
        let game = tempfile::tempdir().unwrap();
        let saves = game.path().join(".arcane/saves");
        fs::create_dir_all(saves.join("folder.json")).unwrap();
        fs::write(saves.join("binary.json"), [0xff, 0xfe]).unwrap();
        fs::write(saves.join("empty.json"), "").unwrap();
        run(
            game.path(),
            r#"
check(ops.op_load_file("missing") === null, "missing");
check(ops.op_load_file("empty") === "", "empty");
check(thrown(() => ops.op_load_file("binary")).message.includes("UTF-8"), "binary");
check(thrown(() => ops.op_load_file("folder")).message.includes("cannot read"), "folder");
ops.op_delete_file("missing");
check(thrown(() => ops.op_delete_file("folder")).message.includes("cannot delete"), "delete folder");
"#,
        );
    }

    #[test]
    fn only_saves_are_listed() {
        let game = tempfile::tempdir().unwrap();
        let saves = game.path().join(".arcane/saves");
        fs::create_dir_all(&saves).unwrap();
        for name in ["b.json", "a.json", "a.tmp", "c.tmp", "with space.json", "x.y.json", "notes.txt"] {
            fs::write(saves.join(name), "{}").unwrap();
        }
        run(game.path(), r#"check(ops.op_list_save_files().join() === "a,b", ops.op_list_save_files().join());"#);
    }

    #[test]
    fn save_store_on_files() {
        let game = tempfile::tempdir().unwrap();
        let saves = game.path().join(".arcane/saves");
        fs::create_dir_all(&saves).unwrap();
        fs::write(saves.join("arcane_save_binary.json"), [0xff]).unwrap();
        run(
            game.path(),
            r#"
const store = createSaveStore<{ hp: number }>({ version: 1, storage: createFileStorage() });
for (const slot of [undefined, "auto", "save_1", "Slot-2", "Jogo_é"]) {
  check(store.save({ hp: 3 }, { slot }).ok, `save ${slot}`);
  const loaded = store.load(slot);
  check(loaded.ok && loaded.state.hp === 3, `load ${slot}`);
}

const loaded = store.load("../x");
check(!loaded.ok && loaded.reason === "invalid-key", JSON.stringify(loaded));
const saved = store.save({ hp: 1 }, { slot: "../x" });
check(!saved.ok && saved.reason === "invalid-key", JSON.stringify(saved));
for (const call of [() => store.has("../x"), () => store.readRaw("../x"), () => store.remove("../x")]) {
  check(thrown(call).message.includes("invalid save key"), `${call}`);
}

const binary = store.load("binary");
check(!binary.ok && binary.reason === "storage-failed", JSON.stringify(binary));
check(store.has("binary"), "an unreadable slot holds data");
const kept = store.save({ hp: 1 }, { slot: "binary" });
check(!kept.ok && kept.reason === "slot-unreadable", JSON.stringify(kept));
store.remove("binary");
check(!store.has("binary"), "removed");
"#,
        );
        assert!(saves.join("arcane_save_Jogo_é.json").is_file());
    }
}
