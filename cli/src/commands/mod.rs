pub mod api;
pub mod ask;
pub mod build;
pub mod call;
pub mod test;
pub mod dev;
pub mod docs;
mod engine;
pub mod node;
mod reload;
mod stage;
pub mod start;
pub mod describe;
pub mod inspect;
pub mod type_check;
pub mod check;
pub mod new;
pub mod init;
pub mod mcp_bridge;
mod package;
pub mod play;
pub mod catalog;
pub mod screenshot;
pub mod studio;
pub mod upgrade;
mod trouble;
use std::path::{Path, PathBuf};
use std::sync::Once;

use anyhow::{Context, Result};
use arcane_core::scripting::{ArcaneRuntime, ImportMap, ModuleSpecifier};

/// The full path of an entry file.
pub fn entry_path(entry: &str) -> Result<PathBuf> {
    let path = std::fs::canonicalize(entry).with_context(|| format!("Cannot find entry file: {entry}"))?;
    Ok(without_prefix(path))
}

/// On Windows a canonical path starts with `\\?\`. Programs such as cmd.exe, and tsc with it, refuse a folder like that.
fn without_prefix(path: PathBuf) -> PathBuf {
    match path.to_str().and_then(|path| path.strip_prefix(r"\\?\")) {
        Some(plain) if !plain.starts_with("UNC") => plain.into(),
        _ => path,
    }
}

/// Type-check an entry file and run it without a window, for commands that then look at the game.
pub fn load_headless(entry: &str, options: &start::StartOptions) -> Result<ArcaneRuntime> {
    load(entry, options, ArcaneRuntime::new_with_import_map)
}

/// The same without the type check.
pub fn run_headless(entry: &str) -> Result<ArcaneRuntime> {
    run(&entry_path(entry)?, &[], ArcaneRuntime::new_with_import_map)
}

/// The same as [`load_headless`] in a runtime of another kind. `create` gets the folder of the entry file too.
pub fn load(
    entry: &str, options: &start::StartOptions, create: impl FnOnce(ImportMap, PathBuf) -> ArcaneRuntime,
) -> Result<ArcaneRuntime> {
    let entry_path = entry_path(entry)?;
    if !type_check::should_skip_type_check() {
        type_check::check_types(&[&entry_path])?;
    }
    run(&entry_path, options, create)
}

fn run(
    entry_path: &Path, options: &start::StartOptions, create: impl FnOnce(ImportMap, PathBuf) -> ArcaneRuntime,
) -> Result<ArcaneRuntime> {
    let working_dir = std::env::current_dir().unwrap_or_else(|_| Path::new(".").to_path_buf());
    let base_dir = entry_path.parent().unwrap_or(Path::new(".")).to_path_buf();
    let mut runtime = create(create_import_map(&working_dir)?, base_dir);
    start::give(&mut runtime, options)?;
    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()?
        .block_on(runtime.execute_file(entry_path))?;
    start::check(&mut runtime, options)?;
    Ok(runtime)
}

/// The `runtime/` that a project has itself: the nearest one above a folder or file. Projects of 0.28 and before have one.
/// A project that names its version has none, and may lie in the folder of one that does.
fn own_runtime(start: &Path) -> Option<PathBuf> {
    for folder in start.ancestors() {
        let runtime = folder.join("runtime");
        if runtime.join("state").exists() {
            return Some(runtime);
        }
        if named_version(folder).is_some() {
            return None;
        }
    }
    None
}

/// `engines.arcane` in the package.json of a folder.
fn named_version(folder: &Path) -> Option<String> {
    let package: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(folder.join("package.json")).ok()?).ok()?;
    package["engines"]["arcane"].as_str().map(String::from)
}

/// The engine that a project uses: its own, or that of this program.
fn runtime_for(start: &Path) -> Result<PathBuf> {
    match own_runtime(start) {
        Some(runtime) => Ok(runtime),
        None => Ok(engine::get()?.runtime),
    }
}

/// Say so, once, if a project is for another version than this program.
pub fn warn_about_other_version(start: &Path) {
    static WARNING: Once = Once::new();
    let start = std::path::absolute(start).unwrap_or_else(|_| start.to_path_buf());
    if let Some(warning) = version_problem(&start) {
        WARNING.call_once(|| eprintln!("[arcane] {warning}"));
    }
}

fn version_problem(start: &Path) -> Option<String> {
    match own_runtime(start) {
        Some(runtime) => other_version(&runtime),
        None => other_version_named(start),
    }
}

fn other_version(runtime: &Path) -> Option<String> {
    let ours = env!("CARGO_PKG_VERSION");
    let theirs = version_of(runtime);
    let way = if is_newer(&theirs, ours) { "`cargo install arcane-engine --locked` gets the newest arcane" } else { "`arcane upgrade` moves the game to this one" };
    (theirs != ours).then(|| format!(
        "This is arcane {ours}, but {} is from version {theirs}. {way}. \
         See https://github.com/jsvd/arcane/blob/main/docs/upgrading.md",
        runtime.display()
    ))
}

/// The version of the engine in a `runtime/`.
fn version_of(runtime: &Path) -> String {
    // 0.26.1 did not have this file
    let file = std::fs::read_to_string(runtime.join("testing/version.ts")).unwrap_or_default();
    file.split('"').nth(1).unwrap_or("0.26.1 or older").to_string()
}

