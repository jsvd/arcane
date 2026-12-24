/** A version that was changed in some places only is found before a release. */
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assert, describe, it } from "../runtime/testing/harness.ts";

const root = join(import.meta.dirname, "..");
const now = readFileSync(join(root, "core/Cargo.toml"), "utf8").match(/^version = "(.*)"/m)[1];
const FILES = [
  "core/Cargo.toml", "cli/Cargo.toml", "Cargo.lock", "runtime/testing/version.ts",
  "templates/default/types/testing.d.ts", "CHANGELOG.md", "scripts/check-version.mjs",
];

/** Run the check in a copy after some edits, each a file, a text and its replacement. */
function check(edits, wanted = [], tag) {
  const copy = mkdtempSync(join(tmpdir(), "arcane-version-"));
  try {
    for (const file of FILES) cpSync(join(root, file), join(copy, file), { recursive: true });
    for (const [file, from, to] of edits) {
      const text = readFileSync(join(copy, file), "utf8");
      assert.ok(text.includes(from), `${file} has no ${from}`);
      writeFileSync(join(copy, file), text.replaceAll(from, to));
    }
    const git = (...args) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@localhost", ...args], { cwd: copy });
    git("init");
    git("commit", "--allow-empty", "--no-gpg-sign", "-m", "x");
    if (tag) git("tag", "--no-sign", tag);
    const { status, stdout, stderr } = spawnSync(process.execPath, ["scripts/check-version.mjs", ...wanted], { cwd: copy, encoding: "utf8" });
    return { status, text: stdout + stderr };
  } finally {
    rmSync(copy, { recursive: true });
  }
}

const everywhere = [
  ["core/Cargo.toml", `version = "${now}"`, 'version = "77.0.0"'],
  ["cli/Cargo.toml", `version = "${now}"`, 'version = "77.0.0"'],
  ["Cargo.lock", `"\nversion = "${now}"`, '"\nversion = "77.0.0"'],
  ["runtime/testing/version.ts", now, "77.0.0"],
  ["templates/default/types/testing.d.ts", now, "77.0.0"],
];
const notes = ["CHANGELOG.md", "# Changelog\n", "# Changelog\n\n## [77.0.0] - 2030-01-02\n\n### Fixed\n- **It** — works\n\n"];

describe("scripts/check-version.mjs", () => {
  it("passes for this repository", () => {
    assert.deepEqual(check([]), { status: 0, text: `${now} in all 7 places\n` });
  });

  it("names each place that was forgotten", () => {
    for (const forgotten of everywhere) {
      const { status, text } = check(everywhere.filter((edit) => edit !== forgotten), ["77.0.0"]);
      assert.equal(status, 1);
      assert.ok(text.includes(`${forgotten[0]}, `) && text.includes(`${now}, expected 77.0.0`), text);
    }
  });

  it("finds the CLI asking for the old core", () => {
    const { status, text } = check([["cli/Cargo.toml", `arcane-core = { version = "${now}"`, 'arcane-core = { version = "0.1.0"']]);
    assert.equal(status, 1);
    assert.match(text, /cli\/Cargo\.toml, its arcane-core: 0\.1\.0/);
  });

  it("before a release, asks for notes and a tag that is still free", () => {
    assert.match(check(everywhere, ["77.0.0"]).text, /CHANGELOG\.md has no section/);
    assert.equal(check([...everywhere, notes], ["77.0.0"]).status, 0);
    assert.match(check([...everywhere, notes], ["77.0.0"], "v77.0.0").text, /the tag v77\.0\.0 already exists/);
  });
});
