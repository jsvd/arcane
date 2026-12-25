// Run by build.mjs: play the first frames of a game on the headless host, and tell what it loaded and used.
// The modules are those that Node resolved, so nothing has to parse import statements.
import { writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, join, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const FRAMES = 120;
const runtime = join(dirname(fileURLToPath(import.meta.url)), "..");
const agent = join(runtime, "agent") + sep;
const [entry, mode] = process.argv.slice(2);

/** For each module, what its imports say and the file that this is. */
const graph = new Map();
const PACKAGE = /^@arcane(?:-engine)?\/runtime\/(.+)$/;

registerHooks({
  resolve(specifier, context, next) {
    const name = PACKAGE.exec(specifier)?.[1];
    let { url } = next(name ? pathToFileURL(join(runtime, name.endsWith(".ts") ? name : join(name, "index.ts"))).href : specifier, context);
    if (!url.startsWith("file:")) return { url, shortCircuit: true };
    const parent = context.parentURL && fileURLToPath(context.parentURL);
    if (mode === "public" && fileURLToPath(url).startsWith(agent) && !parent?.startsWith(agent)) {
      url = pathToFileURL(join(runtime, "browser/no-agent.ts")).href;
    }
    const path = fileURLToPath(url);
    if (!graph.has(path)) graph.set(path, {});
    if (graph.has(parent)) graph.get(parent)[specifier] = path;
    return { url, shortCircuit: true };
  },
});

const engine = (path) => import(pathToFileURL(join(runtime, path)).href);
await engine("browser/start.ts");
const { host, headless } = await engine("host/index.ts");
const { unsupportedAsset, unsupportedInFrame } = await engine("browser/unsupported.ts");

const assets = new Set();
const unsupported = new Map();
const report = (what) => { if (what) unsupported.set(what.feature, what); };
const { load, readText, submitFrame } = host;
host.load = (asset) => {
  if (asset.path !== undefined) assets.add(asset.path);
  report(unsupportedAsset(asset));
  return load.call(host, asset);
};
host.readText = (path) => {
  assets.add(path);
  return readText.call(host, join(dirname(entry), path));
};
let layout;
host.submitFrame = (frame) => {
  layout ??= { touchControls: frame.touchControls, minViewport: frame.minViewport, maxPixelRatio: frame.maxPixelRatio, background: frame.background };
  unsupportedInFrame(frame).forEach(report);
  submitFrame.call(host, frame);
};

await import(pathToFileURL(entry).href);
if (!globalThis.__frameCallback) throw new Error("The entry does not call onFrame(), so there is nothing to show");
for (let i = 0; i < FRAMES; i++) {
  headless.input = { ...headless.input, dt: 1 / 60 };
  globalThis.__frameCallback();
}

const modules = [...graph].map(([path, imports]) => ({ path, imports })).sort((a, b) => a.path < b.path ? -1 : 1);
writeFileSync(3, JSON.stringify({ layout, modules, assets: [...assets].sort(), unsupported: [...unsupported.values()] }));
