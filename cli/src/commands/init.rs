use anyhow::{bail, Context, Result};
use std::fs;
use std::path::{Path, PathBuf};

use super::new;

/// Initialize an Arcane project in the current directory.
pub fn run(structured: bool) -> Result<()> {
    let current_dir = std::env::current_dir()?;
    let project_name = current_dir
        .file_name()
        .and_then(|n| n.to_str())
        .context("Cannot determine current directory name")?;

    println!("Initializing Arcane project \"{}\"...", project_name);
    let kept = init(&current_dir, project_name, structured)?;

    println!("\n✓ Created Arcane project \"{}\"", project_name);
    if !kept.is_empty() {
        println!("\nThese files were there and did not change:");
        for path in kept {
            println!("  {}", path.display());
        }
        println!("Compare them with those of `arcane new`. AGENTS.md and CLAUDE.md there tell an agent how to work.");
    }
    println!("\nNext steps:");
    println!("  arcane dev              # Run with hot-reload (defaults to src/visual.ts)");
    println!("  arcane test             # Run tests");
    println!("  arcane check            # Type-check your project");
    println!();
    println!("MCP auto-configured for Claude Code, Cursor, and VS Code.");
    println!("AI tools will discover your game engine automatically.");
    println!();
    println!("Read AGENTS.md for LLM development guide.");
    println!("`arcane docs` lists the guides, and `arcane api` the functions.");

    Ok(())
}

/// Add a new project to a folder. Returns the files that were there already, which stay as they are.
fn init(dir: &Path, project_name: &str, structured: bool) -> Result<Vec<PathBuf>> {
    if dir.join("package.json").exists() {
        bail!(
            "Directory already contains package.json. Remove it first or use `arcane new` to create a fresh project."
        );
    }

    if dir.join("src").exists() {
        bail!(
            "Directory already contains src/. Remove it first or use `arcane new` to create a fresh project."
        );
    }

    // In the same folder, so that its files can be moved
    let project = dir.join(".arcane-init");
    let mut kept = Vec::new();
    let added = new::create(&project, project_name, structured).and_then(|()| add_missing(&project, dir, dir, &mut kept));
    fs::remove_dir_all(&project)?;
    added?;
    kept.sort();
    Ok(kept)
}

/// Move everything that is not there yet.
fn add_missing(from: &Path, to: &Path, root: &Path, kept: &mut Vec<PathBuf>) -> Result<()> {
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let (path, target) = (entry.path(), to.join(entry.file_name()));
        if fs::symlink_metadata(&target).is_err() {
            fs::rename(&path, &target).with_context(|| format!("Failed to write {}", target.display()))?;
        } else if path.is_dir() && target.is_dir() {
            add_missing(&path, &target, root, kept)?;
        } else {
            kept.push(target.strip_prefix(root)?.to_path_buf());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use super::*;

    #[test]
    fn files_that_are_there_stay_as_they_are() {
        let folder = tempfile::tempdir().unwrap();
        let read = |path: &str| fs::read_to_string(folder.path().join(path)).unwrap();
        let own = [".gitignore", "CLAUDE.md", "README.md", "tools/tsconfig.json"];
        fs::create_dir(folder.path().join("docs")).unwrap();
        fs::create_dir(folder.path().join("tools")).unwrap();
        for path in own.iter().chain(&["docs/my-notes.md"]) {
            fs::write(folder.path().join(path), "mine").unwrap();
        }
        let kept = init(folder.path(), "moss", false).unwrap();
        assert_eq!(kept, own.map(PathBuf::from));
        assert_eq!(own.map(read), ["mine"; 4]);
        assert_eq!(read("docs/my-notes.md"), "mine");
        // The rest of the project is there
        assert!(read("package.json").contains("moss"));
        for path in ["AGENTS.md", ".mcp.json", "src/visual.ts", ".claude/settings.json"] {
            assert!(!read(path).is_empty(), "{path}");
        }
        assert!(!folder.path().join(".arcane-init").exists());
    }

    #[test]
    fn an_empty_folder_gets_the_same_project_as_a_new_one() {
        let (new, empty) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        new::create(new.path(), "moss", true).unwrap();
        assert_eq!(init(empty.path(), "moss", true).unwrap(), Vec::<PathBuf>::new());
        assert_eq!(files(empty.path()), files(new.path()));
        assert!(files(empty.path()).len() > 15);
    }

    /// Every file with its content, by its path in the folder.
    fn files(dir: &Path) -> BTreeMap<PathBuf, Vec<u8>> {
        let mut found = BTreeMap::new();
        for entry in fs::read_dir(dir).unwrap() {
            let (path, name) = entry.map(|entry| (entry.path(), PathBuf::from(entry.file_name()))).unwrap();
            if path.is_dir() {
                found.extend(files(&path).into_iter().map(|(inside, content)| (name.join(inside), content)));
            } else {
                found.insert(name, fs::read(&path).unwrap());
            }
        }
        found
    }
}
