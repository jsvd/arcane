//! `arcane upgrade`: moves a game to the version of this program. It replaces and removes only files that are as a released
//! version made them, so nothing that somebody wrote is lost.
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};

use anyhow::{bail, Context, Result};
use include_dir::Dir;
use serde_json::{json, Value};

use super::engine::replace;
use super::new::{fill_in, RUNTIME_DIR, TEMPLATE_DIR};
use super::{is_newer, own_runtime, version_of};

/// What released versions put into a project, without what belongs to the game: a hash and a path in each line.
const RELEASED: &str = include_str!("released.txt");
const VERSION: &str = env!("CARGO_PKG_VERSION");
const GUIDE: &str = "https://github.com/jsvd/arcane/blob/main/docs/upgrading.md";
/// Copies of the engine that a game does not need.
const COPIES: [&str; 3] = ["runtime", "types", "docs"];

pub fn run() -> Result<()> {
    let here = std::env::current_dir()?;
    let project = here.ancestors().find(|folder| folder.join("package.json").is_file())
        .context("There is no package.json here. Start this in the folder of a game")?;
    if super::new::repository_above(project).is_some_and(|root| root == project) {
        bail!("This is Arcane itself and not a game");
    }
    print!("{}", upgrade(project)?.text());
    Ok(())
}

#[derive(Debug, Default)]
struct Report {
    from: String,
    removed: usize,
    updated: Vec<String>,
    /// Would have been updated, but somebody changed them.
    edited: Vec<String>,
    /// Lie in the folders of the copies, and no version made them so.
    kept: Vec<String>,
    /// Files of the game that import from `runtime/`.
    old_imports: Vec<String>,
}

impl Report {
    fn text(&self) -> String {
        let mut text = format!("This game was for {}, and is for arcane {VERSION} now.\n", self.from);
        let list = |title: &str, files: &[String]| if files.is_empty() { String::new() } else { format!("\n{title}\n{}", shown(files)) };
        if self.removed > 0 {
            text += &format!("Removed {} files of the engine from runtime/, types/ and docs/. `arcane docs` and `arcane api` print them.\n", self.removed);
        }
        text += &list("Brought up to date:", &self.updated);
        text += &list("You changed these, so they are as they were. Compare them with those of `arcane new`:", &self.edited);
        text += &list("These are yours, or changed, and stay:", &self.kept);
        text += &list("These import from runtime/, which is gone. Write \"@arcane/runtime/assets/sculpt.ts\" for \"../runtime/assets/sculpt.ts\", and `arcane run` for `node`:", &self.old_imports);
        text += &format!("\nNext: `arcane test`. What else changed between versions: {GUIDE}\n");
        text
    }
}

fn shown(files: &[String]) -> String {
    const MOST: usize = 12;
    let mut text: String = files.iter().take(MOST).map(|file| format!("  {file}\n")).collect();
    if files.len() > MOST {
        text += &format!("  and {} more\n", files.len() - MOST);
    }
    text
}

fn upgrade(project: &Path) -> Result<Report> {
    let known = Known::new();
    let package_file = project.join("package.json");
    let package = fs::read_to_string(&package_file)?;
    let settings: Value = serde_json::from_str(&package).context("package.json is damaged")?;
    let name = settings["name"].as_str().unwrap_or_default();

    let own = own_runtime(project).filter(|runtime| runtime.parent() == Some(project));
    let theirs = match &own {
        Some(runtime) => Some(version_of(runtime)),
        None => settings["engines"]["arcane"].as_str().map(String::from),
    };
    if let Some(newer) = theirs.as_ref().filter(|theirs| is_newer(theirs, VERSION)) {
        bail!("Nothing was changed. This game is for arcane {newer}, and this is the older {VERSION}. Get the newest with: cargo install arcane-engine --locked");
    }
    let from = theirs.map_or("no certain version".into(), |version| format!("version {version}"));

    let (mut ours, mut kept) = (Vec::new(), Vec::new());
    for folder in COPIES {
        for file in files_below(project, Path::new(folder))? {
            // A game may have a docs/ or types/ with files of its own
            if known.has(&file, &fs::read(project.join(&file))?) { ours.push(file) } else { kept.push(slashes(&file)) }
        }
    }
    // The game would run on what is left of it
    let changed: Vec<_> = kept.iter().filter(|file| file.starts_with("runtime/")).cloned().collect();
    if own.is_some() && !changed.is_empty() {
        bail!("Nothing was changed. This game has its own engine in runtime/, and these files are not as a release since 0.26.1 made them:\n{}\
               If you changed the engine on purpose, the game can stay as it is. If not, delete runtime/, types/ and docs/ and start this again. See {GUIDE}",
              shown(&changed));
    }
    let next = package_for(&package).with_context(|| format!("Nothing was changed. Write \"engines\": {{ \"arcane\": \"{VERSION}\" }} into package.json yourself, and start this again"))?;

    let mut report = Report { from, removed: ours.len(), kept, ..Report::default() };
    for (path, new) in template() {
        let Ok(there) = fs::read(project.join(&path)) else { continue }; // Somebody did without it
        let new = fill_in(new, name);
        if same_text(&there, new.as_bytes()) {
            continue;
        }
        if known.has_filled_in(&path, &there, name) {
            replace(&project.join(&path), new.as_bytes())?;
            report.updated.push(slashes(&path));
        } else {
            report.edited.push(slashes(&path));
        }
    }
    if next != package {
        replace(&package_file, next.as_bytes())?;
        report.updated.push("package.json".into());
    }
    for file in &ours {
        fs::remove_file(project.join(file))?;
    }
    for folder in COPIES {
        remove_empty(&project.join(folder))?;
    }
    if !project.join("runtime").exists() {
        report.old_imports = old_imports(project)?;
    }
    Ok(report)
}

