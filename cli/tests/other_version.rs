//! What someone sees who runs a new arcane in a project that an older one made.

use std::fs;
use std::process::Command;

#[test]
fn an_old_project_is_told_why_it_does_not_run() {
    let root = std::env::temp_dir().join(format!("arcane-old-project-{}", std::process::id()));
    // 0.26.1 had this module, and no testing/version.ts
    fs::create_dir_all(root.join("runtime/state")).unwrap();
    fs::create_dir_all(root.join("runtime/systems")).unwrap();
    fs::write(root.join("game.test.ts"), "import { system } from \"@arcane/runtime/systems\";\nsystem;\n").unwrap();

    let output = Command::new(env!("CARGO_BIN_EXE_arcane"))
        .arg("test")
        .current_dir(&root)
        .env("ARCANE_SKIP_TYPE_CHECK", "1")
        .output()
        .unwrap();
    fs::remove_dir_all(&root).unwrap();

    let (stdout, stderr) = (String::from_utf8_lossy(&output.stdout), String::from_utf8_lossy(&output.stderr));
    assert!(!output.status.success());
    assert!(stderr.contains("runtime is from version 0.26.1 or older. `arcane upgrade` moves the game to this one."), "{stderr}");
    assert!(stderr.contains("docs/upgrading.md"), "{stderr}");
    let stdout = stdout.replace('\\', "/"); // Windows
    assert!(stdout.contains("There is no module") && stdout.contains("runtime/systems"), "{stdout}");
}

#[test]
fn a_new_project_inside_an_old_one_does_not_use_its_engine() {
    let root = std::env::temp_dir().join(format!("arcane-new-in-old-{}", std::process::id()));
    fs::create_dir_all(root.join("runtime/state")).unwrap();
    let arcane = |folder: &str, args: &[&str]| Command::new(env!("CARGO_BIN_EXE_arcane"))
        .args(args).current_dir(root.join(folder)).env("ARCANE_SKIP_TYPE_CHECK", "1").output().unwrap();
    let new = arcane("", &["new", "fresh"]);
    let test = arcane("fresh", &["test"]);
    fs::remove_dir_all(&root).unwrap();

    assert!(new.status.success(), "{new:?}");
    assert!(test.status.success() && test.stderr.is_empty(), "{test:?}");
}

#[test]
fn places_in_a_game_are_named_from_its_folder() {
    let root = std::env::temp_dir().join(format!("arcane-places-{}", std::process::id()));
    fs::create_dir_all(&root).unwrap();
    let arcane = |folder: &str, args: &[&str]| Command::new(env!("CARGO_BIN_EXE_arcane"))
        .args(args).current_dir(root.join(folder)).env("ARCANE_SKIP_TYPE_CHECK", "1").output().unwrap();
    arcane("", &["new", "cellar", "--structured"]);
    fs::write(root.join("cellar/tools/where.ts"), "import { describeGame } from \"@arcane/runtime/sim\";\nimport { game } from \"../src/game.ts\";\nconsole.log(describeGame(game).source);\n").unwrap();
    // The game says which engine it wants and has none. Where that one lies does not matter
    let answers = [arcane("cellar", &["impact", "weapon"]), arcane("cellar/src", &["impact", "weapon", "--entry", "visual.ts"]), arcane("cellar", &["run", "tools/where.ts"])];
    fs::remove_dir_all(&root).unwrap();

    let text = |at: usize| String::from_utf8(answers[at].stdout.clone()).unwrap();
    for at in [0, 1] {
        assert!(text(at).contains(" src/visual.ts:") && text(at).contains(" src/game.ts:"), "{:?}", answers[at]);
    }
    assert!(text(2).starts_with("src/game.ts:"), "{:?}", answers[2]);
}

#[test]
fn commands_that_run_in_node_name_the_other_version_too() {
    let folder = tempfile::tempdir().unwrap();
    fs::write(folder.path().join("package.json"), r#"{ "engines": { "arcane": "0.1.0" } }"#).unwrap();
    for command in [&["web"][..], &["assets"], &["gallery"], &["run", "@arcane/runtime/assets/build.mjs"]] {
        let output = Command::new(env!("CARGO_BIN_EXE_arcane")).args(command).current_dir(folder.path()).output().unwrap();
        let errors = String::from_utf8_lossy(&output.stderr);
        assert!(errors.contains("names version 0.1.0. `arcane upgrade`"), "{command:?}: {errors}");
    }
}
