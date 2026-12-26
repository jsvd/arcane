// A copy of what the studio needs, as a repository of its own, so that a check can change code without touching yours.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));

export function makeSandbox() {
  const folder = mkdtempSync(join(tmpdir(), "arcane-studio-"));
  for (const path of [".gitignore", "runtime", "demos/two-storey-encounter", "demos/two-storey-ruin", "scripts/studio"]) {
    cpSync(join(root, path), join(folder, path), { recursive: true, filter: (from) => !/\/two-storey-encounter\/notes(\/|$)/.test(from) });
  }
  return asRepository(folder);
}

/** The game of `arcane new cellar --structured`, without the files that the page does not use. `inside`: a folder of a larger repository. */
export function makeGame({ inside = "", edit = () => {} } = {}) {
  const folder = mkdtempSync(join(tmpdir(), "arcane studio-")); // With a space, as many folders of people have
  const game = join(folder, inside);
  mkdirSync(join(game, "src"), { recursive: true });
  const template = join(root, "templates/structured/src");
  for (const name of readdirSync(template).filter((one) => one.endsWith(".ts"))) {
    writeFileSync(join(game, "src", name), readFileSync(join(template, name), "utf8").replaceAll("{{PROJECT_NAME}}", "cellar"));
  }
  for (const name of [".gitignore", "HANDOFF.md"]) cpSync(join(root, "templates/default", name), join(game, name));
  edit(game);
  return { ...asRepository(folder), game };
}

function asRepository(folder) {
  const git = (...args) => execFileSync("git", ["-c", "user.name=studio", "-c", "user.email=studio@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: folder, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-qm", "A copy for a check");
  return { folder, git, remove: () => rmSync(folder, { recursive: true, force: true }) };
}