/// package.json for this version, with everything else as it is, also its spaces.
fn package_for(text: &str) -> Result<String> {
    let before: Value = serde_json::from_str(text)?;
    let mut wanted = before.clone();
    if !wanted["engines"].is_object() {
        wanted["engines"] = json!({});
    }
    wanted["engines"]["arcane"] = json!(VERSION);
    let old_web = "node runtime/browser/build.mjs src/visual.ts --out dist/web";
    if before["scripts"]["web"] == old_web {
        wanted["scripts"]["web"] = json!("arcane web");
    }

    let mut next = text.replace(&format!("\"{old_web}\""), "\"arcane web\"");
    if let Some(version) = before["engines"]["arcane"].as_str() {
        let start = next.find("\"engines\"").context("no engines")?;
        let name = start + next[start..].find("\"arcane\"").context("no arcane")? + "\"arcane\"".len();
        let old = format!("\"{version}\"");
        let at = name + next[name..].find(&old).context("no version")?;
        next.replace_range(at..at + old.len(), &format!("\"{VERSION}\""));
    } else if before["engines"].is_object() {
        let start = next.find("\"engines\"").context("no engines")?;
        let at = start + next[start..].find('{').context("no list")? + 1;
        let comma = if before["engines"].as_object().is_some_and(|engines| engines.is_empty()) { "" } else { "," };
        next.insert_str(at, &format!(" \"arcane\": \"{VERSION}\"{comma}"));
    } else {
        let at = next.find('{').context("no object")? + 1;
        let comma = if before.as_object().is_some_and(|all| all.is_empty()) { "" } else { "," };
        next.insert_str(at, &format!("\n  \"engines\": {{ \"arcane\": \"{VERSION}\" }}{comma}"));
    }
    if serde_json::from_str::<Value>(&next).ok().as_ref() != Some(&wanted) {
        bail!("package.json has an unusual form");
    }
    Ok(next)
}

/// The files of a new project that no game changes, apart from its guide and settings.
fn template() -> BTreeMap<PathBuf, &'static str> {
    fn collect(dir: &Dir<'static>, found: &mut BTreeMap<PathBuf, &'static str>) {
        found.extend(dir.files().filter_map(|file| Some((file.path().to_path_buf(), file.contents_utf8()?))));
        dir.dirs().for_each(|dir| collect(dir, found));
    }
    let mut found = BTreeMap::new();
    collect(&TEMPLATE_DIR, &mut found);
    found.retain(|path, _| {
        !["src", "docs", "types"].iter().any(|folder| path.starts_with(folder))
            && !["HANDOFF.md", "package.json", ".gitignore"].iter().any(|file| path == Path::new(file))
    });
    found
}

/// Files as releases and this program make them.
struct Known(BTreeSet<(String, String)>);

impl Known {
    fn new() -> Self {
        fn collect(dir: &Dir<'_>, place: &str, found: &mut BTreeSet<(String, String)>) {
            found.extend(dir.files().map(|file| (hash(file.contents()), format!("{place}{}", slashes(file.path())))));
            dir.dirs().for_each(|dir| collect(dir, place, found));
        }
        let lines = RELEASED.lines().filter(|line| !line.starts_with('#')).filter_map(|line| line.split_once(' '));
        let mut found = lines.map(|(hash, path)| (hash.to_string(), path.to_string())).collect();
        collect(&RUNTIME_DIR, "runtime/", &mut found);
        collect(&TEMPLATE_DIR, "", &mut found);
        Self(found)
    }

    fn has(&self, path: &Path, contents: &[u8]) -> bool {
        self.0.contains(&(hash(contents), slashes(path)))
    }

