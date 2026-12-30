/** A summary must never hide a check that failed or did not run. */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "../runtime/testing/harness.ts";
import { each } from "./verify.mjs";

const module = new URL("./verify.mjs", import.meta.url);
const script = fileURLToPath(module);

/** Run made-up checks in a process of their own. */
function verify(fixtures, options = {}) {
  const logs = mkdtempSync(join(tmpdir(), "arcane-verify-"));
  const code = `import { verify } from ${JSON.stringify(module.href)};
    process.exitCode = verify(${JSON.stringify(fixtures)}, ${JSON.stringify({ ...options, logs })});`;
  const { status, stdout } = spawnSync(process.execPath, ["--input-type=module", "-e", code], { encoding: "utf8" });
  rmSync(logs, { recursive: true });
  return { status, stdout };
}

const good = { name: "good", what: "A good one", run: "echo fine" };
const bad = { name: "bad", what: "A bad one", run: "echo '3 tests, 3 passed'; echo the reason; exit 3" };

describe("scripts/verify.mjs", () => {
  it("fails if one check fails, runs the others, and shows the reason", () => {
    const { status, stdout } = verify([bad, good]);
    assert.equal(status, 1);
    assert.match(stdout, /^failed +bad .*exit code 3/m);
    assert.match(stdout, /the reason/);
    assert.match(stdout, /^passed +good /m);
    assert.match(stdout, /^1 passed: good\n1 failed: bad\n\nFAILED\n$/m);
  });

  it("runs every command of a check after one that failed, and names those that failed or could not run", () => {
    const of = (...commands) => verify([{ name: "windows", what: "Many", run: each(commands) }]);
    const { status, stdout } = of("echo one", "echo two; exit 3", "echo three; exit 77", "false | cat", "echo four");
    assert.equal(status, 1);
    assert.match(stdout, /one\n.*\n +two\n.*\n +three\n.*\n.*\n +four\n/);
    assert.match(stdout, /Could not run:\n +echo three; exit 77\n +Failed:\n +echo two; exit 3\n +false \| cat\n/);
    assert.match(of("echo one", "exit 77").stdout, /^skipped +windows .*a part could not run/m);
    assert.equal(of("echo one", "echo two").status, 0);
  });

  it("fails if the first command of a pipe fails", () => {
    const piped = { ...bad, run: "(echo 3 passed; exit 1) | tail -1" };
    assert.equal(spawnSync("bash", ["-c", piped.run]).status, 0); // This is how a summary hides a failure
    assert.equal(verify([piped]).status, 1);
  });

  it("does not call a skipped or left-out check passed", () => {
    const skipped = { name: "types", what: "Types", run: "echo there is no tsc; exit 77" };
    const { status, stdout } = verify([good, skipped, { ...good, name: "gpu", gpu: true }]);
    assert.equal(status, 0);
    assert.match(stdout, /^skipped +types .*there is no tsc$/m);
    assert.match(stdout, /^skipped +gpu .*needs a GPU/m);
    assert.match(stdout, /not verified\n$/);
    assert.match(verify([good, bad], { names: ["good"] }).stdout, /1 not run: bad\n\nPASSED what ran\. The rest is not verified/);
    assert.match(verify([good]).stdout, /\nPASSED\n$/);
  });

  it("skips the type check when it is switched off", () => {
    const env = { ...process.env, ARCANE_SKIP_TYPE_CHECK: "1" };
    const { status, stdout } = spawnSync(process.execPath, [script, "types"], { encoding: "utf8", env });
    assert.equal(status, 1);
    assert.match(stdout, /NOTHING RAN/);
    assert.match(stdout, /^skipped +types .*ARCANE_SKIP_TYPE_CHECK is set$/m);
  });
});
