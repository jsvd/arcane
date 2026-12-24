import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ARCANE = process.env.ARCANE_BIN ?? "/home/claude/arcane-bin";

/** The change that the designer asks for. */
export function change(project) {
  const path = join(project, "src/modules/armor.ts");
  const text = readFileSync(path, "utf8");
  if (text.split("amount - 2").length !== 2) throw new Error("The change does not fit armor.ts");
  writeFileSync(path, text.replace("amount - 2", "amount - 4"));
}

/** Plays all tests of a project. Not through its bin/arcane, so nothing lands in the log of the run. */
export function failingTests(project) {
  const { stdout, stderr } = spawnSync(ARCANE, ["test"], { cwd: project, encoding: "utf8", env: { ...process.env, ARCANE_SKIP_TYPE_CHECK: "1" } });
  const total = /(\d+) tests, (\d+) passed, (\d+) failed/.exec(stdout);
  if (!total) throw new Error(`No test result:\n${stdout}\n${stderr}`);
  return { stdout, passed: Number(total[2]), failed: Number(total[3]), failing: namesOf(stdout) };
}
/** The text given to `it`, from lines like "FAIL Armor alone > takes 2 off". */
const namesOf = (text) => [...text.matchAll(/^\x1b\[1;31mFAIL\x1b\[0m .* > (.*)$/gm)].map(([, name]) => name.trim());
