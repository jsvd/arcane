// Tries the harness without a model: the reference solution takes the place of the agent, and makes the mistakes that it is told to make.
//   node fake-agent.mjs [--out folder] [--arms web,guided,arcane] [--arcane path]
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { out: { type: "string", default: "/tmp/trials-38-fake" }, arms: { type: "string", default: "web,guided,arcane" }, arcane: { type: "string", default: "/home/claude/arcane-bin" } } });
const here = import.meta.dirname;
const bench = (...args) => execFileSync(process.execPath, ["--no-warnings", join(here, "bench.mjs"), ...args, "--out", values.out, "--arcane", values.arcane], { encoding: "utf8" });

/** What goes wrong in which step, so that every kind of result shows up once. */
const MISTAKES = { web: {}, guided: { 4: "forgets-poison", 6: "no-migration" }, arcane: { 3: "broken", 8: "old-combat" } };

for (const arm of values.arms.split(",")) {
  const run = `${arm}-fake`, project = join(values.out, run);
  console.log(bench("setup", run).trim());
  for (let step = 0; step <= 10; step++) {
    const prompt = bench("prompt", run, String(step));
    if (!prompt.includes(project)) throw new Error("The prompt does not name the folder");
    const mistake = MISTAKES[arm][step];
    mkdirSync(join(project, "src"), { recursive: true });
    copyFileSync(join(here, "reference.ts"), join(project, "src/reference.ts"));
    // In the arm of Arcane this also shows that src/play.ts can import the engine
    const engine = arm === "arcane" ? 'import { createWorld } from "@arcane/runtime/sim";\nif (!createWorld) throw new Error("No engine");\n' : "";
    writeFileSync(join(project, "src/play.ts"), mistake === "broken" ? "export const nothing = 1;\n"
      : `${engine}import { make } from "./reference.ts";\nconst game = make(${step}, ${JSON.stringify(mistake ? [mistake] : [])});\n`
        + `export const { newGame, act, look, save, load } = game;\nexport const version = ${step === 10 ? '"1.0.0"' : "undefined"};\n`);
    if (step === 9) {
      const [harness, assert] = arm === "arcane" ? ['import { assert, describe, it } from "@arcane/runtime/testing";', "assert.equal"]
        : ['import assert from "node:assert/strict";\nimport { describe, it } from "node:test";', "assert.equal"];
      const { play } = JSON.parse(readFileSync(join(here, "routes.json"), "utf8")).find(({ name }) => name === "the last HP on the stairs");
      writeFileSync(join(project, "src/stairs.test.ts"), `${harness}\nimport { act, look, newGame } from "./play.ts";\n\n`
        + `describe("Stairs", () => {\n  it("end the game before the poison works", () => {\n    let game = newGame();\n`
        + `    for (const dir of ${JSON.stringify(play.split(", "))}) game = act(game, { type: "move", dir }).game;\n`
        + `    ${assert}((look(game) as { phase: string }).phase, "won");\n  });\n});\n`);
    }
    if (step === 10) {
      writeFileSync(join(project, "build.sh"), arm === "arcane" ? "node --no-warnings runtime/browser/build.mjs src/visual.ts --out dist\n" : "npx vite build\n");
      writeFileSync(join(project, "CHANGELOG.md"), "# Changelog\n\n## 1.0.0\n");
      const packageFile = join(project, "package.json");
      writeFileSync(packageFile, readFileSync(packageFile, "utf8").replace('"version": "0.1.0"', '"version": "1.0.0"'));
    }
    bench("check", run, String(step), "--model", "none", "--tokens", "1");
  }
}
console.log(bench("report"));
