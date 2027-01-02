/** Nothing is published that was not checked, or that nobody was asked about. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, describe, it } from "../runtime/testing/harness.ts";
import { notesOf, problemsOf } from "./check-release.mjs";

const changelog = `# Changelog

## [Unreleased]

## [0.27.0] - 2026-12-26

**What is new.** See [a guide](docs/browser.md#part) and [the other](https://example.com/docs/).

- One. See [a game](demos/pinball)

## [0.26.1] - 2026-12-20

- Older
`;
const good = {
  version: "0.27.0", changelog,
  ci: [{ status: "completed", conclusion: "success" }, { status: "completed", conclusion: "failure" }],
  platforms: [{ commit: "a", isSame: false }, { commit: "b", isSame: true }],
  published: { "arcane-core": ["0.26.0", "0.26.1"], "arcane-engine": ["0.26.1"] },
  rules: ["branch_policy", "required_reviewers"],
};

describe("scripts/check-release.mjs", () => {
  it("lets a checked commit pass", () => {
    assert.deepEqual(problemsOf(good), []);
  });

  for (const [name, change, problem] of [
    ["notes that belong to no version", { changelog: changelog.replace("[Unreleased]\n", "[Unreleased]\n\n### Added\n\n- New\n") }, /under Unreleased/],
    ["no run of CI", { ci: [] }, /has not run/],
    ["a run of CI that goes on", { ci: [{ status: "in_progress", conclusion: null }, good.ci[0]] }, /still runs/],
    ["a failed run of CI", { ci: [good.ci[1], good.ci[0]] }, /ended with failure/],
    ["other files on macOS and Windows", { platforms: [good.platforms[0]] }, /macOS and Windows/],
    ["a core that is published already", { published: { ...good.published, "arcane-core": ["0.27.0"] } }, /has arcane-core 0\.27\.0 already/],
    ["no environment", { rules: null }, /no environment/],
    ["an environment that asks nobody", { rules: ["branch_policy"] }, /no required reviewer/],
  ]) {
    it(`stops at ${name}`, () => {
      const problems = problemsOf({ ...good, ...change });
      assert.equal(problems.length, 1);
      assert.match(problems[0], problem);
    });
  }

  it("writes the notes of one version, with links to its tag", () => {
    assert.equal(notesOf(changelog, "0.27.0"), `**What is new.** See [a guide](https://github.com/jsvd/arcane/blob/v0.27.0/docs/browser.md#part) and [the other](https://example.com/docs/).

- One. See [a game](https://github.com/jsvd/arcane/blob/v0.27.0/demos/pinball)
`);
    assert.throws(() => notesOf(changelog, "0.28.0"), /no section for 0\.28\.0/);
  });

  it("is asked by the workflow before anything is public, and only one job may publish", () => {
    const jobs = readFileSync(join(import.meta.dirname, "../.github/workflows/release.yml"), "utf8").split(/^ {2}(?=\w+:\n {4}name:)/m).slice(1);
    const names = jobs.map((job) => job.match(/^\w+/)[0]);
    assert.deepEqual(names, ["check", "publish", "install", "announce"]);
    assert.deepEqual(jobs.map((job) => job.match(/^ {4}needs: (.*)$/m)?.[1]), [undefined, "check", "publish", "install"]);
    assert.match(jobs[0], /node scripts\/check-release\.mjs "\$VERSION"\n/);
    assert.deepEqual(names.filter((_, i) => /id-token: write/.test(jobs[i])), ["publish"]);
    assert.match(jobs[1], /^ {4}environment:\n {6}name: release$/m);
  });
});