    /// The same for a file with the name of the game in it. A game may be called like a word of the text, so the name
    /// counts in the first line alone, or everywhere.
    fn has_filled_in(&self, path: &Path, contents: &[u8], name: &str) -> bool {
        let Ok(text) = std::str::from_utf8(contents) else { return false };
        const NAME: &str = "{{PROJECT_NAME}}";
        let (first, rest) = text.split_once('\n').unwrap_or((text, ""));
        self.has(path, contents) || !name.is_empty() && [text.replace(name, NAME), format!("{}\n{rest}", first.replace(name, NAME))]
            .iter().any(|text| self.has(path, text.as_bytes()))
    }
}

/// 64-bit FNV-1a, as in scripts/released-files.mjs. Git may write other line ends on Windows.
fn hash(contents: &[u8]) -> String {
    let mut value = 0xcbf2_9ce4_8422_2325_u64;
    for (at, byte) in contents.iter().enumerate() {
        if *byte == b'\r' && contents.get(at + 1) == Some(&b'\n') {
            continue;
        }
        value = (value ^ u64::from(*byte)).wrapping_mul(0x100_0000_01b3);
    }
    format!("{value:016x}")
}

fn same_text(a: &[u8], b: &[u8]) -> bool {
    hash(a) == hash(b)
}

