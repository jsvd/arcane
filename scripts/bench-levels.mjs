// Node 24. How long does it take to generate a level, and how much memory?
// node scripts/bench-levels.mjs                     this checkout
// node scripts/bench-levels.mjs <other checkout>    both. Before #205 a level of 64 × 64 took seconds and several GB,
//                                                   so close other programs. What runs out of memory is reported
//
// Every number is from a process of its own: the median time of five levels after one to warm up, and the most
// memory that the process ever had, with about 80 MB for Node itself.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { median } from "./bench-maps.mjs";

const SIZES = [16, 32, 64, 128];
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Tiles whose sides have a letter. Two tiles fit if the sides that touch have the same letter. */
function sides(tiles) {
  const fits = (tile, side) => tiles.flatMap((other, id) => (other[(side + 2) % 4] === tile[side] ? [id] : []));
  return Object.fromEntries(tiles.map((tile, id) => [id, { north: fits(tile, 0), east: fits(tile, 1), south: fits(tile, 2), west: fits(tile, 3) }]));
}
const SETS = {
  // Open or closed on each side. There is always one that fits
  "pipes, 16 tiles": sides(Array.from({ length: 16 }, (_, tile) => [0, 1, 2, 3].map((side) => "ab"[(tile >> side) & 1]).join(""))),
  // Often nothing fits, so it has to take tiles back
  "14 tiles that often do not fit": sides("bdbb acac bbcc cbdd bbcc cddb accd caaa ccdc bbbd ddad dbdd adcb bcdc".split(" ")),
};

const [, , first, set, size] = process.argv;
if (set) {
  const { generate } = await import(pathToFileURL(join(first, "runtime/procgen/index.ts")).href);
  const run = (seed) => {
    const before = performance.now();
    const { success } = generate({ tileset: { tiles: SETS[set] }, width: +size, height: +size, seed, maxRetries: 10 });
    return { success, ms: performance.now() - before };
  };
  run(7);
  const runs = [1, 2, 3, 4, 5].map((i) => run(1000 * i));
  const mb = process.resourceUsage().maxRSS / 1024;
  console.log(JSON.stringify({ ms: median(runs.map(({ ms }) => ms)), mb, found: runs.filter(({ success }) => success).length }));
  process.exit();
}

if (first && !existsSync(join(first, "runtime/procgen/index.ts"))) throw new Error(`${first} is not a checkout of the engine`);
console.log(`Node ${process.version}\n\n| Checkout | Tiles | Size | Time | Memory of the process | Levels found |\n| --- | --- | --- | --- | --- | --- |`);
for (const checkout of first ? [resolve(first), root] : [root]) for (const name of Object.keys(SETS)) for (const side of SIZES) {
  const { stdout, signal } = spawnSync(process.execPath, ["--no-warnings", fileURLToPath(import.meta.url), checkout, name, String(side)],
    { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 120_000 });
  const about = `| ${checkout === root ? "this" : "other"} | ${name} | ${side} × ${side} |`;
  if (!stdout) {
    console.log(`${about} ${signal === "SIGTERM" ? "over 2 minutes for six levels" : "ended without a result, most likely out of memory"} | | |`);
    continue;
  }
  const { ms, mb, found } = JSON.parse(stdout);
  console.log(`${about} ${ms.toFixed(1)} ms | ${mb.toFixed(0)} MB | ${found} of 5 |`);
}
