//! `arcane docs` and `arcane api` need nothing but the program.

use std::process::{Command, Output};

/// In a folder without a project, and with no other program in reach.
fn arcane(args: &[&str]) -> Output {
    let folder = tempfile::tempdir().unwrap();
    let output = Command::new(env!("CARGO_BIN_EXE_arcane")).args(args).current_dir(&folder).env("PATH", "").output().unwrap();
    assert_eq!(std::fs::read_dir(&folder).unwrap().count(), 0, "it wrote a file");
    output
}

#[test]
fn guides_and_declarations_go_to_stdout() {
    for (args, expected) in [
        (&["docs"][..], "saves — Saves & Migrations"),
        (&["docs", "saves#test-it"], "### Test it"),
        (&["docs", "hitstop"], "\n  arcane docs juice#"),
        (&["api"], "\nphysics "),
        (&["api", "physics"], "\ncastRay() — "),
        (&["api", "drawSprite", "SpriteOptions"], "export type SpriteOptions"),
    ] {
        let output = arcane(args);
        let text = String::from_utf8_lossy(&output.stdout);
        assert!(output.status.success() && output.stderr.is_empty(), "{args:?}: {output:?}");
        assert!(text.contains(expected), "{args:?}: {text}");
    }
}

#[test]
fn a_wrong_name_fails_and_names_similar_ones() {
    for (args, expected) in [(["docs", "phisics"], "physics"), (["api", "drawSprit"], "drawSprite")] {
        let output = arcane(&args);
        assert!(!output.status.success() && output.stdout.is_empty(), "{args:?}: {output:?}");
        assert!(String::from_utf8_lossy(&output.stderr).contains(expected), "{args:?}: {output:?}");
    }
}

#[test]
fn a_wrong_name_does_not_hide_the_others() {
    let output = arcane(&["api", "Vec2", "Nope", "drawSprit"]);
    let (text, errors) = (String::from_utf8_lossy(&output.stdout), String::from_utf8_lossy(&output.stderr));
    assert!(!output.status.success() && text.contains("type Vec2"), "{output:?}");
    assert!(errors.contains("\"Nope\"") && errors.contains("drawSprite"), "{output:?}");
}
