// Node 24. Write the licenses of everything that a game made with `arcane build` contains, to cli/licenses.txt.
// node scripts/licenses.mjs           after Cargo.lock changed
// node scripts/licenses.mjs --check   fails if the file is not the one that this would write
//
// Where a crate leaves a choice, this takes Apache-2.0, which is the license of Arcane too. What V8 consists of is not in
// Cargo.lock. scripts/licenses/v8.txt has it, collected by hand, and says for which version.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const TARGETS = ["x86_64-unknown-linux-gnu", "aarch64-apple-darwin", "x86_64-apple-darwin", "x86_64-pc-windows-msvc"];
const out = join(root, "cli/licenses.txt");
const cargo = (...args) => execFileSync("cargo", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "inherit"] });
const read = (path) => readFileSync(path, "utf8").replaceAll("\r\n", "\n").split("\n").map((line) => line.trimEnd()).join("\n").replace(/^\n+|\n+$/g, "");
const template = (name) => read(join(root, "scripts/licenses", `${name}.txt`));
const END = "END OF TERMS AND CONDITIONS";
/** Without the end, which only speaks of Arcane. */
const APACHE = read(join(root, "LICENSE")).split(END)[0] + END;

/** Crates that end up in the program, on any system. Not those that only build it. */
const linked = new Set(TARGETS.flatMap((target) =>
  cargo("tree", "--locked", "-p", "arcane-engine", "-e", "normal,no-proc-macro", "--target", target, "--prefix", "none", "-f", "{p}").split("\n")
    .map((line) => /^(\S+) v(\S+)/.exec(line)).filter(Boolean).map(([, name, version]) => `${name} ${version}`)));

const [v8, ...rest] = template("v8").split("\n");
if (!linked.has(v8)) {
  console.error(`scripts/licenses/v8.txt is for ${v8}, and Cargo.lock has ${[...linked].find((crate) => crate.startsWith("v8 "))}. Look what the new one consists of`);
  process.exit(1);
}

/** The license texts of a crate. */
function textsOf({ name, authors, license, manifest_path }) {
  const spdx = (license ?? "").replaceAll("/", " OR ");
  const folder = dirname(manifest_path);
  const files = readdirSync(folder).filter((file) => /^(licen[cs]e|copying|notice|unlicense|copyright)/i.test(file)).sort();
  const own = (pattern) => files.filter((file) => pattern.test(file)).map((file) => read(join(folder, file)));
  const notices = own(/^notice/i);
  if (!/ AND | WITH /.test(spdx) && /Apache-2\.0/.test(spdx)) return [APACHE, ...notices];
  // Some have folders of this name
  const texts = files.filter((file) => /\.(md|txt)$|^[^.]*$|-/i.test(file)).flatMap((file) => {
    try { return [read(join(folder, file))]; } catch { return []; }
  });
  if (texts.length > 0) return texts;
  if (/^MIT$/.test(spdx)) return [template("MIT").replace("<year> <copyright holders>", authors.join(", ") || `the authors of ${name}`)];
  if (/Apache-2\.0/.test(spdx)) return [APACHE];
  if (existsSync(join(root, "scripts/licenses", `${spdx.replace(/\+$/, "")}.txt`))) return [template(spdx.replace(/\+$/, ""))];
  throw new Error(`${name} has the license ${license} and no file with it. Add its text to scripts/licenses`);
}

const byText = new Map();
const { packages } = JSON.parse(cargo("metadata", "--locked", "--format-version", "1"));
for (const crate of packages.filter(({ source, name, version }) => source && linked.has(`${name} ${version}`))) {
  const what = `${crate.name} ${crate.version}${crate.repository ? `, ${crate.repository}` : ""}`;
  for (const text of textsOf(crate)) byText.set(text, [...(byText.get(text) ?? []), what]);
}
const sections = [...byText].map(([text, crates]) => ({ text, crates: [...new Set(crates)].sort() })).sort((a, b) => b.crates.length - a.crates.length || (a.crates[0] < b.crates[0] ? -1 : 1));

const text = [
  "This game was made with Arcane, https://github.com/jsvd/arcane, and contains the software below.",
  "The license of the game itself, of its pictures and of its sounds is not in this file.",
  "",
  ...sections.flatMap(({ text, crates }) => ["=".repeat(80), ...(text === APACHE ? ["Arcane, https://github.com/jsvd/arcane, Copyright 2025 Arcane Contributors"] : []), ...crates, "=".repeat(80), "", text, ""]),
  ...rest,
  "",
].join("\n");

if (!process.argv.includes("--check")) {
  writeFileSync(out, text);
  console.log(`cli/licenses.txt: ${linked.size} crates, ${sections.length} texts, ${Math.round(text.length / 1024)} KB`);
} else if (!existsSync(out) || readFileSync(out, "utf8").replaceAll("\r\n", "\n") !== text) {
  console.error("cli/licenses.txt does not fit Cargo.lock. Run node scripts/licenses.mjs and commit it");
  process.exitCode = 1;
}
