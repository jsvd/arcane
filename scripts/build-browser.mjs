// Node 24. Build a game as static files that a browser can play.
//
//   node scripts/build-browser.mjs <entry.ts> --out <folder> [--title <text>] [--include <file or folder>]...
//                                  [--allow <feature>]... [--debug]
//
// The entry is the file that `arcane dev` takes. The build plays its first two seconds without a window to
// see which modules, images, sounds and engine features it uses. It stops if a browser cannot show one of
// them: --allow says that this is fine. Files that the game loads later have to be named with --include,
// relative to the entry. --debug keeps the agent protocol, for tests. See docs/browser.md.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, globSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const runtime = join(root, "runtime");

/** The glyphs of the built-in font in font.rs, as hexadecimal digits. */
export function builtInGlyphs() {
  const source = readFileSync(join(root, "core/src/renderer/font.rs"), "utf8");
  // Comments hold brackets and other characters of the font
  const table = source.replace(/\/\/.*/g, "").match(/const FONT_DATA: \[u8; 768\] = \[([^\]]*)\]/)?.[1];
  const bytes = table?.match(/0x[0-9A-Fa-f]{2}/g) ?? [];
  if (bytes.length !== 768) throw new Error(`font.rs has ${bytes.length} bytes of glyphs where 768 were expected`);
  return bytes.map((byte) => byte.slice(2)).join("").toLowerCase();
}

const shader = (name) => readFileSync(join(root, `core/src/renderer/shaders/${name}.wgsl`), "utf8");
const slashes = (path) => path.split(sep).join("/");
const inside = (path, folder) => path.startsWith(folder + sep);
const TEXT = /\.(json|txt|csv|fnt|wgsl|md)$/;
const escapeHtml = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** What the game loads and draws in its first frames, from a process of its own. */
function probe(entry, debug) {
  const child = spawnSync(process.execPath, [join(root, "scripts/browser/probe.mjs"), entry, debug ? "debug" : "public"], {
    encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "ignore", "pipe", "pipe"],
  });
  if (child.error) throw child.error;
  if (child.status !== 0) {
    // Node prints a warning and the line of source first
    const reason = /^\w*Error\b[\s\S]*/m.exec(child.stderr)?.[0] ?? child.stderr;
    throw new Error(`The game does not run in a browser build. ${reason.trim()}`);
  }
  return JSON.parse(child.output[3]);
}

/** Where each module goes in the build. */
function placeModules(modules) {
  const game = modules.map(({ path }) => path).filter((path) => !inside(path, runtime));
  let folder = dirname(game[0]);
  while (!game.every((path) => inside(path, folder))) folder = dirname(folder);
  return new Map(modules.map(({ path }) => {
    if (!path.endsWith(".ts")) throw new Error(`${path} cannot be built. Only .ts modules can`);
    const place = inside(path, runtime) ? join("engine", relative(runtime, path)) : join("game", relative(folder, path));
    return [path, slashes(place).replace(/\.ts$/, ".js")];
  }));
}

/** Remove the types of a module, and point its imports to the files of the build. */
function buildModule({ path, imports }, places) {
  let code = stripTypeScriptTypes(readFileSync(path, "utf8"));
  for (const [specifier, target] of Object.entries(imports)) {
    const to = slashes(relative(dirname(places.get(path)), places.get(target)));
    const quoted = new RegExp(`(\\bfrom\\s*|\\bimport\\s*\\(?\\s*)(["'])${escapeRegExp(specifier)}\\2`, "g");
    code = code.replace(quoted, (_, before) => `${before}"${to.startsWith(".") ? to : `./${to}`}"`);
  }
  return code;
}

