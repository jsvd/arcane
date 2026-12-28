//! What runs in Node: the scripts of the engine, and those of a game in `tools/`.
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use anyhow::{anyhow, bail, Context, Result};
use arcane_core::scripting::{one_script, ModuleSpecifier};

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
    pub one_script: bool,
}

pub fn web(Web { entry, out, title, icon, include, allow, debug, one_script }: Web) -> Result<()> {
    let mut args = Args(vec![entry]);
    let parts = one_script.then(tempfile::tempdir).transpose()?;
    args.value("out", Some(match &parts {
        Some(parts) => parts.path().join("web").display().to_string(),
        None => out.clone(),
    }));
    args.value("title", title);
    args.value("icon", icon);
    include.into_iter().for_each(|path| args.value("include", Some(path)));
    allow.into_iter().for_each(|feature| args.value("allow", Some(feature)));
    args.flag("debug", debug);
    let Some(parts) = parts else { return of_engine("browser/build.mjs", args) };

    args.flag("flat", true);
    let out = Path::new(&out);
    refuse_other_files(out)?;
    let output = script_of_engine("browser/build.mjs", args)?.stdout(Stdio::piped()).spawn().and_then(|node| node.wait_with_output()).context("Cannot start Node")?;
    if !output.status.success() {
        std::process::exit(output.status.code().unwrap_or(1)); // It said why
    }
    let site = parts.path().join("web");
    join_modules(&site)?;
    if out.exists() {
        std::fs::remove_dir_all(out).with_context(|| format!("Cannot replace {}", out.display()))?;
    }
    let mut bytes = 0;
    let files = files_in(&site)?;
    for path in &files {
        let to = out.join(path);
        std::fs::create_dir_all(to.parent().context("a file is in a folder")?)?;
        bytes += std::fs::copy(site.join(path), &to).with_context(|| format!("Cannot write {}", to.display()))?;
    }
    println!("{}: {} files, {} KB", out.display(), files.len(), (bytes + 512) / 1024);
    // What a browser cannot show, which the script says after its own line about files
    String::from_utf8_lossy(&output.stdout).lines().skip(1).for_each(|line| println!("{line}"));
    Ok(())
}

/// Only what a build with one script writes may be replaced.
fn refuse_other_files(out: &Path) -> Result<()> {
    let ours = |name: &str| matches!(name, "index.html" | "main.js" | "manifest.json" | "files")
        || name.starts_with("icon-") && name.ends_with(".png") || name.starts_with("build-");
    if let Some(other) = out.is_dir().then(|| std::fs::read_dir(out)).transpose()?.into_iter().flatten().flatten()
        .map(|entry| entry.file_name().to_string_lossy().into_owned()).find(|name| !ours(name)) {
        bail!("{} has other files, such as {other}. Choose an empty folder", out.display());
    }
    Ok(())
}

/// Every file below a folder, relative to it, with slashes.
fn files_in(folder: &Path) -> Result<Vec<String>> {
    let (mut files, mut open) = (Vec::new(), vec![String::new()]);
    while let Some(place) = open.pop() {
        for entry in std::fs::read_dir(folder.join(&place))? {
            let entry = entry?;
            let path = format!("{place}{}", entry.file_name().to_string_lossy());
            if entry.file_type()?.is_dir() { open.push(format!("{path}/")) } else { files.push(path) }
        }
    }
    files.sort();
    Ok(files)
}

/// Put all modules of a flat build into its main.js.
fn join_modules(site: &Path) -> Result<()> {
    let is_module = |path: &String| path.ends_with(".js") && !path.starts_with("files/");
    let modules = files_in(site)?.into_iter().filter(is_module)
        .map(|path| Ok((path.clone(), std::fs::read_to_string(site.join(&path))?))).collect::<Result<BTreeMap<_, _>>>()?;
    let script = one_script("main.js", &modules).map_err(|error| anyhow!("The modules do not fit into one script. {error}"))?;
    for path in modules.keys() {
        std::fs::remove_file(site.join(path))?;
    }
    std::fs::write(site.join("main.js"), script)?;
    let page = std::fs::read_to_string(site.join("index.html"))?;
    let page: Vec<_> = page.lines().filter(|line| !line.starts_with("<link rel=\"modulepreload\"") || line.contains("\"main.js\"")).collect();
    std::fs::write(site.join("index.html"), page.join("\n") + "\n")?;
    Ok(())
}

