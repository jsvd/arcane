// Node 24. Check that the guides name things that exist: links, files, modules, functions, commands and options.
//
//   node scripts/check-guides.mjs                   everything. Takes a few seconds, most of it for tsc
//   node scripts/check-guides.mjs --static          only what needs no tsc
//   node scripts/check-guides.mjs --binary <file>   also compare the commands with `arcane help` of this binary
//
// Exits 1 with file, line, reason and a suggestion for each problem, and 77 if tsc is not there.
// Commands in the guides are read, never run. TypeScript examples that are complete are loaded without a window.
//
// It cannot tell whether a sentence is true. docs/documentation-refresh.md lists what a person has to read.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import { checks } from "./verify.mjs";

const root = join(import.meta.dirname, "..");
const TEMPLATE = "templates/default/";
const TYPES = `${TEMPLATE}types/`;

/** These tell what was. Their links have to work, and they may name what is gone. */
const HISTORY = [/^CHANGELOG\.md$/, /^docs\/(roadmap|technical-decisions)\.md$/, /^docs\/(audits|rfcs)\//];

/** Correct on purpose: `text` is in the line that would be a problem. An entry that is no longer needed is a problem too. */
export const INTENDED = [
  { file: ".claude/agents/arcane-tester.md", text: "so `cargo check --no-default-features` checks a build that has it", why: "Warns about this command" },
  { file: "docs/agent-tooling.md", text: "New games get their own helpers", why: "Names the skills of the game template" },
  // `example`: found by tsc
  { file: "templates/default/docs/sculpting.md", text: "await sculpt(import.meta.url, {", why: "A script for Node, where a module has an address. scripts/sculpt.test.mjs runs it", example: true },
  { file: "templates/default/docs/making-sounds.md", text: "await sounds(import.meta.url, {", why: "A script for Node. scripts/sounds.test.mjs runs it", example: true },
  { file: "templates/default/docs/making-sounds.md", text: "await listen(import.meta.url, {", why: "The same", example: true },
  { file: "templates/default/docs/simulation.md", text: "enemy: { id: EnemyId; hp: number; poison: number };", why: "One line of a type, to show what to add", example: true },
  { file: "templates/default/docs/testing.md", text: "playCorpus(stronger, plan)", why: "tsc cannot infer the plan, because `game` is in another file and unknown here", example: true },
];

const run = (command, args, options) => spawnSync(command, args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28, ...options });

/** The repository as it is on disk. `changes` replaces or adds files, for tests. */
export function repository(changes = {}) {
  // New files count, so that the check can run before `git add`. Deleted ones do not
  const listed = run("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]).stdout.split("\0").filter(Boolean);
  const files = new Set([...listed.filter((file) => statSync(join(root, file), { throwIfNoEntry: false })), ...Object.keys(changes)]);
  for (const [file, text] of Object.entries(changes)) if (text === null) files.delete(file);
  const folders = new Set();
  for (const file of files) for (let at = dirname(file); at !== "."; at = dirname(at)) folders.add(at);
  const cache = new Map(Object.entries(changes));
  return {
    files, folders,
    has: (path) => files.has(path) || folders.has(path.replace(/\/$/, "")),
    read(file) {
      if (!cache.has(file)) cache.set(file, readFileSync(join(root, file), "utf8"));
      return cache.get(file);
    },
  };
}

// --- Suggestions ---

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

function closest(word, list) {
  const [best] = [...list].map((other) => [distance(word.toLowerCase(), other.toLowerCase()), other]).sort((a, b) => a[0] - b[0]);
  return best && best[0] <= Math.max(2, word.length / 3) ? best[1] : undefined;
}

const suggest = (word, list, what) => {
  const names = [...list].sort();
  const other = closest(word, names);
  if (other) return `Did you mean ${other}?`;
  return names.length > 40 ? `None of the ${names.length} known ${what} is close to it` : `Known ${what}: ${names.join(", ")}`;
};

function suggestFile(repo, path) {
  const name = path.replace(/\/$/, "").split("/").at(-1);
  const same = [...repo.files].filter((file) => file.endsWith(`/${name}`) || file === name);
  if (same.length > 0 && same.length < 4) return `It could be ${same.join(" or ")}`;
  const near = closest(path, repo.files);
  return near ? `Did you mean ${near}?` : "Name a file that is tracked, or remove the mention";
}

// --- Markdown ---

/** Remember results by text, because the tests check nearly the same files many times. */
const remember = (work) => {
  const known = new Map();
  return (text) => {
    if (!known.has(text)) known.set(text, work(text));
    return known.get(text);
  };
};

const wordsOf = remember((text) => [...new Set(text.match(/[A-Za-z_$][\w$]*/g))]);

/** Lines of prose, spans of inline code and fenced blocks, each with its line number. */
const parse = remember((text) => {
  const page = { prose: [], inline: [], fences: [], headings: new Set() };
  const lines = text.split("\n");
  const slugs = new Map();
  for (let i = 0; i < lines.length; i++) {
    const open = lines[i].match(/^\s*(`{3,}|~{3,})\s*([\w-]*)/);
    if (open) {
      const fence = { lang: open[2].toLowerCase(), line: i + 2, lines: [] };
      const close = new RegExp(`^\\s*${open[1][0]}{${open[1].length},}\\s*$`);
      while (++i < lines.length && !close.test(lines[i])) fence.lines.push(lines[i]);
      page.fences.push(fence);
      continue;
    }
    const heading = lines[i].match(/^#{1,6}\s+(.*?)\s*#*$/);
    if (heading) {
      const slug = heading[1].replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[`*]/g, "").toLowerCase()
        .replace(/[^\p{L}\p{N}_\- ]/gu, "").replace(/ /g, "-");
      const seen = slugs.get(slug) ?? 0;
      slugs.set(slug, seen + 1);
      page.headings.add(seen ? `${slug}-${seen}` : slug);
    }
    for (const [, id] of lines[i].matchAll(/<a (?:name|id)="([^"]+)"/g)) page.headings.add(id);
    for (const [, , code] of lines[i].matchAll(/(`+)(.+?)\1(?!`)/g)) page.inline.push({ line: i + 1, code: code.trim().replaceAll("\\|", "|") });
    page.prose.push({ line: i + 1, text: lines[i].replace(/(`+)(.+?)\1(?!`)/g, (code) => "`".repeat(code.length)) });
  }
  return page;
});

