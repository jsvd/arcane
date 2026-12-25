//! `arcane test` runs several files at once, and prints as if they ran one after the other.

use std::fs;
use std::process::Command;

/// Runs a test that is busy for `ms` milliseconds in each file. Returns what was printed.
fn arcane_test(name: &str, files: &[(&str, u32)]) -> String {
    let root = std::env::temp_dir().join(format!("arcane-test-files-{name}-{}", std::process::id()));
    fs::create_dir_all(&root).unwrap();
    // As a URL, which Windows needs
    let folder = concat!(env!("CARGO_MANIFEST_DIR"), "/../runtime").replace('\\', "/");
    for (file, ms) in files {
        let code = format!(
            r#"import {{ it }} from "file:///{}/testing/index.ts";
            it("is busy", () => {{
              const start = Date.now();
              console.log("{file} from", start);
              while (Date.now() < start + {ms});
              console.log("{file} to", Date.now());
            }});"#,
            folder.trim_start_matches('/')
        );
        fs::write(root.join(format!("{file}.test.ts")), code).unwrap();
    }
    let output = Command::new(env!("CARGO_BIN_EXE_arcane"))
        .arg("test").current_dir(&root).env("ARCANE_SKIP_TYPE_CHECK", "1").output().unwrap();
    fs::remove_dir_all(&root).unwrap();
    assert!(output.status.success(), "{output:?}");
    String::from_utf8(output.stdout).unwrap()
}

/// The number at the end of the line that has `start` in it.
fn time(text: &str, start: &str) -> u64 {
    let line = text.lines().find(|line| line.contains(start)).unwrap_or_else(|| panic!("no {start:?} in {text}"));
    line.rsplit(' ').next().unwrap().parse().unwrap()
}

#[test]
fn the_second_file_does_not_wait_for_the_first() {
    if std::thread::available_parallelism().map_or(1, |cores| cores.get()) < 2 {
        return;
    }
    let text = arcane_test("busy", &[("a", 2000), ("b", 2000)]);
    assert!(time(&text, "b from") < time(&text, "a to"), "{text}");
}

#[test]
fn what_a_file_prints_stays_with_it_and_in_order() {
    let text = arcane_test("order", &[("a", 500), ("b", 0), ("c", 0)]);
    let words: Vec<&str> = text.lines().filter(|line| line.contains(" ... ") || line.starts_with(['a', 'b', 'c', 'o']))
        .map(|line| line.trim_end_matches(|c: char| c.is_ascii_digit() || c == ' ')).collect();
    let expected = ["a", "b", "c"].map(|file| [format!("{file}.test.ts ... {file} from"), format!("{file} to"), "ok (1 tests)".into()]).concat();
    assert_eq!(words, expected, "{text}");
}
