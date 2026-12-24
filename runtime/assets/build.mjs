// Node 24. Build sprite sheets from *.assets.json files. Uses no network and no packages.
// node runtime/assets/build.mjs [folder or manifest...]          build what changed. Default: the current folder
// node runtime/assets/build.mjs --check [folder or manifest...]  write nothing, and fail if a build would
// node runtime/assets/build.mjs --generate <source> --adapter <file.mjs> <manifest>
//                                                                run a tool outside the engine and keep its result
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { buildAssets, generateSource } from "./build.ts";
import { AssetError } from "./manifest.ts";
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

function findManifests(path) {
  if (!existsSync(path)) throw new AssetError([`There is no ${path}`]);
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return /^\.|^(node_modules|target)$/.test(entry.name) ? [] : findManifests(join(path, entry.name));
    return entry.name.endsWith(".assets.json") ? [join(path, entry.name)] : [];
  });
}

async function main(args) {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true,
    options: { check: { type: "boolean" }, generate: { type: "string" }, adapter: { type: "string" } },
  });
  const manifests = (positionals.length ? positionals : ["."]).flatMap(findManifests);
  if (manifests.length === 0) throw new AssetError(["No *.assets.json file found"]);
  if (values.generate !== undefined) {
    if (!values.adapter || manifests.length !== 1) throw new AssetError(["--generate needs --adapter <file.mjs> and one manifest"]);
    const { default: adapter } = await import(pathToFileURL(resolve(values.adapter)).href);
    await generateSource(openWorkspace(dirname(manifests[0])), basename(manifests[0]), values.generate, adapter);
    console.log(`${manifests[0]}: ${values.generate} was generated. Look at it, then build`);
    return;
  }
  for (const path of manifests) {
    const files = openWorkspace(dirname(path));
    try {
      const { made, kept, changed } = buildAssets(values.check ? dryRun(files) : files, basename(path));
      if (values.check && changed.length) {
        console.log(`${path}: out of date. A build would change ${changed.join(", ")}`);
        process.exitCode = 1;
      } else {
        console.log(`${path}: ${made.length ? `made ${made.join(", ")}` : "up to date"}${made.length && kept.length ? `. Kept ${kept.join(", ")}` : ""}`);
      }
    } catch (error) {
      if (!(error instanceof AssetError)) throw error;
      console.error(`${path}: not built, and the last build was kept\n${error.problems.map((problem) => `  ${problem}`).join("\n")}`);
      process.exitCode = 1;
    }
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