/** Commands of a shell block as lists of words. Good enough to read them. Nothing here runs one. */
export function commands(lines, first = 1) {
  const prompts = lines.some((line) => /^\s*\$ /.test(line));
  const found = [];
  for (let i = 0; i < lines.length; i++) {
    const line = first + i;
    if (prompts && !/^\s*\$ /.test(lines[i])) continue;
    let text = lines[i].replace(/^\s*\$ /, "");
    while (text.endsWith("\\") && i + 1 < lines.length) text = `${text.slice(0, -1)} ${lines[++i].trim()}`;
    let words = [], word = null, quote = "";
    const endWord = () => { if (word !== null) words.push(word); word = null; };
    const endCommand = () => { endWord(); if (words.length) found.push({ line, words }); words = []; };
    for (let at = 0; at < text.length; at++) {
      const char = text[at];
      if (quote) { if (char === quote) quote = ""; else word += char; }
      else if (char === "'" || char === '"') { quote = char; word ??= ""; }
      else if (char === "#" && word === null) break;
      else if (/\s/.test(char)) endWord();
      else if (char === "$" && text[at + 1] === "(") { endCommand(); at++; }
      else if (/[;|&()]/.test(char) && !(char === "&" && />$/.test(word ?? ""))) endCommand();
      else word = (word ?? "") + char;
    }
    endCommand();
  }
  return found;
}

// --- What the engine really has ---

const kebab = (name) => name.replace(/_/g, "-").replace(/(?<=[a-z])(?=[A-Z])/g, "-").toLowerCase();

