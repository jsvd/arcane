// Node 24. Build a game for browsers and put it on its meeting point, both at one address.
//
//   node deploy.mjs <entry.ts> [options of `arcane web`]                  such as --title "My Game"
//   node deploy.mjs <entry.ts> --dry-run                                  builds, and publishes nothing
//
// It builds every time, into a folder that it removes afterwards, so an old build cannot get there. ARCANE_BIN=<binary> uses
// another arcane than the one in the PATH.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const given = process.argv.slice(2);
const dry = given.includes("--dry-run");
const options = given.filter((one) => one !== "--dry-run");
if (!options.length || options[0].startsWith("-") || options.some((one) => /^--out(=|$)/.test(one))) {
  console.error("Usage: node deploy.mjs <entry.ts> [options of `arcane web`, without --out] [--dry-run]");
  process.exit(2);
}

function run(program, args, cwd) {
  // On Windows, npx is a script that only a shell starts
  const shell = process.platform === "win32" && program === "npx";
  const { status, error } = spawnSync(program, shell ? args.map((one) => `"${one}"`) : args, { cwd, shell, stdio: "inherit" });
  if (error) console.error(`Cannot start ${program}: ${error.message}`);
  return status ?? 1;
}

const folder = mkdtempSync(join(tmpdir(), "arcane-meeting-"));
try {
  const site = join(folder, "web");
  process.exitCode = run(process.env.ARCANE_BIN ?? "arcane", ["web", ...options, "--out", site])
    || run("npx", ["wrangler", "deploy", "--assets", site, ...(dry ? ["--dry-run"] : [])], import.meta.dirname);
} finally {
  rmSync(folder, { recursive: true, force: true });
}
