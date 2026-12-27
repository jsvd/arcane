// Node 24. One page with every picture, animation and sound of a game, and what is wrong with them.
// `arcane gallery` runs this in a game.
// node runtime/assets/gallery.mjs [folder]                      default: the current folder. Writes .arcane/assets.html
//   --play <entry.ts>   the game that is played to see what it loads. Default: src/visual.ts in the folder
//   --out <file.html>   another name for the page
//   --one-file          put pictures and sounds into the page, to send it to a phone
//   --check             write no page, and fail if something is missing or does not fit style.json
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { styleFor } from "./build.mjs";
import { galleryPage } from "./gallery-page.mjs";
import { decodePng } from "./png.mjs";
import { exceptionOf, lookOf, styleProblems } from "./style.ts";
import { decodeWav, loudnessOf, toDb } from "./wav.ts";

const PICTURES = [".png", ".jpg", ".jpeg", ".webp"], SOUNDS = [".wav", ".ogg", ".mp3"];
/** `generated` holds what sheets are built from, and `runtime` and `types` are the engine. */
const LEFT_OUT = /^(\..*|node_modules|dist|target|generated|runtime|types)$/;
const LICENSE = /^(licen[cs]e|credits|copying)(\.\w+)?$/i;
const slashes = (path) => path.split(sep).join("/");

function filesBelow(folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return LEFT_OUT.test(entry.name) ? [] : filesBelow(path);
    return [path];
  });
}

/** What a game asks for while it starts and in five seconds of play, as whole paths. */
function loadedBy(entry) {
  const { stdout, stderr } = spawnSync(process.execPath, ["--no-warnings", fileURLToPath(new URL("./gallery-play.mjs", import.meta.url)), entry], { encoding: "utf8", maxBuffer: 2 ** 28, timeout: 120_000 });
  try {
    const { files, stopped } = JSON.parse(stdout.trim().split("\n").at(-1));
    return { files: files.map((file) => resolve(dirname(entry), file)), stopped };
  } catch {
    return { files: [], stopped: stderr.trim().split("\n").at(-1) || "it did not answer" };
  }
}

