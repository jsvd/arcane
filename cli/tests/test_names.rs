//! `arcane test -t` runs the tests that have a text in their name.

use std::fs;
use std::process::{Command, Output};

const SHOP: &str = r#"
import { assert, describe, it } from "RUNTIME/testing/index.ts";
describe("shop", () => {
  it("sells a sword", () => console.log("ran: sword"));
  describe("at night", () => it("sells nothing", () => console.log("ran: nothing")));
});
it("breaks", () => assert.ok(false));
"#;

fn arcane_test(name: &str, args: &[&str]) -> Output {
    let root = std::env::temp_dir().join(format!("arcane-test-names-{name}-{}", std::process::id()));
    fs::create_dir_all(&root).unwrap();
    // As a URL, which Windows needs
    let folder = concat!(env!("CARGO_MANIFEST_DIR"), "/../runtime").replace('\\', "/");
    let shop = SHOP.replace("RUNTIME", &format!("file:///{}", folder.trim_start_matches('/')));
    fs::write(root.join("shop.test.ts"), &shop).unwrap();
    fs::write(root.join("other.test.ts"), shop.replace("sells", "buys")).unwrap();
    let output = Command::new(env!("CARGO_BIN_EXE_arcane"))
        .arg("test").args(args).current_dir(&root).env("ARCANE_SKIP_TYPE_CHECK", "1").output().unwrap();
    fs::remove_dir_all(&root).unwrap();
    output
}

fn printed(output: &Output) -> String {
    String::from_utf8_lossy(&output.stdout).into_owned()
}

#[test]
fn one_test_runs_alone_and_its_file_is_the_only_one_named() {
    let output = arcane_test("one", &["-t", "sells a sword"]);
    let text = printed(&output);
    assert!(output.status.success(), "{text}");
    assert!(text.contains("ran: sword") && !text.contains("ran: nothing"), "{text}");
    assert!(text.contains("shop.test.ts ... ok (1 tests)") && !text.contains("other.test.ts"), "{text}");
}

#[test]
fn the_name_of_a_suite_picks_what_is_in_it() {
    let output = arcane_test("suite", &["shop.test.ts", "--name", "shop > at night"]);
    let text = printed(&output);
    assert!(output.status.success() && text.contains("ran: nothing") && text.contains("1 tests, 1 passed"), "{text}");
}

#[test]
fn a_name_that_no_test_has_is_not_a_pass() {
    let output = arcane_test("none", &["-t", "sells a dragon"]);
    assert!(!output.status.success());
    let error = String::from_utf8_lossy(&output.stderr).into_owned();
    assert!(error.contains(r#"No test has "sells a dragon" in its name"#), "{error}");
}

#[test]
fn without_a_name_all_run() {
    let output = arcane_test("all", &[]);
    assert!(!output.status.success() && printed(&output).contains("6 tests, 4 passed, 2 failed"), "{}", printed(&output));
}
