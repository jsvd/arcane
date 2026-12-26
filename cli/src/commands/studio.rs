//! `arcane studio`: the shared page of RFC 3, which is on trial. The page is in scripts/studio and runs in Node, so this only
//! finds it, or writes the copy in this program to a folder that git ignores.
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use anyhow::{bail, Context, Result};
use include_dir::{include_dir, Dir};

use super::new::{copy_embedded_raw, find_repository, RUNTIME_DIR};

static STUDIO_DIR: Dir<'static> = include_dir!("$OUT_DIR/studio");
/// Changes with every file of the page and of the engine.
const STAMP: &str = include_str!(concat!(env!("OUT_DIR"), "/template_stamp.txt"));
/// The first one that runs the page as it is, without a build.
const NODE: u32 = 24;

pub fn run(port: Option<u16>) -> Result<()> {
    check_node(Command::new("node").arg("--version").output().ok().map(|output| output.stdout))?;
    let root = match find_repository() {
        Some(root) => root,
        None => {
            if !Path::new("src/visual.ts").exists() {
                bail!("There is no src/visual.ts here. Start this in the folder of a game, as `arcane new <name> --structured` makes it");
            }
            unpack(&std::env::current_dir()?.join(".arcane/studio/engine"))?
        }
    };
    let mut page = Command::new("node");
    page.arg("--no-warnings").arg(root.join("scripts/studio/serve.mjs"));
    if let Some(port) = port {
        page.args(["--port", &port.to_string()]);
    }
    become_page(page)
}

/// Ctrl+C then reaches the page itself, which says goodbye to whoever waits.
#[cfg(unix)]
fn become_page(mut page: Command) -> Result<()> {
    use std::os::unix::process::CommandExt;
    Err(page.exec()).context("Cannot start Node")
}
#[cfg(not(unix))]
fn become_page(mut page: Command) -> Result<()> {
    let status = page.status().context("Cannot start Node")?;
    std::process::exit(status.code().unwrap_or(1));
}

/// `answer`: what `node --version` prints, or nothing without a Node.
fn check_node(answer: Option<Vec<u8>>) -> Result<()> {
    let version = answer.map(|answer| String::from_utf8_lossy(&answer).trim().to_string());
    let major = version.as_ref().and_then(|version| version.strip_prefix('v')?.split('.').next()?.parse::<u32>().ok());
    match (major, version) {
        (Some(major), _) if major >= NODE => Ok(()),
        (_, Some(version)) if !version.is_empty() => bail!("The shared page needs Node {NODE} or newer, and this is {version}. See https://nodejs.org"),
        _ => bail!("The shared page needs Node {NODE} or newer, and there is no `node` here. See https://nodejs.org"),
    }
}

/// Write the page and its engine, unless they are there. A page that runs already keeps its files.
fn unpack(folder: &Path) -> Result<PathBuf> {
    let stamp = folder.join("stamp.txt");
    if fs::read_to_string(&stamp).is_ok_and(|written| written == STAMP) {
        return Ok(folder.to_path_buf());
    }
    if folder.exists() {
        fs::remove_dir_all(folder).with_context(|| format!("Cannot replace {}", folder.display()))?;
    }
    copy_embedded_raw(&RUNTIME_DIR, &folder.join("runtime"))?;
    copy_embedded_raw(&STUDIO_DIR, &folder.join("scripts/studio"))?;
    fs::write(stamp, STAMP)?;
    Ok(folder.to_path_buf())
}

#[cfg(test)]
mod tests {
    use super::{check_node, unpack};

    #[test]
    fn an_old_node_or_none_is_named() {
        let said = |answer: Option<&str>| check_node(answer.map(|text| text.as_bytes().to_vec())).map_err(|error| error.to_string());
        assert_eq!(said(Some("v24.1.0\n")), Ok(()));
        assert_eq!(said(Some("v26.0.0\n")), Ok(()));
        assert!(said(Some("v22.9.0\n")).unwrap_err().contains("and this is v22.9.0"));
        assert!(said(None).unwrap_err().contains("there is no `node` here"));
    }

    #[test]
    fn the_page_in_this_program_is_whole_and_written_once() {
        let folder = tempfile::tempdir().unwrap();
        let engine = folder.path().join("engine");
        unpack(&engine).unwrap();
        let page = engine.join("scripts/studio");
        for file in ["serve.mjs", "page.ts", "page.css", "any-game.ts", "registered.ts"] {
            assert!(page.join(file).exists(), "{file}");
        }
        assert!(!page.join("studio.test.mjs").exists());
        assert!(engine.join("runtime/sim/index.ts").exists());

        std::fs::write(page.join("page.css"), "mine").unwrap();
        unpack(&engine).unwrap();
        assert_eq!(std::fs::read_to_string(page.join("page.css")).unwrap(), "mine");
        // Another version of this program replaces all of it
        std::fs::write(engine.join("stamp.txt"), "old").unwrap();
        unpack(&engine).unwrap();
        assert_ne!(std::fs::read_to_string(page.join("page.css")).unwrap(), "mine");
    }
}
