use std::path::{Path, PathBuf};

use super::type_check;

/// Run type checking only (no tests). Fast feedback for edit workflows.
pub fn run(path: Option<String>) -> anyhow::Result<()> {
    let root = path
        .map(PathBuf::from)
        .unwrap_or_else(|| std::env::current_dir().expect("cannot read current directory"));

    let scripts = scripts(&root);
    // Find the entry file
    let entry = if root.is_file() {
        root
    } else {
        // Try common entry points
        let candidates = ["src/visual.ts", "src/main.ts", "src/index.ts", "main.ts"];
        candidates
            .iter()
            .map(|c| root.join(c))
            .find(|p| p.exists())
            .unwrap_or_else(|| root.join("src/visual.ts"))
    };

    super::warn_about_other_version(&entry);
    type_check::check_types(&[Some(entry), scripts].into_iter().flatten().collect::<Vec<_>>())
}

/// The settings of the scripts in `tools/`, which make assets and run in Node. Only if there are scripts, and
/// the types of Node to check them with.
fn scripts(project: &Path) -> Option<PathBuf> {
    let tools = project.join("tools");
    let has_scripts = std::fs::read_dir(&tools).ok()?.flatten().any(|file| file.path().extension().is_some_and(|ext| ext == "ts"));
    let settings = Some(tools.join("tsconfig.json")).filter(|file| has_scripts && file.exists())?;
    if project.join("node_modules/@types/node").exists() {
        return Some(settings);
    }
    eprintln!("[type-check] tools/ is not checked. Its scripts need the types of Node: npm install --save-dev @types/node");
    None
}
