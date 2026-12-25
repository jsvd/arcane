// Node 24. How many paths take longer than a frame can spare?
// node scripts/bench-paths.mjs            200 paths on each kind of map and size
// node scripts/bench-paths.mjs --four     without diagonal steps
//
// It makes its own maps from fixed seeds, so every run searches the same paths between random tiles that are
// connected. Each path is timed five times, and the fastest counts, which other programs disturb least.
import { findPath } from "../runtime/pathfinding/index.ts";
import { createRng } from "../runtime/state/index.ts";
import { caves, largestPart, maze, rooms, trees } from "./bench-maps.mjs";

const LIMIT_MS = 2;
const PATHS = 200;
const diagonal = !process.argv.includes("--four");

const at = (list, share) => list[Math.min(list.length - 1, Math.floor(list.length * share))];
let slow = 0;
let all = 0;
console.log(`${PATHS} paths each, ${diagonal ? "8" : "4"} directions, Node ${process.version}. Tiles: how many the search looked at\n`);
console.log("| Map | Size | Tiles, half of the paths | Half of the paths | 99 in 100 | Slowest | Over 2 ms |\n| --- | --- | --- | --- | --- | --- | --- |");
for (const [name, make] of Object.entries({ caves, rooms, trees, maze })) for (const size of [64, 128, 256]) {
  const times = [];
  const explored = [];
  for (let path = 0; path < PATHS; path++) {
    const rng = createRng(1000 * size + Math.floor(path / 20)); // 10 maps with 20 paths each
    const map = make(size, rng);
    const tiles = largestPart(map);
    const ends = createRng(path);
    const [from, to] = [ends.pick(tiles), ends.pick(tiles)].map((tile) => ({ x: tile % size, y: Math.floor(tile / size) }));
    const level = { width: size, height: size, isWalkable: (x, y) => map.open[y * size + x] === 1 };
    let fastest = Infinity;
    for (let again = 0; again < 5; again++) {
      const before = performance.now();
      const result = findPath(level, from, to, { diagonal });
      fastest = Math.min(fastest, performance.now() - before);
      if (!result.found) throw new Error(`No path on ${name} ${size}, path ${path}`);
      if (again === 0) explored.push(result.explored);
    }
    times.push(fastest);
  }
  times.sort((a, b) => a - b);
  explored.sort((a, b) => a - b);
  const over = times.filter((ms) => ms > LIMIT_MS).length;
  slow += over;
  all += PATHS;
  console.log(`| ${name} | ${size} | ${at(explored, 0.5)} | ${at(times, 0.5).toFixed(2)} ms | ${at(times, 0.99).toFixed(2)} ms | ${times.at(-1).toFixed(2)} ms | ${over} |`);
}
console.log(`\n${slow} of ${all} paths take over ${LIMIT_MS} ms.`);
