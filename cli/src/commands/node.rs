//! What runs in Node: the scripts of the engine, and those of a game in `tools/`.
use std::path::{Path, PathBuf};
use std::process::Command;

use anyhow::{bail, Context, Result};
use arcane_core::scripting::ModuleSpecifier;

/// The first one that runs TypeScript as it is, without a build.
const NODE: u32 = 24;

/// `arcane web`
pub struct Web {
    pub entry: String,
    pub out: String,
    pub title: Option<String>,
    pub icon: Option<String>,
    pub include: Vec<String>,
    pub allow: Vec<String>,
    pub debug: bool,
}

pub fn web(Web { entry, out, title, icon, include, allow, debug }: Web) -> Result<()> {
    let mut args = Args(vec![entry]);
    args.value("out", Some(out));
    args.value("title", title);
    args.value("icon", icon);
    include.into_iter().for_each(|path| args.value("include", Some(path)));
    allow.into_iter().for_each(|feature| args.value("allow", Some(feature)));
    args.flag("debug", debug);
    of_engine("browser/build.mjs", args)
}

pub fn frames(folder: String, out: String, scale: Option<String>, check: bool) -> Result<()> {
    let mut args = Args(vec![folder]);
    args.value("out", Some(out));
    args.value("scale", scale);
    args.flag("check", check);
    of_engine("assets/frames.mjs", args)
}

pub fn assets(paths: Vec<String>, check: bool, page: Option<String>, generate: Option<String>, adapter: Option<String>) -> Result<()> {
    let mut args = Args(paths);
    args.flag("check", check);
    args.value("page", page);
    args.value("generate", generate);
    args.value("adapter", adapter);
    of_engine("assets/build.mjs", args)
}

pub fn gallery(folder: Option<String>, play: Option<String>, out: Option<String>, one_file: bool, check: bool) -> Result<()> {
    let mut args = Args(folder.into_iter().collect());
    args.value("play", play);
    args.value("out", out);
    args.flag("one-file", one_file);
    args.flag("check", check);
    of_engine("assets/gallery.mjs", args)
}

/// `arcane run`: `script` is a file, or a script of the engine as an import would name it.
pub fn run(script: String, args: Vec<String>) -> Result<()> {
    match script.strip_prefix("@arcane/runtime/") {
        Some(own) => of_engine(own, Args(args)),
        None => {
            // Node has options in place of a script, such as --test
            if !script.starts_with('-') && !Path::new(&script).is_file() {
                bail!("There is no script {script}");
            }
            start(&runtime()?, Path::new(&script), args)
        }
    }
}

struct Args(Vec<String>);

impl Args {
    fn value(&mut self, name: &str, value: Option<String>) {
        // In one word, so that a value may begin with a dash
        self.0.extend(value.map(|value| format!("--{name}={value}")));
    }

    fn flag(&mut self, name: &str, on: bool) {
        self.0.extend(on.then(|| format!("--{name}")));
    }
}

/// The engine of the game in the current folder.
fn runtime() -> Result<PathBuf> {
    let folder = std::env::current_dir()?;
    super::warn_about_other_version(&folder);
    super::runtime_for(&folder)
}

fn of_engine(script: &str, Args(args): Args) -> Result<()> {
    let runtime = runtime()?;
    let path = runtime.join(script);
    if !path.is_file() {
        bail!("The engine has no script {script}");
    }
    start(&runtime, &path, args)
}

fn start(runtime: &Path, script: &Path, args: Vec<String>) -> Result<()> {
    check()?;
    let mut node = Command::new("node");
    node.arg("--no-warnings").arg(script).args(args);
    // Tells Node where @arcane/runtime is. Not as an argument, because a script may start others
    let hooks = runtime.join("node.mjs");
    if hooks.exists() {
        let hooks = ModuleSpecifier::from_file_path(&hooks).ok().context("The engine has no full path")?;
        let own = std::env::var("NODE_OPTIONS").unwrap_or_default();
        node.env("NODE_OPTIONS", format!("{own} --import={hooks}").trim_start());
    }
    become_program(node)
}

/// Go on as another program, which Ctrl+C then reaches itself, and which says how it ended.
#[cfg(unix)]
pub(super) fn become_program(mut program: Command) -> Result<()> {
    use std::os::unix::process::CommandExt;
    Err(program.exec()).context("Cannot start Node")
}
#[cfg(not(unix))]
pub(super) fn become_program(mut program: Command) -> Result<()> {
    let status = program.status().context("Cannot start Node")?;
    std::process::exit(status.code().unwrap_or(1));
}

/// Refuse to go on without a Node that is new enough.
pub(super) fn check() -> Result<()> {
    check_answer(Command::new("node").arg("--version").output().ok().map(|output| output.stdout))
}

/// `answer`: what `node --version` prints, or nothing without a Node.
fn check_answer(answer: Option<Vec<u8>>) -> Result<()> {
    let version = answer.map(|answer| String::from_utf8_lossy(&answer).trim().to_string());
    let major = version.as_ref().and_then(|version| version.strip_prefix('v')?.split('.').next()?.parse::<u32>().ok());
    match (major, version) {
        (Some(major), _) if major >= NODE => Ok(()),
        (_, Some(version)) if !version.is_empty() => bail!("This needs Node {NODE} or newer, and there is {version}. See https://nodejs.org"),
        _ => bail!("This needs Node {NODE} or newer, and there is no `node` here. See https://nodejs.org"),
    }
}

#[cfg(test)]
mod tests {
    use super::check_answer;

    #[test]
    fn an_old_node_or_none_is_named() {
        let said = |answer: Option<&str>| check_answer(answer.map(|text| text.as_bytes().to_vec())).map_err(|error| error.to_string());
        assert_eq!(said(Some("v24.1.0\n")), Ok(()));
        assert_eq!(said(Some("v26.0.0\n")), Ok(()));
        assert!(said(Some("v22.9.0\n")).unwrap_err().contains("and there is v22.9.0"));
        assert!(said(None).unwrap_err().contains("there is no `node` here"));
    }
}