pub fn frames(folder: String, out: String, scale: Option<String>, check: bool) -> Result<()> {
    let mut args = Args(vec![folder]);
    args.value("out", Some(out));
    args.value("scale", scale);
    args.flag("check", check);
    of_engine("assets/frames.mjs", args)
}

pub fn cut(settings: String, out: Option<String>, look: Option<String>, check: bool) -> Result<()> {
    let mut args = Args(vec![settings]);
    args.value("out", out);
    args.value("look", look);
    args.flag("check", check);
    of_engine("assets/cut.mjs", args)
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
            become_program(with_node(&runtime()?, Path::new(&script), args)?)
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

fn of_engine(script: &str, args: Args) -> Result<()> {
    become_program(script_of_engine(script, args)?)
}

fn script_of_engine(script: &str, Args(args): Args) -> Result<Command> {
    let runtime = runtime()?;
    let path = runtime.join(script);
    if !path.is_file() {
        bail!("The engine has no script {script}");
    }
    with_node(&runtime, &path, args)
}

fn with_node(runtime: &Path, script: &Path, args: Vec<String>) -> Result<Command> {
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
    Ok(node)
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
    use super::*;

    #[test]
    fn an_old_node_or_none_is_named() {
        let said = |answer: Option<&str>| check_answer(answer.map(|text| text.as_bytes().to_vec())).map_err(|error| error.to_string());
        assert_eq!(said(Some("v24.1.0\n")), Ok(()));
        assert_eq!(said(Some("v26.0.0\n")), Ok(()));
        assert!(said(Some("v22.9.0\n")).unwrap_err().contains("and there is v22.9.0"));
        assert!(said(None).unwrap_err().contains("there is no `node` here"));
    }

    #[test]
    fn a_build_with_one_script_replaces_only_a_build() {
        let folder = tempfile::tempdir().unwrap();
        let refused = || refuse_other_files(folder.path()).map_err(|error| error.to_string());
        refuse_other_files(&folder.path().join("not-there-yet")).unwrap();
        for name in ["index.html", "main.js", "manifest.json", "icon-192.png"] {
            std::fs::write(folder.path().join(name), "").unwrap();
        }
        std::fs::create_dir(folder.path().join("files")).unwrap();
        refused().unwrap();
        std::fs::write(folder.path().join("thesis.txt"), "").unwrap();
        assert!(refused().unwrap_err().ends_with("has other files, such as thesis.txt. Choose an empty folder"));
    }

    #[test]
    fn the_modules_of_a_build_become_one_script() {
        let site = tempfile::tempdir().unwrap();
        let write = |path: &str, text: &str| {
            std::fs::create_dir_all(site.path().join(path).parent().unwrap()).unwrap();
            std::fs::write(site.path().join(path), text).unwrap();
        };
        write("game/a.js", "export const a = 1;");
        write("main.js", "import { a } from './game/a.js'; a;");
        write("files/data.js", "of the game");
        write("index.html", "<link rel=\"modulepreload\" href=\"game/a.js\">\n<link rel=\"modulepreload\" href=\"main.js\">\n<p>");
        join_modules(site.path()).unwrap();
        assert_eq!(files_in(site.path()).unwrap(), ["files/data.js", "index.html", "main.js"]);
        assert_eq!(std::fs::read_to_string(site.path().join("index.html")).unwrap(), "<link rel=\"modulepreload\" href=\"main.js\">\n<p>\n");
        assert!(std::fs::read_to_string(site.path().join("main.js")).unwrap().contains("// game/a.js"));
    }
}