fn slashes(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

/// All files in a folder of the project, by their paths in the project. Links are not followed.
fn files_below(project: &Path, folder: &Path) -> Result<Vec<PathBuf>> {
    let mut found = Vec::new();
    if !fs::symlink_metadata(project.join(folder)).is_ok_and(|there| there.is_dir()) {
        return Ok(found);
    }
    for entry in fs::read_dir(project.join(folder))? {
        let entry = entry?;
        let path = folder.join(entry.file_name());
        let kind = entry.file_type()?;
        if kind.is_dir() {
            found.extend(files_below(project, &path)?);
        } else if kind.is_file() {
            found.push(path);
        }
    }
    found.sort();
    Ok(found)
}

fn remove_empty(folder: &Path) -> Result<()> {
    if !fs::symlink_metadata(folder).is_ok_and(|there| there.is_dir()) {
        return Ok(());
    }
    for entry in fs::read_dir(folder)? {
        remove_empty(&entry?.path())?;
    }
    if fs::read_dir(folder)?.next().is_none() {
        fs::remove_dir(folder)?;
    }
    Ok(())
}

/// Scripts and modules of the game that import from a `runtime/` beside them or above.
fn old_imports(project: &Path) -> Result<Vec<String>> {
    let mut found = Vec::new();
    for entry in fs::read_dir(project)? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') || ["node_modules", "dist", "target"].contains(&name.as_str()) {
            continue;
        }
        let files = if entry.file_type()?.is_dir() { files_below(project, Path::new(&name))? } else { vec![name.into()] };
        for file in files {
            let is_code = file.extension().is_some_and(|extension| ["ts", "mjs", "js"].iter().any(|code| extension == *code));
            let text = if is_code { fs::read_to_string(project.join(&file)).unwrap_or_default() } else { String::new() };
            if ["\"./runtime/", "'./runtime/", "../runtime/"].iter().any(|import| text.contains(import)) {
                found.push(slashes(&file));
            }
        }
    }
    found.sort();
    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A project as a program of this version would have made it when games still held copies.
    fn old_project(name: &str) -> tempfile::TempDir {
        let folder = tempfile::tempdir().unwrap();
        crate::commands::new::create(&folder.path().join("game"), name, true).unwrap();
        let game = folder.path().join("game");
        fn copy(dir: &Dir<'_>, to: &Path) {
            for file in dir.files() {
                fs::create_dir_all(to.join(file.path()).parent().unwrap()).unwrap();
                fs::write(to.join(file.path()), file.contents()).unwrap();
            }
            dir.dirs().for_each(|dir| copy(dir, to));
        }
        copy(&RUNTIME_DIR, &game.join("runtime"));
        copy(TEMPLATE_DIR.get_dir("types").unwrap(), &game);
        copy(TEMPLATE_DIR.get_dir("docs").unwrap(), &game);
        let package = format!("{{\n  \"name\": \"{name}\",\n  \"scripts\": {{\n    \"web\": \"node runtime/browser/build.mjs src/visual.ts --out dist/web\"\n  }}\n}}\n");
        fs::write(game.join("package.json"), package).unwrap();
        folder
    }

    #[test]
    fn a_game_loses_its_copies_and_keeps_what_is_its_own() {
        let folder = old_project("moss");
        let game = folder.path().join("game");
        let rules = fs::read(game.join("src/rules.ts")).unwrap();
        fs::write(game.join("docs/lore.md"), "The moss glows").unwrap();
        fs::write(game.join("docs/audio.md"), "changed").unwrap();
        fs::write(game.join("CLAUDE.md"), "mine").unwrap();
        fs::write(game.join("tools/pot.ts"), "import { sculpt } from \"../runtime/assets/sculpt.ts\";").unwrap();

        let report = upgrade(&game).unwrap();
        assert!(!game.join("runtime").exists() && !game.join("types").exists());
        assert_eq!(report.kept, ["docs/audio.md", "docs/lore.md"]);
        assert_eq!(fs::read_dir(game.join("docs")).unwrap().count(), 2);
        assert_eq!(report.edited, ["CLAUDE.md"]);
        assert_eq!(fs::read_to_string(game.join("CLAUDE.md")).unwrap(), "mine");
        assert_eq!(report.old_imports, ["tools/pot.ts"]);
        assert_eq!(fs::read(game.join("src/rules.ts")).unwrap(), rules);
        let package: Value = serde_json::from_str(&fs::read_to_string(game.join("package.json")).unwrap()).unwrap();
        assert_eq!(package, json!({ "name": "moss", "engines": { "arcane": VERSION }, "scripts": { "web": "arcane web" } }));
        assert!(report.removed > 200, "{}", report.removed);

        // A second time there is nothing left to do
        let again = upgrade(&game).unwrap();
        assert_eq!((again.removed, again.updated.len()), (0, 0), "{again:?}");
    }

    #[test]
    fn an_engine_that_somebody_changed_stays_whole() {
        let folder = old_project("moss");
        let game = folder.path().join("game");
        fs::write(game.join("runtime/sim/index.ts"), "// mine").unwrap();
        let before = files_below(&game, Path::new("")).unwrap();
        let package = fs::read(game.join("package.json")).unwrap();
        let error = upgrade(&game).unwrap_err().to_string();
        assert!(error.contains("Nothing was changed") && error.contains("  runtime/sim/index.ts\n"), "{error}");
        assert_eq!(files_below(&game, Path::new("")).unwrap(), before);
        assert_eq!(fs::read(game.join("package.json")).unwrap(), package);
    }

    #[test]
    fn a_game_of_a_newer_version_does_not_go_back() {
        let game = tempfile::tempdir().unwrap();
        let package = r#"{ "engines": { "arcane": "99.0.0" } }"#;
        fs::write(game.path().join("package.json"), package).unwrap();
        let error = upgrade(game.path()).unwrap_err().to_string();
        assert!(error.contains("for arcane 99.0.0") && error.contains("cargo install"), "{error}");
        assert_eq!(fs::read_to_string(game.path().join("package.json")).unwrap(), package);
    }

    #[test]
    fn files_of_a_release_are_known_with_the_name_of_the_game_in_them() {
        let known = Known(BTreeSet::from([(hash(b"# {{PROJECT_NAME}}\nA game\n"), "README.md".to_string()), (hash(b"# {{PROJECT_NAME}}\n{{PROJECT_NAME}}/\n"), "README.md".to_string())]));
        let has = |text: &str, name: &str| known.has_filled_in(Path::new("README.md"), text.as_bytes(), name);
        assert!(has("# game\nA game\n", "game"), "a name that is a word of the text");
        assert!(has("# moss\r\nmoss/\r\n", "moss"), "the name in two places, and the line ends of Windows");
        assert!(!has("# moss\nA good game\n", "moss"));
        assert!(!has("# moss\nA game\n", ""));
    }

    #[test]
    fn the_released_files_are_whole() {
        let lines: Vec<_> = RELEASED.lines().skip(1).collect();
        assert!(lines.len() > 300);
        for path in ["runtime/sim/index.ts", "types/sim.d.ts", "docs/audio.md", "AGENTS.md", "tsconfig.json"] {
            assert!(lines.iter().any(|line| line.split_once(' ').is_some_and(|(hash, other)| hash.len() == 16 && other == path)), "{path}");
        }
        assert_eq!(hash(b"a"), "af63dc4c8601ec8c"); // From the page of the authors of FNV
    }

    #[test]
    fn package_json_keeps_its_form() {
        let next = |text: &str| package_for(text).unwrap();
        assert_eq!(next("{\n\t\"b\": 1,\n\t\"a\": 2\n}"), format!("{{\n  \"engines\": {{ \"arcane\": \"{VERSION}\" }},\n\t\"b\": 1,\n\t\"a\": 2\n}}"));
        assert_eq!(next(r#"{ "engines": { "node": ">=24" } }"#), format!(r#"{{ "engines": {{ "arcane": "{VERSION}", "node": ">=24" }} }}"#));
        assert_eq!(next(r#"{ "version": "0.1.0", "engines": { "arcane": "0.1.0" } }"#), format!(r#"{{ "version": "0.1.0", "engines": {{ "arcane": "{VERSION}" }} }}"#));
        assert_eq!(next("{}"), format!("{{\n  \"engines\": {{ \"arcane\": \"{VERSION}\" }}}}"));
    }
}
