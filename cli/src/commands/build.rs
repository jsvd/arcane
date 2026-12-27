//! `arcane build`: a game as an app or a program that plays it, for people who have no Arcane.

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::path::{Component, Path, PathBuf};
use std::rc::Rc;

use anyhow::{bail, Context, Result};
use arcane_core::scripting::render_ops::RenderBridgeState;
use arcane_core::scripting::{transpile_for_players, ArcaneRuntime};
use serde_json::Value;

use super::package::{self, Program};
use super::play::{self, Label};

/// How long the build plays, to see what the game loads: two seconds.
const FRAMES: u32 = 120;

pub struct Options {
    pub entry: String,
    pub out: PathBuf,
    pub name: Option<String>,
    pub version: Option<String>,
    pub id: Option<String>,
    pub icon: Option<PathBuf>,
    pub fullscreen: bool,
    pub include: Vec<String>,
}

/// What goes into the build.
enum Content {
    Module,
    /// As it is.
    File,
}

pub fn run(Options { entry, out, name, version, id, icon, fullscreen, include }: Options) -> Result<()> {
    let entry = super::entry_path(&entry)?;
    let folder = entry.parent().context("The entry has no folder")?;
    if let Some(problem) = super::version_problem(folder) {
        bail!(problem);
    }
    let runtime = super::runtime_for(folder)?;
    let project = match super::own_runtime(folder) {
        Some(own) => own.parent().context("runtime/ has no folder")?.to_path_buf(),
        None => folder.ancestors().find(|folder| folder.join("package.json").exists()).unwrap_or(folder).to_path_buf(),
    };
    let project = project.as_path();
    let places = Places { project, runtime: &runtime };
    let name = name.or_else(|| in_package(folder, project, "name"))
        .unwrap_or_else(|| project.file_name().unwrap_or_default().to_string_lossy().into_owned());
    let version = version.or_else(|| in_package(folder, project, "version")).unwrap_or_else(|| "1.0.0".into());
    let icon = icon.map(|path| read_icon(&path).with_context(|| format!("--icon {}", path.display()))).transpose()?;
    let id = id.unwrap_or_else(|| package::id_of(&name));
    package::check_id(&id)?;
    let file = play::file_name(&name)?;
    let program = Program { name: &name, file: &file, version: &version, id: &id, icon: icon.as_deref() };
    check_free(&out)?;
    if !super::type_check::should_skip_type_check() {
        super::type_check::check_types(&[&entry])?;
    }

    let (modules, mut assets) = play_once(&entry)?;
    let mut contents = BTreeMap::new();
    for module in modules {
        add(&mut contents, places.of(&module)?, module, Content::Module)?;
    }
    for path in include {
        let found = files_of(folder, &path).with_context(|| format!("--include {path}: there is no such file or folder in {}", folder.display()))?;
        assets.extend(found);
    }
    let missing: Vec<&String> = assets.iter().filter(|path| !folder.join(path).is_file()).collect();
    if !missing.is_empty() {
        let list = missing.iter().map(|path| super::check::describe_missing(folder, path)).collect::<Vec<_>>().join("\n");
        bail!("The game asks for files that do not exist. Paths start at {}.\n{list}", folder.display());
    }
    super::check::refuse_other_pictures(folder, &assets)?;
    for path in &assets {
        let from = folder.join(path);
        let place = places.of(&from)?;
        if !contents.contains_key(&place) {
            add(&mut contents, place, from, Content::File)?;
        }
    }

    // Beside the target, so that a build that fails leaves the old one as it is
    let next = out.with_file_name(format!("{}.next", out.file_name().context("--out needs the name of a folder")?.to_string_lossy()));
    if next.exists() {
        std::fs::remove_dir_all(&next)?;
    }
    let game = program.resources(&next).join(play::FOLDER);
    let mut bytes = 0;
    for (path, (from, content)) in &contents {
        bytes += write(from, &game, path, content).with_context(|| format!("Cannot build {}", path.display()))?;
    }
    let entry = places.of(&entry)?.components().map(|part| part.as_os_str().to_string_lossy()).collect::<Vec<_>>().join("/");
    Label { name: name.clone(), entry, version: version.clone(), fullscreen }.write(&game)?;
    if let Some(icon) = &icon {
        std::fs::write(game.join(play::ICON), icon)?;
    }
    bytes += program.finish(&next)?;
    if out.exists() {
        std::fs::remove_dir_all(&out)?;
    }
    std::fs::rename(&next, &out)?;

    println!("{}: {} files, {:.0} MB. Start \"{}\" in it", out.display(), contents.len() + 3, bytes as f64 / 1e6, program.starts());
    println!("It is for {} on {}. A file that the game loads only later has to be named with --include", std::env::consts::OS, std::env::consts::ARCH);
    if cfg!(debug_assertions) {
        println!("This arcane is a debug build, so the game is large and slow. Build with a release of it for players");
    }
    Ok(())
}

