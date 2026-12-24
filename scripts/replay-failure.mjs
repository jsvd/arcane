// Node 24. Play saved failures again and check that they do what their files expect.
// node scripts/replay-failure.mjs <file...>
// node scripts/replay-failure.mjs --update fails|passes <file...>   after a fix or a deliberate rule change
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { decodeFailure, encodeFailure, replayFailure, updateFailure } from "../runtime/testing/failure.ts";

const root = realpathSync(join(dirname(fileURLToPath(import.meta.url)), ".."));

/** The game that a file names. Only modules inside this repository are loaded. */
async function gameOf({ module, export: name }) {
  let path;
  try {
    path = realpathSync(join(root, module));
  } catch {
    throw new Error(`Missing module: ${module} is not in ${root}`);
  }
  if (!path.startsWith(root + sep)) throw new Error(`${module} leads out of the repository, so it is not loaded`);
  const game = (await import(pathToFileURL(path).href))[name];
  if (!game?.actions) throw new Error(`Missing game: ${module} does not export a game named "${name}"`);
  return game;
}

const args = process.argv.slice(2);
const update = args[0] === "--update" ? args.splice(0, 2)[1] : undefined;
const usage = "Use: node scripts/replay-failure.mjs [--update fails|passes] <file...>";
if (args.length === 0 || (update !== undefined && update !== "fails" && update !== "passes")) {
  console.error(usage);
  process.exit(2);
}

for (const file of args) {
  try {
    let failure = decodeFailure(readFileSync(file, "utf8"));
    const game = await gameOf(failure.game);
    if (update) {
      failure = updateFailure(game, failure, update);
      writeFileSync(file, encodeFailure(failure));
      console.log(`${file}: updated, expects "${update}"`);
    }
    console.log(`${file}: ${replayFailure(game, failure)}`);
  } catch (error) {
    console.log(`${file}: ${error.message}`);
    process.exitCode = 1;
  }
}