/// A project without a `runtime/` names its version in `engines.arcane` of package.json.
fn other_version_named(start: &Path) -> Option<String> {
    let ours = env!("CARGO_PKG_VERSION");
    let (file, theirs) = start.ancestors().find_map(|folder| Some((folder.join("package.json"), named_version(folder)?)))?;
    let way = if is_newer(&theirs, ours) { String::new() } else { format!("`arcane upgrade` moves the game to {ours}, and ") };
    (theirs != ours).then(|| format!(
        "This is arcane {ours}, but {} names version {theirs}. {way}\
         `cargo install arcane-engine --locked --version {theirs}` gets the other arcane. \
         See https://github.com/jsvd/arcane/blob/main/docs/upgrading.md",
        file.display()
    ))
}

/// Whether version `a`, such as 0.28.0, came after `b`.
fn is_newer(a: &str, b: &str) -> bool {
    let numbers = |version: &str| version.split(['.', '-', '+']).map_while(|part| part.parse::<u64>().ok()).collect::<Vec<_>>();
    numbers(a) > numbers(b)
}

/// Create an import map for resolving @arcane/runtime imports to the actual runtime files.
/// Used by dev, test, describe, and inspect commands.
pub fn create_import_map(base_dir: &Path) -> Result<ImportMap> {
    warn_about_other_version(base_dir);
    let base_dir = std::path::absolute(base_dir)?;
    let mut map = map_imports_to(&runtime_for(&base_dir)?);
    if own_runtime(&base_dir).is_none() {
        // Modules are loaded from their real paths, and places in the game are named from this folder
        let project = base_dir.ancestors().find(|folder| folder.join("package.json").is_file());
        let project = project.and_then(|project| project.canonicalize().ok());
        map.project = project.and_then(|project| ModuleSpecifier::from_directory_path(project).ok()).map(String::from);
    }
    Ok(map)
}

/// The same for a runtime/ that is known.
fn map_imports_to(runtime: &Path) -> ImportMap {
    let mut import_map = ImportMap::new();
    let runtime_abs = runtime.canonicalize().unwrap_or_else(|_| runtime.to_path_buf());
    // Not by hand: a folder can hold characters that mean something in a URL, and Windows has other paths
    let Ok(runtime_url) = ModuleSpecifier::from_directory_path(&runtime_abs).map(String::from) else {
        return import_map; // A relative path has no URL
    };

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
        "net",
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
    import_map
}

#[cfg(test)]
mod tests {
    use super::{create_import_map, other_version, version_problem, without_prefix};

    #[test]
    fn a_runtime_of_another_version_is_named() {
        let runtime = std::env::temp_dir().join(format!("arcane-version-{}", std::process::id()));
        std::fs::create_dir_all(runtime.join("testing")).unwrap();
        assert!(other_version(&runtime).unwrap().contains("is from version 0.26.1 or older."));

        let with = |version: &str| {
            let text = format!("/** The version. */\nexport const ENGINE_VERSION = \"{version}\";\n");
            std::fs::write(runtime.join("testing/version.ts"), text).unwrap();
            other_version(&runtime)
        };
        assert!(with("0.1.0").unwrap().contains("is from version 0.1.0."));
        assert_eq!(with(env!("CARGO_PKG_VERSION")), None);
        std::fs::remove_dir_all(&runtime).unwrap();
    }

    #[test]
    fn a_game_of_a_newer_version_is_not_told_to_go_back() {
        let folder = tempfile::tempdir().unwrap();
        std::fs::create_dir(folder.path().join("testing")).unwrap();
        let of = |version: &str| {
            std::fs::write(folder.path().join("testing/version.ts"), format!("export const ENGINE_VERSION = \"{version}\";")).unwrap();
            other_version(folder.path()).unwrap()
        };
        assert!(of("0.28.0").contains("`arcane upgrade` moves"), "{}", of("0.28.0"));
        assert!(of("99.0.0").contains("cargo install") && !of("99.0.0").contains("arcane upgrade"), "{}", of("99.0.0"));
    }

    #[test]
    fn a_project_without_a_runtime_names_its_version_itself() {
        let folder = tempfile::tempdir().unwrap();
        let with = |package: &str| {
            std::fs::write(folder.path().join("package.json"), package).unwrap();
            version_problem(&folder.path().join("src"))
        };
        let problem = with(r#"{ "engines": { "node": ">=24", "arcane": "0.1.0" } }"#).unwrap();
        assert!(problem.contains("names version 0.1.0") && problem.contains("arcane upgrade"), "{problem}");
        assert_eq!(with(&format!(r#"{{ "engines": {{ "arcane": "{}" }} }}"#, env!("CARGO_PKG_VERSION"))), None);
        assert_eq!(with("{}"), None);
    }

    #[test]
    fn a_path_has_the_form_that_other_programs_know() {
        for (path, plain) in [
            (r"\\?\C:\Users\ana\game.ts", r"C:\Users\ana\game.ts"),
            (r"\\?\UNC\server\share\game.ts", r"\\?\UNC\server\share\game.ts"),
            ("/home/ana/game.ts", "/home/ana/game.ts"),
        ] {
            assert_eq!(without_prefix(path.into()).to_str().unwrap(), plain);
        }
    }

    #[test]
    fn a_project_runs_in_a_folder_of_any_name() {
        let folder = tempfile::tempdir().unwrap();
        let project = folder.path().join("50% of my #1 game");
        let state = project.join("runtime/state");
        std::fs::create_dir_all(&state).unwrap();
        std::fs::write(state.join("index.ts"), "export const answer: number = 42;").unwrap();
        let test = project.join("a.test.ts");
        std::fs::write(&test, r#"import { answer } from "@arcane/runtime/state";
import { answer as same } from "@arcane/runtime/state/index.ts";
(globalThis as any).__runTests = () => (globalThis as any).__reportTest("s", "t", answer + same === 84);"#).unwrap();
        let summary = arcane_core::scripting::run_test_file_with_import_map(&test, create_import_map(&project).unwrap()).unwrap();
        assert_eq!(summary.passed, 1);
    }
}
