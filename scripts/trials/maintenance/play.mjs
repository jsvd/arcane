// Runs the held-out tests of one step in a process of its own, so that a game that hangs can be stopped.
//   node play.mjs <project> <step> <file with saves>      prints { results, saves } or { broken }
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { check } from "./acceptance.mjs";

const [project, step, saves] = process.argv.slice(2);
// A new project of Arcane names its engine like this, and only `arcane` resolves it
registerHooks({
  resolve: (specifier, context, next) => next(specifier.startsWith("@arcane/runtime/")
    ? pathToFileURL(join(project, "runtime", specifier.slice("@arcane/runtime/".length), "index.ts")).href : specifier, context),
});
const answer = (data) => process.stdout.write(`\n${JSON.stringify(data)}\n`, () => process.exit());
try {
  const game = await import(pathToFileURL(join(project, "src/play.ts")).href);
  const missing = ["newGame", "act", "look", "save", "load"].filter((name) => typeof game[name] !== "function");
  if (missing.length > 0) throw new Error(`src/play.ts does not export ${missing.join(", ")}`);
  answer(check(game, Number(step), JSON.parse(readFileSync(saves, "utf8"))));
} catch (error) {
  answer({ broken: String(error?.message ?? error).split("\n")[0].slice(0, 300) });
}