/** Build a game. Returns the files with their contents, and what the player will not see. */
export function buildBrowser({ entry, title = "Arcane", include = [], allow = [], debug = false }) {
  entry = resolve(entry);
  if (!existsSync(entry)) throw new Error(`${entry} does not exist`);
  const { modules, assets, unsupported } = probe(entry, debug);
  const refused = unsupported.filter(({ feature }) => !allow.includes(feature));
  if (refused.length) {
    throw new Error(["A browser cannot show everything that this game uses:",
      ...refused.map(({ feature, effect }) => `  ${feature}: ${effect}`),
      `To build it anyway, add ${refused.map(({ feature }) => `--allow ${JSON.stringify(feature)}`).join(" ")}`].join("\n"));
  }

  const files = new Map();
  const places = placeModules(modules);
  for (const module of modules) files.set(places.get(module.path), buildModule(module, places));

  const base = dirname(entry);
  const paths = new Set(assets);
  for (const path of include) {
    const full = join(base, path);
    if (!existsSync(full)) throw new Error(`--include ${path}: ${full} does not exist`);
    if (!statSync(full).isDirectory()) paths.add(path);
    else for (const file of globSync("**/*", { cwd: full })) if (statSync(join(full, file)).isFile()) paths.add(slashes(join(path, file)));
  }
  for (const path of paths) {
    const full = resolve(base, path);
    if (!inside(full, base)) throw new Error(`${path} is outside the folder of the entry, so a page cannot load it`);
    if (!existsSync(full)) throw new Error(`The game loads ${path}, and ${full} does not exist`);
    files.set(`files/${path}`, readFileSync(full));
  }

  files.set("native.js", `// From core/src/renderer
export const shaders = ${JSON.stringify({ sprite: shader("sprite"), material: shader("material"), geom: shader("geom"), msdf: shader("msdf") })};
export const glyphs = "${builtInGlyphs()}";
`);
  files.set("main.js", `import { start } from "./${places.get(join(runtime, "browser/start.ts"))}";
import { glyphs, shaders } from "./native.js";
start({
  load: () => import("./${places.get(entry)}"), files: new URL("files/", import.meta.url).href,
  texts: ${JSON.stringify([...paths].filter((path) => TEXT.test(path)).sort())}, shaders, glyphs,${debug ? "\n  debug: (page) => { window.__arcanePage = page; }," : ""}
});
`);

  // The folder is named after its contents, so that a browser never mixes the files of two builds
  const hash = createHash("sha256");
  const sorted = [...files].sort(([a], [b]) => a < b ? -1 : 1);
  for (const [path, content] of sorted) hash.update(`${path}\0`).update(content).update("\0");
  const folder = `build-${hash.digest("hex").slice(0, 12)}`;
  const built = new Map(sorted.map(([path, content]) => [`${folder}/${path}`, Buffer.from(content)]));
  // Without the list, the browser would find the modules one import after the other
  const preload = sorted.filter(([path]) => path.endsWith(".js") && !path.startsWith("files/"))
    .map(([path]) => `<link rel="modulepreload" href="${folder}/${path}">`).join("\n");
  const page = readFileSync(join(root, "scripts/browser/index.html"), "utf8")
    .replace("{{title}}", () => escapeHtml(title)).replace("{{preload}}", () => preload).replace("{{main}}", `${folder}/main.js`);
  built.set("index.html", Buffer.from(page));
  return { files: built, unsupported };
}

/** Write a build. An old build in the folder is replaced. A folder with anything else is refused. */
export function writeBuild(files, out) {
  out = resolve(out);
  if (existsSync(out)) {
    const others = globSync("{*,.*}", { cwd: out }).filter((name) => ![".", "..", "index.html"].includes(name) && !/^build-[0-9a-f]{12}$/.test(name));
    if (others.length) throw new Error(`${out} has other files, such as ${others[0]}. Choose an empty folder`);
  }
  const next = `${out}.next`;
  rmSync(next, { recursive: true, force: true });
  for (const [path, content] of files) {
    mkdirSync(dirname(join(next, path)), { recursive: true });
    writeFileSync(join(next, path), content);
  }
  rmSync(out, { recursive: true, force: true });
  renameSync(next, out);
}

if (import.meta.main) {
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: {
        out: { type: "string" }, title: { type: "string" }, debug: { type: "boolean" },
        include: { type: "string", multiple: true }, allow: { type: "string", multiple: true },
      },
    });
    if (positionals.length !== 1 || !values.out) throw new Error("Usage: node scripts/build-browser.mjs <entry.ts> --out <folder>");
    const { files, unsupported } = buildBrowser({ entry: positionals[0], ...values });
    writeBuild(files, values.out);
    const bytes = [...files.values()].reduce((sum, { length }) => sum + length, 0);
    console.log(`${values.out}: ${files.size} files, ${Math.round(bytes / 1024)} KB`);
    for (const { feature, effect } of unsupported) console.log(`Not in the browser: ${feature}. ${effect}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
