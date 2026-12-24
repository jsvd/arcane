// Runs an unmodified game in Node on the headless host, with the same keys as host_bench.
// node scripts/host/run-headless.mjs <entry.ts> <frames> [keys] [every]
import { registerHooks } from "node:module";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import "./fixed-inputs.ts";
import "./trace.ts";

// The import names that arcane resolves for a game
const runtime = new URL("../../runtime/", import.meta.url).href;
registerHooks({
  resolve: (name, context, next) =>
    next(name.replace(/^@arcane(?:-engine)?\/runtime\/(\w+)$/, `${runtime}$1/index.ts`), context),
});

const [entry, frames, keyList = "", every = "10"] = process.argv.slice(2);
const keys = keyList.split(",").filter(Boolean);
const path = resolve(entry);
process.chdir(dirname(path)); // Assets are relative to the entry file
await import(pathToFileURL(path).href);
for (let index = 0; index < Number(frames); index++) {
  const pressed = index >= 2 && keys.length && index % every === 0;
  globalThis.__input(pressed ? [keys[Math.floor(index / every) % keys.length]] : []);
  globalThis.__frameCallback();
}
console.log(JSON.stringify({ digests: globalThis.__report() }));
