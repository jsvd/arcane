use anyhow::{Context, Result};
use include_dir::{include_dir, Dir};
use std::fs;
use std::path::{Path, PathBuf};

pub(crate) static TEMPLATE_DIR: Dir<'static> =
    include_dir!("$OUT_DIR/templates/default");

/// Files that replace the src/ of the default template with `--structured`.
static STRUCTURED_DIR: Dir<'static> = include_dir!("$OUT_DIR/templates/structured");

pub(crate) static RUNTIME_DIR: Dir<'static> = include_dir!("$OUT_DIR/runtime");

// Force recompilation when template contents change (build.rs writes this stamp)
const _TEMPLATE_STAMP: &str = include_str!(concat!(env!("OUT_DIR"), "/template_stamp.txt"));

/// Create a new Arcane project from template
pub fn run(path: &str, structured: bool) -> Result<()> {
    let project_dir = PathBuf::from(path);
    // The files get the name of the folder. The path to it is not one, and its backslashes would end up in JSON
    let name = std::path::absolute(&project_dir)?;
    let name = name.file_name().and_then(|name| name.to_str()).with_context(|| format!("'{path}' is not a name for a folder"))?;

    // Check if directory already exists
    if project_dir.exists() {
        anyhow::bail!("Directory '{path}' already exists");
    }

    println!("Creating new Arcane project: {}", name);
    create(&project_dir, name, structured)?;

    println!("✓ Created {}", project_dir.display());
    println!();
    println!("Next steps:");
    println!("  cd {}", project_dir.display());
    println!("  arcane dev");
    println!();
    println!("MCP auto-configured for Claude Code, Cursor, and VS Code.");
    println!("AI tools will discover your game engine automatically.");
    println!();
    println!("Read AGENTS.md for LLM development guide.");
    println!("`arcane docs` lists the guides, and `arcane api` the functions.");
    println!();
    println!("Happy game building! 🎮");

    Ok(())
}

/// Write all files of a new project into a folder that has none of them.
pub(crate) fn create(project_dir: &Path, name: &str, structured: bool) -> Result<()> {
    // Try filesystem first (dev-from-repo), fall back to embedded templates
    match find_template_dir() {
        Some(template_dir) => copy_template_fs(&template_dir, project_dir, name)?,
        None => copy_template_embedded(&TEMPLATE_DIR, project_dir, name)?,
    }
    if structured {
        use_structured_src(project_dir, name)?;
    }
    Ok(())
}

/// Parts of the template that stay in this program: `arcane docs` and `arcane api` print them.
const ONLY_HERE: [&str; 2] = ["docs", "types"];

/// The text of a file of the template in a project with this name.
pub(crate) fn fill_in(text: &str, project_name: &str) -> String {
    text.replace("{{PROJECT_NAME}}", project_name).replace("{{ARCANE_VERSION}}", env!("CARGO_PKG_VERSION"))
}

/// Try to find the template directory on the filesystem (for dev-from-repo).
/// Returns None when running from a standalone install.
fn find_template_dir() -> Option<PathBuf> {
    // Walk up from executable location
    if let Ok(exe) = std::env::current_exe() {
        let mut dir = exe.parent().map(|p| p.to_path_buf());
        while let Some(d) = dir {
            let candidate = d.join("templates").join("default");
            if candidate.exists() && candidate.join("package.json").exists() {
                return Some(candidate);
            }
            dir = d.parent().map(|p| p.to_path_buf());
        }
    }

    // Try CWD
    let candidate = PathBuf::from("templates").join("default");
    if candidate.exists() && candidate.join("package.json").exists() {
        return Some(candidate);
    }

    None
}

/// Replace the src/ that was just created with the structured example.
fn use_structured_src(project_dir: &Path, project_name: &str) -> Result<()> {
    fs::remove_dir_all(project_dir.join("src"))?;
    match find_template_dir() {
        Some(default) => {
            copy_template_fs(&default.with_file_name("structured"), project_dir, project_name)
        }
        None => copy_template_embedded(&STRUCTURED_DIR, project_dir, project_name),
    }
}