/** Arguments of a clap struct or enum variant. */
function clapFields(lines, structs) {
  const surface = { options: new Map([["help", {}]]), positionals: [], passes: lines.some((line) => line.includes("trailing_var_arg")) };
  let attributes = "";
  for (const line of lines) {
    const field = line.match(/^\s*(\w+): (.+?),?$/);
    if (/^\s*#\[/.test(line)) attributes += line;
    if (!field) continue;
    const [, name, type] = field;
    if (attributes.includes("flatten")) {
      const other = structs[type.split("::").at(-1)];
      for (const [key, value] of other.options) surface.options.set(key, value);
      surface.positionals.push(...other.positionals);
    } else if (/\blong\b/.test(attributes)) {
      surface.options.set(attributes.match(/long = "([^"]+)"/)?.[1] ?? kebab(name), { value: type !== "bool", number: /\bu\d+\b/.test(type) });
    } else {
      surface.positionals.push({ name, required: !/^(Option|Vec)</.test(type) || attributes.includes("required = true"), many: type.startsWith("Vec<") });
    }
    attributes = "";
  }
  return surface;
}

/** Commands and options from the source of the CLI, so that nothing has to be built. */
export function commandSurface(repo) {
  const body = (text, start) => text.slice(text.indexOf(start)).split("\n}")[0].split("\n").slice(1).filter((line) => !/^\s*\/\//.test(line));
  const structs = { AskOptions: clapFields(body(repo.read("cli/src/commands/ask.rs"), "pub struct AskOptions {"), {}) };
  const surface = new Map([["help", { options: new Map(), positionals: [{ name: "command", many: true }] }]]);
  let name = "", fields = [];
  for (const line of body(repo.read("cli/src/main.rs"), "enum Commands {")) {
    const variant = line.match(/^ {4}(\w+)( \{|,)/);
    if (variant) { name = kebab(variant[1]); fields = []; }
    if (variant?.[2] === "," || /^ {4}\}/.test(line)) surface.set(name, clapFields(fields, structs));
    else if (!variant) fields.push(line);
  }
  return surface;
}

/** Compare the commands read from the source with those that a built binary prints. */
export function compareBinary(binary, surface) {
  const help = (...args) => {
    const { status, stdout, stderr } = run(binary, ["help", ...args]);
    if (status !== 0) throw new Error(`${binary} help ${args.join(" ")} failed: ${stderr}`);
    return stdout;
  };
  const names = [...help().split("Commands:")[1].split("\n\n")[0].matchAll(/^ {2}([a-z]\S*)/gm)].map((match) => match[1]);
  const show = (options, positionals) => `${[...options].sort().join(" ")} and ${positionals} arguments`;
  const problems = [];
  const report = (reason) => problems.push({ file: "cli/src/main.rs", line: 1, reason, fix: "Build the binary again. If it is new, commandSurface() in scripts/check-guides.mjs misreads the source" });
  if ([...names].sort().join() !== [...surface.keys()].sort().join()) report(`The binary has the commands ${names.join(", ")}, the source ${[...surface.keys()].join(", ")}`);
  for (const name of names.filter((other) => other !== "help" && surface.has(other))) {
    const text = help(name);
    const options = [...text.matchAll(/^\s+(?:-\w, )?--([\w-]+)/gm)].map((match) => match[1]);
    const positionals = text.match(/^Usage: .*$/m)[0].replace("[OPTIONS]", "").replace(/--\S+( <\w+>)?/g, "").match(/[<[][A-Z_]+[>\]]/g) ?? [];
    const [real, read] = [show(options, positionals.length), show(surface.get(name).options.keys(), surface.get(name).positionals.length)];
    if (real !== read) report(`arcane ${name}: the binary has ${real}, the source ${read}`);
  }
  return problems;
}

/** Public modules and the names that their generated declarations export. */
function declaredModules(repo) {
  const modules = new Map();
  for (const file of repo.files) {
    const name = file.startsWith(TYPES) && file.match(/([\w-]+)\.d\.ts$/)?.[1];
    if (!name) continue;
    const text = repo.read(file).replace(/\/\*[^]*?\*\//g, "");
    const names = new Set([...text.matchAll(/^\s*export (?:declare |abstract )*(?:function|const|let|type|interface|class|enum) (\w+)/gm)].map((match) => match[1]));
    for (const [, list] of text.matchAll(/^\s*export (?:type )?\{([^}]*)\}/gm)) for (const name of importedNames(list)) names.add(name.exported);
    modules.set(name, names);
  }
  return modules;
}

const importedNames = (list) => list.replace(/\/\/.*$/gm, "").split(",").map((part) => part.trim().replace(/^type /, "")).filter(Boolean)
  .map((part) => ({ name: part.split(" as ")[0].trim(), exported: part.split(" as ").at(-1).trim() }));

const between = (text, start, end) => text.split(start)[1]?.split(end)[0] ?? "";
const all = (text, pattern) => [...text.matchAll(pattern)].map((match) => match[1]);

/** Places that list every public module, by hand. */
const MODULE_LISTS = [
  ["scripts/generate-declarations.sh", (text) => all(text, /^ {2}"(\w+):/gm)],
  [`${TEMPLATE}docs/building.md`, (text) => all(between(text, "Imports use `@arcane/runtime/{module}`:", "How the Game Changes"), /`(\w+)`/g)],
  ["cli/src/commands/api.rs", (text) => all(between(text, "const MODULES", "\n];"), /^ {4}\("(\w+)",/gm)],
  [".claude/agents/ts-runtime.md", (text) => all(between(text, "## Your domain", "## From an action"), /`runtime\/(\w+)\/`/g).filter((name) => name !== "assets")],
];

// --- The checks ---

/** Files of the tree in the code map. Folders end with a slash. */
function mapEntries(repo) {
  const file = "docs/code-map.md";
  const fence = parse(repo.read(file)).fences[0];
  const stack = [], entries = [];
  fence.lines.forEach((text, i) => {
    const [, indent, name] = text.match(/^((?:│ {3}| {4})*)[├└]── (.+?)(?:\s+—.*)?$/) ?? [];
    if (!name) return;
    stack.length = indent.length / 4;
    for (const part of name.split(", ")) entries.push({ path: [...stack, part].join("/"), line: fence.line + i });
    stack.push(name.replace(/\/$/, ""));
  });
  return entries;
}

function checkCodeMap(repo, report) {
  const file = "docs/code-map.md";
  const entries = mapEntries(repo);
  for (const { path, line } of entries) if (!repo.has(path)) report(file, line, `${path} does not exist`, suggestFile(repo, path));
  const listed = new Map(entries.map(({ path, line }) => [path.replace(/\/$/, ""), line]));
  const parents = new Map(); // Folders of which the map lists the content, and the last line of each
  for (const [path, line] of listed) for (let at = dirname(path); at !== "."; at = dirname(at)) parents.set(at, line);
  const missing = new Map();
  for (const path of repo.files) {
    // `target` holds two files that a build left behind
    if (/\.test\.\w+$|(^|\/)target\/|(^|\/)\.\w+ignore$/.test(path)) continue;
    const parts = path.split("/");
    for (let i = 1; i <= parts.length; i++) {
      const part = parts.slice(0, i).join("/");
      if (parents.has(part)) continue;
      if (!listed.has(part)) missing.set(i < parts.length ? `${part}/` : part, parents.get(dirname(part)) ?? 1);
      break;
    }
  }
  for (const [path, line] of missing) report(file, line, `${path} is not in the map`, `Add a line for ${path.replace(/\/$/, "").split("/").at(-1)} next to its neighbors, with what it is for`);
}

function checkLink(repo, page, pages, target, fail) {
  let [path, anchor] = target.split("#");
  const online = path.match(/^https:\/\/github\.com\/jsvd\/arcane\/(?:blob|tree)\/main\/(.*)/);
  if (/^[a-z]+:/.test(target) && !online) return; // Other sites are not visited
  const file = online ? online[1] : path ? posix.join(dirname(page), decodeURI(path)) : page;
  if (!repo.has(file)) return fail(`The link ${target} leads nowhere`, suggestFile(repo, file));
  const stays = /^templates\/default\/(docs|types)\//; // `arcane docs` and `arcane api` print these, and a game has none of them
  if (!online && page.startsWith(TEMPLATE) && !stays.test(page) && stays.test(file)) return fail(`The link ${target} leads to a guide, which a game does not have`, `Write \`arcane docs ${posix.basename(file, ".md")}\``);
  if (!online && page.startsWith(TEMPLATE) && !file.startsWith(TEMPLATE)) return fail(`The link ${target} leaves the project. A game does not have this file`, "Link to it on GitHub, or say it here");
  if (anchor && file.endsWith(".md")) {
    pages[file] ??= parse(repo.read(file));
    if (!pages[file].headings.has(anchor)) fail(`${file} has no heading for #${anchor}`, suggest(anchor, pages[file].headings, "headings"));
  }
}

const PLACEHOLDER = /[<>{}[\]…$]|\.\.\.|\bX\.Y\.Z\b/;
const FOLDERS = /^(runtime|core|cli|scripts|docs|demos|templates|catalog|types|\.claude|\.github)\//;
/** Written by a script and not tracked. */
const GENERATED = /^cli\/data\//;

function checkPath(repo, page, word, fail) {
  if (PLACEHOLDER.test(word)) return;
  const path = word.replace(/^\.\//, "").replace(/[,.:;]$/, "").replace(/:\d+$/, "").replace(/#.*/, "");
  if (!FOLDERS.test(path) || GENERATED.test(path)) return;
  const game = page.startsWith(TEMPLATE); // There, docs/ and types/ are those of the game
  if (!game && path.startsWith("types/")) return checkPath(repo, page, TEMPLATE + path, fail);
  const file = game && /^(docs|types|\.claude)\//.test(path) ? TEMPLATE + path : path;
  if (path.includes("*")) {
    const pattern = new RegExp(`^${file.split(/(\*\*\/|\*)/).map((part) => part === "**/" ? "(.*/)?" : part === "*" ? "[^/]*" : RegExp.escape(part)).join("")}`);
    if (![...repo.files].some((other) => pattern.test(other))) fail(`No file matches ${path}`, "Correct the pattern");
  } else if (!repo.has(file)) fail(`${path} does not exist`, suggestFile(repo, file));
}

function checkArcane(words, known, complete, fail) {
  const [name, ...rest] = words;
  if (name === undefined || PLACEHOLDER.test(name) || /^(--version|--help|-V|-h)$/.test(name)) return;
  const command = known.surface.get(name);
  if (!command) return fail(`arcane has no command "${name}"`, suggest(name, known.surface.keys(), "commands"));
  const given = [];
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i].replace(/^\[(.*)\]$/, "$1"); // [x] stands for something that can be left out
    if (/^\d?>/.test(word)) { i += /^\d?>+$/.test(word) ? 1 : 0; continue; }
    if (word === "..." || word === "…") continue;
    // `arcane run` hands on what follows
    if (!word.startsWith("--") || command.passes) { given.push(word); continue; }
    const [option, inline] = word.slice(2).split("=");
    const real = command.options.get(option);
    if (!real) { fail(`arcane ${name} has no option --${option}`, suggest(option, command.options.keys(), `options of arcane ${name}`)); return; }
    if (!real.value) continue;
    const value = inline ?? rest[++i];
    if (value === undefined && complete) fail(`--${option} needs a value`, `Write one, or <${option}>`);
    else if (real.number && value !== undefined && !/^\d+$/.test(value) && !/^[<$A-Z]/.test(value)) fail(`--${option} needs a number, not ${value}`, `Write a number, or <${option}>`);
  }
  const { positionals } = command;
  const required = positionals.filter((positional) => positional.required).length;
  if (complete && given.length < required) fail(`arcane ${name} needs ${positionals.slice(given.length, required).map((positional) => `<${positional.name}>`).join(" ")}`, `See arcane help ${name}`);
  if (given.length > positionals.length && !positionals.at(-1)?.many) fail(`arcane ${name} takes ${positionals.length} arguments, not ${given.length}: ${given.join(" ")}`, `See arcane help ${name}`);
  if (name === "call") for (const request of given.slice(1)) {
    if (request.startsWith("{")) { try { JSON.parse(request); } catch (error) { fail(`These arguments are not JSON: ${request}`, error.message); } }
    else if (!PLACEHOLDER.test(request) && !/^json$/.test(request) && !known.tools.has(request)) fail(`There is no MCP tool "${request}"`, suggest(request, known.tools, "tools"));
  }
  if (name === "docs" && given[0] && !PLACEHOLDER.test(given[0]) && given[0] !== "name") {
    const [guide, section] = given[0].replace(/^docs\//, "").split("#");
    const text = known.guides.get(guide.replace(/\.md$/, ""));
    // A word that no guide has as its name is searched for
    if (text === undefined) { if (section !== undefined || ![...known.guides.values()].some((other) => other.toLowerCase().includes(guide.toLowerCase()))) fail(`There is no guide "${guide}"`, suggest(guide, known.guides.keys(), "guides")); }
    else if (section !== undefined && !parse(text).headings.has(section)) fail(`The guide ${guide} has no section #${section}`, suggest(section, parse(text).headings, "headings"));
  }
  if (name === "api") for (const word of given) {
    const names = [...known.modules].flatMap(([module, exported]) => [module, ...exported]);
    if (!PLACEHOLDER.test(word) && word !== "name" && !names.includes(word)) fail(`The engine has nothing called "${word}"`, suggest(word, names, "names"));
  }
}

function checkCommand(words, known, complete, fail) {
  words = words.slice(words.findIndex((word) => !/^\w+=|^(nohup|time|exec)$/.test(word)));
  const [program, ...rest] = words;
  if (program === "arcane" || /\/arcane$/.test(program)) checkArcane(rest, known, complete, fail);
  // In a sentence, this is what the guides warn about
  if (complete && (/^(npx|node)$/.test(program) && rest[0] === "arcane" || words.slice(0, 3).join(" ") === "npm run arcane")) fail("arcane is a program and not an npm package", `Write ${words.slice(words.indexOf("arcane")).join(" ")}`);
  if (program === "cargo") {
    const split = words.indexOf("--");
    if (rest[0] === "run" && split > 0 && !words.includes("--example")) checkArcane(words.slice(split + 1), known, complete, fail);
    if (words.includes("--no-default-features") && !/ (-p|--package)[ =]arcane-core( |$)/.test(` ${words.join(" ")}`)) {
      fail("Without -p arcane-core the CLI turns the renderer back on, so this is not the headless build", `Write cargo ${rest[0]} -p arcane-core --no-default-features`);
    }
  }
  if (/^node$/.test(program) && /(^|\/)scripts\/verify\.mjs$/.test(rest[0] ?? "")) for (const word of rest.slice(1)) {
    const names = [...checks.map((check) => check.name), "--gpu", "--list"];
    if (!PLACEHOLDER.test(word) && !names.includes(word)) fail(`verify.mjs has no check "${word}"`, suggest(word, names, "checks"));
  }
}

/** Files of the engine that scripts in tools/ import by name. They have no generated declarations. */
const PARTS = /^@arcane\/runtime\/(assets|browser)\//m;

/** Imports in an example: does the module exist, and does it export these names? */
function checkImports(page, { line, lines }, known, fail) {
  const code = lines.join("\n");
  for (const match of code.matchAll(/(?:import|export)\s+(?:type\s+)?(\*\s+as\s+\w+|\{[^}]*\}|[\w$]+)?\s*(?:from\s*)?["']([^"'\n]+)["']/g)) {
    const at = line + code.slice(0, match.index).split("\n").length - 1;
    const [, what = "", from] = match;
    const inside = from.match(/^@arcane\/runtime\/(.+)$/)?.[1] ?? from.match(/^(?:\.\.?\/)+(?:runtime\/)?([\w-]+)\/(?:index|harness)\.ts$/)?.[1];
    if (from.startsWith("@arcane-engine/")) fail(at, `${from} is the old npm package`, `Write ${from.replace("@arcane-engine/", "@arcane/")}`);
    if (inside === undefined || (from.startsWith(".") && !known.modules.has(inside))) continue;
    if (PARTS.test(from)) { if (!known.files.has(`runtime/${inside}`)) fail(at, `There is no ${from}`, `Look in runtime/${inside.split("/")[0]}/`); continue; }
    const names = known.modules.get(inside);
    if (!names) { fail(at, `There is no module ${from}`, suggest(inside, known.modules.keys(), "modules")); continue; }
    for (const { name } of what.startsWith("{") ? importedNames(what.slice(1, -1)) : []) {
      if (names.has(name)) continue;
      const elsewhere = [...known.modules].filter(([, exported]) => exported.has(name)).map(([module]) => `@arcane/runtime/${module}`);
      fail(at, `${from} does not export ${name}`, elsewhere.length ? `It is in ${elsewhere.join(" and ")}` : suggest(name, names, "names"));
    }
  }
}

/** Every problem that can be found by reading. */
export function checkStatic(repo) {
  const problems = [];
  const report = (file, line, reason, fix) => problems.push({ file, line, reason, fix });
  const skills = (folder) => new Set([...repo.files].map((file) => file.match(new RegExp(`^${RegExp.escape(folder)}\\.claude/skills/([^/]+)/`))?.[1]).filter(Boolean));
  const source = [...repo.files].filter((file) => /^(runtime|core|cli|demos|templates)\/.*\.(ts|rs|wgsl)$/.test(file) && !/\.test\.\w+$/.test(file));
  const known = {
    surface: commandSurface(repo),
    modules: declaredModules(repo),
    files: repo.files,
    guides: new Map([...repo.files].flatMap((file) => {
      const guide = file.match(/^templates\/default\/docs\/([\w-]+)\.md$/)?.[1];
      return guide ? [[guide, repo.read(file)]] : [];
    })),
    tools: new Set(all(repo.read("core/src/agent/mcp.rs"), /^\s+name: "(\w+)",/gm)),
    words: new Set(source.flatMap((file) => wordsOf(repo.read(file)))),
    routes: repo.read("core/src/agent/inspector.rs"),
  };

  const real = [...repo.files].map((file) => file.match(/^runtime\/([\w-]+)\/index\.ts$/)?.[1]).filter(Boolean);
  for (const [file, list] of [[TYPES, () => [...known.modules.keys()]], ...MODULE_LISTS]) {
    const listed = list(file === TYPES ? "" : repo.read(file));
    for (const name of real) if (!listed.includes(name)) report(file, 1, `The module "${name}" is missing in the list of modules`, file === TYPES ? "Add it to scripts/generate-declarations.sh and run that" : "Add it");
    for (const name of listed) if (!real.includes(name)) report(file, 1, `The list of modules has "${name}", which does not exist`, suggest(name, real, "modules"));
  }
  checkCodeMap(repo, report);

  const pages = {};
  for (const file of [...repo.files].sort()) {
    if (/^\.github\/workflows\/.*\.yml$/.test(file)) {
      const lines = repo.read(file).split("\n").map((line) => line.replace(/^\s*(- )?(run: \|?)?/, "").replace(/\$\{\{.*?\}\}/g, "$x"));
      for (const { line, words } of commands(lines)) {
        checkCommand(words, known, true, (reason, fix) => report(file, line, reason, fix));
        for (const word of words) checkPath(repo, file, word, (reason, fix) => report(file, line, reason, fix));
      }
    }
    if (!file.endsWith(".md")) continue;
    const page = (pages[file] ??= parse(repo.read(file)));
    for (const { line, text } of page.prose) {
      for (const [, target] of text.matchAll(/\]\(<?([^)>\s]+)>?(?:\s+"[^"]*")?\)/g)) checkLink(repo, file, pages, target, (reason, fix) => report(file, line, reason, fix));
    }
    if (HISTORY.some((pattern) => pattern.test(file))) continue;

    const ownSkills = skills(file.startsWith(TEMPLATE) ? TEMPLATE : "");
    for (const { line, code } of page.inline) {
      const fail = (reason, fix) => report(file, line, reason, fix);
      for (const { words } of commands([code])) checkCommand(words, known, false, fail);
      for (const word of code.split(/\s+/)) checkPath(repo, file, word, fail);
      const module = code.match(/^@arcane\/runtime\/([\w/.-]+)$/)?.[1];
      if (module && !known.modules.has(module)) fail(`There is no module ${code}`, suggest(module, known.modules.keys(), "modules"));
      const called = code.match(/^(?:[\w$]+\.)?([A-Za-z_$][\w$]*)\([^]*\)$/)?.[1];
      if (called && !known.words.has(called)) fail(`${called}() is nowhere in the source`, suggest(called, [...known.modules.values()].flatMap((names) => [...names]), "names"));
      const skill = code.match(/^\/([a-z][a-z-]+)( .*)?$/)?.[1];
      if (skill && !ownSkills.has(skill) && !known.routes.includes(`"/${skill}`)) fail(`There is no skill /${skill}`, suggest(skill, ownSkills, "skills"));
    }
    for (const fence of page.fences) {
      const at = (line) => (reason, fix) => report(file, line, reason, fix);
      if (/^(bash|sh|shell|console|zsh|)$/.test(fence.lang)) for (const { line, words } of commands(fence.lines, fence.line)) {
        checkCommand(words, known, fence.lang !== "", at(line));
        for (const word of words) checkPath(repo, file, word, at(line));
      }
      if (/^(ts|typescript|js|javascript)$/.test(fence.lang)) checkImports(file, fence, known, report.bind(null, file));
    }
  }

  const tooling = "docs/agent-tooling.md";
  const table = between(repo.read(tooling), "### Available Tools", "\n### ");
  const listed = new Set(all(table, /^\| (`.*?`) \|/gm).flatMap((cell) => all(cell, /`(\w+)`/g)));
  const start = repo.read(tooling).split("### Available Tools")[0].split("\n").length;
  for (const tool of known.tools) if (!listed.has(tool)) report(tooling, start, `The table of tools has no ${tool}`, "Describe it. core/src/agent/mcp.rs defines it");
  for (const tool of listed) if (!known.tools.has(tool)) report(tooling, start, `The table of tools has ${tool}, which does not exist`, suggest(tool, known.tools, "tools"));

  return withoutIntended(repo, problems, INTENDED.filter((entry) => !entry.example));
}

/** Leave out what is right on purpose, and complain about entries that excuse nothing. */
export function withoutIntended(repo, problems, intended) {
  const used = new Set();
  const left = problems.filter(({ file, line }) => {
    const text = repo.files.has(file) ? repo.read(file).split("\n")[line - 1] ?? "" : "";
    const entry = intended.find((other) => other.file === file && text.includes(other.text));
    if (entry) used.add(entry);
    return !entry;
  });
  return left.concat(intended.filter((entry) => !used.has(entry))
    .map(({ file, text }) => ({ file: "scripts/check-guides.mjs", line: 1, reason: `INTENDED has an entry for ${file} that nothing needs`, fix: `Remove it: ${text}` })));
}

// --- Examples in TypeScript ---

/** Names that the text around an example explains. They become `any`, and everything else is still checked. */
const UNKNOWN_NAME = /^TS(2304|2552|2503|2582|2584|2593|18004)$/;
/** What follows from an unknown name, or from two files in one example. */
const FOLLOWS = /^TS(2300|2698|7005|7006|7031|7034)$/;

const TSC = ["-y", "-p", "typescript@5.9.3", "tsc"];

/** All examples in guides that are kept up to date, as files. A `ts` block that is not valid TypeScript is a sketch. */
export function examples(repo) {
  const found = [];
  for (const file of [...repo.files].sort()) {
    if (!file.endsWith(".md") || HISTORY.some((pattern) => pattern.test(file))) continue;
    for (const { lang, line, lines } of parse(repo.read(file)).fences) {
      if (!/^(ts|typescript)$/.test(lang)) continue;
      const code = lines.join("\n")
        .replace(/(["'])(?:\.\.?\/)+(?:runtime\/)?([\w-]+)\/(?:index|harness)\.ts\1/g, (text, quote, module) => repo.has(`${TYPES}${module}.d.ts`) ? `"@arcane/runtime/${module}"` : text);
      found.push({ file, line, code });
    }
  }
  return found;
}

/** Errors of tsc as { file, line, code, text }. */
const errorsOf = (output) => [...output.matchAll(/^(\S+?)\((\d+),\d+\): error (TS\d+): (.*)$/gm)].map(([, file, line, code, text]) => ({ file, line: Number(line), code, text }));

/** Type-check both templates and every example against the generated declarations. Loads the examples that are complete. */
export function checkExamples(repo, { log = () => {}, intended = INTENDED.filter((entry) => entry.example) } = {}) {
  const problems = [];
  // tsc prints paths from the real folder. On macOS the temporary one is behind a link
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "arcane-guides-")));
  try {
    const write = (file, text) => { mkdirSync(dirname(join(folder, file)), { recursive: true }); writeFileSync(join(folder, file), text); };
    for (const file of repo.files) if (file.startsWith(TYPES)) write(file.slice(TEMPLATE.length), repo.read(file));
    // As `arcane new` makes them: the structured one replaces files of the default one
    for (const [name, sources] of [["default", ["default"]], ["structured", ["default", "structured"]]]) {
      for (const source of sources) for (const file of repo.files) {
        const inside = file.startsWith(`templates/${source}/src/`) && file.slice(`templates/${source}/`.length);
        if (inside) write(`${name}/${inside}`, repo.read(file));
      }
    }
    // With an error in the syntax, tsc would look no further. Those are sketches, such as a list of calls with their results
    const every = examples(repo);
    const list = every.filter(({ code }) => { try { return stripTypeScriptTypes(code); } catch { return false; } });
    const base = JSON.parse(repo.read(`${TEMPLATE}tsconfig.json`)).compilerOptions;
    write("tsconfig.json", JSON.stringify({ compilerOptions: { ...base, allowJs: true, checkJs: false, paths: { "@arcane/runtime/assets/*": [`${root}/runtime/assets/*`], "@arcane/runtime/browser/*": [`${root}/runtime/browser/*`] } }, files: [`${root}/runtime/env.d.ts`], include: ["types", "default", "structured", "examples"] }));
    list.forEach(({ code }, i) => write(`examples/${i}.ts`, `${code}\nexport {};\n`));

    const tsc = () => {
      // On Windows npx is a batch file, which needs a shell
      const { status, stdout, error } = run("npx", [...TSC, "--pretty", "false", "-p", "."], { cwd: folder, shell: process.platform === "win32" });
      if (error || (status !== 0 && !/error TS/.test(stdout))) return null;
      return errorsOf(stdout);
    };
    const example = (file) => file.startsWith("examples/") && Number(file.match(/\d+/)[0]);
    let errors = tsc();
    if (!errors) return { skipped: "tsc is not installed and could not be downloaded", problems };
    // Scripts of tools/ write files or open a browser, so they are only read
    const complete = list.map((_, i) => i).filter((i) => !/"@arcane\/runtime\/(assets|browser)\//.test(list[i].code) && !errors.some(({ file }) => example(file) === i));

    // Give excerpts the imports that they leave out, so that their calls are checked too. At the end, to keep the lines
    const modules = declaredModules(repo);
    const added = new Map();
    for (const { file, code, text } of errors) {
      const name = UNKNOWN_NAME.test(code) && example(file) !== false && text.match(/'([\w$]+)'/)?.[1];
      const module = name && [...modules].find(([key, names]) => key !== "host" && names.has(name))?.[0];
      if (module) added.set(file, (added.get(file) ?? new Map()).set(name, module));
    }
    for (const [file, names] of added) write(file, `${readFileSync(join(folder, file), "utf8")}${[...names].map(([name, module]) => `import { ${name} } from "@arcane/runtime/${module}";\n`).join("")}`);
    if (added.size) errors = tsc();

    for (const { file, line, code, text } of errors) {
      const i = example(file);
      if (i === false) {
        const template = file.replace(/^(default|structured)\//, (_, name) => repo.has(`templates/${name}/${file.slice(name.length + 1)}`) ? `templates/${name}/` : TEMPLATE);
        problems.push({ file: file.startsWith("types/") ? TEMPLATE + file : template, line, reason: `${code}: ${text}`, fix: "A new project would not pass its type check. Correct the file, or the declarations" });
      } else if (!UNKNOWN_NAME.test(code) && !FOLLOWS.test(code) && !(code === "TS2307" && /'\.\.?\//.test(text))) {
        problems.push({ file: list[i].file, line: list[i].line + line - 1, reason: `${code}: ${text}`, fix: "Correct the example. The declarations in templates/default/types/ say what is there" });
      }
    }
    const broken = new Set(problems.map(({ file, line }) => `${file}:${line}`));
    const loaded = complete.filter((i) => !broken.has(`${list[i].file}:${list[i].line}`));
    problems.push(...loadExamples(loaded.map((i) => list[i]), folder));
    log(`${every.length} examples: ${loaded.length} complete and loaded, ${list.length - loaded.length} excerpts checked with the names they use, ${every.length - list.length} sketches that are not TypeScript. Both templates type-checked`);
    return { problems: withoutIntended(repo, problems, intended) };
  } finally {
    rmSync(folder, { recursive: true });
  }
}

/** Load complete examples in one process, on the engine of this repository without a window. */
function loadExamples(list, folder) {
  mkdirSync(join(folder, "loaded"));
  list.forEach(({ code }, i) => writeFileSync(join(folder, `loaded/${i}.ts`), `${code}\nexport {};\n`));
  const code = `import { registerHooks } from "node:module";
    registerHooks({ resolve: (name, context, next) => next(name.replace(/^@arcane\\/runtime\\/([\\w-]+)$/, ${JSON.stringify(`file://${root}/runtime/`)} + "$1/index.ts"), context) });
    const failed = [];
    console.log = console.warn = console.info = () => {};
    for (let i = 0; i < ${list.length}; i++) try { await import(${JSON.stringify(`file://${folder}/loaded/`)} + i + ".ts"); } catch (error) { failed.push([i, String(error?.message ?? error)]); }
    process.stdout.write("\\nRESULT" + JSON.stringify(failed) + "\\n");
    process.exit();`;
  const { stdout, stderr } = run(process.execPath, ["--input-type=module", "-e", code], { timeout: 60_000 });
  const result = stdout.match(/^RESULT(.*)$/m)?.[1];
  if (!result) return [{ file: "scripts/check-guides.mjs", line: 1, reason: `The complete examples could not be loaded: ${stderr.trim().split("\n").at(-1)}`, fix: "Run it again. If it stays, load them one by one" }];
  return JSON.parse(result)
    .map(([i, text]) => ({ file: list[i].file, line: list[i].line, reason: `The example throws: ${text.split("\n")[0]}`, fix: "Correct the example. It ran on its own, without a window" }));
}

if (import.meta.main) {
  process.removeAllListeners("warning"); // stripTypeScriptTypes is experimental
  const args = process.argv.slice(2);
  const binary = args.includes("--binary") ? args[args.indexOf("--binary") + 1] : undefined;
  const repo = repository();
  const problems = checkStatic(repo);
  if (args.includes("--binary")) problems.push(...compareBinary(binary, commandSurface(repo)));
  const { skipped, problems: more } = args.includes("--static") ? { skipped: "--static was given", problems: [] } : checkExamples(repo, { log: console.log });
  const known = new Set(problems.map(({ file, line }) => `${file}:${line}`));
  problems.push(...more.filter(({ file, line }) => !known.has(`${file}:${line}`))); // tsc says some of it again
  for (const { file, line, reason, fix } of problems) console.error(`${file}:${line}: ${reason}\n    ${fix}`);
  const guides = [...repo.files].filter((file) => file.endsWith(".md")).length;
  console.log(problems.length ? `\n${problems.length} problems` : `No problems in ${guides} guides${binary ? ", and the binary has the commands that they were compared with" : ""}`);
  if (skipped) console.log(`The TypeScript examples were not checked: ${skipped}`);
  process.exitCode = problems.length ? 1 : skipped && !args.includes("--static") ? 77 : 0;
}
