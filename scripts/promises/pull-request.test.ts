// Plays pull requests on a copy of the repository. They need files and git, so embedded V8 skips them.
import { describe, it, assert } from "../../runtime/testing/harness.ts";

const { process } = globalThis as { process?: any };

if (!("__reportTest" in globalThis)) {
  const { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = process.getBuiltinModule("node:fs");
  const { spawnSync } = process.getBuiltinModule("node:child_process");
  const { tmpdir } = process.getBuiltinModule("node:os");
  const COPY = "scripts/promises/promises.json";

  /** Copy the repository, change it as a pull request would, and look at what the command says. */
  function onCopy(play: (repo: Repo) => void): void {
    const root = mkdtempSync(`${tmpdir()}/arcane-promises-`);
    try {
      // Tests run from the repository root.
      for (const dir of ["runtime", "demos", "scripts"]) cpSync(dir, `${root}/${dir}`, { recursive: true });
      play({
        read: (file) => readFileSync(`${root}/${file}`, "utf8"),
        edit(file, from, to) {
          const text = readFileSync(`${root}/${file}`, "utf8");
          assert.equal(text.split(from).length, 2, `${file} must have this once: ${from}`);
          writeFileSync(`${root}/${file}`, text.replace(from, () => to));
        },
        git(...args) {
          const { status, stderr } = spawnSync("git", ["-c", "user.name=test", "-c", "user.email=test@localhost", ...args], { cwd: root, encoding: "utf8" });
          assert.equal(status, 0, stderr);
        },
        check(...args) {
          const env = { ...process.env, GITHUB_ACTIONS: "true", GITHUB_STEP_SUMMARY: `${root}/summary.md` };
          const { status, stdout, stderr } = spawnSync(process.execPath, ["scripts/check-promises.mjs", ...args], { cwd: root, encoding: "utf8", env });
          return { status, output: stdout + stderr };
        },
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
  type Repo = {
    read(file: string): string;
    edit(file: string, from: string, to: string): void;
    git(...args: string[]): void;
    check(...args: string[]): { status: number; output: string };
  };

  describe("A pull request", () => {
    it("that weakens promises fails, and still asks for a review once the copy is written", () => onCopy(({ read, edit, git, check }) => {
      git("init", "-q");
      git("add", ".");
      git("commit", "-qm", "before");

      // A rule less, a smaller domain, one more assumption and a lower bound.
      edit("demos/two-storey-ruin/hunt.ts", 'id: "hunt.everyone-fits"', 'id: "hunt.everybody-fits"');
      edit("demos/key-puzzle/key-puzzle.ts", 'args: { lock: ["door", "chest"] }', 'args: { lock: ["door"] }');
      edit("demos/verified-transfer/prove.ts", "export const ASSUMPTIONS = [", 'export const ASSUMPTIONS = [\n  "Nobody has more than 10",');
      edit("scripts/promises/checks.ts", "{ seed: 1, steps: 100 }", "{ seed: 1, steps: 20 }");
      const expected = [
        /REVIEW  promise "ruin-hunt\/hunt\.everyone-fits" was removed/,
        /REVIEW  action "key-puzzle\/open": removed from args\.lock\n    chest\n/,
        /REVIEW  check "bank-transfer-proof": added to assumptions\n    Nobody has more than 10\n/,
        /REVIEW  check "card-battler-random-play": limits\.steps is lower\n    before: 100\n    after:  20\n/,
        // The proof was about the file without that assumption.
        /REVIEW  check "bank-transfer-proof": removed from results\.proved\n/,
        /STALE: The proof "bank-transfer-proof" is stale\. Changed since it ran: demos\/verified-transfer\/prove\.ts\./,
      ];
      const failed = check();
      assert.equal(failed.status, 1);
      assert.match(failed.output, /FAIL: scripts\/promises\/promises\.json is out of date/);
      for (const pattern of expected) assert.match(failed.output, pattern);

      assert.equal(check("--write").status, 0);
      const accepted = check("--against", "HEAD");
      assert.equal(accepted.status, 0, accepted.output);
      for (const pattern of expected) assert.match(accepted.output, pattern);
      assert.match(accepted.output, /::warning title=Promise to review,.*::check "card-battler-random-play": limits\.steps is lower%0A/);
      assert.match(accepted.output, /REVIEW  check "key-puzzle-every-state": its rules may have changed in demos\/key-puzzle\/key-puzzle\.ts\./);
      assert.match(read("summary.md"), /REVIEW  promise "ruin-hunt\/hunt\.everyone-fits" was removed/);
    }));

    it("cannot accept a check that ran out of time, or a proof without its evidence", () => onCopy(({ read, edit, check }) => {
      edit("scripts/promises/checks.ts", "{ seed: 1, steps: 100 }", "{ seed: 1, steps: 100, timeLimitMs: 0 }");
      edit("scripts/promises/checks.ts", "verified-transfer/evidence.json", "verified-transfer/lost.json");
      const before = read(COPY);
      const { status, output } = check("--write");
      assert.equal(status, 1);
      assert.match(output, /FAIL: The required check "card-battler-random-play" did not pass:\n[^]*UNKNOWN: cards-stay-put .*timeout/);
      assert.match(output, /FAIL: The evidence for "bank-transfer-proof" cannot be used/);
      assert.equal(read(COPY), before);
    }));
  });
}
