// Turns the TypeScript of the engine, the studio and each version of a game into modules for a browser.
// The engine and the studio are shared by all versions: a page can only have one host, and one copy of `step`.
import { existsSync, readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { dirname, join, normalize, relative, sep } from "node:path";

const slashes = (path) => path.split(sep).join("/");
const IMPORT = /^(?!\s*(?:\*|\/\/)).*?(?:\bfrom\s*|\bimport\s*\(?\s*)(["'])(\.[^"']+\.ts|@arcane(?:-engine)?\/runtime\/[^"']+)\1/gm;

/**
 * What a game means by "@arcane/runtime/sim", as a path in Arcane. The page takes the place of its agent tools: it wants
 * what the game gives to `registerAgent`. Null: it is not a part of the engine.
 */
export function engineFile(specifier) {
  const name = /^@arcane(?:-engine)?\/runtime\/(.+)$/.exec(specifier)?.[1];
  if (!name) return null;
  return name === "agent" ? "scripts/studio/registered.ts" : `runtime/${name.endsWith(".ts") ? name : `${name}/index.ts`}`;
}

/** The address of a file, from the place that holds `code/`. `version` is the folder of one version of the game. */
export function addressOf(path, version) {
  const [root, inRoot] = path.startsWith("runtime/") ? ["engine", path.slice("runtime/".length)]
    : path === "scripts/studio/gatehouse.ts" || !path.startsWith("scripts/studio/") ? [version, path] : ["studio", path.slice("scripts/studio/".length)];
  return `code/${root}/${inRoot.replace(/\.ts$/, ".js")}`;
}

/** The file behind an address: its path in the project, and the version it is from. */
export function fileOf(address) {
  const [, root, ...rest] = address.split("/");
  const path = rest.join("/").replace(/\.js$/, ".ts");
  if (root === "engine") return { path: `runtime/${path}`, version: null };
  if (root === "studio") return { path: `scripts/studio/${path}`, version: null };
  return { path, version: root };
}

/** The module at an address, and the addresses that it imports. Null: there is no such file. */
export function moduleAt(address, { project, versions }) {
  const { path, version } = fileOf(address);
  const folder = version === null ? project : join(versions, version);
  const file = join(folder, path);
  if (normalize(file) !== file || !file.startsWith(folder + sep) || !path.endsWith(".ts") || !existsSync(file)) return null;
  const imports = [];
  // Types become spaces, so lines stay the same as in the source
  const code = stripTypeScriptTypes(readFileSync(file, "utf8")).replace(IMPORT, (line, _, specifier) => {
    const to = addressOf(engineFile(specifier) ?? slashes(join(dirname(path), specifier)), version);
    imports.push(to);
    const from = slashes(relative(dirname(address), to));
    return line.replace(specifier, from.startsWith(".") ? from : `./${from}`);
  });
  return { code, imports };
}

/** Everything that these modules need, as a map from address to code. */
export function collect(addresses, folders) {
  const files = new Map();
  const waiting = [...addresses];
  for (let address = waiting.pop(); address; address = waiting.pop()) {
    if (files.has(address)) continue;
    const found = moduleAt(address, folders);
    if (!found) throw new Error(`${address} is needed, but there is no such file`);
    files.set(address, found.code);
    waiting.push(...found.imports);
  }
  return files;
}
