// Runs an unmodified game in Node on the memory host, with the same key schedule as host_bench.
// node scripts/host/run-memory.mjs <entry.ts> <frames> [keys] [every]
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import "./fixed-inputs.ts";
import { installHost } from "./host.ts";
import { createMemoryHost } from "./memory.ts";
import { traced } from "./trace.ts";

const [entry, frames, keyList = "", every = "10"] = process.argv.slice(2);
const keys = keyList.split(",").filter(Boolean);
const host = createMemoryHost();
installHost(process.env.UNTRACED ? host : traced(host));
await import(pathToFileURL(resolve(entry)).href);

const times = [];
for (let index = 0; index < Number(frames); index++) {
  const turn = Math.floor(index / every);
  if (index >= 2 && keys.length && index % every === 0) host.press(keys[turn % keys.length]);
  const start = performance.now();
  globalThis.__frameCallback();
  times.push((performance.now() - start) * 1000);
}
console.log(JSON.stringify({ digests: globalThis.__report?.() ?? [], times }));
