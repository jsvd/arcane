// Node 24. Build sprite sheets from *.assets.json files. Uses no network and no packages.
// `arcane assets` runs this in a game.
// node runtime/assets/build.mjs [folder or manifest...]          build what changed. Default: the current folder
// node runtime/assets/build.mjs --check [folder or manifest...]  write nothing, and fail if a build would, or if sounds are older than their script
// node runtime/assets/build.mjs --page <file.png> [folder or manifest...]
//                                                                also draw everything on one page, to look at
// node runtime/assets/build.mjs --generate <source> --adapter <file.mjs> <manifest>
//                                                                run a tool outside the engine and keep its result
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { buildAssets, generateSource } from "./build.ts";
import { recordProblems } from "./booth.mjs";
import { AssetError, parseManifest } from "./manifest.ts";
import { pageOf, picturesOf } from "./page.ts";
import { parseStyle } from "./style.ts";
import { decodePng, encodePng } from "./png.mjs";

/** The folder of a manifest, as the build sees it. */
export function openWorkspace(folder) {
  const read = (path) => existsSync(join(folder, path)) ? readFileSync(join(folder, path)) : null;
  return {
    text: (path) => read(path)?.toString("utf8") ?? null,
    image(path) {
      const bytes = read(path);
      return bytes && decodePng(bytes);
    },
    write(path, content) {
      const target = join(folder, path);
      mkdirSync(dirname(target), { recursive: true });
      // A rename replaces the file at once. The name must not end in .ts, which would start a hot reload.
      const partial = `${target}.partial`;
      writeFileSync(partial, typeof content === "string" ? content : encodePng(content));
      renameSync(partial, target);
    },
    remove: (path) => rmSync(join(folder, path)),
    list: (path) => existsSync(join(folder, path)) ? readdirSync(join(folder, path)) : [],
    // Pixels and not file bytes, because another version of zlib packs the same pixels in another way.
    hash: (content) => typeof content === "string"
      ? createHash("sha256").update(content).digest("hex")
      : createHash("sha256").update(`${content.width} x ${content.height}\n`).update(content.data).digest("hex"),
  };
}

/** The same workspace, except that nothing is written. Later reads see what would have been. */
function dryRun(files) {
  const written = new Map();
  const read = (path, kind) => {
    const content = written.get(path);
    return content === undefined ? files[kind](path) : content;
  };
  return {
    ...files,
    text: (path) => read(path, "text"),
    image: (path) => read(path, "image"),
    write: (path, content) => written.set(path, content),
    remove: (path) => written.set(path, null),
  };
}

/** Manifests of sheets, and records of the sounds that a script has made. */
function findManifests(path) {
  if (!existsSync(path)) throw new AssetError([`There is no ${path}`]);
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return /^\.|^(node_modules|target)$/.test(entry.name) ? [] : findManifests(join(path, entry.name));
    return /\.(assets|sounds)\.json$/.test(entry.name) ? [join(path, entry.name)] : [];
  });
}

