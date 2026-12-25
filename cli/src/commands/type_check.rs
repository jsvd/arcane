use anyhow::{bail, Context, Result};
use std::collections::BTreeMap;
use std::path::{Component, Path, PathBuf};
use std::process::Command;

use super::new::RUNTIME_DIR;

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

    // Without one, name the files, the settings and the globals that the runtime provides.
    let env_file = std::env::temp_dir().join(format!("arcane-env-{}.d.ts", std::process::id()));
    if tsconfig.is_none() {
        let env = RUNTIME_DIR.get_file("env.d.ts").context("Missing runtime/env.d.ts")?;
        std::fs::write(&env_file, env.contents()).context("Cannot write type declarations")?;
        cmd.args(DEFAULT_ARGS).args(files).arg(&env_file);
    }

    let output = cmd.output();
    if tsconfig.is_none() {
        let _ = std::fs::remove_file(&env_file);
    }
    let output = output.with_context(|| "Failed to run tsc")?;

    if !output.status.success() {
        bail!(
            "Type checking failed. Set ARCANE_SKIP_TYPE_CHECK=1 to skip it (not recommended).\n\n{}{}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );
    }
    Ok(())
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
    use super::DEFAULT_ARGS;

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
