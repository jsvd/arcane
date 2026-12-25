//! How often `arcane test` starts tsc, and for which files. A stand-in for tsc writes down each start.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};

/// Fails if a file `broken` lies next to the tsconfig.
#[cfg(unix)]
fn write_tsc(bin: &Path, log: &Path) {
    use std::os::unix::fs::PermissionsExt;
    let script = format!("#!/bin/sh\n[ \"$1\" = --version ] && exit\necho \"$(pwd) $*\" >> {}\n! [ -e broken ]\n", log.display());
    fs::write(bin.join("tsc"), script).unwrap();
    fs::set_permissions(bin.join("tsc"), fs::Permissions::from_mode(0o755)).unwrap();
}

/// The same as npm would install it.
#[cfg(windows)]
fn write_tsc(bin: &Path, log: &Path) {
    let script = format!("@if \"%~1\"==\"--version\" exit /b 0\r\n@echo %CD% %*>>\"{}\"\r\n@if exist broken exit /b 1\r\n", log.display());
    fs::write(bin.join("tsc.cmd"), script).unwrap();
}

/// A folder with these files, all empty, and a stand-in for tsc in `bin`.
fn folder(name: &str, files: &[&str]) -> PathBuf {
    let root = std::env::temp_dir().join(format!("arcane-type-check-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&root);
    for file in files {
        fs::create_dir_all(root.join(file).parent().unwrap()).unwrap();
        fs::write(root.join(file), "").unwrap();
    }
    fs::create_dir_all(root.join("bin")).unwrap();
    write_tsc(&root.join("bin"), &root.join("log"));
    if cfg!(windows) { root } else { root.canonicalize().unwrap() }
}

/// Run `arcane test` in a folder of `root`. Returns the folder and the files that each start of tsc got, by folder.
fn test(root: &Path, args: &[&str]) -> (Output, Vec<(String, Vec<String>)>) {
    test_in(root, "", args)
}

fn test_in(root: &Path, folder: &str, args: &[&str]) -> (Output, Vec<(String, Vec<String>)>) {
    arcane(root, folder, &[&["test"], args].concat())
}

fn arcane(root: &Path, folder: &str, words: &[&str]) -> (Output, Vec<(String, Vec<String>)>) {
    let path = std::env::var_os("PATH").unwrap();
    let path = std::env::join_paths([root.join("bin")].into_iter().chain(std::env::split_paths(&path))).unwrap();
    let output = Command::new(env!("CARGO_BIN_EXE_arcane"))
        .args(words)
        .current_dir(root.join(folder))
        .env("PATH", path)
        .env_remove("ARCANE_SKIP_TYPE_CHECK")
        .output()
        .unwrap();
    let log = fs::read_to_string(root.join("log")).unwrap_or_default();
    let inside = |path: &str| {
        let path = path.trim_matches('"');
        path.strip_prefix(root.to_str().unwrap()).unwrap_or(path).replace('\\', "/").trim_start_matches('/').to_string()
    };
    let mut starts: Vec<_> = log.lines().map(|line| {
        let mut words = line.split(' ');
        let folder = inside(words.next().unwrap());
        (folder, words.filter(|word| word.trim_end_matches('"').ends_with(".test.ts")).map(inside).collect())
    }).collect();
    starts.sort();
    fs::remove_dir_all(root).unwrap();
    (output, starts)
}

const NONE: Vec<String> = Vec::new();

#[test]
fn a_project_is_checked_once_for_all_its_tests() {
    let root = folder("project", &["tsconfig.json", "src/a.test.ts", "src/b.test.ts", "src/modules/c.test.ts"]);
    assert_eq!(test(&root, &[]).1, [("".to_string(), NONE)]);
}

#[test]
fn a_single_file_is_checked_with_its_project() {
    let root = folder("single", &["tsconfig.json", "src/a.test.ts", "src/modules/c.test.ts"]);
    let (output, starts) = test(&root, &["src/modules/c.test.ts"]);
    assert_eq!(starts, [("".to_string(), NONE)]);
    let printed = String::from_utf8_lossy(&output.stdout).replace('\\', "/");
    assert!(printed.contains("src/modules/c.test.ts ... "), "{printed}");
}

#[test]
fn each_file_belongs_to_the_nearest_tsconfig() {
    let files = ["one/tsconfig.json", "one/a.test.ts", "one/b.test.ts", "one/inner/tsconfig.json", "one/inner/c.test.ts",
        "loose/d.test.ts", "loose/deep/e.test.ts"];
    let (_, starts) = test(&folder("several", &files), &[]);
    let loose = ["loose/d.test.ts", "loose/deep/e.test.ts"].map(String::from).to_vec();
    // Without a tsconfig, the files are named, and tsc must not start in a folder that has one
    assert_eq!(starts, [("loose".to_string(), loose), ("one".to_string(), NONE), ("one/inner".to_string(), NONE)]);
}

#[test]
fn a_file_outside_the_project_does_not_count_as_checked_with_it() {
    let root = folder("outside", &["project/tsconfig.json", "loose/a.test.ts"]);
    assert_eq!(test_in(&root, "project", &["../loose"]).1, [("loose".to_string(), vec!["loose/a.test.ts".to_string()])]);
}

#[test]
fn an_error_in_any_project_stops_before_the_tests() {
    let root = folder("broken", &["one/tsconfig.json", "one/a.test.ts", "two/tsconfig.json", "two/broken", "two/b.test.ts"]);
    let (output, starts) = test(&root, &[]);
    assert_eq!(starts.len(), 2);
    assert_eq!(output.status.code(), Some(1));
    assert!(String::from_utf8_lossy(&output.stderr).contains("Type checking failed"));
    assert!(!String::from_utf8_lossy(&output.stdout).contains("a.test.ts"));
}

#[test]
fn check_finds_files_that_the_game_asks_for_and_that_do_not_exist() {
    let check = |name: &str, code: &str, words: &[&str]| {
        let root = folder(name, &["src/assets/bell.wav", "src/assets/hero.png"]);
        assert!(Command::new(env!("CARGO_BIN_EXE_arcane")).args(["new", "game"]).current_dir(&root).output().unwrap().status.success());
        for file in ["bell.wav", "hero.png"] {
            fs::rename(root.join("src/assets").join(file), root.join("game/src/assets").join(file)).unwrap();
        }
        fs::write(root.join("game/src/visual.ts"), code).unwrap();
        let (output, _) = arcane(&root, "game", words);
        (output.status.success(), String::from_utf8_lossy(&output.stderr).replace('\\', "/"))
    };
    let game = |sound: &str, image: &str| format!(
        "import {{ loadSound, loadTexture, onFrame }} from \"@arcane/runtime/rendering\";
        for (const name of [\"bell\", \"{sound}\"]) loadSound(`assets/${{name}}.wav`);
        onFrame(() => {{ loadTexture(\"{image}\"); }});"
    );

    let (ok, said) = check("files-there", &game("bell", "assets/hero.png"), &["check"]);
    assert!(ok && said.contains("Found all 2 files"), "{said}");

    let (ok, said) = check("files-missing", &game("bel", "art/hero.png"), &["check"]);
    assert!(!ok && said.contains("assets/bel.wav (its folder has bell.wav, hero.png)"), "{said}");
    assert!(said.contains("art/hero.png (there is no such folder)") && !said.contains("assets/bell.wav ("), "{said}");

    // A game that needs a window is no mistake, and a single file is not run at all
    let (ok, said) = check("files-throw", "throw new Error(\"no window\");", &["check"]);
    assert!(ok && said.contains("Not checked") && said.contains("no window"), "{said}");
    let (ok, said) = check("files-single", "throw new Error(\"no window\");", &["check", "src/visual.ts"]);
    assert!(ok && !said.contains("no window"), "{said}");
}

#[test]
fn check_looks_at_the_scripts_in_tools_too_and_says_what_it_does_not_know() {
    let game = ["tsconfig.json", "src/visual.ts", "tools/tsconfig.json"];
    let starts = |name, more: &[&str]| {
        let (output, starts) = arcane(&folder(name, &[&game, more].concat()), "", &["check"]);
        assert!(output.status.success(), "{output:?}");
        let folders: Vec<String> = starts.into_iter().map(|(folder, _)| folder).collect();
        (folders, String::from_utf8_lossy(&output.stderr).contains("npm install --save-dev @types/node"))
    };
    let of = |folders: &[&str]| folders.iter().map(|folder| folder.to_string()).collect::<Vec<_>>();
    assert_eq!(starts("no-scripts", &[]), (of(&[""]), false));
    assert_eq!(starts("no-node-types", &["tools/cat.ts"]), (of(&["", ".arcane/tools"]), true));
    assert_eq!(starts("scripts", &["tools/cat.ts", "node_modules/@types/node/package.json"]), (of(&["", "tools"]), false));
}
