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
    assert!(stderr.contains("runtime is from version 0.26.1 or older. Both have to be the same."), "{stderr}");
    assert!(stderr.contains("docs/upgrading.md"), "{stderr}");
    let stdout = stdout.replace('\\', "/"); // Windows
    assert!(stdout.contains("There is no module") && stdout.contains("runtime/systems"), "{stdout}");
}

#[test]
fn a_new_project_inside_an_old_one_gets_the_new_runtime() {
    let root = std::env::temp_dir().join(format!("arcane-new-in-old-{}", std::process::id()));
    fs::create_dir_all(root.join("runtime/state")).unwrap();
    fs::write(root.join("runtime/old.ts"), "").unwrap();

    let output = Command::new(env!("CARGO_BIN_EXE_arcane")).args(["new", "fresh"]).current_dir(&root).output().unwrap();
    let (old, new) = (root.join("fresh/runtime/old.ts").exists(), root.join("fresh/runtime/testing/version.ts").exists());
    fs::remove_dir_all(&root).unwrap();

    assert!(output.status.success(), "{output:?}");
    assert!(new && !old, "it copied the runtime of the project around it");
}