/// A field of the nearest package.json of the project that has it.
fn in_package(folder: &Path, project: &Path, field: &str) -> Option<String> {
    folder.ancestors().take_while(|folder| folder.starts_with(project)).find_map(|folder| {
        let text = std::fs::read_to_string(folder.join("package.json")).ok()?;
        serde_json::from_str::<Value>(&text).ok()?[field].as_str().map(str::to_string)
    })
}

/// The bytes of a picture that can be an icon.
fn read_icon(path: &Path) -> Result<Vec<u8>> {
    let png = std::fs::read(path)?;
    arcane_core::platform::window::read_icon(&png)?;
    Ok(png)
}

/// An old build may be replaced. A folder with anything else may not.
fn check_free(out: &Path) -> Result<()> {
    let is_empty = || std::fs::read_dir(out).is_ok_and(|mut files| files.next().is_none());
    if out.exists() && !package::is_build(out) && !is_empty() {
        bail!("{} has other files. Choose an empty folder, or one with nothing but an old build, with --out", out.display());
    }
    Ok(())
}

/// Play the start of the game without a window, as `arcane dev` would. Returns its modules, and the files that it asked for
/// as it named them.
fn play_once(entry: &Path) -> Result<(Vec<PathBuf>, std::collections::BTreeSet<String>)> {
    let folder = entry.parent().unwrap_or(Path::new("."));
    let bridge = Rc::new(RefCell::new(RenderBridgeState::without_saves(folder.to_path_buf())));
    let mut runtime = ArcaneRuntime::new_with_render_bridge_and_import_map(bridge.clone(), super::create_import_map(folder)?);
    super::start::give(&mut runtime, &[])?;
    tokio::runtime::Builder::new_current_thread().enable_all().build()?.block_on(runtime.execute_file(entry))?;
    if runtime.eval_to_string("typeof globalThis.__frameCallback")? != "function" {
        bail!("The entry does not call onFrame(), so there is nothing to show");
    }
    for _ in 0..FRAMES {
        bridge.borrow_mut().input.dt = 1.0 / 60.0;
        runtime.execute_script("<frame>", play::FRAME)?;
        let mut bridge = bridge.borrow_mut();
        bridge.requests.clear();
        bridge.audio.clear();
    }
    let modules = runtime.sources().paths().map(Path::to_path_buf).collect();
    Ok((modules, runtime.files()))
}

/// A file or all files of a folder, as the game would name them.
fn files_of(folder: &Path, path: &str) -> Result<Vec<String>> {
    if !std::fs::metadata(folder.join(path))?.is_dir() {
        return Ok(vec![path.to_string()]);
    }
    let mut found = Vec::new();
    for file in std::fs::read_dir(folder.join(path))? {
        found.extend(files_of(folder, &format!("{}/{}", path.trim_end_matches('/'), file?.file_name().to_string_lossy()))?);
    }
    Ok(found)
}

/// Where a file goes in the build: where it is in the project. So imports and paths stay as they are. The engine goes
/// into `runtime/`, wherever it came from.
struct Places<'a> {
    project: &'a Path,
    runtime: &'a Path,
}

impl Places<'_> {
    fn of(&self, path: &Path) -> Result<PathBuf> {
        match path.strip_prefix(self.runtime) {
            Ok(inside) => Ok(Path::new("runtime").join(inside)),
            Err(_) => place(self.project, path),
        }
    }
}

