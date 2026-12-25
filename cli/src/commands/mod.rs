pub mod ask;
pub mod call;
pub mod test;
pub mod dev;
mod reload;
pub mod describe;
pub mod inspect;
pub mod type_check;
pub mod check;
pub mod new;
pub mod init;
pub mod mcp_bridge;
pub mod catalog;
pub mod screenshot;
use std::path::{Path, PathBuf};
use std::sync::Once;

use anyhow::{Context, Result};
use arcane_core::scripting::{ArcaneRuntime, ImportMap};

/// Type-check an entry file and run it without a window, for commands that then look at the game.
pub fn load_headless(entry: &str) -> Result<ArcaneRuntime> {
    load(entry, ArcaneRuntime::new_with_import_map)
}

/// The same in a runtime of another kind. `create` gets the folder of the entry file too.
pub fn load(entry: &str, create: impl FnOnce(ImportMap, PathBuf) -> ArcaneRuntime) -> Result<ArcaneRuntime> {
    let entry_path =
        std::fs::canonicalize(entry).with_context(|| format!("Cannot find entry file: {entry}"))?;
    if !type_check::should_skip_type_check() {
        type_check::check_types(&[&entry_path])?;
    }
    let working_dir = std::env::current_dir().unwrap_or_else(|_| Path::new(".").to_path_buf());
    let base_dir = entry_path.parent().unwrap_or(Path::new(".")).to_path_buf();
    let mut runtime = create(create_import_map(&working_dir), base_dir);
    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()?
        .block_on(runtime.execute_file(&entry_path))?;
    Ok(runtime)
}

/// The `runtime/` of a project: the nearest one above a folder or file.
fn find_runtime(start: &Path) -> Option<PathBuf> {
    start.ancestors().map(|folder| folder.join("runtime")).find(|runtime| runtime.join("state").exists())
}

/// Say so, once, if a project holds the engine files of another version than this program.
pub fn warn_about_other_version(start: &Path) {
    static WARNING: Once = Once::new();
    let start = std::path::absolute(start).unwrap_or_else(|_| start.to_path_buf());
    if let Some(warning) = find_runtime(&start).and_then(|runtime| other_version(&runtime)) {
        WARNING.call_once(|| eprintln!("[arcane] {warning}"));
    }
}

fn other_version(runtime: &Path) -> Option<String> {
    let ours = env!("CARGO_PKG_VERSION");
    // 0.26.1 did not have this file
    let file = std::fs::read_to_string(runtime.join("testing/version.ts")).unwrap_or_default();
    let theirs = file.split('"').nth(1).unwrap_or("0.26.1 or older");
    (theirs != ours).then(|| format!(
        "This is arcane {ours}, but {} is from version {theirs}. Both have to be the same. \
         See https://github.com/jsvd/arcane/blob/main/docs/upgrading.md",
        runtime.display()
    ))
}

/// Create an import map for resolving @arcane/runtime imports to the actual runtime files.
/// Used by dev, test, describe, and inspect commands.
pub fn create_import_map(base_dir: &Path) -> ImportMap {
    let mut import_map = ImportMap::new();
    warn_about_other_version(base_dir);

    if let Some(runtime_path) = find_runtime(base_dir) {
        // Convert to absolute path and then to file URL
        let runtime_abs = runtime_path.canonicalize().unwrap_or(runtime_path);
        let runtime_url = format!("file://{}/", runtime_abs.display());

        let subpaths = [
            "state",
            "sim",
            "rendering",
            "ui",
            "physics",
            "spatial",
            "pathfinding",
            "rig",
            "agent",
            "testing",
            "tweening",
            "particles",
            "scenes",
            "persistence",
            "procgen",
            "input",
            "game",
            "host",
        ];

        // Register mappings for arcane, @arcane/runtime, and @arcane-engine/runtime
        for prefix in ["arcane", "@arcane/runtime", "@arcane-engine/runtime"] {
            import_map.add(format!("{}/", prefix), runtime_url.clone());
            import_map.add(
                prefix.to_string(),
                format!("{}index.ts", runtime_url),
            );
            for subpath in &subpaths {
                import_map.add(
                    format!("{}/{}", prefix, subpath),
                    format!("{}{}/index.ts", runtime_url, subpath),
                );
            }
        }
    }

    import_map
}

#[cfg(test)]
mod tests {
    use super::other_version;

    #[test]
    fn a_runtime_of_another_version_is_named() {
        let runtime = std::env::temp_dir().join(format!("arcane-version-{}", std::process::id()));
        std::fs::create_dir_all(runtime.join("testing")).unwrap();
        assert!(other_version(&runtime).unwrap().contains("is from version 0.26.1 or older."));

        let mut with = |version: &str| {
            let text = format!("/** The version. */\nexport const ENGINE_VERSION = \"{version}\";\n");
            std::fs::write(runtime.join("testing/version.ts"), text).unwrap();
            other_version(&runtime)
        };
        assert!(with("0.1.0").unwrap().contains("is from version 0.1.0."));
        assert_eq!(with(env!("CARGO_PKG_VERSION")), None);
        std::fs::remove_dir_all(&runtime).unwrap();
    }
}
