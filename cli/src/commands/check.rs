use std::io::Read;
use std::path::{Path, PathBuf};

use serde_json::json;

use super::{run_headless, type_check};

/// Check types, and whether the pictures and sounds of the game exist, without tests. Fast feedback for edit workflows.
pub fn run(path: Option<String>) -> anyhow::Result<()> {
    let root = path
        .map(PathBuf::from)
        .unwrap_or_else(|| std::env::current_dir().expect("cannot read current directory"));

    let scripts = scripts(&root)?;
    // Find the entry file
    let whole_project = root.is_dir();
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
    type_check::check_types(&[Some(&entry), scripts.as_ref()].into_iter().flatten().collect::<Vec<_>>())?;
    // A single file may be anything, such as a script that writes files
    if whole_project && entry.exists() {
        check_assets(&entry)?;
    }
    Ok(())
}

/// Start the game without a window, play one frame, and look for the images and sounds that it asked for by then.
/// So names that the game puts together are checked too, which no type check sees.
fn check_assets(entry: &Path) -> anyhow::Result<()> {
    let asked = run_headless(&entry.to_string_lossy()).and_then(|mut runtime| {
        // Null without the engine, or with that of another version
        let list = "JSON.stringify((globalThis.__frameCallback?.(), [...(globalThis.__arcaneFiles ?? [])]))";
        Ok(serde_json::from_str::<Vec<String>>(&runtime.eval_to_string(list)?)?)
    });
    let asked = match asked {
        Ok(asked) => asked,
        Err(error) => {
            eprintln!("[assets] Not checked, because the game does not start without a window: {error:#}");
            return Ok(());
        }
    };
    let folder = entry.parent().unwrap_or(Path::new("."));
    let missing: Vec<String> = asked.iter().filter(|path| !folder.join(path).is_file()).map(|path| describe_missing(folder, path)).collect();
    if !missing.is_empty() {
        anyhow::bail!("The game asks for files that do not exist. Paths start at {}.\n{}", folder.display(), missing.join("\n"));
    }
    refuse_other_pictures(folder, &asked)?;
    if !asked.is_empty() {
        eprintln!("[assets] ✅ Found all {} files that the game asks for until its first frame", asked.len());
    }
    Ok(())
}

/// Browsers show more formats of pictures than the native window. A game that uses one works in one of the two.
pub(super) fn refuse_other_pictures<'a>(folder: &Path, paths: impl IntoIterator<Item = &'a String>) -> anyhow::Result<()> {
    let other: Vec<String> = paths.into_iter().filter_map(|path| Some(format!("  {path} is {}", other_picture(&folder.join(path))?))).collect();
    if !other.is_empty() {
        anyhow::bail!("The native window shows PNG and WebP, and no other pictures. Save these as one of them:\n{}", other.join("\n"));
    }
    Ok(())
}

/// The format of a picture that the native window cannot show, by its first bytes. None for all other files.
fn other_picture(file: &Path) -> Option<&'static str> {
    let mut start = Vec::new();
    std::fs::File::open(file).ok()?.take(12).read_to_end(&mut start).ok()?;
    match start.as_slice() {
        [0xFF, 0xD8, 0xFF, ..] => Some("a JPEG"),
        [b'G', b'I', b'F', b'8', ..] => Some("a GIF"),
        [b'B', b'M', ..] => Some("a BMP"),
        [_, _, _, _, b'f', b't', b'y', b'p', b'a', b'v', b'i', b'f' | b's'] => Some("an AVIF"),
        _ => None,
    }
}

/// The path, and what is in its folder instead.
pub(super) fn describe_missing(folder: &Path, path: &str) -> String {
    const SHOWN: usize = 12;
    let wanted = folder.join(path);
    let there = wanted.parent().and_then(|parent| std::fs::read_dir(parent).ok());
    let Some(there) = there else { return format!("  {path} (there is no such folder)") };
    let mut names: Vec<String> = there.flatten().filter(|file| file.path().is_file()).map(|file| file.file_name().to_string_lossy().into_owned()).filter(|name| !name.starts_with('.')).collect();
    names.sort();
    let more = if names.len() > SHOWN { format!(" and {} more", names.len() - SHOWN) } else { String::new() };
    names.truncate(SHOWN);
    format!("  {path} (its folder has {}{more})", if names.is_empty() { "no files".into() } else { names.join(", ") })
}

/// A file of the project that has the scripts in `tools/`, which make assets and run in Node. Only if there are scripts.
fn scripts(project: &Path) -> anyhow::Result<Option<PathBuf>> {
    let tools = project.join("tools");
    let settings = tools.join("tsconfig.json");
    let has_scripts = std::fs::read_dir(&tools).is_ok_and(|files| files.flatten().any(|file| file.path().extension().is_some_and(|ext| ext == "ts")));
    if !has_scripts || !settings.exists() {
        return Ok(None);
    }
    if project.join("node_modules/@types/node").exists() {
        return Ok(Some(settings));
    }
    eprintln!("[type-check] tools/ is checked without the types of Node, so what comes from Node may be anything. A type that is imported from Node needs them: npm install --save-dev @types/node");
    without_node_types(project, &settings).map(Some)
}

/// The same settings, with declarations that let everything of Node be anything. A parameter that gets its type
/// from a function of Node has none then, so that is no error.
fn without_node_types(project: &Path, settings: &Path) -> anyhow::Result<PathBuf> {
    let folder = project.join(".arcane/tools");
    std::fs::create_dir_all(&folder)?;
    std::fs::write(folder.join("node.d.ts"), include_str!("node.d.ts"))?;
    // tsc takes slashes on Windows too
    let base = std::path::absolute(settings)?.display().to_string().replace('\\', "/");
    let file = folder.join("tsconfig.json");
    let own = json!({ "extends": base, "compilerOptions": { "types": [], "noImplicitAny": false }, "files": ["node.d.ts"] });
    std::fs::write(&file, own.to_string())?;
    Ok(file)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_the_pictures_that_only_a_browser_shows() {
        let folder = tempfile::tempdir().unwrap();
        let files: [(&str, &[u8]); 7] = [
            ("photo.png", b"\xFF\xD8\xFF\xE0\0\x10JFIF\0\x01"), // The name says nothing
            ("wave.gif", b"GIF89a\x01\0\x01\0\0\0"),
            ("new.avif", b"\0\0\0\x20ftypavif"),
            ("hero.png", b"\x89PNG\r\n\x1a\n\0\0\0\x0d"),
            ("hero.webp", b"RIFF\x6c\0\0\0WEBP"),
            ("step.wav", b"RIFF\x24\0\0\0WAVE"),
            ("empty.txt", b""),
        ];
        for (name, bytes) in files {
            std::fs::write(folder.path().join(name), bytes).unwrap();
        }
        let names = files.map(|(name, _)| name.to_string());
        let error = refuse_other_pictures(folder.path(), &names).unwrap_err().to_string();
        let listed: Vec<_> = error.lines().skip(1).collect();
        assert_eq!(listed, ["  photo.png is a JPEG", "  wave.gif is a GIF", "  new.avif is an AVIF"]);
        refuse_other_pictures(folder.path(), &names[3..]).unwrap();
    }
}
