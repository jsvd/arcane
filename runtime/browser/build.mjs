// Node 24. Build a game as static files that a browser can play. `arcane web` runs this in a game.
//
//   node runtime/browser/build.mjs <entry.ts> --out <folder> [--title <text>] [--icon <file.png>]
//                                  [--words <file.json>] [--include <file or folder>]... [--allow <feature>]... [--debug] [--flat]
//
// It needs only the runtime folder that it lies in, so it is the same in a project and in the repository of the
// engine. The entry is the file that `arcane dev` takes. The build plays its first two seconds without a window to
// see which modules, images, sounds and engine features it uses. It stops if a browser cannot show one of
// them: --allow says that this is fine. Files that the game loads later have to be named with --include,
// relative to the entry. --debug keeps the agent protocol, for tests. --flat puts the files next to the page, always
// with the same names, for `arcane web --one-script`, which then joins the modules.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, globSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { makeIcons } from "./icon.mjs";
import { ENGLISH, parseWords } from "./words.ts";

const here = dirname(fileURLToPath(import.meta.url));
const runtime = join(here, "..");

const slashes = (path) => path.split(sep).join("/");
const inside = (path, folder) => path.startsWith(folder + sep);
const TEXT = /\.(json|txt|csv|fnt|wgsl|md)$/;
const escapeHtml = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** What the game loads and draws in its first frames, from a process of its own. */
function probe(entry, debug) {
  const child = spawnSync(process.execPath, [join(here, "probe.mjs"), entry, debug ? "debug" : "public"], {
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

/** The folder, or the nearest one above it, that holds all paths. */
function shared(folder, paths) {
  while (!paths.every((path) => inside(path, folder))) folder = dirname(folder);
  return folder;
}

/** The nearest folder above that has a package.json. Without one, the folder itself. */
function projectOf(folder) {
  for (let at = folder; at !== dirname(at); at = dirname(at)) if (existsSync(join(at, "package.json"))) return at;
  return folder;
}

/** Where each module goes in the build. */
function placeModules(modules) {
  const game = modules.map(({ path }) => path).filter((path) => !inside(path, runtime));
  const folder = shared(dirname(game[0]), game);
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

function iconsFrom(path, background) {
  if (!existsSync(path)) throw new Error(`--icon: ${path} does not exist`);
  try {
    return makeIcons(readFileSync(path), background);
  } catch (error) {
    throw new Error(`--icon ${path}: ${error.message}`);
  }
}

/** What the page itself says, by language. */
function wordsFrom(path) {
  if (!existsSync(path)) throw new Error(`--words: ${path} does not exist`);
  try {
    return parseWords(JSON.parse(readFileSync(path, "utf8")));
  } catch (error) {
    throw new Error(`--words ${path}: ${error.message}`);
  }
}

/** Build a game. Returns the files with their contents, and what the player will not see. */
export function buildBrowser({ entry, title = "Arcane", icon, words: wordsFile, include = [], allow = [], debug = false, flat = false }) {
  entry = resolve(entry);
  if (!existsSync(entry)) throw new Error(`${entry} does not exist`);
  const words = wordsFile === undefined ? { en: ENGLISH } : wordsFrom(resolve(wordsFile));
  const { layout, modules, assets, unsupported } = probe(entry, debug);
  const refused = unsupported.filter(({ feature }) => !allow.includes(feature));
  if (refused.length) {
    throw new Error(["A browser cannot show everything that this game uses:",
      ...refused.map(({ feature, effect }) => `  ${feature}: ${effect}`),
      `To build it anyway, add ${refused.map(({ feature }) => `--allow ${JSON.stringify(feature)}`).join(" ")}`].join("\n"));
  }

  let files = new Map();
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
  const project = projectOf(base);
  const loaded = [...paths].map((path) => resolve(base, path));
  [...paths].forEach((path, i) => {
    if (isAbsolute(path)) throw new Error(`${path} is an absolute path, which a page cannot load. Use one from the folder of the entry`);
    if (!inside(loaded[i], project)) throw new Error(`${path} is outside ${project}, so it is not published with the game`);
    if (!existsSync(loaded[i])) throw new Error(`The game loads ${path}, and ${loaded[i]} does not exist`);
  });
  // The entry can load files from folders beside its own, such as ../assets
  const folder = shared(base, loaded);
  const place = (path) => slashes(join("files", relative(folder, path)));
  for (const path of loaded) files.set(place(path), readFileSync(path));

  files.set("main.js", `import { start } from "./${places.get(join(runtime, "browser/start.ts"))}";
start({
  load: () => import("./${places.get(entry)}"), files: new URL("${place(base)}/", import.meta.url).href,
  texts: ${JSON.stringify([...paths].filter((path) => TEXT.test(path)).sort())},
  layout: ${JSON.stringify(layout)},${wordsFile === undefined ? "" : `\n  words: ${JSON.stringify(words)},`}${debug ? "\n  debug: (page) => { window.__arcanePage = page; }," : ""}
});
`);

  const { r, g, b } = layout.background;
  const color = `rgb(${[r, g, b].map((channel) => Math.round(channel * 255)).join(", ")})`;
  // For a phone that puts the game on its home screen, where it runs without the bars of the browser
  const icons = icon === undefined ? new Map() : iconsFrom(resolve(icon), layout.background);
  for (const [size, png] of icons) files.set(`icon-${size}.png`, png);
  files.set("manifest.json", JSON.stringify({
    // This file lies in a folder that changes with each build, and the page above it
    name: title, ...(flat ? { id: "./", start_url: "./", scope: "./" } : { id: "../", start_url: "../", scope: "../" }), display: "fullscreen", background_color: color, theme_color: color,
    icons: [...icons.keys()].map((size) => ({ src: `icon-${size}.png`, sizes: `${size}x${size}`, type: "image/png" })),
  }));

  /** All files with the page that starts them. `folder` is empty or ends in a slash. */
  const withPage = (folder) => {
    const built = new Map([...files].map(([path, content]) => [`${folder}${path}`, Buffer.from(content)]));
    // Without the list, the browser would find the modules one import after the other
    const preload = [...files.keys()].filter((path) => path.endsWith(".js") && !path.startsWith("files/"))
      .map((path) => `<link rel="modulepreload" href="${folder}${path}">`).join("\n");
    const links = [`<link rel="manifest" href="${folder}manifest.json">`,
      icons.size ? `<link rel="icon" href="${folder}icon-192.png">\n<link rel="apple-touch-icon" href="${folder}icon-180.png">` : `<link rel="icon" href="data:,">`];
    // Without a script the page cannot ask for the language, so it says it in all of them
    const noScript = Object.entries(words).map(([language, { noScript }]) => `<span lang="${language}">${escapeHtml(noScript)}</span>`).join("<br>");
    built.set("index.html", Buffer.from(readFileSync(join(here, "index.html"), "utf8")
      .replace("{{background}}", color)
      .replaceAll("{{title}}", () => escapeHtml(title)).replace("{{links}}", links.join("\n")).replace("{{noScript}}", () => noScript).replace("{{preload}}", () => preload).replace("{{main}}", `${folder}main.js`)));
    return { files: built, unsupported };
  };
  if (flat) return withPage("");

  // The folder is named after its contents, so that a browser never mixes the files of two builds
  const hash = createHash("sha256");
  files = new Map([...files].sort(([a], [b]) => a < b ? -1 : 1));
  for (const [path, content] of files) hash.update(`${path}\0`).update(content).update("\0");
  return withPage(`build-${hash.digest("hex").slice(0, 12)}/`);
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
        out: { type: "string" }, title: { type: "string" }, icon: { type: "string" }, words: { type: "string" }, debug: { type: "boolean" }, flat: { type: "boolean" },
        include: { type: "string", multiple: true }, allow: { type: "string", multiple: true },
      },
    });
    if (positionals.length !== 1 || !values.out) throw new Error("Usage: node runtime/browser/build.mjs <entry.ts> --out <folder>");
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