/// What goes into the build, by its place there, with the file that it comes from.
type Contents = BTreeMap<PathBuf, (PathBuf, Content)>;

fn add(contents: &mut Contents, place: PathBuf, from: PathBuf, content: Content) -> Result<()> {
    if let Some((other, _)) = contents.get(&place).filter(|(other, _)| *other != from) {
        bail!("{} and {} would be one file in the build. The folder runtime/ is for the engine, so give yours another name", other.display(), from.display());
    }
    contents.insert(place, (from, content));
    Ok(())
}

fn place(project: &Path, path: &Path) -> Result<PathBuf> {
    let mut plain = PathBuf::new();
    for part in path.components() {
        match part {
            Component::ParentDir => { plain.pop(); }
            Component::CurDir => {}
            part => plain.push(part),
        }
    }
    let place = plain.strip_prefix(project).map(Path::to_path_buf);
    place.map_err(|_| anyhow::anyhow!("{} is outside {}, so it cannot come with the game", plain.display(), project.display()))
}

/// Write one file of the game to its place. Returns its size.
fn write(from: &Path, game: &Path, path: &Path, content: &Content) -> Result<u64> {
    let mut to = game.join(path);
    std::fs::create_dir_all(to.parent().unwrap_or(game))?;
    let extension = path.extension().and_then(|extension| extension.to_str()).unwrap_or_default();
    match (content, extension) {
        (Content::Module, "ts") => {
            to.set_extension("js");
            if from.with_extension("js").exists() {
                bail!("there is also a file with the same name that ends in .js, and only one of them can be in the build");
            }
            let code = transpile_for_players(from)?;
            std::fs::write(&to, &code)?;
            Ok(code.len() as u64)
        }
        (Content::Module, "js" | "mjs" | "json") | (Content::File, _) => Ok(std::fs::copy(from, to)?),
        (Content::Module, other) => bail!("a module that ends in .{other} cannot be built. Only .ts, .js, .mjs and .json can"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A project with a small engine of its own.
    fn project(code: &str) -> tempfile::TempDir {
        let folder = tempfile::tempdir().unwrap();
        for (path, text) in [
            ("runtime/state/index.ts", "export const answer: number = 42; // for players: nothing"),
            ("package.json", r#"{ "name": "small-game" }"#),
            ("src/visual.ts", code),
            ("src/rules.ts", "export type Rule = string;\nexport const rule: Rule = \"play\";"),
            ("assets/hero.png", "png"),
            ("assets/levels/1.txt", "one"),
            ("assets/levels/more/2.txt", "two"),
        ] {
            let path = folder.path().join(path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, text).unwrap();
        }
        folder
    }

    #[test]
    fn a_file_keeps_its_place_and_none_from_outside_comes_along() {
        let project = Path::new("/home/ana/game");
        let of = |path: &str| place(project, &project.join("src").join(path));
        assert_eq!(of("../assets/hero.png").unwrap(), Path::new("assets/hero.png"));
        assert_eq!(of("./a/../visual.ts").unwrap(), Path::new("src/visual.ts"));
        assert!(of("../../secret.txt").unwrap_err().to_string().contains("outside /home/ana/game"));
        assert!(of("/etc/passwd").is_err());
    }

    #[test]
    fn the_engine_goes_into_runtime_wherever_it_lies() {
        let places = Places { project: Path::new("/home/ana/game"), runtime: Path::new("/home/ana/.cache/arcane/1/runtime") };
        let engine = Path::new("/home/ana/.cache/arcane/1/runtime/sim/index.ts");
        assert_eq!(places.of(engine).unwrap(), Path::new("runtime/sim/index.ts"));
        assert_eq!(places.of(Path::new("/home/ana/game/src/a.ts")).unwrap(), Path::new("src/a.ts"));
        let mut contents = Contents::new();
        add(&mut contents, "runtime/sim/index.ts".into(), engine.into(), Content::Module).unwrap();
        add(&mut contents, "runtime/sim/index.ts".into(), engine.into(), Content::Module).unwrap();
        let error = add(&mut contents, "runtime/sim/index.ts".into(), "/home/ana/game/runtime/sim/index.ts".into(), Content::Module).unwrap_err();
        assert!(error.to_string().contains("would be one file"), "{error}");
    }

    #[test]
    fn a_module_loses_its_types_and_comments_and_keeps_its_imports() {
        let code = "import { rule } from \"./rules.ts\"; // secret plan\nconst text: string = rule;\nconsole.log(text);";
        let (from, to) = (project(code), tempfile::tempdir().unwrap());
        write(&from.path().join("src/visual.ts"), to.path(), Path::new("src/visual.ts"), &Content::Module).unwrap();
        let built = std::fs::read_to_string(to.path().join("src/visual.js")).unwrap();
        assert!(built.contains("\"./rules.ts\"") && built.contains("const text = rule;"), "{built}");
        assert!(!built.contains("secret") && !built.contains("sourceMappingURL"), "{built}");
    }

    #[test]
    fn two_modules_that_would_have_one_name_are_refused() {
        let (from, to) = (project(""), tempfile::tempdir().unwrap());
        std::fs::write(from.path().join("src/rules.js"), "").unwrap();
        let error = write(&from.path().join("src/rules.ts"), to.path(), Path::new("src/rules.ts"), &Content::Module).unwrap_err();
        assert!(error.to_string().contains("ends in .js"), "{error}");
    }

    #[test]
    fn an_included_folder_comes_with_everything_in_it() {
        let project = project("");
        let mut found = files_of(&project.path().join("src"), "../assets/levels/").unwrap();
        found.sort();
        assert_eq!(found, ["../assets/levels/1.txt", "../assets/levels/more/2.txt"]);
        assert!(files_of(project.path(), "music").is_err());
    }

    #[test]
    fn the_name_comes_from_the_nearest_package_that_has_one() {
        let project = project("");
        let field = |name: &str| in_package(&project.path().join("src"), project.path(), name);
        assert_eq!((field("name").as_deref(), field("version")), (Some("small-game"), None));
        std::fs::write(project.path().join("src/package.json"), r#"{ "version": "2.0" }"#).unwrap();
        assert_eq!((field("name").as_deref(), field("version").as_deref()), (Some("small-game"), Some("2.0")));
        // Not from above the project
        assert_eq!(in_package(project.path(), &project.path().join("src"), "name"), None);
    }

    #[test]
    fn only_an_old_build_is_replaced() {
        let out = tempfile::tempdir().unwrap();
        let out = out.path();
        check_free(&out.join("new")).unwrap();
        check_free(out).unwrap();
        std::fs::write(out.join("thesis.txt"), "").unwrap();
        assert!(check_free(out).unwrap_err().to_string().contains("has other files"));
        std::fs::remove_file(out.join("thesis.txt")).unwrap();
        std::fs::create_dir(out.join(play::FOLDER)).unwrap();
        Label { name: "a".into(), entry: "a.ts".into(), version: "1".into(), fullscreen: false }.write(&out.join(play::FOLDER)).unwrap();
        std::fs::write(out.join("small-game"), "").unwrap();
        std::fs::write(out.join(package::LICENSES), "").unwrap();
        check_free(out).unwrap();
        std::fs::write(out.join("thesis.txt"), "").unwrap();
        assert!(check_free(out).is_err());

        // An app, as macOS has it
        let desktop = tempfile::tempdir().unwrap();
        let desktop = desktop.path();
        let game = desktop.join("Cat.app/Contents/Resources").join(play::FOLDER);
        std::fs::create_dir_all(&game).unwrap();
        assert!(check_free(desktop).is_err(), "an app of somebody else");
        Label { name: "a".into(), entry: "a.ts".into(), version: "1".into(), fullscreen: false }.write(&game).unwrap();
        std::fs::write(desktop.join(".DS_Store"), "").unwrap();
        check_free(desktop).unwrap();
        std::fs::write(desktop.join("thesis.txt"), "").unwrap();
        assert!(check_free(desktop).is_err());
    }
}
