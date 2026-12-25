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

/// Create an import map for resolving @arcane/runtime imports to the actual runtime files.
/// Used by dev, test, describe, and inspect commands.
pub fn create_import_map(base_dir: &Path) -> ImportMap {
    let mut import_map = ImportMap::new();

    // Find the arcane runtime directory by walking up from entry file dir
    let mut search_dir = base_dir.to_path_buf();
    let runtime_dir = loop {
        // Check for runtime/ with state/ subdir
        let candidate = search_dir.join("runtime");
        if candidate.exists() && candidate.join("state").exists() {
            break Some(candidate);
        }

        // Try going up one level
        if let Some(parent) = search_dir.parent() {
            search_dir = parent.to_path_buf();
        } else {
            break None;
        }
    };

    if let Some(runtime_path) = runtime_dir {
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
