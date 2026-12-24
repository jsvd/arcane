// Node 24. Time, memory and bytes of the prototype of #105 on this machine. node scripts/layers/cost.mjs [runs]
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { courierFolder } from "./build.mjs";
import { copyHandLayered, reviseHandLayered } from "./evaluate.mjs";
import { revise } from "./revise.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const runs = Number(process.argv[2] ?? 10);
const temporary = mkdtempSync(join(tmpdir(), "arcane-layers-cost-"));
const folder = join(temporary, "courier");
const spread = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return `${sorted[Math.floor(sorted.length / 2)].toFixed(0)} (${sorted[0].toFixed(0)} to ${sorted.at(-1).toFixed(0)})`;
};
const row = (...cells) => console.log(`| ${cells.join(" | ")} |`);

/** Run a script in a new process. Returns milliseconds and the peak memory in MB. */
function command(...args) {
  const peak = join(temporary, "peak");
  const report = `data:text/javascript,import{writeFileSync}from"node:fs";process.on("exit",()=>writeFileSync(${JSON.stringify(peak)},String(process.resourceUsage().maxRSS)))`;
  const start = performance.now();
  const { status, stderr } = spawnSync(process.execPath, ["--no-warnings", "--import", report, ...args], { encoding: "utf8" });
  const ms = performance.now() - start;
  if (status !== 0) throw new Error(stderr);
  return { ms, mb: Number(readFileSync(peak, "utf8")) / 1024 };
}
const build = () => command(join(here, "build.mjs"), folder);
const split = () => command(join(here, "../../runtime/assets/build.mjs"), "--generate", "layers", "--adapter", join(here, "adapter.mjs"), join(folder, "courier.assets.json"));
const WORKFLOWS = {
  "Split": { start: () => cpSync(courierFolder, folder, { recursive: true }), change: revise },
  "Drawn in layers": { start: () => { copyHandLayered(folder); build(); }, change: reviseHandLayered },
};
const fresh = (start) => { rmSync(folder, { recursive: true, force: true }); start(); };
function report(name, start, prepare, work) {
  const results = Array.from({ length: runs }, () => { fresh(start); prepare(); return work(); });
  row(name, spread(results.map(({ ms }) => ms)), spread(results.map(({ mb }) => mb)));
}

console.log(`${cpus()[0].model}, ${cpus().length} cores, Node ${process.version}, ${runs} runs. Median (lowest to highest). Files are in the page cache\n`);
row("Work", "ms", "Peak MB");
row("---", "---:", "---:");
report("Split the picture", WORKFLOWS.Split.start, () => {}, split);
for (const [name, { start, change }] of Object.entries(WORKFLOWS)) {
  report(`${name}: build from nothing`, start, () => rmSync(join(folder, "built"), { recursive: true }), build);
  report(`${name}: nothing changed`, start, () => {}, build);
  report(`${name}: another color of the cloak`, start, () => change(folder, "striped"), build);
  report(`${name}: another outline of the cloak`, start, () => change(folder, "cut"), build);
}

const bytes = (part, test = /./) => readdirSync(join(folder, part)).filter((file) => test.test(file)).reduce((sum, file) => sum + statSync(join(folder, part, file)).size, 0);
console.log();
row("Bytes", "Sheet", "Meshes", "Kept, not shipped");
row("---", "---:", "---:", "---:");
for (const [name, { start, change }] of Object.entries(WORKFLOWS)) {
  for (const revision of ["first", "striped", "cut"]) {
    fresh(start);
    if (revision !== "first") { change(folder, revision); build(); }
    row(`${name}, ${revision}`, bytes("built", /\.png$/), bytes("built", /meshes/), name === "Split" ? bytes("generated") + bytes("fixes") : 0);
  }
}
rmSync(temporary, { recursive: true });
