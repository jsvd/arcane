// Node 24. The shared page as static files, to try it on a phone without a server.
//
//   node scripts/studio/build.mjs --out <folder>
//
// It has no agent. Answers for notes on three things are prepared: patches in prepared/, written by hand before anyone
// played. The page says so. Every combination of them is built, because each can be kept.
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { writeBuild } from "../../runtime/browser/build.mjs";
import { collect } from "./modules.mjs";
import { pageHtml } from "./page-html.mjs";
import { openProject } from "./project.mjs";

const PREPARED = new URL("prepared/", import.meta.url);

export function preparedAnswers() {
  const answers = JSON.parse(readFileSync(new URL("answers.json", PREPARED), "utf8"));
  const patches = readdirSync(PREPARED).filter((name) => name.endsWith(".patch"));
  if (patches.length !== answers.length) throw new Error("Each patch needs an entry in prepared/answers.json");
  return answers.map(({ thing, words }) => {
    const diff = readFileSync(new URL(`${thing}.patch`, PREPARED), "utf8");
    return { thing, words, diff, files: [...diff.matchAll(/^\+\+\+ b\/(.*)$/gm)].map(([, file]) => file) };
  });
}

/** All files of the page, by name. */
export function buildStudio() {
  const work = mkdtempSync(join(tmpdir(), "arcane-studio-build-"));
  try {
    const files = openProject({ work });
    const answers = preparedAnswers();
    const versions = {};
    for (let set = 0; set < 2 ** answers.length; set++) {
      const chosen = answers.filter((_, i) => set & (1 << i));
      versions[chosen.map(({ thing }) => thing).join("+")] = files.with(chosen.map(({ diff }) => diff));
    }
    const first = `code/${versions[""].id}/scripts/studio/gatehouse.js`;
    const folders = { project: files.folder, versions: files.versions };
    const code = collect(["code/studio/boot.js", "code/studio/page.js", ...Object.values(versions).map(({ id }) => `code/${id}/scripts/studio/gatehouse.js`)], folders);
    const all = new Map([...code, ["prepared.json", JSON.stringify({ versions, answers })]].sort(([a], [b]) => a < b ? -1 : 1));
    // A browser never mixes two builds, because the folder is named after its contents
    const hash = createHash("sha256");
    for (const [name, content] of all) hash.update(`${name}\0${content}\0`);
    const base = `build-${hash.digest("hex").slice(0, 12)}`;
    const preload = [...collect(["code/studio/boot.js", "code/studio/page.js", first], folders).keys()].map((name) => `${base}/${name}`);
    const html = pageHtml({ kind: "prepared", preload }).replace('src="code/', `src="${base}/code/`);
    return new Map([["index.html", Buffer.from(html)], ...[...all].map(([name, content]) => [`${base}/${name}`, Buffer.from(content)])]);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { out: { type: "string" } } });
  if (!values.out) {
    console.error("Usage: node scripts/studio/build.mjs --out <folder>");
    process.exit(1);
  }
  const files = buildStudio();
  writeBuild(files, values.out);
  console.log(`${values.out}: ${files.size} files, ${Math.round([...files.values()].reduce((sum, { length }) => sum + length, 0) / 1024)} KB`);
}
