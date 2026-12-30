// Node 24. Writes down what released versions put into a new project, so that `arcane upgrade` can tell it from what
// somebody changed. Run it after a release that changed a file which games get, with all versions that they may come
// from. Needs their tags.
//
//   node scripts/released-files.mjs v0.27.0 v0.28.0
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const TEMPLATE = "templates/default/";
/** The files of a game itself. Nobody else changes them. */
const OF_THE_GAME = /^(src\/|HANDOFF\.md$|package\.json$|\.gitignore$)/;

/** 64-bit FNV-1a, as in upgrade.rs. */
function hash(text) {
  let value = 0xcbf29ce484222325n;
  for (const byte of Buffer.from(text.replaceAll("\r\n", "\n"))) value = BigInt.asUintN(64, (value ^ BigInt(byte)) * 0x100000001b3n);
  return value.toString(16).padStart(16, "0");
}

/** Until 0.28 a game had a copy of the engine and its guides, which `arcane upgrade` removes. Since 0.29 they are in the program. */
const OF_THE_ENGINE = /^(runtime|types|docs)\//;
const hasCopies = (tag) => {
  const [, major, minor] = /^v(\d+)\.(\d+)\.\d+$/.exec(tag) ?? [];
  if (!major) throw new Error(`${tag} is not the tag of a version, such as v0.28.0`);
  return Number(major) === 0 && Number(minor) < 29;
};

const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });
const found = new Set();
for (const tag of process.argv.slice(2)) {
  for (const path of git("ls-tree", "-r", "--name-only", tag, "runtime", TEMPLATE).split("\n").filter(Boolean)) {
    const place = path.startsWith(TEMPLATE) ? path.slice(TEMPLATE.length) : path;
    if (place.endsWith(".test.ts") || OF_THE_GAME.test(place) || (OF_THE_ENGINE.test(place) && !hasCopies(tag))) continue;
    found.add(`${hash(git("show", `${tag}:${path}`))} ${place}`);
  }
}
if (found.size === 0) throw new Error("Name the tags of released versions, such as v0.28.0");
const lines = [...found].sort((a, b) => (a.slice(17) < b.slice(17) ? -1 : a.slice(17) > b.slice(17) ? 1 : a < b ? -1 : 1));
writeFileSync(join(root, "cli/src/commands/released.txt"), `# Written by scripts/released-files.mjs for ${process.argv.slice(2).join(" ")}\n${lines.join("\n")}\n`);
console.log(`${lines.length} files`);
