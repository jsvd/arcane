// The part of `sounds()` that needs Node: files.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { codeOf } from "./build.mjs";
import { AssetError } from "./manifest.ts";
import { makeSounds, moduleOf, tableOf } from "./soundbook.ts";

const ENDING = ".sounds.json";
const hashOf = (bytes) => createHash("sha256").update(bytes).digest("hex").slice(0, 12);
const shown = (path) => relative(".", path).replaceAll("\\", "/");

function readRecord(path) {
  try {
    const { script, code, files } = JSON.parse(readFileSync(path, "utf8"));
    return { script, code, files };
  } catch {
    return { script: null, code: null, files: {} }; // Never made
  }
}

/** Files that are missing, or are no longer what the script made. */
const changedFiles = (folder, files) => Object.keys(files).filter((file) => {
  if (!existsSync(join(folder, file))) return true;
  const bytes = readFileSync(join(folder, file));
  // Git may write other line ends into the module on Windows
  return hashOf(file.endsWith(".ts") ? bytes.toString("utf8").replaceAll("\r\n", "\n") : bytes) !== files[file];
});

export async function makeFiles(script, book) {
  const path = fileURLToPath(script), folder = resolve(path, "..", book.folder ?? "../src/assets/sounds");
  const recordPath = join(folder, `${book.id}${ENDING}`), origin = relative(folder, path).replaceAll("\\", "/");
  try {
    const last = readRecord(recordPath), code = codeOf(path);
    if (last.script !== null && last.script !== origin) throw new AssetError([`${shown(recordPath)} was made by ${last.script}. Give one of the two another id`]);
    if (last.code === code && changedFiles(folder, last.files).length === 0) return console.log(`${shown(recordPath)}: up to date`);
    const made = makeSounds(book), module = moduleOf(book, made, basename(path));
    const files = Object.fromEntries([[`${book.id}.ts`, module], ...made.map(({ file, bytes }) => [file, bytes])]);
    const foreign = Object.keys(files).filter((file) => !(file in last.files) && existsSync(join(folder, file)));
    if (foreign.length) throw new AssetError(foreign.map((file) => `${shown(join(folder, file))} is there already, and this script did not make it. Take another name or folder`));

    mkdirSync(folder, { recursive: true });
    // The record comes first, so that after a stop in the middle the files still belong to this script
    const record = { script: origin, code, files: Object.fromEntries(Object.entries(files).map(([file, content]) => [file, hashOf(content)])) };
    writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`);
    for (const [file, content] of Object.entries(files)) writeFileSync(join(folder, file), content);
    for (const file of Object.keys(last.files)) if (!(file in files)) rmSync(join(folder, file), { force: true });
    const bytes = made.reduce((sum, sound) => sum + sound.bytes.length, 0);
    console.log(`${tableOf(made)}\n${shown(folder)}: ${made.length} files, ${Math.round(bytes / 1024)} KB`);
  } catch (error) {
    if (!(error instanceof AssetError)) throw error;
    console.error(`${book.id}: not made, and the last sounds were kept\n${error.problems.map((problem) => `  ${problem}`).join("\n")}`);
    process.exitCode = 1;
  }
}

/** What is out of date in a record, for `build.mjs --check`. */
export function recordProblems(path) {
  const folder = dirname(path), { script, code, files } = readRecord(path);
  if (script === null) return ["it cannot be read"];
  const from = resolve(folder, script);
  if (!existsSync(from)) return [`there is no ${script}, which made it`];
  if (codeOf(from) !== code) return [`${script} has changed since. Run arcane run ${shown(from)}`];
  return changedFiles(folder, files).map((file) => `${file} is missing, or is not what ${script} made. Run arcane run ${shown(from)}`);
}
