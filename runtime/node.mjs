// Lets Node run scripts that import the game, whose files call the engine "@arcane/runtime/…". `arcane run` starts Node with it.
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

// The engine names places in the game, such as src/rules.ts:40, from the folder with package.json
for (let folder = process.cwd(); ; folder = dirname(folder)) {
  if (existsSync(join(folder, "package.json"))) globalThis.__arcaneProject = pathToFileURL(`${folder}/`).href;
  if (globalThis.__arcaneProject || folder === dirname(folder)) break;
}

registerHooks({
  resolve(name, context, next) {
    const path = /^@arcane\/runtime\/(.+)$/.exec(name)?.[1];
    // A module, or one file of the engine
    return next(path ? new URL(/\.\w+$/.test(path) ? path : `${path}/index.ts`, import.meta.url).href : name, context);
  },
});
