// Node 24, with a signed in gh. Says whether the commit that is checked out may be released, and writes its notes.
//
//   node scripts/check-release.mjs 0.27.0           the changelog is ready, CI passed for this commit, macOS and
//                                                   Windows too, crates.io does not have the version yet, and nothing
//                                                   is published before a person approves it
//   node scripts/check-release.mjs 0.27.0 --notes   only print the notes, with links that work outside of the repository
//
// .github/workflows/release.yml runs both. Versions and the tag are for check-version.mjs. This changes nothing.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** What the two crates are made from. macOS and Windows must have seen exactly these files. */
const PACKED = ["core", "cli", "runtime", "templates", "catalog", "scripts/studio", "Cargo.toml", "Cargo.lock"];
const CRATES = ["arcane-core", "arcane-engine"];
const root = join(import.meta.dirname, "..");

/** The part of the changelog for a version, without its heading. */
export function notesOf(changelog, version) {
  const part = changelog.split(/^(?=## \[)/m).find((each) => each.startsWith(`## [${version}] - `));
  if (!part) throw new Error(`CHANGELOG.md has no section for ${version}`);
  return part.replace(/^.*\n+/, "").trimEnd().replace(/\]\((?=(?:docs|demos|templates|scripts)\/)/g, `](https://github.com/jsvd/arcane/blob/v${version}/`) + "\n";
}

/**
 * What speaks against a release.
 *
 * `ci`: the runs of ci.yml for the commit, the newest first. `platforms`: the commits for which platforms.yml passed, and
 * whether their packed files are those of this one. `published`: for each crate, the versions on crates.io. `rules`: the
 * kinds of protection that the environment `release` has on GitHub, or null if there is no such environment.
 */
export function problemsOf({ version, changelog, ci, platforms, published, rules }) {
  const problems = [];
  const open = changelog.split(/^(?=## \[)/m).find((part) => part.startsWith("## [Unreleased]")) ?? "";
  if (/^- /m.test(open)) problems.push("CHANGELOG.md has notes under Unreleased, so there is something in this commit that the version does not name");
  const [run] = ci;
  if (!run) problems.push("CI has not run for this commit");
  else if (run.status !== "completed") problems.push("CI still runs for this commit. Wait for it");
  else if (run.conclusion !== "success") problems.push(`CI ended with ${run.conclusion} for this commit`);
  if (!platforms.some(({ isSame }) => isSame)) problems.push("No run on macOS and Windows passed with the files of this commit. Start the workflow Platforms, and wait for it");
  for (const [name, versions] of Object.entries(published)) {
    if (versions.includes(version)) problems.push(`crates.io has ${name} ${version} already`);
  }
  if (!rules) problems.push("The repository has no environment with the name release, so nobody would be asked before it is published. See docs/publishing-guide.md");
  else if (!rules.includes("required_reviewers")) problems.push("The environment release has no required reviewer, so nobody would be asked before it is published");
  return problems;
}

function run(command, args) {
  const { status, stdout, stderr, error } = spawnSync(command, args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 });
  return { ok: status === 0, text: stdout ?? "", why: (stderr || error?.message || "").trim() };
}

function read(command, ...args) {
  const { ok, text, why } = run(command, args);
  if (!ok) throw new Error(`${command} ${args.join(" ")}: ${why}`);
  return text.trim();
}

const github = (path) => JSON.parse(read("gh", "api", `repos/jsvd/arcane/${path}`));

/** Whether a commit has the same packed files as the one that is checked out. */
function isSame(commit) {
  if (!run("git", ["cat-file", "-e", `${commit}^{commit}`]).ok && !run("git", ["fetch", "--quiet", "origin", commit]).ok) return false;
  return run("git", ["diff", "--quiet", commit, "HEAD", "--", ...PACKED]).ok;
}

/** The kinds of protection of the environment `release`, or null if it does not exist. */
function rulesOfEnvironment() {
  const { ok, text, why } = run("gh", ["api", "repos/jsvd/arcane/environments/release"]);
  if (ok) return JSON.parse(text).protection_rules.map(({ type }) => type);
  if (/HTTP 404/.test(why)) return null;
  throw new Error(`GitHub does not say how the environment release is protected: ${why}`);
}

async function versionsOf(crate) {
  const answer = await fetch(`https://index.crates.io/${crate.slice(0, 2)}/${crate.slice(2, 4)}/${crate}`);
  if (!answer.ok) throw new Error(`crates.io does not list the versions of ${crate}: HTTP ${answer.status}`);
  return (await answer.text()).trim().split("\n").map((line) => JSON.parse(line).vers);
}

if (process.argv[1] === import.meta.filename) {
  const [version, option] = process.argv.slice(2);
  const changelog = readFileSync(join(root, "CHANGELOG.md"), "utf8");
  if (option === "--notes") process.stdout.write(notesOf(changelog, version));
  else {
    const commit = read("git", "rev-parse", "HEAD");
    const problems = problemsOf({
      version, changelog,
      ci: github(`actions/workflows/ci.yml/runs?head_sha=${commit}&event=push`).workflow_runs,
      platforms: github("actions/workflows/platforms.yml/runs?status=success&per_page=30").workflow_runs
        .map(({ head_sha }) => ({ commit: head_sha, isSame: isSame(head_sha) })),
      published: Object.fromEntries(await Promise.all(CRATES.map(async (crate) => [crate, await versionsOf(crate)]))),
      rules: rulesOfEnvironment(),
    });
    if (problems.length) {
      console.error(`Do not release ${version} from ${commit}:\n${problems.map((problem) => `  ${problem}`).join("\n")}`);
      process.exit(1);
    }
    console.log(`${version} can be released from ${commit}`);
  }
}
