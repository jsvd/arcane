use anyhow::{bail, Context, Result};
use std::collections::BTreeMap;
use std::path::{Component, Path, PathBuf};
use std::process::Command;

use serde_json::{json, Value};

use super::{engine, own_runtime};

/// npm installs tsc as a batch file on Windows, which is found only by its whole name.
const TSC: &str = if cfg!(windows) { "tsc.cmd" } else { "tsc" };

/// The settings of the repository's tsconfig.json, for files without one of their own.
const DEFAULT_ARGS: &[&str] = &[
    // An empty list. It takes no value when another option follows.
    "--types",
    "--strict",
    "--module", "esnext",
    "--moduleResolution", "bundler",
    "--resolveJsonModule",
    "--allowImportingTsExtensions",
    "--skipLibCheck",
    "--forceConsistentCasingInFileNames",
    "--target", "es2022",
    "--lib", "es2022",
];

/// Check the types of these files and of all that belongs to their projects. An error says what is wrong.
/// A tsconfig names the files of its project, so one run covers every file below it.
pub fn check_types<P: AsRef<Path>>(files: &[P]) -> Result<()> {
    // First, check if tsc is available
    let tsc_check = Command::new(TSC).arg("--version").output();

    if tsc_check.is_err() {
        eprintln!("[type-check] Warning: tsc not found, skipping type check");
        eprintln!("[type-check] Install TypeScript: npm install -g typescript");
        return Ok(()); // Don't block if tsc isn't installed
    }

    let mut projects: BTreeMap<Option<PathBuf>, Vec<PathBuf>> = BTreeMap::new();
    for file in files {
        // tsc runs in another directory, where a relative path would mean another file.
        let mut file = std::path::absolute(file)?;
        // Unix keeps `..`, and the search for a tsconfig would climb into the folder before it.
        if file.components().any(|part| part == Component::ParentDir) {
            file = file.canonicalize()?;
        }
        let directory = file.parent().with_context(|| "Cannot determine project directory")?;
        projects.entry(find_tsconfig(directory)).or_default().push(file);
    }

    eprintln!("[type-check] Running TypeScript type checker...");
    for (tsconfig, files) in &projects {
        run_tsc(tsconfig.as_deref(), files)?;
    }
    eprintln!("[type-check] ✅ No type errors found");
    Ok(())
}

