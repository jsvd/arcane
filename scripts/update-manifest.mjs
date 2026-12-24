// Node 24. Write the checked manifest of the reference encounter again, then review the diff.
// node scripts/update-manifest.mjs
import { existsSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describeEncounter } from "../demos/roguelike/encounter-manifest.ts";

const folder = join(dirname(fileURLToPath(import.meta.url)), "../demos/roguelike");
const manifest = describeEncounter();
// The engine copies test names without looking, because embedded V8 cannot read files.
for (const { id, test } of manifest.runs) {
  if (test && !existsSync(join(import.meta.dirname, "..", test))) throw new Error(`Run "${id}" names ${test}, which does not exist`);
}
writeFileSync(join(folder, "encounter.manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`demos/roguelike/encounter.manifest.json: ${manifest.paths.length} paths, ${manifest.problems.length} problems`);
