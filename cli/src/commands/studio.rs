//! `arcane studio`: the shared page of RFC 3, which is on trial. The page is in scripts/studio and runs in Node, so this only
//! finds it, or takes the copy of this program.
use std::path::Path;
use std::process::Command;

use anyhow::{bail, Result};

use super::new::find_repository;
use super::{engine, node};

pub fn run(port: Option<u16>) -> Result<()> {
    node::check()?;
    let root = match find_repository() {
        Some(root) => root,
        None => {
            if !Path::new("src/visual.ts").exists() {
                bail!("There is no src/visual.ts here. Start this in the folder of a game, as `arcane new <name> --structured` makes it");
            }
            engine::get()?.root
        }
    };
    let mut page = Command::new("node");
    page.arg("--no-warnings").arg(root.join("scripts/studio/serve.mjs"));
    if let Some(port) = port {
        page.args(["--port", &port.to_string()]);
    }
    node::become_program(page)
}