/** Imports of files. A name in a comment that is no file is left out, and one too many does no harm. */
const IMPORTS = /(?:\bfrom|\bimport)\s*\(?\s*["'](\.[^"']+)["']/g;

/** The engine. A new version of it is no reason to make all pictures and sounds of a game again. */
const ENGINE = realpathSync(join(import.meta.dirname, ".."));

/** `style.json` in a folder or in one above it, up to the folder with the package.json. Null without one. */
export function styleFor(folder) {
  for (let at = resolve(folder); ; at = dirname(at)) {
    const path = join(at, "style.json");
    if (existsSync(path)) { const text = readFileSync(path, "utf8").replaceAll("\r\n", "\n"); return { path, text, style: parseStyle(text) }; }
    if (existsSync(join(at, "package.json")) || dirname(at) === at) return null;
  }
}

/** A hash of a script and of all files of the game that it imports. */
export function codeOf(script, style = null) {
  const files = [script];
  const hash = createHash("sha256").update(style?.text ?? "");
  for (const file of files) {
    // Git may write other line ends on Windows
    const text = readFileSync(file, "utf8").replaceAll("\r\n", "\n");
    hash.update(text).update("\0");
    for (const [, name] of text.matchAll(IMPORTS)) {
      const other = resolve(file, "..", name);
      if (existsSync(other) && !files.includes(other) && !realpathSync(other).startsWith(ENGINE + sep)) files.push(other);
    }
  }
  return hash.digest("hex").slice(0, 12);
}

/** What a script in `tools/` paints is only made by the script. So say when it, or a file that it imports, has changed. */
function scriptProblems(path) {
  const { sources } = parseManifest(readFileSync(path, "utf8"));
  const params = Object.values(sources).find(({ generator }) => generator === "sculpt")?.params;
  if (!params) return [];
  const script = resolve(dirname(path), params.script);
  if (!existsSync(script)) return [`There is no ${params.script}, which painted it`];
  return codeOf(script, styleFor(dirname(path))) === params.code ? [] : [`${params.script} or style.json has changed since. Run arcane run ${relative(".", script)}`];
}

/** Build one manifest and say what was made. Returns its definition, or null if anything is wrong. */
export function buildManifest(path, { check }) {
  const files = openWorkspace(dirname(path));
  const shown = relative(".", path);
  try {
    const { definition, made, kept, changed } = buildAssets(check ? dryRun(files) : files, basename(path));
    if (check && changed.length) {
      console.log(`${shown}: out of date. A build would change ${changed.join(", ")}`);
      process.exitCode = 1;
    } else {
      console.log(`${shown}: ${made.length ? `made ${made.join(", ")}` : "up to date"}${made.length && kept.length ? `. Kept ${kept.join(", ")}` : ""}`);
    }
    return definition;
  } catch (error) {
    if (!(error instanceof AssetError)) throw error;
    console.error(`${shown}: not built, and the last build was kept\n${error.problems.map((problem) => `  ${problem}`).join("\n")}`);
    process.exitCode = 1;
    return null;
  }
}

async function main(args) {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true,
    options: { check: { type: "boolean" }, page: { type: "string" }, generate: { type: "string" }, adapter: { type: "string" } },
  });
  const found = (positionals.length ? positionals : ["."]).flatMap(findManifests);
  if (found.length === 0) throw new AssetError(["No *.assets.json file found"]);
  const records = found.filter((path) => path.endsWith(".sounds.json")), manifests = found.filter((path) => !records.includes(path));
  if (values.generate !== undefined) {
    if (!values.adapter || manifests.length !== 1) throw new AssetError(["--generate needs --adapter <file.mjs> and one manifest"]);
    const { default: adapter } = await import(pathToFileURL(resolve(values.adapter)).href);
    await generateSource(openWorkspace(dirname(manifests[0])), basename(manifests[0]), values.generate, adapter);
    console.log(`${manifests[0]}: ${values.generate} was generated. Look at it, then build`);
    return;
  }
  const shown = [];
  for (const path of manifests) {
    const definition = buildManifest(path, { check: values.check });
    if (!definition) continue;
    for (const problem of scriptProblems(path)) {
      console.error(`${relative(".", path)}: out of date. ${problem}`);
      process.exitCode = 1;
    }
    if (values.page !== undefined) shown.push(...picturesOf(definition, (file) => openWorkspace(dirname(path)).image(`built/${file}`)));
  }
  for (const path of records) {
    const problems = recordProblems(path);
    if (problems.length) process.exitCode = 1;
    for (const problem of problems) console.error(`${relative(".", path)}: out of date. ${problem}`);
    if (!problems.length) console.log(`${relative(".", path)}: up to date`);
  }
  if (values.page !== undefined) {
    mkdirSync(dirname(resolve(values.page)), { recursive: true });
    writeFileSync(values.page, encodePng(pageOf(shown)));
    console.log(`${values.page}: ${shown.length} sprites. Look at it`);
  }
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    if (!(error instanceof AssetError)) throw error;
    console.error(error.message);
    process.exitCode = 1;
  }
}
