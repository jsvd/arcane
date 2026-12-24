// Node 24. Time, memory and bytes of the prototype of #106 on this machine. node scripts/inbetween/cost.mjs [runs]
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cases, METHODS, smithFolder } from "./evaluate.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const runs = Number(process.argv[2] ?? 10);
const spread = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return `${sorted[Math.floor(sorted.length / 2)].toFixed(0)} (${sorted[0].toFixed(0)} to ${sorted.at(-1).toFixed(0)})`;
};
const row = (...cells) => console.log(`| ${cells.join(" | ")} |`);

const folder = join(mkdtempSync(join(tmpdir(), "arcane-inbetween-cost-")), "smith");
const reset = () => {
  rmSync(folder, { recursive: true, force: true });
  cpSync(smithFolder, folder, { recursive: true });
};
/** Run the build command in a new process. Returns milliseconds and the peak memory in MB. */
function command(...args) {
  const peak = join(folder, "peak");
  const report = `data:text/javascript,import{writeFileSync}from"node:fs";process.on("exit",()=>writeFileSync(${JSON.stringify(peak)},String(process.resourceUsage().maxRSS)))`;
  const start = performance.now();
  const { status, stderr } = spawnSync(process.execPath, ["--no-warnings", "--import", report, join(here, "../../runtime/assets/build.mjs"), ...args, join(folder, "smith.assets.json")], { encoding: "utf8" });
  const ms = performance.now() - start;
  if (status !== 0) throw new Error(stderr);
  return { ms, mb: Number(readFileSync(peak, "utf8")) / 1024 };
}
const generate = (source) => command("--generate", source, "--adapter", join(here, "adapter.mjs"));
const repeat = (work) => Array.from({ length: runs }, () => { reset(); return work(); });

console.log(`${cpus()[0].model}, ${cpus().length} cores, Node ${process.version}, ${runs} runs. Median (lowest to highest). Files are in the page cache\n`);
row("Work", "ms", "Peak MB");
row("---", "---:", "---:");
const make = METHODS["gated, hard"];
for (const one of cases) make(one.from, one.to, one.t); // Warm up
const warm = cases.map((one) => Array.from({ length: runs }, () => {
  const start = performance.now();
  make(one.from, one.to, one.t);
  return performance.now() - start;
}));
row("One frame in a warm process, all six", spread(warm.flat()), "");
const report = (name, results) => row(name, spread(results.map((one) => one.ms)), spread(results.map((one) => one.mb)));
report("`--generate swing`, one frame in a new process", repeat(() => generate("swing")));
report("Build, nothing changed", repeat(() => command()));
report("Build from nothing with cached frames", repeat(() => {
  rmSync(join(folder, "built"), { recursive: true });
  return command();
}));
report("One pixel of a key edited: two `--generate` and a build", repeat(() => {
  const key = join(folder, "keys/impact.txt");
  writeFileSync(key, readFileSync(key, "utf8").replace("kmmmk", "kmkmk"));
  const parts = [generate("swing"), generate("recover"), command()];
  return { ms: parts.reduce((sum, part) => sum + part.ms, 0), mb: Math.max(...parts.map((part) => part.mb)) };
}));

/** Size of a build, with the drawings instead of the made frames if `drawn`. */
function bytes(drawn) {
  reset();
  if (drawn) {
    const path = join(folder, "smith.assets.json");
    const json = JSON.parse(readFileSync(path, "utf8"));
    for (const [name, source] of Object.entries(json.sources)) {
      if (source.generator === "gated-flow") json.sources[name] = { ...json.sources.rest, inputs: [`hand/${name}.txt`] };
    }
    writeFileSync(path, JSON.stringify(json));
    command();
  }
  const sum = (part, test) => existsSync(join(folder, part)) ? readdirSync(join(folder, part)).filter((file) => test.test(file)).reduce((total, file) => total + statSync(join(folder, part, file)).size, 0) : 0;
  return { sheet: sum("built", /\.png$/), cache: sum("generated", /\.(raise|swing|recover|breath|step)\./) };
}
console.log();
row("Bytes", "Sheet that the game loads", "Cached middle frames with records, not shipped");
row("---", "---:", "---:");
for (const [name, drawn] of [["Prototype with two reviewed cells", false], ["Hand-drawn", true]]) {
  const { sheet, cache } = bytes(drawn);
  row(name, sheet, cache);
}
rmSync(dirname(folder), { recursive: true });
