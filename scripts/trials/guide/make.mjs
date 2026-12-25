// Makes the project folder of one run.
//   node scripts/trials/guide/make.mjs <arm> <run> [--out /home/claude/trials] [--arcane <binary>]
// Arms: a = engine with understand, explain and impact, b = the same without them, c = the engine at G1,
// d = a with the engine and guide after #166, e = the same after #231. The binary is /home/claude/arcane-bin, which has
// to be NOW, LESS for d, and SHORT for e.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";

/** The rules of the game, and the engine at the start of the roadmap. */
const NOW = "6d8f102", G1 = "b0a82cb";
const LESS = "/home/claude/trials-bin/arcane-166", SHORT = "/home/claude/trials-bin/arcane-231";
const here = import.meta.dirname;
const repo = resolve(here, "../../..");

const { values, positionals: [arm, run] } = parseArgs({
  allowPositionals: true,
  options: { out: { type: "string", default: "/home/claude/trials" }, arcane: { type: "string" } },
});
if (!["a", "b", "c", "d", "e"].includes(arm) || !/^\w+$/.test(run ?? "")) throw new Error("Usage: make.mjs <a|b|c|d|e> <run>");
values.arcane ??= arm === "e" ? SHORT : arm === "d" ? LESS : "/home/claude/arcane-bin";
const name = `${arm}-${run}`;
const out = resolve(values.out);
const project = join(out, name);
if (existsSync(project)) throw new Error(`${project} exists. Every run needs a new folder`);
mkdirSync(join(out, ".tools"), { recursive: true });
mkdirSync(join(out, ".logs"), { recursive: true });

const git = (...args) => execFileSync("git", args, { cwd: repo, maxBuffer: 1 << 28 });
const show = (rev, path) => git("show", `${rev}:${path}`).toString();
const imports = (text) => text.replace(/(?:\.\.\/)+runtime\/(\w+)\/[\w-]+\.ts/g, "@arcane/runtime/$1");
const put = (path, text) => {
  mkdirSync(dirname(join(project, path)), { recursive: true });
  writeFileSync(join(project, path), text);
};
const edit = (path, change) => writeFileSync(join(project, path), change(readFileSync(join(project, path), "utf8")));

/** The engine and the guide. */
if (arm === "c") {
  const temporary = mkdtempSync(join(tmpdir(), "g1-"));
  execFileSync("tar", ["-x", "-C", temporary], { input: git("archive", G1, "templates/default", "runtime") });
  cpSync(join(temporary, "templates/default"), project, { recursive: true });
  cpSync(join(temporary, "runtime"), join(project, "runtime"), { recursive: true, filter: (path) => !path.endsWith(".test.ts") });
  rmSync(temporary, { recursive: true });
  for (const file of readdirSync(project, { recursive: true, withFileTypes: true })) {
    const path = join(file.parentPath, file.name);
    if (file.isFile() && !path.includes("/runtime/")) writeFileSync(path, readFileSync(path, "utf8").replaceAll("{{PROJECT_NAME}}", "encounter"));
  }
} else {
  // `arcane new` puts the name of the folder into the guide. All runs get the same name
  const temporary = mkdtempSync(join(tmpdir(), "now-"));
  execFileSync(values.arcane, ["new", "encounter", "--structured"], { cwd: temporary, stdio: "pipe" });
  cpSync(join(temporary, "encounter"), project, { recursive: true });
  rmSync(temporary, { recursive: true });
}

/** The game. */
rmSync(join(project, "src"), { recursive: true });
const [rev, own] = arm === "c" ? [G1, "g1"] : [NOW, "now"];
const shared = arm === "c"
  ? ["dungeon.ts", "fov.ts", "roguelike.test.ts"]
  : ["dungeon.ts", "fov.ts", "roguelike.ts", "encounter.ts", "roguelike.test.ts", "spawn-check.ts",
    "modules/armor.ts", "modules/poison.ts", "modules/game.ts"];
for (const file of shared) put(`src/${file}`, imports(show(rev, `demos/roguelike/${file}`)));
const MODULES = ["armor", "poison", "game"];
for (const file of readdirSync(join(here, own))) {
  const target = file.replace(/\.txt$/, "");
  put(`src/${MODULES.includes(target.split(".")[0]) ? "modules/" : ""}${target}`, readFileSync(join(here, own, file), "utf8"));
}

/** Without the three commands: no guide speaks of them, and the game registers no evidence for them. */
if (arm === "b") {
  const lines = (pattern) => (text) => text.split("\n").filter((line) => !pattern.test(line)).join("\n");
  const section = (title) => (text) => {
    const start = text.indexOf(`\n## ${title}\n`);
    if (start < 0) throw new Error(`No section "${title}"`);
    const end = text.indexOf("\n## ", start + 1);
    return text.slice(0, start) + (end < 0 ? "" : text.slice(end));
  };
  edit("AGENTS.md", (text) => {
    const start = text.indexOf("If `src/game.ts` calls `defineGame`, ask about the rules");
    const end = text.indexOf("### Asset Skills");
    if (start < 0 || end < start) throw new Error("The guide has changed");
    return (text.slice(0, start) + text.slice(end)).replace(" `arcane understand` lists rules and invariants.", "");
  });
  edit("README.md", (text) => lines(/arcane understand/)(text).replace(" and `evidence.ts` (played runs for `arcane explain`)", "").replace("`rules.ts` (the state and every rule that changes it), `render.ts`", "`rules.ts` (the state and every rule that changes it) and `render.ts`"));
  edit("docs/taking-over.md", (text) => text
    .replace("`arcane explain hero.hp --writers`. Without `defineGame`, search `src/`", "Search `src/`")
    .replace("`arcane understand` lists the invariants. The tests have the rest", "The invariants in `defineGame`. The tests have the rest"));
  for (const title of ["Describe a game", "Find who changes a field", "Find out why a field changed"]) edit("docs/simulation.md", section(title));
  rmSync(join(project, "src/evidence.ts"));
  edit("src/visual.ts", (text) => text.replace('import { evidence } from "./evidence.ts";\n', "").replace(", evidence,\n", ",\n"));
}

/** `arcane` for this run. It keeps a log outside the project. */
cpSync(join(here, "arcane.mjs"), join(out, ".tools/arcane.mjs"));
put("bin/arcane", `#!/bin/sh\nexec "${process.execPath}" "${join(out, ".tools/arcane.mjs")}" "${values.arcane}" "${name}" "$@"\n`);
execFileSync("chmod", ["+x", join(project, "bin/arcane")]);

const commit = (...args) => execFileSync("git", ["-c", "user.name=dev", "-c", "user.email=dev@localhost", ...args],
  { cwd: project, stdio: "pipe", env: { ...process.env, GIT_AUTHOR_DATE: "2026-01-01T12:00:00Z", GIT_COMMITTER_DATE: "2026-01-01T12:00:00Z" } });
commit("init", "-q", "-b", "main");
commit("add", "-A");
commit("commit", "-q", "-m", "Encounter with armor and poison");

console.log(`${project}\n\nPrompt:\n`);
console.log(readFileSync(join(here, "prompt.md"), "utf8").replaceAll("{FOLDER}", project));
