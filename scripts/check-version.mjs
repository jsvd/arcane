// Node 24. Check that every copy of the engine's version is the same.
//
//   node scripts/check-version.mjs            compare all of them with core/Cargo.toml. CI does this
//   node scripts/check-version.mjs 0.27.0     also before a release: they are 0.27.0, the changelog has
//                                             its notes, and there is no tag for it yet
//
// scripts/bump-version.sh changes all of them. This changes nothing.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const wanted = process.argv[2];

const VERSIONS = [
  ["core/Cargo.toml", "package", /^\[package\][^[]*?^version = "(.*)"/m],
  ["cli/Cargo.toml", "package", /^\[package\][^[]*?^version = "(.*)"/m],
  ["cli/Cargo.toml", "its arcane-core", /^arcane-core = \{ version = "([^"]*)"/m],
  ["Cargo.lock", "arcane-core", /^name = "arcane-core"\nversion = "(.*)"/m],
  ["Cargo.lock", "arcane-engine", /^name = "arcane-engine"\nversion = "(.*)"/m],
  ["runtime/testing/version.ts", "ENGINE_VERSION", /ENGINE_VERSION = "(.*)"/],
  ["templates/default/types/testing.d.ts", "ENGINE_VERSION", /ENGINE_VERSION = "(.*)"/],
];

const read = (file) => readFileSync(join(root, file), "utf8");
const found = VERSIONS.map(([file, what, pattern]) => ({ place: `${file}, ${what}`, version: read(file).match(pattern)?.[1] ?? "none" }));
const expected = wanted ?? found[0].version;
const problems = found.filter(({ version }) => version !== expected).map(({ place, version }) => `${place}: ${version}, expected ${expected}`);

if (wanted) {
  if (!/^\d+\.\d+\.\d+$/.test(wanted)) problems.push(`${wanted} is not a version like 0.27.0`);
  const notes = read("CHANGELOG.md").split(/^(?=## \[)/m).find((part) => part.startsWith(`## [${wanted}] - `));
  if (!/^## \[[^\]]*\] - \d{4}-\d\d-\d\d\n/.test(notes ?? "")) problems.push(`CHANGELOG.md has no section "## [${wanted}] - YYYY-MM-DD"`);
  else if (!/^- /m.test(notes)) problems.push(`CHANGELOG.md has no notes for ${wanted}`);
  // Only the tags that this clone knows
  const tag = spawnSync("git", ["tag", "--list", `v${wanted}`], { cwd: root, encoding: "utf8" });
  if (tag.status !== 0) problems.push(`git cannot list the tags: ${tag.stderr.trim()}`);
  else if (tag.stdout.trim()) problems.push(`the tag v${wanted} already exists`);
}

if (problems.length) {
  console.error(`Do not release this:\n${problems.map((problem) => `  ${problem}`).join("\n")}`);
  process.exit(1);
}
console.log(`${expected} in all ${found.length} places${wanted ? ", with notes and without a tag" : ""}`);
