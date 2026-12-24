use anyhow::{bail, Context, Result};
use std::path::Path;
use std::process::Command;

use super::new::RUNTIME_DIR;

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

/// Run TypeScript type checking on an entry file.
/// Returns Ok(()) if types are valid, Err if type errors exist.
pub fn check_types(entry_path: &Path) -> Result<()> {
    // First, check if tsc is available
    let tsc_check = Command::new("tsc").arg("--version").output();

    if tsc_check.is_err() {
        eprintln!("[type-check] Warning: tsc not found, skipping type check");
        eprintln!("[type-check] Install TypeScript: npm install -g typescript");
        return Ok(()); // Don't block if tsc isn't installed
    }

    // tsc runs in the project directory, where a relative path would mean another file.
    let entry_path = &std::path::absolute(entry_path)?;
    let project_root = entry_path
        .parent()
        .with_context(|| "Cannot determine project directory")?;

    // Look for tsconfig.json in the project directory or parent directories
    let tsconfig_path = find_tsconfig(project_root);

    eprintln!("[type-check] Running TypeScript type checker...");

    let mut cmd = Command::new("tsc");
    cmd.arg("--noEmit")
        .arg("--pretty")
        .current_dir(project_root);

    // tsc finds a tsconfig by itself. Without one, name the file, the settings and
    // the globals that the runtime provides.
    let env_file = std::env::temp_dir().join(format!("arcane-env-{}.d.ts", std::process::id()));
    if tsconfig_path.is_none() {
        let env = RUNTIME_DIR.get_file("env.d.ts").context("Missing runtime/env.d.ts")?;
        std::fs::write(&env_file, env.contents()).context("Cannot write type declarations")?;
        cmd.args(DEFAULT_ARGS).arg(entry_path).arg(&env_file);
    }

    let output = cmd.output();
    if tsconfig_path.is_none() {
        let _ = std::fs::remove_file(&env_file);
    }
    let output = output.with_context(|| "Failed to run tsc")?;

    if !output.status.success() {
        eprintln!("{}", String::from_utf8_lossy(&output.stdout));
        eprintln!("{}", String::from_utf8_lossy(&output.stderr));
        bail!(
            "\n❌ Type checking failed!\n\
            Fix the type errors above before running.\n\
            \n\
            To skip type checking (not recommended):\n\
            export ARCANE_SKIP_TYPE_CHECK=1"
        );
    }

    eprintln!("[type-check] ✅ No type errors found");
    Ok(())
}

/// Find tsconfig.json by walking up from the project directory
fn find_tsconfig(start_dir: &Path) -> Option<std::path::PathBuf> {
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