/// Copy template from filesystem (dev-from-repo path).
fn copy_template_fs(src: &Path, dst: &Path, project_name: &str) -> Result<()> {
    fs::create_dir_all(dst)?;

    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let src_path = entry.path();
        let file_name = entry.file_name();
        if src_path.parent().is_some_and(|parent| parent.join("package.json").exists()) && ONLY_HERE.iter().any(|name| file_name == *name) {
            continue;
        }
        let dst_path = dst.join(&file_name);

        if src_path.is_dir() {
            copy_template_fs(&src_path, &dst_path, project_name)?;
        } else {
            let content = fs::read_to_string(&src_path).with_context(|| {
                format!("Failed to read template file: {}", src_path.display())
            })?;
            let processed = fill_in(&content, project_name);
            fs::write(&dst_path, processed)?;

            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let src_metadata = fs::metadata(&src_path)?;
                let mut permissions = fs::metadata(&dst_path)?.permissions();
                permissions.set_mode(src_metadata.permissions().mode());
                fs::set_permissions(&dst_path, permissions)?;
            }
        }
    }

    Ok(())
}

/// Copy template from embedded data (standalone install path).
/// Recursively writes all files from the embedded directory, replacing {{PROJECT_NAME}}.
fn copy_template_embedded(
    dir: &Dir<'_>,
    dst: &Path,
    project_name: &str,
) -> Result<()> {
    fs::create_dir_all(dst)?;

    for file in dir.files() {
        let file_path = file.path();
        // Skip files under a stale "default/" prefix (build cache artifact)
        if file_path.starts_with("default") {
            continue;
        }
        let dst_path = dst.join(file_path);
        if let Some(parent) = dst_path.parent() {
            fs::create_dir_all(parent)?;
        }
        let content = file
            .contents_utf8()
            .with_context(|| format!("Template file not valid UTF-8: {:?}", file_path))?;
        let processed = fill_in(content, project_name);
        fs::write(&dst_path, processed)?;
    }

    for subdir in dir.dirs() {
        // Skip a stale "default" subdirectory (build cache artifact from include_dir)
        if subdir.path() == Path::new("default") || ONLY_HERE.iter().any(|name| subdir.path() == Path::new(name)) {
            continue;
        }
        copy_template_embedded(subdir, dst, project_name)?;
    }

    Ok(())
}

/// The engine's repository, if this program or the current directory is in it.
/// A game has a `runtime/` too, which may be of another version. The templates tell them apart.
pub(crate) fn find_repository() -> Option<PathBuf> {
    [std::env::current_exe(), std::env::current_dir()].into_iter().flatten().find_map(|start| repository_above(&start))
}

pub(crate) fn repository_above(start: &Path) -> Option<PathBuf> {
    start.ancestors().find(|d| d.join("runtime/state").exists() && d.join("templates/default").exists()).map(Path::to_path_buf)
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_project_in_another_folder_is_named_after_its_own() {
        let folder = tempfile::tempdir().unwrap();
        for (path, structured) in [("plain", false), ("structured", true)] {
            let project = folder.path().join("games").join(path);
            super::run(project.to_str().unwrap(), structured).unwrap();
            let package = std::fs::read_to_string(project.join("package.json")).unwrap();
            assert_eq!(serde_json::from_str::<serde_json::Value>(&package).unwrap()["name"], path);
            let mcp = std::fs::read_to_string(project.join(".mcp.json")).unwrap();
            let mcp: serde_json::Value = serde_json::from_str(&mcp).unwrap();
            assert_eq!(mcp["mcpServers"][path]["command"], "arcane");
            assert_eq!(serde_json::from_str::<serde_json::Value>(&package).unwrap()["engines"]["arcane"], env!("CARGO_PKG_VERSION"));
            // The engine and its guides stay in the program
            for folder in ["runtime", "types", "docs"] {
                assert!(!project.join(folder).exists(), "{folder}");
            }
        }
    }
}