fn run_tsc(tsconfig: Option<&Path>, files: &[PathBuf]) -> Result<()> {
    // tsc finds the tsconfig of its directory, and prints paths from there.
    let directory = tsconfig.unwrap_or(&files[0]).parent().with_context(|| "Cannot determine project directory")?;
    let mut cmd = Command::new(TSC);
    cmd.arg("--noEmit").arg("--pretty").current_dir(directory);

    // A project that has the engine itself says in its tsconfig where. All others get that of this program
    let has_engine = own_runtime(directory).is_some();
    match tsconfig {
        Some(_) if has_engine => {}
        Some(tsconfig) => { cmd.arg("-p").arg(with_engine(tsconfig)?); }
        // Without one, name the files, the settings and the globals that the runtime provides.
        None => {
            cmd.args(DEFAULT_ARGS).args(files).arg(engine::get()?.runtime.join("env.d.ts"));
            if !has_engine {
                cmd.args(declarations()?);
            }
        }
    }

    let output = cmd.output().with_context(|| "Failed to run tsc")?;

    if !output.status.success() {
        bail!(
            "Type checking failed. Set ARCANE_SKIP_TYPE_CHECK=1 to skip it (not recommended).\n\n{}{}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );
    }
    Ok(())
}

/// The declarations of all modules.
fn declarations() -> Result<Vec<PathBuf>> {
    let types = engine::get()?.types;
    let mut files = std::fs::read_dir(types)?.map(|file| Ok(file?.path())).collect::<Result<Vec<_>>>()?;
    files.retain(|file| file.to_string_lossy().ends_with(".d.ts"));
    files.sort();
    Ok(files)
}

/// The settings of a project, together with the engine of this program. They are written into the `.arcane` of the project,
/// because tsc looks for packages such as @types/node above the settings.
fn with_engine(tsconfig: &Path) -> Result<PathBuf> {
    // tsc takes slashes on Windows too
    let text = |path: &Path| path.display().to_string().replace('\\', "/");
    let folder = tsconfig.parent().context("A tsconfig needs a folder")?;
    let project = folder.ancestors().find(|folder| folder.join("package.json").exists()).unwrap_or(folder);

    // These lists do not add to those that they inherit, but replace them. So repeat what is there
    let mut files: Vec<String> = declarations()?.iter().map(|file| text(file)).collect();
    let engine = engine::get()?;
    files.push(text(&engine.runtime.join("env.d.ts")));
    let own_files = setting(tsconfig, &["files"]);
    if let Some((folder, Value::Array(own))) = &own_files {
        files.extend(own.iter().filter_map(Value::as_str).map(|file| text(&folder.join(file))));
    }
    let mut paths = serde_json::Map::new();
    if let Some((folder, Value::Object(own))) = setting(tsconfig, &["compilerOptions", "paths"]) {
        let folder = setting(tsconfig, &["compilerOptions", "baseUrl"])
            .and_then(|(folder, base)| Some(folder.join(base.as_str()?))).unwrap_or(folder);
        for (name, places) in own {
            let places: Vec<_> = places.as_array().into_iter().flatten().filter_map(Value::as_str).map(|place| text(&folder.join(place))).collect();
            paths.insert(name, json!(places));
        }
    }
    // These parts of the engine are for scripts in tools/ and have no declarations of their own
    for part in ["assets", "browser"] {
        paths.insert(format!("@arcane/runtime/{part}/*"), json!([text(&engine.runtime.join(part).join("*"))]));
    }
    let mut settings = json!({ "extends": text(tsconfig), "compilerOptions": { "paths": paths }, "files": files });
    if own_files.is_none() && setting(tsconfig, &["include"]).is_none() {
        // What tsc takes when neither is there
        settings["include"] = json!([format!("{}/**/*", text(folder))]);
    }

    let name = folder.strip_prefix(project).unwrap_or(folder).to_string_lossy().replace(['/', '\\'], "-");
    let file = project.join(".arcane/check").join(format!("{}.json", if name.is_empty() { "project" } else { &name }));
    let settings = format!("{settings:#}");
    if !std::fs::read_to_string(&file).is_ok_and(|there| there == settings) {
        engine::replace(&file, settings.as_bytes())?;
    }
    Ok(file)
}

/// A setting of a tsconfig or of one that it extends, and the folder that paths in it start from.
fn setting(tsconfig: &Path, name: &[&str]) -> Option<(PathBuf, Value)> {
    let settings: Value = serde_json::from_str(&plain_json(&std::fs::read_to_string(tsconfig).ok()?)).ok()?;
    let folder = tsconfig.parent()?;
    let own = name.iter().try_fold(&settings, |value, name| value.get(name));
    if let Some(value) = own {
        return Some((folder.to_path_buf(), value.clone()));
    }
    let bases = match &settings["extends"] {
        Value::Array(bases) => bases.clone(),
        base => vec![base.clone()],
    };
    // The last one wins. A package has only options
    bases.iter().rev().filter_map(Value::as_str).filter(|base| base.starts_with('.') || Path::new(base).is_absolute()).find_map(|base| {
        let base = folder.join(base);
        setting(&if base.extension().is_some_and(|extension| extension == "json") { base } else { base.with_extension("json") }, name)
    })
}

/// A tsconfig may have comments, and commas after the last entry.
fn plain_json(text: &str) -> String {
    let mut plain = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(c) = rest.chars().next() {
        let length = if c == '"' {
            let mut escaped = false;
            let end = rest[1..].find(|c| {
                let end = c == '"' && !escaped;
                escaped = c == '\\' && !escaped;
                end
            }).map_or(rest.len(), |end| end + 2);
            plain.push_str(&rest[..end]);
            end
        } else if rest.starts_with("//") {
            rest.find('\n').unwrap_or(rest.len())
        } else if rest.starts_with("/*") {
            rest.find("*/").map_or(rest.len(), |end| end + 2)
        } else {
            if "}]".contains(c) && plain.trim_end().ends_with(',') {
                plain.truncate(plain.trim_end().len() - 1);
            }
            plain.push(c);
            c.len_utf8()
        };
        rest = &rest[length..];
    }
    plain
}

/// Find tsconfig.json by walking up from the project directory
fn find_tsconfig(start_dir: &Path) -> Option<PathBuf> {
    let mut current = start_dir;
    loop {
        let tsconfig = current.join("tsconfig.json");
        if tsconfig.exists() {
            return Some(tsconfig);
        }
        current = current.parent()?;
    }
}

/// Check if type checking should be skipped (env var override)
pub fn should_skip_type_check() -> bool {
    std::env::var("ARCANE_SKIP_TYPE_CHECK").is_ok()
}

#[cfg(test)]
mod tests {
    use super::{plain_json, with_engine, DEFAULT_ARGS};
    use serde_json::{json, Value};

    #[test]
    fn comments_and_last_commas_are_no_part_of_the_settings() {
        let text = "{ // all\n \"include\": [\"src/**/*.ts\", /* and */ \"a//b\",\n ], \"x\": \"\\\"//\", }";
        assert_eq!(serde_json::from_str::<Value>(&plain_json(text)).unwrap(), json!({ "include": ["src/**/*.ts", "a//b"], "x": "\"//" }));
    }

    #[test]
    fn the_engine_adds_to_the_settings_of_a_project() {
        let project = tempfile::tempdir().unwrap();
        let project = project.path().canonicalize().unwrap();
        std::fs::create_dir(project.join("tools")).unwrap();
        std::fs::write(project.join("package.json"), "{}").unwrap();
        let of = |path: &str, text: &str| -> Value {
            std::fs::write(project.join(path), text).unwrap();
            serde_json::from_str(&std::fs::read_to_string(with_engine(&project.join(path)).unwrap()).unwrap()).unwrap()
        };
        let list = |value: &Value| value.as_array().unwrap().iter().map(|file| file.as_str().unwrap().to_string()).collect::<Vec<_>>();
        let here = |path: &str| project.join(path).display().to_string().replace('\\', "/");

        let plain = of("tsconfig.json", r#"{ "include": ["src/**/*.ts"] }"#);
        assert_eq!(plain["extends"], here("tsconfig.json"));
        assert!(plain.get("include").is_none(), "it is inherited: {plain}");
        for file in ["/sim.d.ts", "/env.d.ts"] {
            assert!(list(&plain["files"]).iter().any(|path| path.ends_with(file)), "{file}");
        }
        // Lists that would be replaced are repeated, also those that a project inherits
        let own = of("tsconfig.json", r#"{ "files": ["a.ts"], "compilerOptions": { "paths": { "~/*": ["./src/*"] } } }"#);
        assert!(list(&own["files"]).contains(&here("a.ts")) && own.get("include").is_none(), "{own}");
        let tools = of("tools/tsconfig.json", r#"{ "extends": "../tsconfig.json" }"#);
        assert!(list(&tools["files"]).iter().any(|file| file.ends_with("/a.ts")), "{tools}");
        assert_eq!(list(&tools["compilerOptions"]["paths"]["~/*"]).len(), 1);
        // Without any list, all files are meant
        assert_eq!(list(&of("tsconfig.json", "{}")["include"]), [here("**/*")]);
    }

    #[test]
    fn default_settings_match_the_repository() {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../tsconfig.json");
        let text = std::fs::read_to_string(path).unwrap();
        let json: String = text.lines().filter(|l| !l.trim_start().starts_with("//")).collect();
        let config: serde_json::Value = serde_json::from_str(&json).unwrap();
        for (name, value) in config["compilerOptions"].as_object().unwrap() {
            // `strict` covers these, --noEmit is always passed and `paths` has no flag.
            let implied = name.starts_with("strict") && name != "strict"
                || name.starts_with("noImplicit")
                || ["alwaysStrict", "noEmit", "paths"].contains(&name.as_str());
            if implied {
                continue;
            }
            let flag = DEFAULT_ARGS.iter().position(|arg| *arg == format!("--{name}"));
            let flag = flag.unwrap_or_else(|| panic!("--{name} is missing"));
            let expected = match value {
                serde_json::Value::Array(list) => {
                    list.iter().map(|v| v.as_str().unwrap()).collect::<Vec<_>>().join(",")
                }
                serde_json::Value::String(text) => text.clone(),
                other => {
                    assert_eq!(*other, true, "{name}");
                    continue;
                }
            };
            let found = Some(DEFAULT_ARGS[flag + 1]).filter(|arg| !arg.starts_with("--"));
            assert_eq!(found.unwrap_or_default(), expected, "{name}");
        }
    }
}