/** The license file beside a file or in a folder above it, up to the folder of the game, whose own license is for the code. */
function licenseBeside(path, root) {
  for (let folder = dirname(path); folder !== root && folder.startsWith(root + sep); folder = dirname(folder)) {
    const name = readdirSync(folder).find((file) => LICENSE.test(file));
    if (!name) continue;
    const line = readFileSync(join(folder, name), "utf8").split("\n").map((text) => text.replace(/^[#*\s]+/, "").trim()).find(Boolean) ?? "";
    return { license: line.slice(0, 120), from: slashes(relative(root, join(folder, name))) };
  }
  return null;
}

const json = (path) => JSON.parse(readFileSync(path, "utf8"));

/** Everything about the assets below a folder. `entry` may be null. */
export async function collect(folder, entry) {
  const root = resolve(folder), all = filesBelow(root), named = (path) => slashes(relative(root, path));
  const files = all.filter((path) => [...PICTURES, ...SOUNDS].includes(extname(path).toLowerCase()));
  const manifests = all.filter((path) => path.endsWith(".assets.json")), records = all.filter((path) => path.endsWith(".sounds.json"));
  const played = entry && existsSync(entry) ? loadedBy(entry) : null, loaded = new Set(played?.files);
  const sources = all.filter((path) => path.endsWith(".ts") && !/\.(test|d)\.ts$/.test(path)).map((path) => ({ path, text: readFileSync(path, "utf8") }));

  /** What each file comes from, by its path. */
  const origin = new Map(), animations = new Map(), inputs = new Set(), maps = new Set();
  for (const path of manifests) {
    const at = dirname(path), { id, sources: from } = json(path), module = join(at, "built", `${id}.ts`);
    for (const { file, fixes = [] } of Object.values(from)) for (const input of [file, ...fixes.map((fix) => fix.file)]) if (input) inputs.add(join(at, input));
    if (!existsSync(module)) continue;
    const def = Object.values(await import(pathToFileURL(module).href))[0];
    const params = Object.values(from).find(({ params }) => params?.script)?.params;
    const about = {
      made: params ? slashes(relative(root, resolve(at, params.script))) : named(path), module,
      license: [...new Set(Object.values(from).map(({ license }) => license))].join(", "),
      origin: [...new Set(Object.values(from).map(({ origin }) => origin))].join(". "),
    };
    for (const sheet of [def.primarySheet, ...Object.values(def.channels ?? {})]) origin.set(join(at, "built", sheet), about);
    for (const map of Object.values(def.channels ?? {})) maps.add(join(at, "built", map));
    const frames = (sprite) => sprite.frames ?? [sprite];
    animations.set(join(at, "built", def.primarySheet), Object.entries(def.sprites).map(([name, sprite]) => ({ name, fps: sprite.fps ?? 0, frames: frames(sprite).map(({ x, y, w, h }) => [x, y, w, h]) })));
  }
  for (const path of records) {
    const at = dirname(path), { script, files: own } = json(path), made = slashes(relative(root, resolve(at, script)));
    const module = join(at, Object.keys(own).find((file) => file.endsWith(".ts")));
    for (const file of Object.keys(own)) origin.set(join(at, file), { made, module, license: "Made by a script of this game", origin: "" });
  }

  /** `loaded` in what was played, `named` in the source although it was not loaded, or `nowhere`. */
  const useOf = (path) => {
    if (loaded.has(path)) return "loaded";
    const module = origin.get(path)?.module, name = basename(module ?? path);
    return sources.some((source) => source.path !== module && source.text.includes(name)) ? "named" : "nowhere";
  };
  /** What does not fit style.json. A normal or a glow map is no picture. */
  const strangeIn = (path) => {
    if (maps.has(path) || extname(path).toLowerCase() !== ".png") return [];
    const found = styleFor(dirname(path));
    if (!found || exceptionOf(found.style, named(path))) return [];
    try {
      return styleProblems(found.style, lookOf(decodePng(readFileSync(path))));
    } catch (error) {
      return [`it cannot be read: ${error.message}`];
    }
  };
  const assets = files.filter((path) => !inputs.has(path)).map((path) => {
    const about = origin.get(path), beside = about ? null : licenseBeside(path, root), sound = SOUNDS.includes(extname(path).toLowerCase());
    const wave = extname(path).toLowerCase() === ".wav" ? decodeWav(readFileSync(path)) : null;
    return {
      path: named(path), kind: sound ? "sound" : "picture", bytes: statSync(path).size, use: useOf(path),
      ...(sound ? {} : { strange: strangeIn(path) }),
      made: about?.made ?? null, license: about?.license ?? beside?.license ?? null, origin: about?.origin || beside?.from || null,
      ...(animations.has(path) ? { animations: animations.get(path) } : {}),
      ...(wave ? { seconds: Math.round((wave.values.length / wave.rate) * 100) / 100, loud: Math.round(toDb(Math.max(...loudnessOf(wave.values, 0.05, wave.rate))) * 10) / 10 } : {}),
    };
  }).sort((a, b) => a.path.localeCompare(b.path));
  const missing = [...loaded].filter((path) => !existsSync(path)).map(named);
  return { name: basename(root), root, assets, missing, played: played && { entry: named(entry), stopped: played.stopped } };
}

/** The same in words. */
export function galleryText({ assets, missing, played }) {
  const size = (bytes) => (bytes < 1e6 ? `${Math.ceil(bytes / 1000)} KB` : `${(bytes / 1e6).toFixed(1)} MB`);
  const of = (list) => `${list.length} files, ${size(list.reduce((sum, { bytes }) => sum + bytes, 0))}`;
  const kinds = ["picture", "sound"].map((kind) => assets.filter((asset) => asset.kind === kind));
  const lines = [`Pictures: ${of(kinds[0])}. ${kinds[0].reduce((sum, { animations = [] }) => sum + animations.length, 0)} sprites in built sheets`, `Sounds: ${of(kinds[1])}`];
  if (played) lines.push(played.stopped ? `${played.entry} stopped while it was played: ${played.stopped}` : `Loaded in five seconds of ${played.entry}, and so downloaded by a browser build: ${of(assets.filter(({ use }) => use === "loaded"))}`);
  else lines.push("No game was played, so nobody knows what it loads. Name its entry file with --play");
  lines.push(`Largest: ${[...assets].sort((a, b) => b.bytes - a.bytes).slice(0, 3).map(({ path, bytes }) => `${path} ${size(bytes)}`).join(", ") || "none"}`);
  const say = (title, list) => { if (list.length) lines.push(`${title}:`, ...list.slice(0, 20).map((path) => `  ${path}`), ...(list.length > 20 ? [`  and ${list.length - 20} more`] : [])); };
  say("Missing, although the game asked for it", missing);
  say("Does not fit style.json", assets.flatMap(({ path, strange = [] }) => strange.map((problem) => `${path}: ${problem}`)));
  say("Without a license", assets.filter(({ license }) => !license).map(({ path }) => path));
  say("Named nowhere in the source, and not loaded", assets.filter(({ use }) => use === "nowhere").map(({ path }) => path));
  if (played) say("Not loaded in what was played, but named in the source", assets.filter(({ use }) => use === "named").map(({ path }) => path));
  return lines.join("\n");
}

const TYPES = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".wav": "audio/wav", ".ogg": "audio/ogg", ".mp3": "audio/mpeg" };

async function main(args) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { play: { type: "string" }, out: { type: "string" }, "one-file": { type: "boolean" }, check: { type: "boolean" } } });
  const folder = positionals[0] ?? ".";
  if (!existsSync(folder)) throw new Error(`There is no ${folder}`);
  if (values.play && !existsSync(values.play)) throw new Error(`There is no ${values.play}`);
  const usual = join(folder, "src/visual.ts"), found = await collect(folder, resolve(values.play ?? usual));
  // For scripts: a missing file nobody can mean. A picture that does not fit only stops a check
  if (found.missing.length || (values.check && found.assets.some(({ strange = [] }) => strange.length))) process.exitCode = 1;
  if (values.check) return console.log(galleryText(found));
  const out = resolve(values.out ?? join(folder, ".arcane/assets.html"));
  const address = ({ path }) => values["one-file"]
    ? `data:${TYPES[extname(path).toLowerCase()]};base64,${readFileSync(join(found.root, path)).toString("base64")}`
    : slashes(relative(dirname(out), join(found.root, path))).split("/").map(encodeURIComponent).join("/");
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, galleryPage({ ...found, assets: found.assets.map((asset) => ({ ...asset, address: address(asset) })) }));
  console.log(`${galleryText(found)}\n${slashes(relative(".", out))}: open it in a browser`);
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
